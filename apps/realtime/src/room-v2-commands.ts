import { characterTierFromLevel, findStatusDef, formatNoticeFallbackText, removeStatusStacks, fitMapToken, characterNameKey, mergeRoomAutomation, mergeRoomPermissions, normalizeRoomAutomation, normalizeRoomPermissions, resolveActorStatusModifiers, resourcesFromSheet, rollDicePool, summaryFromSheet, utf8Bytes, validateStatusTargetCompatibility, MAP_VFX_ITEM_BYTES, MAX_ROOM_ENEMIES, MAX_ROOM_MAPS, MAX_ROOM_STATUS_DEFS, MAX_ROOM_STATUS_DEFS_BYTES, MAX_ROOM_TOKEN_ASSETS, type CharacterSheetJson, type DiceAutomationEffect, type DiceRollRecord, type MapToken, type MutationAck, type MutationCommand, type MutationError, type NormalizedEnemyDelivery, type RoomEnemyTemplate, type RoomEvent, type RoomNoticeStep, type RoomRestMode, type RoomTokenAsset } from '@dhgc/shared/desktop'
import { effectiveGmId, type StoredMeta, RoomV2Storage } from './room-v2-storage'
import { summarizeRollServerMetrics, type RollCommandMetric } from './room-v2-metrics'
import { buildRoomActionLog } from './room-v2-log'
import type { ActorStatus, MapChange, MapOperation, MutationEnvelope } from '@dhgc/shared/desktop'

export type { RollCommandMetric } from './room-v2-metrics'

export class CommandFailure extends Error {
  constructor(readonly code: MutationError['code'], message: string) { super(message) }
}

export interface CommitResult { ack: MutationAck; event: RoomEvent | null; duplicate: boolean; action?: 'created' | 'updated' }
export type CommandStorage = Pick<RoomV2Storage, 'receipt' | 'metaRow' | 'characterHeader' | 'resources' | 'nextPosition' | 'transaction' | 'advance' | 'saveReceipt' | 'saveResources' | 'saveCharacter' | 'deleteCharacter' | 'saveDice' | 'clearDice' | 'clocks' | 'clock' | 'saveClock' | 'deleteClock' | 'saveRoomLog' | 'clearRoomLog'> & Partial<Pick<RoomV2Storage, 'characterCount' | 'characterLevel' | 'saveCharacterBindings' | 'damagePrompt' | 'saveDamagePrompt' | 'resolveDamagePrompt' | 'updateMeta' | 'statuses' | 'saveStatus' | 'deleteStatus' | 'expireStatuses' | 'tickStatuses' | 'statusDefs' | 'saveStatusDef' | 'deleteStatusDef' | 'enemies' | 'enemy' | 'findEnemyBySourceOrName' | 'saveEnemy' | 'deleteEnemy' | 'setSceneActive' | 'setActiveRest' | 'setSpotlightTokenId' | 'saveCharacterActions' | 'actionInteraction' | 'pendingActionInteractions' | 'saveActionInteraction' | 'resolveActionInteraction' | 'activeMapId' | 'maps' | 'createMap' | 'renameMap' | 'switchMap' | 'deleteMap' | 'tokenAssets' | 'tokenAsset' | 'saveTokenAsset' | 'deleteTokenAsset'>>
type MapStorage = Pick<RoomV2Storage, 'mapToken' | 'mapHasStroke' | 'mapHasVfx' | 'saveMapItem' | 'deleteMapItem' | 'setMapOverlay'> & Partial<Pick<RoomV2Storage, 'deleteTokenLineVfxForToken'>>
type MapCommand = MutationEnvelope & MapOperation
const ROOM_MAP_META_COMMANDS = new Set([
  'map.setSpotlight',
  'map.create',
  'map.rename',
  'map.switch',
  'map.delete',
  'map.tokenAsset.create',
  'map.tokenAsset.delete',
])
function isMapCommand(command: MutationCommand): command is MapCommand { return command.type.startsWith('map.') && !ROOM_MAP_META_COMMANDS.has(command.type) }
function tokenActorKey(token: MapToken): `pc:${string}` | `enemy:${string}` {
  if (token.binding?.kind === 'character') return `pc:${token.binding.characterName}`
  if (token.binding?.kind === 'enemy') return `enemy:${token.binding.enemyId}`
  return `enemy:${token.id}`
}

export interface RoomV2CommandOptions {
  onlineMembers?: () => Map<string, string>
  betaFeaturesEnabled?: () => boolean
  now?: () => number
  randomInt?: (max: number) => number
  hash?: (value: unknown) => Promise<string>
  onRollMetric?: (metric: RollCommandMetric) => void
  onMapMetric?: (metric: RollCommandMetric & { operation: MapOperation['type']; requestBytes: number }) => void
}
export interface CommandTimingContext {
  receivedAtMs: number
  requestBytes?: number
}
interface CommitTimingHooks { transactionStarted(): void; transactionCommitted(): void; broadcastCompleted(): void }
type MetaRow = NonNullable<ReturnType<CommandStorage['metaRow']>>

function loadCommandContext(metaRow: MetaRow) {
  const roomMeta = JSON.parse(metaRow.room_json) as StoredMeta
  return {
    metaRow, roomMeta, gmId: effectiveGmId(roomMeta),
    automation: normalizeRoomAutomation(metaRow.automation_json ? JSON.parse(metaRow.automation_json) : null),
    permissions: normalizeRoomPermissions(metaRow.permissions_json ? JSON.parse(metaRow.permissions_json) : null),
    bindings: metaRow.character_bindings_json ? JSON.parse(metaRow.character_bindings_json) as Record<string, string> : {},
    xCardActive: undefined as boolean | undefined,
  }
}
type CommandContext = ReturnType<typeof loadCommandContext>

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]))
  return value
}

export async function payloadHash(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(value)))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

function randomInt(max: number): number {
  const value = new Uint32Array(1)
  const limit = Math.floor(0x1_0000_0000 / max) * max
  do { crypto.getRandomValues(value) } while (value[0] >= limit)
  return value[0] % max
}

export class RoomV2Commands {
  private tail: Promise<unknown> = Promise.resolve()
  private readonly now: () => number
  private readonly hash: (value: unknown) => Promise<string>
  constructor(private readonly db: CommandStorage & Partial<MapStorage>, private readonly publish: (event: RoomEvent, actorId?: string) => void, private readonly options: RoomV2CommandOptions = {}) {
    this.now = options.now ?? (() => performance.now())
    this.hash = options.hash ?? payloadHash
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(operation, operation)
    this.tail = result.catch(() => undefined)
    return result
  }

  async mutate(actor: string, nickname: string, command: MutationCommand, timing?: CommandTimingContext): Promise<CommitResult> {
    const receivedAtMs = timing?.receivedAtMs ?? this.now()
    const enqueuedAtMs = this.now()
    return this.enqueue(async () => {
      const dequeuedAtMs = this.now()
      const hash = await this.hash(command)
      const hashedAtMs = this.now()
      let transactionStartedAtMs = hashedAtMs
      let transactionCommittedAtMs = hashedAtMs
      let broadcastAtMs = hashedAtMs
      const result = this.commit(actor, command.requestId, hash, (seq, metaRow) => {
        const deletedClockName = command.type === 'clock.delete' ? this.db.clock(command.id)?.name : undefined
        const deletedTokenName = command.type === 'map.token.delete' ? this.db.mapToken?.(command.id)?.name : undefined
        const previousStatuses = command.type === 'status.apply' || command.type === 'status.remove'
          ? [...(this.db.statuses?.() ?? [])]
          : undefined
        const change = this.applyCommand(actor, nickname, command, seq, loadCommandContext(metaRow))
        const skipLog = command.type === 'dice.roll' && command.silentLog === true
        if (change.event && !change.event.log && command.type !== 'room.batch' && !skipLog) {
          const built = buildRoomActionLog(command, change.event, {
            actorName: nickname,
            deletedClockName,
            deletedTokenName,
            previousStatuses,
            resolveActorName: key => this.resolveActorName(key),
          })
          if (built) {
            change.event.log = {
              id: crypto.randomUUID(),
              text: built.text,
              createdAt: new Date().toISOString(),
              actorId: actor,
              actorName: nickname,
              ...(built.tag ? { tag: built.tag } : {}),
              ...(built.notice ? { notice: built.notice } : {}),
            }
          }
        }
        return change
      }, {
        transactionStarted: () => { transactionStartedAtMs = this.now() },
        transactionCommitted: () => { transactionCommittedAtMs = this.now() },
        broadcastCompleted: () => { broadcastAtMs = this.now() },
      })
      const isMap = isMapCommand(command)
      if (!result.duplicate && result.event && (command.type === 'dice.roll' || isMap)) {
        const eventBytes = new TextEncoder().encode(JSON.stringify(result.event)).byteLength
        const metric = summarizeRollServerMetrics({
          requestId: command.requestId, receivedAtMs, enqueuedAtMs, dequeuedAtMs, hashedAtMs,
          transactionStartedAtMs, transactionCommittedAtMs, broadcastAtMs,
        }, eventBytes)
        if (isMap) this.options.onMapMetric?.({ ...metric, operation: command.type, requestBytes: timing?.requestBytes ?? 0 })
        else this.options.onRollMetric?.(metric)
      }
      return result
    })
  }

  async replace(actor: string, requestId: string, sheet: CharacterSheetJson): Promise<CommitResult> {
    const name = characterNameKey(sheet.name)
    return this.enqueue(async () => {
      const hash = await this.hash({ type: 'character.replace', sheet })
      return this.commit(actor, requestId, hash, seq => {
        const previous = this.db.characterHeader(name)
        const position = previous?.position ?? this.db.nextPosition()
        const resources = resourcesFromSheet(sheet)
        const summary = summaryFromSheet(sheet, resources, seq, position)
        const event: RoomEvent = { type: 'character.replaced', requestId, seq, name, generation: seq, summary,
          log: {
            id: crypto.randomUUID(),
            text: `${previous ? '更新' : '投递'}角色【${name}】`,
            createdAt: new Date().toISOString(),
            actorId: actor,
            actorName: name,
            tag: '角色',
            notice: { kind: 'character.replaced', actor: name, action: previous ? '更新角色卡' : '投递角色卡', target: name, category: '角色' },
          } }
        return { event, write: () => this.db.saveCharacter(name, seq, position, sheet, summary, resources), action: previous ? 'updated' as const : 'created' as const }
      })
    })
  }

  async deliverEnemy(actor: string, requestId: string, draft: NormalizedEnemyDelivery): Promise<CommitResult & { enemy: RoomEnemyTemplate; updated: boolean }> {
    let resolvedEnemy: RoomEnemyTemplate | null = null
    const result = await this.enqueue(async () => {
      const hash = await this.hash({ type: 'enemy.deliver', enemy: draft })
      return this.commit(actor, requestId, hash, seq => {
        const existing = this.db.findEnemyBySourceOrName?.(draft.sourceId, draft.name) ?? null
        if (!existing && (this.db.enemies?.().length ?? 0) >= MAX_ROOM_ENEMIES) {
          throw new CommandFailure('INVALID_COMMAND', `房间敌人库已达上限（最多 ${MAX_ROOM_ENEMIES} 条）`)
        }
        const enemy: RoomEnemyTemplate = {
          ...draft,
          id: existing?.id ?? crypto.randomUUID(),
          createdAt: existing?.createdAt ?? Date.now(),
        }
        resolvedEnemy = enemy
        const event: RoomEvent = { type: 'enemy.upserted', requestId, seq, enemy }
        return {
          event,
          write: () => this.db.saveEnemy?.(enemy),
          action: existing ? 'updated' as const : 'created' as const,
        }
      })
    })
    if (!resolvedEnemy) {
      const receipt = this.db.receipt(actor, requestId)
      const stored = receipt ? JSON.parse(receipt.result_json) as CommitResult : null
      if (stored?.event?.type === 'enemy.upserted') {
        resolvedEnemy = stored.event.enemy
      } else {
        resolvedEnemy = this.db.findEnemyBySourceOrName?.(draft.sourceId, draft.name) ?? { ...draft, id: requestId, createdAt: Date.now() }
      }
    }
    return {
      ...result,
      enemy: resolvedEnemy,
      updated: result.action === 'updated',
    }
  }

  private commit(actor: string, requestId: string, hash: string, build: (seq: number, metaRow: MetaRow) => { event: RoomEvent | null; write: () => void; action?: 'created' | 'updated' }, timing?: CommitTimingHooks): CommitResult {
    const prior = this.db.receipt(actor, requestId)
    if (prior) {
      if (prior.payload_hash !== hash) throw new CommandFailure('REQUEST_ID_REUSED', '请求 ID 已用于另一操作')
      const result = JSON.parse(prior.result_json) as CommitResult
      return { ...result, duplicate: true, event: null }
    }
    const meta = this.db.metaRow()
    if (!meta) throw new CommandFailure('ROOM_EXPIRED', '房间不存在')
    const seq = meta.seq + 1
    const change = build(seq, meta)
    const ack: MutationAck = { type: 'operation.ack', requestId, seq: change.event ? seq : meta.seq }
    const result: CommitResult = { ack, event: change.event, duplicate: false, action: change.action }
    try {
      timing?.transactionStarted()
      this.db.transaction(() => {
        change.write()
        if (change.event?.log) this.db.saveRoomLog(seq, change.event.log)
        if (change.event) this.db.advance(seq,
          change.event.type === 'room.fearChanged' || change.event.type === 'dice.rolled' || change.event.type === 'room.restChanged' ? change.event.fear?.value : undefined,
          change.event.type === 'xcard.changed' ? change.event.xCard : undefined,
          change.event.type === 'room.automationChanged' ? change.event.automation : undefined,
          change.event.type === 'room.permissionsChanged' ? change.event.permissions : undefined)
        const receipt = change.event?.type.startsWith('map.') ? { ...result, event: null } : result
        this.db.saveReceipt(actor, requestId, hash, ack.seq, receipt)
      })
      timing?.transactionCommitted()
    } catch (error) {
      if (error instanceof CommandFailure) throw error
      throw new CommandFailure('PERSISTENCE_FAILED', '保存失败，请重试')
    }
    if (change.event) this.publish(change.event, actor)
    timing?.broadcastCompleted()
    return result
  }

  private applyMap(command: MapCommand, seq: number, actor: string, context?: CommandContext): { event: RoomEvent | null; write: () => void } {
    const db = this.db
    if (!db.mapToken || !db.mapHasStroke || !db.saveMapItem || !db.deleteMapItem) throw new Error('地图存储不可用')
    if ((command.type === 'map.vfx.create' || command.type === 'map.vfx.delete') && !db.mapHasVfx) throw new Error('地图特效存储不可用')
    const map = db as CommandStorage & MapStorage
    const change = (event: MapChange, write: () => void) => ({ event: { ...event, seq, requestId: command.requestId }, write })
    const unchanged = { event: null, write: () => undefined }
    const save = (kind: 'token' | 'stroke' | 'vfx', item: Parameters<MapStorage['saveMapItem']>[1]) => {
      if (!map.saveMapItem(kind, item)) throw new CommandFailure('INVALID_COMMAND', '地图已达容量上限，请先擦除笔迹或删除 Token')
    }
    switch (command.type) {
      case 'map.overlay.set':
        return change({ type: 'map.overlay.changed', image: command.image }, () => map.setMapOverlay(command.image))
      case 'map.token.create': {
        if (map.mapToken(command.token.id)) throw new CommandFailure('INVALID_COMMAND', 'Token ID 已存在')
        if (context && actor !== context.gmId) {
          if (command.token.enemyStatus) throw new CommandFailure('FORBIDDEN', '仅 GM 可设置敌人状态')
          if (command.token.binding) {
            if (command.token.binding.kind !== 'character' || context.bindings[command.token.binding.characterName] !== actor) {
              throw new CommandFailure('FORBIDDEN', '玩家仅可绑定自己当前的角色卡')
            }
          }
          if (command.token.assetId) {
            const asset = this.db.tokenAsset?.(command.token.assetId)
            if (asset && asset.category !== 'player') throw new CommandFailure('FORBIDDEN', '仅 GM 可使用敌人或 NPC 素材')
          }
        }
        return change({ type: 'map.token.changed', token: command.token }, () => save('token', command.token))
      }
      case 'map.token.update': {
        const existing = map.mapToken(command.id)
        if (!existing) return unchanged
        if (context && actor !== context.gmId) {
          if (command.patch.binding !== undefined) {
            throw new CommandFailure('FORBIDDEN', '仅 GM 可修改或解绑 Token 绑定')
          }
          if (command.patch.enemyStatus !== undefined) {
            const prev = existing.enemyStatus
            const next = command.patch.enemyStatus
            const automationAllowsTrackUpdate = Boolean(
              (context.automation.enabled && context.automation.actionEditor && context.automation.autoEnemyDamage)
              || context.automation.statusAutomationEnabled,
            )
            const isBoundPlayer = Object.values(context.bindings).includes(actor)
            const onlyMarksChanged = Boolean(
              existing.binding?.kind === 'enemy'
              && prev
              && next
              && next.hpMax === prev.hpMax
              && next.stressMax === prev.stressMax
              && next.difficulty === prev.difficulty
              && next.majorThreshold === prev.majorThreshold
              && next.severeThreshold === prev.severeThreshold
              && next.attackModifier === prev.attackModifier,
            )
            if (!automationAllowsTrackUpdate || !isBoundPlayer || !onlyMarksChanged) {
              throw new CommandFailure('FORBIDDEN', '仅 GM 可修改敌人状态')
            }
          }
          if (command.patch.assetId) {
            const asset = this.db.tokenAsset?.(command.patch.assetId)
            if (asset && asset.category !== 'player') throw new CommandFailure('FORBIDDEN', '仅 GM 可使用敌人或 NPC 素材')
          }
        }
        const token = fitMapToken({ ...existing, ...command.patch })
        return change({ type: 'map.token.changed', token }, () => save('token', token))
      }
      case 'map.token.delete': {
        const token = map.mapToken(command.id)
        if (!token) return unchanged
        const event: Extract<RoomEvent, { type: 'map.token.deleted' }> = { type: 'map.token.deleted', id: command.id, seq, requestId: command.requestId }
        return { event, write: () => {
          map.deleteMapItem('token', command.id)
          map.deleteTokenLineVfxForToken?.(command.id)
          if (context?.metaRow.spotlight_token_id === command.id) {
            this.db.setSpotlightTokenId?.(null)
            context.metaRow.spotlight_token_id = null
            if (context.automation.statusAutomationEnabled) event.statuses = this.db.tickStatuses?.('spotlight_end', tokenActorKey(token))
          }
        } }
      }
      case 'map.stroke.add':
        if (map.mapHasStroke(command.stroke.id)) throw new CommandFailure('INVALID_COMMAND', '笔迹 ID 已存在')
        return change({ type: 'map.stroke.added', stroke: command.stroke }, () => save('stroke', command.stroke))
      case 'map.stroke.delete':
        return map.mapHasStroke(command.id) ? change({ type: 'map.stroke.deleted', id: command.id }, () => map.deleteMapItem('stroke', command.id)) : unchanged
      case 'map.vfx.create': {
        if (map.mapHasVfx(command.vfx.id)) throw new CommandFailure('INVALID_COMMAND', '特效 ID 已存在')
        const vfx = { ...command.vfx, createdBy: actor }
        if (utf8Bytes(JSON.stringify(vfx)) > MAP_VFX_ITEM_BYTES) throw new CommandFailure('INVALID_COMMAND', '特效数据超过大小限制')
        return change({ type: 'map.vfx.created', vfx }, () => {
          const line = vfx.geometry
          if (line.kind === 'token_line' && (!map.mapToken(line.fromTokenId) || !map.mapToken(line.toTokenId))) {
            throw new CommandFailure('INVALID_COMMAND', 'Token 不存在')
          }
          save('vfx', vfx)
        })
      }
      case 'map.vfx.delete':
        return map.mapHasVfx(command.id) ? change({ type: 'map.vfx.deleted', id: command.id }, () => map.deleteMapItem('vfx', command.id)) : unchanged
    }
  }

  private resolveActorName(actorKey: string): string {
    if (actorKey.startsWith('pc:')) return actorKey.slice(3)
    if (actorKey.startsWith('enemy:')) {
      const id = actorKey.slice(6)
      const token = this.db.mapToken?.(id)
      if (token) return token.binding?.kind === 'enemy' ? token.binding.enemyName : token.name
      return id
    }
    return actorKey
  }

  private canEditStatus(actor: string, { gmId, bindings, automation }: CommandContext, actorKey: string, visibility?: ActorStatus['visibility']): boolean {
    if (actor === gmId) return true
    if (visibility === 'gm_only') return false
    if (actorKey.startsWith('pc:')) {
      const name = actorKey.slice(3)
      return bindings[name] === actor && Boolean(this.db.characterHeader(name))
    }
    return actorKey.startsWith('enemy:') && automation.enabled && automation.actionEditor && Object.values(bindings).includes(actor)
  }

  private applyCommand(actor: string, nickname: string, command: MutationCommand, seq: number, context: CommandContext): { event: RoomEvent | null; write: () => void } {
    const requestId = command.requestId
    const { metaRow, roomMeta, gmId, bindings, automation } = context
    if (command.type === 'room.appendLog') {
      const text = command.text || (command.notice ? formatNoticeFallbackText(command.notice).slice(0, 1000) : '')
      const entry = {
        id: crypto.randomUUID(),
        text,
        createdAt: new Date().toISOString(),
        actorId: actor,
        actorName: nickname,
        ...(command.tag ? { tag: command.tag } : {}),
        ...(command.notice ? { notice: command.notice } : {}),
      }
      return { event: { type: 'room.logAppended', requestId, seq, entry }, write: () => this.db.saveRoomLog(seq, entry) }
    }
    if (command.type === 'room.clearLog') return { event: { type: 'room.logCleared', requestId, seq }, write: () => this.db.clearRoomLog() }
    if (command.type === 'room.batch') {
      const event: Extract<RoomEvent, {type:'room.batched'}> = { type:'room.batched', requestId, seq, events: [] }
      return { event, write: () => {
        const logTexts: string[] = []
        const batchSteps: RoomNoticeStep[] = []
        const seenTexts = new Set<string>()
        let singleAppendLog: { text: string; tag?: string; notice?: import('@dhgc/shared/desktop').RoomNoticePayload } | null = null
        let publicItemCount = 0
        let hasPublicEvent = false
        for (const [index, inner] of command.commands.entries()) {
          const subcommand = { ...inner, requestId: `${requestId}-${index}`, protocolVersion: 2 } as MutationCommand
          const deletedClockName = subcommand.type === 'clock.delete' ? this.db.clock(subcommand.id)?.name : undefined
          const deletedTokenName = subcommand.type === 'map.token.delete' ? this.db.mapToken?.(subcommand.id)?.name : undefined
          const previousStatuses = subcommand.type === 'status.apply' || subcommand.type === 'status.remove'
            ? [...(this.db.statuses?.() ?? [])]
            : undefined
          const { event: item, write } = this.applyCommand(actor, nickname, subcommand, seq, context)
          if (!item) continue
          const isHiddenStatusOp = subcommand.type === 'status.apply' && subcommand.status.visibility === 'gm_only'
          if (!isHiddenStatusOp) {
            if (item.type === 'room.logAppended') {
              hasPublicEvent = true
              publicItemCount++
              singleAppendLog = { text: item.entry.text, tag: item.entry.tag, notice: item.entry.notice }
              if (item.entry.text && !seenTexts.has(item.entry.text)) {
                seenTexts.add(item.entry.text)
                logTexts.push(item.entry.text)
                batchSteps.push({ value: item.entry.text.slice(0, 240) })
              }
            } else {
              const built = buildRoomActionLog(subcommand, item, {
                actorName: nickname,
                deletedClockName,
                deletedTokenName,
                previousStatuses,
                resolveActorName: key => this.resolveActorName(key),
              })
              if (built) {
                hasPublicEvent = true
                publicItemCount++
                if (!seenTexts.has(built.text)) {
                  seenTexts.add(built.text)
                  logTexts.push(built.text)
                  if (built.notice?.steps?.length) {
                    for (const step of built.notice.steps) {
                      if (batchSteps.length < 12) batchSteps.push(step)
                    }
                  } else if (batchSteps.length < 12) {
                    batchSteps.push({ value: built.text.slice(0, 240) })
                  }
                }
              } else if (subcommand.type !== 'status.apply' && subcommand.type !== 'status.remove') {
                hasPublicEvent = true
              }
            }
          }
          if (item.type !== 'room.logAppended') write()
          event.events.push(item)
          if (item.type === 'room.fearChanged') this.db.advance(seq, item.fear.value)
          else if (item.type === 'room.restChanged' && item.fear) this.db.advance(seq, item.fear.value)
          else if (item.type === 'room.automationChanged') this.db.advance(seq, undefined, undefined, item.automation)
          else if (item.type === 'room.permissionsChanged') this.db.advance(seq, undefined, undefined, undefined, item.permissions)
          else if (item.type === 'xcard.changed') this.db.advance(seq, undefined, item.xCard)
        }
        if (hasPublicEvent) {
          if (publicItemCount === 1 && singleAppendLog) {
            event.log = {
              id: crypto.randomUUID(),
              text: singleAppendLog.text,
              createdAt: new Date().toISOString(),
              actorId: actor,
              actorName: nickname,
              ...(singleAppendLog.tag ? { tag: singleAppendLog.tag } : {}),
              ...(singleAppendLog.notice ? { notice: singleAppendLog.notice } : {}),
            }
          } else {
            const text = logTexts.length ? logTexts.join('；').slice(0, 1000) : `执行 ${event.events.length} 项动作效果`
            event.log = {
              id: crypto.randomUUID(),
              text,
              createdAt: new Date().toISOString(),
              actorId: actor,
              actorName: nickname,
              tag: '行动',
              notice: {
                kind: 'room.batched',
                actor: nickname,
                action: '执行动作效果',
                result: `共 ${batchSteps.length || event.events.length} 项`,
                category: '行动',
                ...(batchSteps.length > 0 ? { steps: batchSteps.slice(0, 12) } : {}),
              },
            }
          }
        }
      } }
    }
    if (command.type === 'character.saveActions') {
      const header = this.db.characterHeader(command.name)
      if (!header || header.generation !== command.generation) throw new CommandFailure('CHARACTER_REPLACED', '角色已重新投递')
      const owner = bindings[command.name]
      if (owner !== actor && gmId !== actor) throw new CommandFailure('INVALID_COMMAND', '无权保存角色动作')
      return { event: {type:'character.actionsChanged',requestId,seq,name:command.name,generation:command.generation,actions:command.actions}, write: () => this.db.saveCharacterActions?.(command.name,command.actions) }
    }
    if (command.type === 'status.apply') {
      const previous = this.db.statuses?.() ?? []
      const existing = previous.find(item => item.id === command.status.id)
      if (!this.canEditStatus(actor, context, command.status.actorKey, command.status.visibility) || existing && !this.canEditStatus(actor, context, existing.actorKey, existing.visibility)) throw new CommandFailure('INVALID_COMMAND', '无权修改状态')
      if (command.status.actorKey.startsWith('pc:') && !this.db.characterHeader(command.status.actorKey.slice(3))) throw new CommandFailure('INVALID_COMMAND', '目标角色不存在')
      const matchedDef = findStatusDef(command.status.statusId, this.db.statusDefs?.() ?? [])
      if (matchedDef) {
        const targetKind = command.status.actorKey.startsWith('pc:') ? 'player' : 'enemy'
        const compat = validateStatusTargetCompatibility(matchedDef, targetKind)
        if (!compat.ok) throw new CommandFailure('INVALID_COMMAND', compat.reason)
      }
      const withoutSelf = previous.filter(item => item.id !== command.status.id)
      if (withoutSelf.length >= 200 || withoutSelf.filter(item => item.actorKey === command.status.actorKey).length >= 24) throw new CommandFailure('INVALID_COMMAND', '状态数量已达上限')
      const status = { ...command.status, createdAt: new Date().toISOString() }
      return { event: {type:'status.changed',requestId,seq,statuses:[...withoutSelf,status]}, write: () => this.db.saveStatus?.(status) }
    }
    if (command.type === 'status.remove') {
      const previous = this.db.statuses?.() ?? []
      const matches = (item: typeof previous[number]) => item.actorKey === command.actorKey && (command.id === undefined || item.id === command.id) && (command.statusId === undefined || item.statusId === command.statusId) && (command.clearPolarity === undefined || item.polarity === command.clearPolarity)
      if (!this.canEditStatus(actor, context, command.actorKey)) throw new CommandFailure('INVALID_COMMAND', '无权移除状态')
      if (actor !== gmId && previous.some(item => matches(item) && item.visibility === 'gm_only')) throw new CommandFailure('INVALID_COMMAND', '仅 GM 可移除隐藏状态')
      const next = removeStatusStacks(previous, command)
      return { event: {type:'status.changed',requestId,seq,statuses:next}, write: () => { for (const item of previous.filter(matches)) { const remaining = next.find(nextItem => nextItem.id === item.id); if (remaining) this.db.saveStatus?.(remaining); else this.db.deleteStatus?.(item.id) } } }
    }
    // Legacy clients still send this after rolling. Only the originating event advances counters.
    if (command.type === 'status.tickClear') return { event: null, write: () => undefined }
    if (command.type === 'statusDef.save') {
      if (this.options.betaFeaturesEnabled && !this.options.betaFeaturesEnabled()) throw new CommandFailure('FORBIDDEN', '当前房间未开启内测资格，无法使用状态编辑器')
      const previous = this.db.statusDefs?.() ?? []
      const exists = previous.some(item => item.id === command.def.id)
      if (!exists && previous.length >= MAX_ROOM_STATUS_DEFS) {
        throw new CommandFailure('INVALID_COMMAND', `状态库已达上限（最多 ${MAX_ROOM_STATUS_DEFS} 条）`)
      }
      const next = exists
        ? previous.map(item => item.id === command.def.id ? command.def : item)
        : [...previous, command.def]
      if (utf8Bytes(JSON.stringify(next)) > MAX_ROOM_STATUS_DEFS_BYTES) {
        throw new CommandFailure('INVALID_COMMAND', '状态库数据超过大小限制')
      }
      return { event: { type: 'statusDef.changed', requestId, seq, statusDefs: next }, write: () => this.db.saveStatusDef?.(command.def) }
    }
    if (command.type === 'statusDef.delete') {
      if (this.options.betaFeaturesEnabled && !this.options.betaFeaturesEnabled()) throw new CommandFailure('FORBIDDEN', '当前房间未开启内测资格，无法使用状态编辑器')
      const previous = this.db.statusDefs?.() ?? []
      if (!previous.some(item => item.id === command.id)) return { event: null, write: () => undefined }
      const next = previous.filter(item => item.id !== command.id)
      return { event: { type: 'statusDef.changed', requestId, seq, statusDefs: next }, write: () => this.db.deleteStatusDef?.(command.id) }
    }
    if (command.type === 'enemy.upsert') {
      if (actor !== gmId) throw new CommandFailure('FORBIDDEN', '仅 GM 可编辑房间敌人库')
      const existing = this.db.enemy?.(command.enemy.id)
      if (!existing && (this.db.enemies?.().length ?? 0) >= MAX_ROOM_ENEMIES) {
        throw new CommandFailure('INVALID_COMMAND', `房间敌人库已达上限（最多 ${MAX_ROOM_ENEMIES} 条）`)
      }
      return { event: { type: 'enemy.upserted', requestId, seq, enemy: command.enemy }, write: () => this.db.saveEnemy?.(command.enemy) }
    }
    if (command.type === 'enemy.delete') {
      if (actor !== gmId) throw new CommandFailure('FORBIDDEN', '仅 GM 可删除房间敌人')
      if (!this.db.enemy?.(command.id)) return { event: null, write: () => undefined }
      return { event: { type: 'enemy.deleted', requestId, seq, id: command.id }, write: () => this.db.deleteEnemy?.(command.id) }
    }
    if (command.type === 'room.setScene') {
      if (this.options.betaFeaturesEnabled && !this.options.betaFeaturesEnabled()) throw new CommandFailure('FORBIDDEN', '当前房间未开启内测资格，无法切换地图场景')
      if (actor !== gmId) throw new CommandFailure('INVALID_COMMAND', '仅 GM 可切换场景状态')
      const previousActive = Boolean(metaRow.scene_active)
      if (previousActive === command.active) return { event: null, write: () => undefined }
      const event: Extract<RoomEvent, { type: 'room.sceneChanged' }> = { type: 'room.sceneChanged', requestId, seq, sceneActive: command.active }
      return {
        event,
        write: () => {
          this.db.setSceneActive?.(command.active)
          metaRow.scene_active = command.active ? 1 : 0
          if (automation.statusAutomationEnabled) {
            const ticked = this.db.tickStatuses?.(command.active ? 'scene_start' : 'scene_end')
            if (ticked) event.statuses = ticked
          }
        },
      }
    }
    if (command.type === 'room.setRest') {
      if (actor !== gmId) throw new CommandFailure('FORBIDDEN', '仅 GM 可开启或结束休整')
      const currentRest: RoomRestMode | null = metaRow.active_rest === 'short' || metaRow.active_rest === 'long' ? metaRow.active_rest : null
      if (command.rest === currentRest) return { event: null, write: () => undefined }
      if (command.rest === 'short' && currentRest === 'long') throw new CommandFailure('INVALID_COMMAND', '请先结束当前长休')
      if (command.rest === 'long' && currentRest === 'short') throw new CommandFailure('INVALID_COMMAND', '请先结束当前短休')
      if (command.rest === null) {
        const action = currentRest === 'short' ? '结束短休' : '结束长休'
        const event: Extract<RoomEvent, { type: 'room.restChanged' }> = {
          type: 'room.restChanged',
          requestId,
          seq,
          activeRest: null,
          log: {
            id: crypto.randomUUID(),
            text: action,
            createdAt: new Date().toISOString(),
            actorId: actor,
            actorName: nickname,
            tag: '房间',
            notice: { kind: 'room.restChanged', actor: nickname, action, category: '房间' },
          },
        }
        return {
          event,
          write: () => {
            this.db.setActiveRest?.(null)
            metaRow.active_rest = null
          },
        }
      }
      const isLong = command.rest === 'long'
      const charCount = isLong ? Math.max(1, this.db.characterCount?.() ?? 1) : 0
      const rolled = rollDicePool({
        mode: 'standard',
        modifier_mode: 'normal',
        dice: [{ sides: 4, count: 1 }],
        modifier: charCount,
        repeat: 1,
        label: isLong ? '长休恐惧' : '短休恐惧',
      }, { nextInt: this.options.randomInt ?? randomInt })
      const roll: DiceRollRecord = {
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        actor_player_id: actor,
        actor_name: nickname,
        normalized_formula: rolled.normalizedFormula,
        request: rolled.request,
        mode: 'standard',
        modifier_mode: 'normal',
        results: rolled.results,
      }
      const dieValue = rolled.results[0]?.terms[0]?.rolls[0] ?? 1
      const rolledTotal = rolled.results[0]?.total ?? (dieValue + charCount)
      const beforeFear = metaRow.fear
      const afterFear = Math.min(12, beforeFear + rolledTotal)
      const fear = { value: afterFear, max: 12 }
      const action = isLong ? '开始长休' : '开始短休'
      const rollDetail = isLong ? `1d4[${dieValue}]+${charCount}=${rolledTotal}` : `1d4[${dieValue}]=${rolledTotal}`
      const resultText = `恐惧 +${rolledTotal} (${beforeFear}→${afterFear})`
      const event: Extract<RoomEvent, { type: 'room.restChanged' }> = {
        type: 'room.restChanged',
        requestId,
        seq,
        activeRest: command.rest,
        fear,
        roll,
        log: {
          id: crypto.randomUUID(),
          text: `${action}：${rollDetail}，恐惧 ${beforeFear}→${afterFear}`,
          createdAt: new Date().toISOString(),
          actorId: actor,
          actorName: nickname,
          tag: '房间',
          notice: {
            kind: 'room.restChanged',
            actor: nickname,
            action,
            result: resultText,
            category: '房间',
            steps: [{ label: '恐惧掷骰', value: rollDetail }],
          },
        },
      }
      return {
        event,
        write: () => {
          this.db.setActiveRest?.(command.rest)
          metaRow.active_rest = command.rest
          metaRow.fear = afterFear
          this.db.saveDice(seq, roll)
          if (automation.statusAutomationEnabled) {
            const ticked = this.db.tickStatuses?.(isLong ? ['long_rest', 'any_rest'] : ['short_rest', 'any_rest'])
            if (ticked) event.statuses = ticked
          }
        },
      }
    }
    if (command.type === 'character.restAction') {
      const currentRest: RoomRestMode | null = metaRow.active_rest === 'short' || metaRow.active_rest === 'long' ? metaRow.active_rest : null
      if (!currentRest) throw new CommandFailure('INVALID_COMMAND', '当前未处于休整阶段')
      const header = this.db.characterHeader(command.name)
      const previous = header ? this.db.resources(command.name) : null
      if (!header || header.generation !== command.generation || !previous) {
        throw new CommandFailure('CHARACTER_REPLACED', '角色已重新投递，旧修改未应用')
      }
      const owner = bindings[command.name]
      if (actor !== gmId && owner !== actor) throw new CommandFailure('FORBIDDEN', '仅角色操控者或 GM 可执行休整动作')
      const restLabel = currentRest === 'short' ? '短休' : '长休'
      const resources = { ...previous }
      let roll: DiceRollRecord | undefined
      let cleared: number | undefined
      let hopeDelta: number | undefined
      let actionLabel = ''
      let resultText = ''
      let logText = ''
      if (command.action === 'gain_hope_1' || command.action === 'gain_hope_2') {
        const delta = command.action === 'gain_hope_1' ? 1 : 2
        const cap = Math.min(6, previous.hopeMax)
        const nextHope = Math.max(previous.hope, Math.min(cap, previous.hope + delta))
        hopeDelta = nextHope - previous.hope
        resources.hope = nextHope
        actionLabel = `${restLabel}·+${delta} 希望`
        resultText = `希望 ${previous.hope}→${nextHope}`
        logText = `${command.name} ${actionLabel}：${resultText}`
      } else {
        const trackMeta = command.action === 'heal_hp'
          ? { key: 'hp' as const, shortName: '恢复生命', longName: '回满生命', unit: '生命' }
          : command.action === 'clear_stress'
            ? { key: 'stress' as const, shortName: '缓解压力', longName: '清零压力', unit: '压力' }
            : { key: 'armor' as const, shortName: '修理护甲', longName: '修满护甲', unit: '护甲' }
        const track = [...previous[trackMeta.key]]
        const clearSlots = (limit: number) => {
          let count = 0
          for (let index = track.length - 1; index >= 0 && count < limit; index--) {
            if (track[index]) {
              track[index] = false
              count++
            }
          }
          return count
        }
        if (currentRest === 'short') {
          const tier = characterTierFromLevel(this.db.characterLevel?.(command.name))
          actionLabel = `${restLabel}·${trackMeta.shortName}`
          const rolled = rollDicePool({
            mode: 'standard',
            modifier_mode: 'normal',
            dice: [{ sides: 4, count: 1 }],
            modifier: tier,
            repeat: 1,
            source_character_name: command.name,
            label: actionLabel,
          }, { nextInt: this.options.randomInt ?? randomInt })
          roll = {
            id: crypto.randomUUID(),
            created_at: new Date().toISOString(),
            actor_player_id: actor,
            actor_name: nickname,
            normalized_formula: rolled.normalizedFormula,
            request: rolled.request,
            mode: 'standard',
            modifier_mode: 'normal',
            results: rolled.results,
            source_character_name: command.name,
          }
          const dieValue = rolled.results[0]?.terms[0]?.rolls[0] ?? 1
          const total = rolled.results[0]?.total ?? (dieValue + tier)
          cleared = clearSlots(total)
          resources[trackMeta.key] = track
          resultText = `1d4[${dieValue}]+${tier}=${total}，清除 ${cleared} 格${trackMeta.unit}`
          logText = `${command.name} ${actionLabel}：${resultText}`
        } else {
          actionLabel = `${restLabel}·${trackMeta.longName}`
          cleared = clearSlots(track.length)
          resources[trackMeta.key] = track
          resultText = cleared > 0 ? `清除全部 ${cleared} 格${trackMeta.unit}` : `无已标记${trackMeta.unit}`
          logText = `${command.name} ${actionLabel}：${resultText}`
        }
      }
      const event: Extract<RoomEvent, { type: 'character.restActionResolved' }> = {
        type: 'character.restActionResolved',
        requestId,
        seq,
        name: command.name,
        generation: command.generation,
        rest: currentRest,
        action: command.action,
        resources,
        ...(roll ? { roll } : {}),
        ...(cleared !== undefined ? { cleared } : {}),
        ...(hopeDelta !== undefined ? { hopeDelta } : {}),
        log: {
          id: crypto.randomUUID(),
          text: logText,
          createdAt: new Date().toISOString(),
          actorId: actor,
          actorName: nickname,
          tag: '资源',
          notice: {
            kind: 'character.restAction',
            actor: command.name,
            action: actionLabel,
            result: resultText,
            category: '资源',
          },
        },
      }
      return {
        event,
        write: () => {
          this.db.saveResources(command.name, resources)
          if (roll) this.db.saveDice(seq, roll)
          if (automation.statusAutomationEnabled && command.action === 'heal_hp' && (cleared ?? 0) > 0) {
            event.statuses = this.db.expireStatuses?.(`pc:${command.name}`, 'on_hp_cleared')
          }
        },
      }
    }
    if (command.type === 'map.setSpotlight') {
      if (this.options.betaFeaturesEnabled && !this.options.betaFeaturesEnabled()) throw new CommandFailure('FORBIDDEN', '当前房间未开启内测资格，无法切换地图聚焦')
      const previousId = metaRow.spotlight_token_id ?? null
      if (previousId === command.tokenId) return { event: null, write: () => undefined }
      const nextToken = command.tokenId ? this.db.mapToken?.(command.tokenId) ?? null : null
      if (command.tokenId && !nextToken) throw new CommandFailure('INVALID_COMMAND', '聚焦目标 Token 不存在')
      const prevToken = previousId ? this.db.mapToken?.(previousId) ?? null : null
      const event: Extract<RoomEvent, { type: 'map.spotlightChanged' }> = { type: 'map.spotlightChanged', requestId, seq, spotlightTokenId: command.tokenId }
      return {
        event,
        write: () => {
          this.db.setSpotlightTokenId?.(command.tokenId)
          metaRow.spotlight_token_id = command.tokenId
          if (automation.statusAutomationEnabled) {
            let updated: ActorStatus[] | undefined
            if (prevToken) {
              const ended = this.db.tickStatuses?.('spotlight_end', tokenActorKey(prevToken))
              if (ended) updated = ended
            }
            if (nextToken) {
              const started = this.db.tickStatuses?.('spotlight_start', tokenActorKey(nextToken))
              if (started) updated = started
            }
            if (updated) event.statuses = updated
          }
        },
      }
    }
    if (command.type === 'map.create') {
      if (actor !== gmId) throw new CommandFailure('FORBIDDEN', '仅 GM 可新建地图')
      const existingMaps = this.db.maps?.() ?? []
      if (existingMaps.length >= MAX_ROOM_MAPS) throw new CommandFailure('INVALID_COMMAND', `房间地图已达上限（最多 ${MAX_ROOM_MAPS} 张）`)
      if (existingMaps.some(item => item.id === command.id)) throw new CommandFailure('INVALID_COMMAND', '地图 ID 已存在')
      const created = { id: command.id, name: command.name, tokens: [], strokes: [], groundVfx: [], spotlightTokenId: null }
      return {
        event: { type: 'map.created', requestId, seq, map: created },
        write: () => { this.db.createMap?.(command.id, command.name) },
      }
    }
    if (command.type === 'map.rename') {
      if (actor !== gmId) throw new CommandFailure('FORBIDDEN', '仅 GM 可重命名地图')
      const existingMaps = this.db.maps?.() ?? []
      const target = existingMaps.find(item => item.id === command.id)
      if (!target) throw new CommandFailure('INVALID_COMMAND', '地图不存在')
      if (target.name === command.name) return { event: null, write: () => undefined }
      return {
        event: { type: 'map.renamed', requestId, seq, id: command.id, name: command.name },
        write: () => { this.db.renameMap?.(command.id, command.name) },
      }
    }
    if (command.type === 'map.switch') {
      if (actor !== gmId) throw new CommandFailure('FORBIDDEN', '仅 GM 可切换地图')
      const existingMaps = this.db.maps?.() ?? []
      const target = existingMaps.find(item => item.id === command.id)
      if (!target) throw new CommandFailure('INVALID_COMMAND', '地图不存在')
      const currentActiveId = this.db.activeMapId?.()
      if (currentActiveId === command.id) return { event: null, write: () => undefined }
      const { id: _id, name: _name, spotlightTokenId, ...targetMap } = target
      const wasSceneActive = Boolean(metaRow.scene_active)
      const event: Extract<RoomEvent, { type: 'map.switched' }> = {
        type: 'map.switched',
        requestId,
        seq,
        activeMapId: command.id,
        map: targetMap,
        spotlightTokenId: spotlightTokenId ?? null,
        ...(wasSceneActive ? { sceneActive: false, sceneEnded: true } : {}),
      }
      return {
        event,
        write: () => {
          if (wasSceneActive) {
            this.db.setSceneActive?.(false)
            metaRow.scene_active = 0
            if (automation.statusAutomationEnabled) {
              const ticked = this.db.tickStatuses?.('scene_end')
              if (ticked) event.statuses = ticked
            }
          }
          this.db.switchMap?.(command.id)
          metaRow.active_map_id = command.id
          metaRow.spotlight_token_id = spotlightTokenId ?? null
        },
      }
    }
    if (command.type === 'map.delete') {
      if (actor !== gmId) throw new CommandFailure('FORBIDDEN', '仅 GM 可删除地图')
      const existingMaps = this.db.maps?.() ?? []
      if (!existingMaps.some(item => item.id === command.id)) return { event: null, write: () => undefined }
      if (existingMaps.length <= 1) throw new CommandFailure('INVALID_COMMAND', '至少需要保留 1 张地图')
      const currentActiveId = this.db.activeMapId?.()
      const deletingActive = currentActiveId === command.id
      const remaining = existingMaps.filter(item => item.id !== command.id)
      const nextActive = deletingActive ? remaining[0] : (remaining.find(item => item.id === currentActiveId) ?? remaining[0])
      const { id: nextActiveId, name: _nextName, spotlightTokenId, ...nextMap } = nextActive
      const wasSceneActive = deletingActive && Boolean(metaRow.scene_active)
      const event: Extract<RoomEvent, { type: 'map.deleted' }> = {
        type: 'map.deleted',
        requestId,
        seq,
        id: command.id,
        activeMapId: nextActiveId,
        map: nextMap,
        spotlightTokenId: spotlightTokenId ?? null,
        ...(wasSceneActive ? { sceneActive: false, sceneEnded: true } : {}),
      }
      return {
        event,
        write: () => {
          if (wasSceneActive) {
            this.db.setSceneActive?.(false)
            metaRow.scene_active = 0
            if (automation.statusAutomationEnabled) {
              const ticked = this.db.tickStatuses?.('scene_end')
              if (ticked) event.statuses = ticked
            }
          }
          this.db.deleteMap?.(command.id)
          metaRow.active_map_id = nextActiveId
          metaRow.spotlight_token_id = spotlightTokenId ?? null
        },
      }
    }
    if (command.type === 'map.tokenAsset.create') {
      if (command.asset.category !== 'player' && actor !== gmId) {
        throw new CommandFailure('FORBIDDEN', '仅 GM 可上传敌人或 NPC 素材')
      }
      const existing = this.db.tokenAssets?.() ?? []
      if (existing.some(item => item.id === command.asset.id)) {
        throw new CommandFailure('INVALID_COMMAND', '素材 ID 已存在')
      }
      if (existing.length >= MAX_ROOM_TOKEN_ASSETS) {
        throw new CommandFailure('INVALID_COMMAND', `Token 素材库已达上限（最多 ${MAX_ROOM_TOKEN_ASSETS} 张）`)
      }
      const asset: RoomTokenAsset = {
        ...command.asset,
        createdAt: Date.now(),
        createdBy: actor,
      }
      return {
        event: { type: 'map.tokenAsset.created', requestId, seq, asset },
        write: () => { this.db.saveTokenAsset?.(asset) },
      }
    }
    if (command.type === 'map.tokenAsset.delete') {
      const existing = this.db.tokenAsset?.(command.id)
      if (!existing) return { event: null, write: () => undefined }
      if (existing.category !== 'player' && actor !== gmId) {
        throw new CommandFailure('FORBIDDEN', '仅 GM 可删除敌人或 NPC 素材')
      }
      const event: Extract<RoomEvent, { type: 'map.tokenAsset.deleted' }> = {
        type: 'map.tokenAsset.deleted',
        requestId,
        seq,
        id: command.id,
        category: existing.category,
      }
      return {
        event,
        write: () => {
          const removed = this.db.deleteTokenAsset?.(command.id)
          if (removed?.backfilledTokens.length) {
            event.backfilledTokens = removed.backfilledTokens
          }
        },
      }
    }
    if (command.type === 'action.sendInteraction') {
      if (this.db.actionInteraction?.(command.interaction.id)) throw new CommandFailure('INVALID_COMMAND','交互已存在')
      if (!automation.enabled || !automation.actionEditor || (actor !== gmId && !Object.values(bindings).includes(actor)) || !this.db.characterHeader(command.interaction.targetCharacterName) || bindings[command.interaction.targetCharacterName] !== command.interaction.targetPlayerId || (this.db.pendingActionInteractions?.(command.interaction.targetPlayerId) ?? 0) >= 8) throw new CommandFailure('INVALID_COMMAND', '无权发送交互或待处理交互已满')
      const interaction = {...command.interaction,createdAt:new Date().toISOString()}
      return {event:{type:'action.interactionPrompted',requestId,seq,interaction},write:()=>this.db.saveActionInteraction?.(interaction)}
    }
    if (command.type === 'action.resolveInteraction') {
      const stored = this.db.actionInteraction?.(command.interactionId)
      const isInitiatorIgnore = command.outcome === 'ignore' && Boolean(stored && bindings[stored.interaction.attackerName] === actor)
      if (!stored || stored.resolved || (stored.interaction.targetPlayerId !== actor && actor !== gmId && !isInitiatorIgnore) || Date.now() - Date.parse(stored.interaction.createdAt) > 5 * 60 * 1000 || !Number.isFinite(Date.parse(stored.interaction.createdAt))) throw new CommandFailure('INVALID_COMMAND','交互已失效')
      return {event:{type:'action.interactionResolved',requestId,seq,interactionId:command.interactionId,outcome:command.outcome,...(command.rollTotal === undefined ? {} : {rollTotal:command.rollTotal})},write:()=>this.db.resolveActionInteraction?.(command.interactionId)}
    }
    if (isMapCommand(command)) {
      if (command.type === 'map.vfx.create' || command.type === 'map.vfx.delete') {
        if (this.options.betaFeaturesEnabled && !this.options.betaFeaturesEnabled()) throw new CommandFailure('FORBIDDEN', '当前房间未开启内测资格，无法操作地图特效')
        if (!automation.mapVfxEnabled) throw new CommandFailure('INVALID_COMMAND', '地图特效未开启')
      }
      return this.applyMap(command, seq, actor, context)
    }
    if (command.type === 'character.adjustHope' || command.type === 'character.setMark' || command.type === 'character.addIndicator' || command.type === 'character.adjustIndicator' || command.type === 'character.delete') {
      const row = this.db.characterHeader(command.name)
      if (!row || row.generation !== command.generation) throw new CommandFailure('CHARACTER_REPLACED', '角色已重新投递，旧修改未应用')
      if (command.type === 'character.delete') return { event: { type: 'character.deleted', requestId, seq, name: command.name, generation: command.generation }, write: () => {
        this.db.deleteCharacter(command.name)
        if (command.name in bindings) {
          const next = { ...bindings }
          delete next[command.name]
          this.db.saveCharacterBindings?.(next)
          context.bindings = next
        }
      } }
      const previous = this.db.resources(command.name)!
      const resources = { ...previous }
      if (command.type === 'character.adjustHope') {
        resources.hope = Math.max(0, Math.min(previous.hopeMax, previous.hope + command.delta))
        if (resources.hope === previous.hope) return { event: null, write: () => undefined }
      } else if (command.type === 'character.addIndicator') {
        const indicators = previous.indicators ?? []
        if (indicators.length >= 6) throw new CommandFailure('INVALID_COMMAND', '每名角色最多六个指示物')
        if (indicators.some(item => item.id === command.id)) throw new CommandFailure('INVALID_COMMAND', '指示物 ID 已存在')
        resources.indicators = [...indicators, { id: command.id, name: command.indicatorName, value: command.value }]
      } else if (command.type === 'character.adjustIndicator') {
        const indicators = previous.indicators ?? []
        const indicator = indicators.find(item => item.id === command.id)
        if (!indicator) throw new CommandFailure('INVALID_COMMAND', '指示物已不存在')
        resources.indicators = indicators.flatMap(item => item.id !== command.id ? [item] : item.value === 1 && command.delta === -1 ? [] : [{ ...item, value: Math.min(999, item.value + command.delta) }])
        if (indicator.value === 999 && command.delta === 1) return { event: null, write: () => undefined }
      } else {
        const track = command.resource === 'gold' ? previous.gold ?? Array(21).fill(false) as boolean[] : previous[command.resource]
        if (command.index >= track.length) throw new CommandFailure('INVALID_COMMAND', '资源格索引无效')
        if (track[command.index] === command.marked) return { event: null, write: () => undefined }
        if (automation.statusAutomationEnabled && command.resource === 'armor' && command.marked) {
          const mods = resolveActorStatusModifiers(`pc:${command.name}`, this.db.statuses?.() ?? [], true, this.db.statusDefs?.() ?? [])
          if (mods.flags.preventArmorMark) throw new CommandFailure('INVALID_COMMAND', '当前状态禁止标记护甲槽')
        }
        resources[command.resource] = track.map((mark, index) => index === command.index ? command.marked : mark)
      }
      const event: Extract<RoomEvent,{type:'character.resourcesChanged'}> = { type: 'character.resourcesChanged', requestId, seq, name: command.name, generation: command.generation, resources }
      return { event, write: () => { this.db.saveResources(command.name, resources); if (automation.statusAutomationEnabled && command.type === 'character.setMark' && command.resource === 'hp' && !command.marked) event.statuses = this.db.expireStatuses?.(`pc:${command.name}`,'on_hp_cleared') } }
    }
    if (command.type === 'room.evictSeat') throw new CommandFailure('FORBIDDEN', '席位命令必须通过当前在线连接执行')
    if (command.type === 'room.setGm') {
      const online = this.options.onlineMembers?.()
      if (online && !online.has(command.targetPlayerId)) throw new CommandFailure('INVALID_COMMAND', '目标成员当前不在线')
      const isCurrentGm = Boolean(gmId && actor === gmId)
      const gmOnline = Boolean(gmId && (online ? online.has(gmId) : true))
      if (!isCurrentGm && (gmOnline || command.targetPlayerId !== actor)) throw new CommandFailure('INVALID_COMMAND', '仅当前 GM 可转交权限')
      if (command.targetPlayerId === gmId) return { event: null, write: () => undefined }
      if (!this.db.updateMeta) throw new CommandFailure('PERSISTENCE_FAILED', 'GM 设置无法保存')
      const nextMeta = { ...roomMeta, gmId: command.targetPlayerId, gmNickname: online?.get(command.targetPlayerId) ?? (command.targetPlayerId === actor ? nickname : roomMeta.gmNickname) }
      return { event: { type: 'room.gmChanged', requestId, seq, gmId: command.targetPlayerId, statuses: this.db.statuses?.() ?? [], enemies: this.db.enemies?.() ?? [], tokenLibrary: this.db.tokenAssets?.() ?? [] }, write: () => {
        this.db.updateMeta!(nextMeta)
        context.roomMeta = nextMeta
        context.gmId = command.targetPlayerId
      } }
    }
    if (command.type === 'character.bindOwner') {
      const header = this.db.characterHeader(command.name)
      if (!header || header.generation !== command.generation) throw new CommandFailure('CHARACTER_REPLACED', '角色已重新投递，旧修改未应用')
      const currentOwner = bindings[header.name]
      if (command.playerId !== null) {
        if (command.playerId !== actor || currentOwner && currentOwner !== actor || Object.entries(bindings).some(([name, playerId]) => name !== header.name && playerId === actor)) throw new CommandFailure('INVALID_COMMAND', '角色已被绑定或账号已有角色')
        if (currentOwner === actor) return { event: null, write: () => undefined }
      } else {
        if (!currentOwner) return { event: null, write: () => undefined }
        if (currentOwner !== actor && actor !== gmId) throw new CommandFailure('INVALID_COMMAND', '无权解绑该角色')
      }
      const next = { ...bindings }
      if (command.playerId === null) delete next[header.name]
      else next[header.name] = actor
      return { event: { type: 'character.ownerChanged', requestId, seq, name: header.name, playerId: command.playerId, bindings: next }, write: () => {
        this.db.saveCharacterBindings?.(next)
        context.bindings = next
      } }
    }
    if (command.type === 'combat.sendDamagePrompt') {
      const header = this.db.characterHeader(command.prompt.targetCharacterName)
      if (actor !== gmId || !automation.enabled || !automation.mapEnabled || !automation.enemyEnabled || !automation.damagePromptOnHit || !header || header.generation !== command.prompt.targetCharacterGeneration || bindings[header.name] !== command.prompt.targetPlayerId || this.db.damagePrompt?.(command.prompt.id)) throw new CommandFailure('INVALID_COMMAND', '伤害提醒不可发送')
      const prompt = { ...command.prompt, createdAt: new Date().toISOString() }
      return { event: { type: 'combat.damagePrompted', requestId, seq, prompt }, write: () => this.db.saveDamagePrompt?.(prompt) }
    }
    if (command.type === 'combat.resolveDamagePrompt') {
      const stored = this.db.damagePrompt?.(command.promptId)
      if (!stored || stored.resolved || stored.prompt.targetPlayerId !== actor || stored.prompt.targetCharacterName !== command.characterName || stored.prompt.targetCharacterGeneration !== command.generation) throw new CommandFailure('INVALID_COMMAND', '伤害提醒已失效')
      if (command.action === 'ignore') {
        return { event: { type: 'combat.damageResolved', requestId, seq, promptId: command.promptId, characterName: command.characterName, generation: command.generation, action: command.action, hpMarked: 0, armorMarked: 0 }, write: () => this.db.resolveDamagePrompt?.(command.promptId) }
      }
      const header = this.db.characterHeader(command.characterName)
      const previous = this.db.resources(command.characterName)
      if (!header || header.generation !== command.generation || !previous) throw new CommandFailure('CHARACTER_REPLACED', '角色已重新投递，伤害未应用')
      if (stored.prompt.bypassArmor && (command.action === 'armor_and_hp' || command.armorMarks > 0)) throw new CommandFailure('INVALID_COMMAND', '直接伤害无视护甲')
      if (automation.statusAutomationEnabled && (command.action === 'armor_and_hp' || command.armorMarks > 0)) {
        const mods = resolveActorStatusModifiers(`pc:${header.name}`, this.db.statuses?.() ?? [], true, this.db.statusDefs?.() ?? [])
        if (mods.flags.preventArmorMark) throw new CommandFailure('INVALID_COMMAND', '当前状态禁止标记护甲槽')
      }
      if (command.action === 'mark_hp' && command.armorMarks !== 0 || command.action === 'armor_and_hp' && command.armorMarks !== 1) throw new CommandFailure('INVALID_COMMAND', '伤害标记无效')
      const mark = (track: boolean[], count: number) => {
        const next = [...track]
        let marked = 0
        for (let index = 0; index < next.length && marked < count; index++) if (!next[index]) { next[index] = true; marked++ }
        return { next, marked }
      }
      const armor = mark(previous.armor, command.armorMarks)
      if (armor.marked !== command.armorMarks) throw new CommandFailure('INVALID_COMMAND', '护甲已空')
      const hp = mark(previous.hp, command.hpMarks)
      const resources = { ...previous, hp: hp.next, armor: armor.next }
      return { event: { type: 'combat.damageResolved', requestId, seq, promptId: command.promptId, characterName: header.name, generation: header.generation, action: command.action, hpMarked: hp.marked, armorMarked: armor.marked, resources }, write: () => { this.db.saveResources(header.name, resources); this.db.resolveDamagePrompt?.(command.promptId) } }
    }
    if (command.type === 'room.updateAutomation') {
      if (actor !== gmId) throw new CommandFailure('INVALID_COMMAND', '仅 GM 可修改自动化设置')
      if ((command.patch.statusAutomationEnabled === true || command.patch.mapVfxEnabled === true) && this.options.betaFeaturesEnabled && !this.options.betaFeaturesEnabled()) {
        throw new CommandFailure('FORBIDDEN', '当前房间未开启内测资格，无法开启内测自动化选项')
      }
      const next = mergeRoomAutomation(automation, command.patch)
      if (JSON.stringify(automation) === JSON.stringify(next)) return { event: null, write: () => undefined }
      return { event: { type: 'room.automationChanged', requestId, seq, automation: next }, write: () => { context.automation = next } }
    }
    if (command.type === 'room.updatePermissions') {
      if (actor !== gmId) throw new CommandFailure('INVALID_COMMAND', '仅 GM 可修改权限设置')
      const next = mergeRoomPermissions(context.permissions, command.patch)
      if (JSON.stringify(context.permissions) === JSON.stringify(next)) return { event: null, write: () => undefined }
      return { event: { type: 'room.permissionsChanged', requestId, seq, permissions: next }, write: () => { context.permissions = next } }
    }
    if (command.type === 'clock.create') {
      if (this.db.clock(command.id)) throw new CommandFailure('INVALID_COMMAND', '倒计时 ID 已存在')
      if (this.db.clocks().length >= 20) throw new CommandFailure('INVALID_COMMAND', '房间最多 20 个倒计时')
      const clock = { id: command.id, name: command.name, value: command.value ?? 0, max: command.max }
      return { event: { type: 'clock.changed', requestId, seq, clock }, write: () => this.db.saveClock(clock) }
    }
    if (command.type === 'clock.adjust' || command.type === 'clock.reset' || command.type === 'clock.delete') {
      const previous = this.db.clock(command.id)
      if (!previous) throw new CommandFailure('INVALID_COMMAND', '倒计时已不存在')
      if (command.type === 'clock.delete') return { event: { type: 'clock.deleted', requestId, seq, id: command.id }, write: () => this.db.deleteClock(command.id) }
      const value = command.type === 'clock.reset' ? 0 : Math.max(0, Math.min(previous.max, previous.value + command.delta))
      if (value === previous.value) return { event: null, write: () => undefined }
      const clock = { ...previous, value }
      return { event: { type: 'clock.changed', requestId, seq, clock }, write: () => this.db.saveClock(clock) }
    }
    if (command.type === 'room.adjustFear') {
      const value = Math.max(0, Math.min(12, metaRow.fear + command.delta))
      return value === metaRow.fear ? { event: null, write: () => undefined } : { event: { type: 'room.fearChanged', requestId, seq, fear: { value, max: 12 } }, write: () => { metaRow.fear = value } }
    }
    if (command.type === 'xcard.set') {
      const previous = context.xCardActive ?? (metaRow.xcard_json ? (JSON.parse(metaRow.xcard_json) as { active: boolean }).active : false)
      if (previous === command.active) return { event: null, write: () => undefined }
      return { event: { type: 'xcard.changed', requestId, seq, xCard: { active: command.active, updatedAt: new Date().toISOString() } }, write: () => { context.xCardActive = command.active } }
    }
    if (command.type === 'dice.clearHistory') {
      return { event: { type: 'dice.historyCleared', requestId, seq }, write: () => this.db.clearDice() }
    }
    if (command.type === 'room.pollStart' || command.type === 'room.pollVote' || command.type === 'room.pollClose') throw new CommandFailure('INVALID_COMMAND', '投票命令由房间连接处理')
    const rolled = rollDicePool(command.payload, { nextInt: this.options.randomInt ?? randomInt })
    const roll: DiceRollRecord = {
      id: crypto.randomUUID(), created_at: new Date().toISOString(), actor_player_id: actor, actor_name: nickname,
      normalized_formula: rolled.normalizedFormula, request: rolled.request, mode: rolled.request.mode,
      modifier_mode: rolled.request.modifier_mode, results: rolled.results,
      ...(rolled.request.reaction ? { reaction: true } : {}),
      ...(rolled.request.source_character_name ? { source_character_name: rolled.request.source_character_name } : {}),
    }
    const event: Extract<RoomEvent, { type: 'dice.rolled' }> = { type: 'dice.rolled', requestId, seq, roll }
    let saveHope: (() => void) | undefined
    if (automation.enabled && roll.mode === 'dual' && !roll.reaction) {
      const outcome = roll.results[0]?.outcome
      const effects: DiceAutomationEffect[] = []
      if (automation.autoFearOnFearRoll && outcome === 'fear' && metaRow.fear < 12) {
        const value = Math.min(12, metaRow.fear + 1)
        event.fear = { value, max: 12 }
        effects.push({ type: 'fear', delta: 1, value })
      }
      if (automation.autoHopeOnHopeRoll && (outcome === 'hope' || outcome === 'critical') && roll.source_character_name) {
        let key: string | null = null
        try { key = characterNameKey(roll.source_character_name) } catch { /* stale source name */ }
        const header = key ? this.db.characterHeader(key) : null
        const resources = header ? this.db.resources(header.name) : null
        if (header && resources && resources.hope < resources.hopeMax) {
          const value = Math.min(resources.hopeMax, resources.hope + 1)
          const nextResources = { ...resources, hope: value }
          event.characterResources = { name: header.name, generation: header.generation, resources: nextResources }
          effects.push({ type: 'hope', characterName: header.name, delta: 1, value })
          saveHope = () => this.db.saveResources(header.name, nextResources)
        }
      }
      if (effects.length) roll.automation_effects = effects
    }
    const roller = roll.mode === 'dual' && !roll.reaction && roll.source_character_name
      ? `pc:${roll.source_character_name}` as const
      : roll.mode === 'standard' && command.enemyId && actor === gmId ? `enemy:${command.enemyId}` as const : null
    return { event, write: () => {
      this.db.saveDice(seq, roll)
      saveHope?.()
      if (automation.statusAutomationEnabled && roller && this.canEditStatus(actor, context, roller)) {
        event.statusActor = roller
        event.statuses = this.db.tickStatuses?.('on_roll', roller)
      }
    } }
  }
}
