import { fitMapToken, characterNameKey, mergeRoomAutomation, normalizeRoomAutomation, resourcesFromSheet, rollDicePool, summaryFromSheet, isActionEditorBetaRoom, type CharacterSheetJson, type DiceAutomationEffect, type DiceRollRecord, type MutationAck, type MutationCommand, type MutationError, type RoomEvent } from '@dhgc/shared/desktop'
import { effectiveGmId, type StoredMeta, RoomV2Storage } from './room-v2-storage'
import { summarizeRollServerMetrics, type RollCommandMetric } from './room-v2-metrics'
import { roomActionText } from './room-v2-log'
import type { MapChange, MapOperation, MutationEnvelope } from '@dhgc/shared/desktop'

export type { RollCommandMetric } from './room-v2-metrics'

export class CommandFailure extends Error {
  constructor(readonly code: MutationError['code'], message: string) { super(message) }
}

export interface CommitResult { ack: MutationAck; event: RoomEvent | null; duplicate: boolean; action?: 'created' | 'updated' }
export type CommandStorage = Pick<RoomV2Storage, 'receipt' | 'metaRow' | 'characterHeader' | 'resources' | 'nextPosition' | 'transaction' | 'advance' | 'saveReceipt' | 'saveResources' | 'saveCharacter' | 'deleteCharacter' | 'saveDice' | 'clearDice' | 'clocks' | 'clock' | 'saveClock' | 'deleteClock' | 'saveRoomLog' | 'clearRoomLog'> & Partial<Pick<RoomV2Storage, 'characterBindings' | 'saveCharacterBindings' | 'damagePrompt' | 'saveDamagePrompt' | 'resolveDamagePrompt' | 'updateMeta' | 'statuses' | 'saveStatus' | 'deleteStatus' | 'expireStatuses' | 'characterActions' | 'saveCharacterActions' | 'actionInteraction' | 'pendingActionInteractions' | 'saveActionInteraction' | 'resolveActionInteraction'>>
type MapStorage = Pick<RoomV2Storage, 'mapToken' | 'mapHasStroke' | 'saveMapItem' | 'deleteMapItem' | 'setMapOverlay'>
type MapCommand = MutationEnvelope & MapOperation
function isMapCommand(command: MutationCommand): command is MapCommand { return command.type.startsWith('map.') }

export interface RoomV2CommandOptions {
  onlineMembers?: () => Map<string, string>
  now?: () => number
  randomInt?: (max: number) => number
  hash?: (value: unknown) => Promise<string>
  onRollMetric?: (metric: RollCommandMetric) => void
  onMapMetric?: (metric: RollCommandMetric & { operation: MapOperation['type']; requestBytes: number }) => void
}
export interface CommandTimingContext {
  receivedAtMs: number
  requestBytes?: number
  onMetric?: (metric: RollCommandMetric) => void
}
interface CommitTimingHooks { transactionStarted(): void; transactionCommitted(): void; broadcastCompleted(): void }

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
  constructor(private readonly db: CommandStorage & Partial<MapStorage>, private readonly publish: (event: RoomEvent) => void, private readonly options: RoomV2CommandOptions = {}) {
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
      const result = this.commit(actor, command.requestId, hash, seq => {
        const change = this.applyCommand(actor, nickname, command)(seq)
        if (change.event && command.type !== 'room.batch') {
          const text = roomActionText(command, change.event, command.type === 'clock.delete' ? this.db.clock(command.id)?.name : undefined)
          if (text) change.event.log = { id: crypto.randomUUID(), text, createdAt: new Date().toISOString(), actorId: actor, actorName: nickname }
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
        timing?.onMetric?.(metric)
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
          log: { id: crypto.randomUUID(), text: `${previous ? '更新' : '投递'}角色【${name}】`, createdAt: new Date().toISOString(), actorId: actor, actorName: name } }
        return { event, write: () => this.db.saveCharacter(name, seq, position, sheet, summary, resources), action: previous ? 'updated' as const : 'created' as const }
      })
    })
  }

  private commit(actor: string, requestId: string, hash: string, build: (seq: number) => { event: RoomEvent | null; write: () => void; action?: 'created' | 'updated' }, timing?: CommitTimingHooks): CommitResult {
    const prior = this.db.receipt(actor, requestId)
    if (prior) {
      if (prior.payload_hash !== hash) throw new CommandFailure('REQUEST_ID_REUSED', '请求 ID 已用于另一操作')
      const result = JSON.parse(prior.result_json) as CommitResult
      return { ...result, duplicate: true, event: null }
    }
    const meta = this.db.metaRow()
    if (!meta) throw new CommandFailure('ROOM_EXPIRED', '房间不存在')
    const seq = meta.seq + 1
    const change = build(seq)
    const ack: MutationAck = { type: 'operation.ack', requestId, seq: change.event ? seq : meta.seq }
    const result: CommitResult = { ack, event: change.event, duplicate: false, action: change.action }
    try {
      timing?.transactionStarted()
      this.db.transaction(() => {
        change.write()
        if (change.event?.log) this.db.saveRoomLog(seq, change.event.log)
        if (change.event) this.db.advance(seq,
          change.event.type === 'room.fearChanged' || change.event.type === 'dice.rolled' ? change.event.fear?.value : undefined,
          change.event.type === 'xcard.changed' ? change.event.xCard : undefined,
          change.event.type === 'room.automationChanged' ? change.event.automation : undefined)
        const receipt = change.event?.type.startsWith('map.') ? { ...result, event: null } : result
        this.db.saveReceipt(actor, requestId, hash, ack.seq, receipt)
      })
      timing?.transactionCommitted()
    } catch (error) {
      if (error instanceof CommandFailure) throw error
      throw new CommandFailure('PERSISTENCE_FAILED', '保存失败，请重试')
    }
    if (change.event) this.publish(change.event)
    timing?.broadcastCompleted()
    return result
  }

  private applyMap(command: MapCommand, seq: number): { event: RoomEvent | null; write: () => void } {
    const db = this.db
    if (!db.mapToken || !db.mapHasStroke || !db.saveMapItem || !db.deleteMapItem) throw new Error('地图存储不可用')
    const map = db as CommandStorage & MapStorage
    const change = (event: MapChange, write: () => void) => ({ event: { ...event, seq, requestId: command.requestId }, write })
    const unchanged = { event: null, write: () => undefined }
    const save = (kind: 'token' | 'stroke', item: Parameters<MapStorage['saveMapItem']>[1]) => {
      if (!map.saveMapItem(kind, item)) throw new CommandFailure('INVALID_COMMAND', '地图已达容量上限，请先擦除笔迹或删除 Token')
    }
    switch (command.type) {
      case 'map.overlay.set':
        return change({ type: 'map.overlay.changed', image: command.image }, () => map.setMapOverlay(command.image))
      case 'map.token.create':
        if (map.mapToken(command.token.id)) throw new CommandFailure('INVALID_COMMAND', 'Token ID 已存在')
        return change({ type: 'map.token.changed', token: command.token }, () => save('token', command.token))
      case 'map.token.update': {
        const existing = map.mapToken(command.id)
        if (!existing) return unchanged
        const token = fitMapToken({ ...existing, ...command.patch })
        return change({ type: 'map.token.changed', token }, () => save('token', token))
      }
      case 'map.token.delete':
        return map.mapToken(command.id) ? change({ type: 'map.token.deleted', id: command.id }, () => map.deleteMapItem('token', command.id)) : unchanged
      case 'map.stroke.add':
        if (map.mapHasStroke(command.stroke.id)) throw new CommandFailure('INVALID_COMMAND', '笔迹 ID 已存在')
        return change({ type: 'map.stroke.added', stroke: command.stroke }, () => save('stroke', command.stroke))
      case 'map.stroke.delete':
        return map.mapHasStroke(command.id) ? change({ type: 'map.stroke.deleted', id: command.id }, () => map.deleteMapItem('stroke', command.id)) : unchanged
    }
  }

  private applyCommand(actor: string, nickname: string, command: MutationCommand): (seq: number) => { event: RoomEvent | null; write: () => void } {
    return seq => {
      const requestId = command.requestId
      const metaForGate = this.db.metaRow()
      const roomMetaForGate = metaForGate ? JSON.parse(metaForGate.room_json) as StoredMeta : null
      const beta = isActionEditorBetaRoom(roomMetaForGate?.inviteCode)
      if (!beta && ['character.saveActions', 'status.apply', 'status.remove', 'action.sendInteraction', 'action.resolveInteraction'].includes(command.type)) throw new CommandFailure('INVALID_COMMAND', '行动编辑器仅在灰度房间开放')
      if (command.type === 'room.appendLog') {
        const entry = { id: crypto.randomUUID(), text: command.text, createdAt: new Date().toISOString(), actorId: actor, actorName: nickname, ...(command.tag ? { tag: command.tag } : {}) }
        return { event: { type: 'room.logAppended', requestId, seq, entry }, write: () => this.db.saveRoomLog(seq, entry) }
      }
      if (command.type === 'room.clearLog') return { event: { type: 'room.logCleared', requestId, seq }, write: () => this.db.clearRoomLog() }
      if (command.type === 'room.batch') {
        const event: Extract<RoomEvent, {type:'room.batched'}> = { type:'room.batched', requestId, seq, events: [] }
        return { event, write: () => {
          const logTexts: string[] = []
          for (const [index, inner] of command.commands.entries()) {
            const subcommand = { ...inner, requestId: `${requestId}-${index}`, protocolVersion: 2 } as MutationCommand
            const change = this.applyCommand(actor, nickname, subcommand)(seq)
            const deletedClockName = subcommand.type === 'clock.delete' ? this.db.clock(subcommand.id)?.name : undefined
            if (change.event) {
              const text = roomActionText(subcommand, change.event, deletedClockName)
              if (text && change.event.type !== 'room.logAppended') logTexts.push(text)
            }
            if (change.event?.type === 'room.logAppended') logTexts.push(change.event.entry.text)
            else change.write()
            if (change.event) {
              event.events.push(change.event)
              if (change.event.type === 'room.fearChanged') this.db.advance(seq, change.event.fear.value)
              else if (change.event.type === 'room.automationChanged') this.db.advance(seq, undefined, undefined, change.event.automation)
              else if (change.event.type === 'xcard.changed') this.db.advance(seq, undefined, change.event.xCard)
            }
          }
          event.log = { id: crypto.randomUUID(), text: logTexts.length ? logTexts.join('；').slice(0,1000) : `执行 ${event.events.length} 项动作效果`, createdAt: new Date().toISOString(), actorId: actor, actorName: nickname }
        } }
      }
      if (command.type === 'character.saveActions') {
        const header = this.db.characterHeader(command.name)
        if (!header || header.generation !== command.generation) throw new CommandFailure('CHARACTER_REPLACED', '角色已重新投递')
        const meta = this.db.metaRow()!
        const gmId = effectiveGmId(JSON.parse(meta.room_json) as StoredMeta)
        const owner = this.db.characterBindings?.()[command.name]
        if (owner !== actor && gmId !== actor) throw new CommandFailure('INVALID_COMMAND', '无权保存角色动作')
        return { event: {type:'character.actionsChanged',requestId,seq,name:command.name,generation:command.generation,actions:command.actions}, write: () => this.db.saveCharacterActions?.(command.name,command.actions) }
      }
      if (command.type === 'status.apply') {
        const previous = this.db.statuses?.() ?? []
        const existing = previous.find(item => item.id === command.status.id)
        const bindings = this.db.characterBindings?.() ?? {}
        const gmId = effectiveGmId(roomMetaForGate!)
        const automation = normalizeRoomAutomation(metaForGate?.automation_json ? JSON.parse(metaForGate.automation_json) : null)
        const canEdit = (actorKey: string, visibility: string) => {
          if (actor === gmId) return true
          if (visibility === 'gm_only') return false
          if (actorKey.startsWith('pc:')) return bindings[actorKey.slice(3)] === actor && Boolean(this.db.characterHeader(actorKey.slice(3)))
          return actorKey.startsWith('enemy:') && automation.enabled && automation.actionEditor && Object.values(bindings).includes(actor)
        }
        if (!canEdit(command.status.actorKey, command.status.visibility) || existing && !canEdit(existing.actorKey, existing.visibility)) throw new CommandFailure('INVALID_COMMAND', '无权修改状态')
        if (!existing && (previous.length >= 200 || previous.filter(item => item.actorKey === command.status.actorKey).length >= 24)) throw new CommandFailure('INVALID_COMMAND', '状态数量已达上限')
        const status = { ...command.status, createdAt: new Date().toISOString() }
        return { event: {type:'status.changed',requestId,seq,statuses:[...previous.filter(item => item.id !== status.id),status]}, write: () => this.db.saveStatus?.(status) }
      }
      if (command.type === 'status.remove') {
        const previous = this.db.statuses?.() ?? []
        const matches = (item: typeof previous[number]) => item.actorKey === command.actorKey && (command.id === undefined || item.id === command.id) && (command.statusId === undefined || item.statusId === command.statusId) && (command.clearPolarity === undefined || item.polarity === command.clearPolarity)
        const bindings = this.db.characterBindings?.() ?? {}
        const gmId = effectiveGmId(roomMetaForGate!)
        const automation = normalizeRoomAutomation(metaForGate?.automation_json ? JSON.parse(metaForGate.automation_json) : null)
        if (actor !== gmId && (command.actorKey.startsWith('pc:') ? bindings[command.actorKey.slice(3)] !== actor || !this.db.characterHeader(command.actorKey.slice(3)) : !command.actorKey.startsWith('enemy:') || !automation.enabled || !automation.actionEditor || !Object.values(bindings).includes(actor))) throw new CommandFailure('INVALID_COMMAND', '无权移除状态')
        if (actor !== gmId && previous.some(item => matches(item) && item.visibility === 'gm_only')) throw new CommandFailure('INVALID_COMMAND', '仅 GM 可移除隐藏状态')
        const next = previous.flatMap(item => !matches(item) ? [item] : command.stacks && item.stacks > command.stacks ? [{...item,stacks:item.stacks-command.stacks}] : [])
        return { event: {type:'status.changed',requestId,seq,statuses:next}, write: () => { for (const item of previous.filter(matches)) { const remaining = next.find(nextItem => nextItem.id === item.id); if (remaining) this.db.saveStatus?.(remaining); else this.db.deleteStatus?.(item.id) } } }
      }
      if (command.type === 'action.sendInteraction') {
        if (this.db.actionInteraction?.(command.interaction.id)) throw new CommandFailure('INVALID_COMMAND','交互已存在')
        const automation = normalizeRoomAutomation(metaForGate?.automation_json ? JSON.parse(metaForGate.automation_json) : null)
        const bindings = this.db.characterBindings?.() ?? {}
        if (!automation.enabled || !automation.actionEditor || (actor !== effectiveGmId(roomMetaForGate!) && !Object.values(bindings).includes(actor)) || !this.db.characterHeader(command.interaction.targetCharacterName) || bindings[command.interaction.targetCharacterName] !== command.interaction.targetPlayerId || (this.db.pendingActionInteractions?.(command.interaction.targetPlayerId) ?? 0) >= 8) throw new CommandFailure('INVALID_COMMAND', '无权发送交互或待处理交互已满')
        const interaction = {...command.interaction,createdAt:new Date().toISOString()}
        return {event:{type:'action.interactionPrompted',requestId,seq,interaction},write:()=>this.db.saveActionInteraction?.(interaction)}
      }
      if (command.type === 'action.resolveInteraction') {
        const stored = this.db.actionInteraction?.(command.interactionId)
        const gmId = effectiveGmId(roomMetaForGate!)
        if (!stored || stored.resolved || (stored.interaction.targetPlayerId !== actor && actor !== gmId) || Date.now() - Date.parse(stored.interaction.createdAt) > 5 * 60 * 1000 || !Number.isFinite(Date.parse(stored.interaction.createdAt))) throw new CommandFailure('INVALID_COMMAND','交互已失效')
        return {event:{type:'action.interactionResolved',requestId,seq,interactionId:command.interactionId,outcome:command.outcome,...(command.rollTotal === undefined ? {} : {rollTotal:command.rollTotal})},write:()=>this.db.resolveActionInteraction?.(command.interactionId)}
      }
      if (isMapCommand(command)) return this.applyMap(command, seq)
      if (command.type === 'character.adjustHope' || command.type === 'character.setMark' || command.type === 'character.addIndicator' || command.type === 'character.adjustIndicator' || command.type === 'character.delete') {
        const row = this.db.characterHeader(command.name)
        if (!row || row.generation !== command.generation) throw new CommandFailure('CHARACTER_REPLACED', '角色已重新投递，旧修改未应用')
        if (command.type === 'character.delete') return { event: { type: 'character.deleted', requestId, seq, name: command.name, generation: command.generation }, write: () => this.db.deleteCharacter(command.name) }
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
          resources[command.resource] = track.map((mark, index) => index === command.index ? command.marked : mark)
        }
        const event: Extract<RoomEvent,{type:'character.resourcesChanged'}> = { type: 'character.resourcesChanged', requestId, seq, name: command.name, generation: command.generation, resources }
        return { event, write: () => { this.db.saveResources(command.name, resources); if (command.type === 'character.setMark' && command.resource === 'hp' && !command.marked) event.statuses = this.db.expireStatuses?.(`pc:${command.name}`,'on_hp_cleared') } }
      }
      const meta = this.db.metaRow()!
      const currentGmId = () => effectiveGmId(JSON.parse(meta.room_json) as StoredMeta)
      if (command.type === 'room.setGm') {
        const roomMeta = JSON.parse(meta.room_json) as StoredMeta
        const gmId = effectiveGmId(roomMeta)
        const online = this.options.onlineMembers?.()
        if (online && !online.has(command.targetPlayerId)) throw new CommandFailure('INVALID_COMMAND', '目标成员当前不在线')
        const isCurrentGm = Boolean(gmId && actor === gmId)
        const gmOnline = Boolean(gmId && (online ? online.has(gmId) : true))
        if (!isCurrentGm && (gmOnline || command.targetPlayerId !== actor)) throw new CommandFailure('INVALID_COMMAND', '仅当前 GM 可转交权限')
        if (command.targetPlayerId === gmId) return { event: null, write: () => undefined }
        if (!this.db.updateMeta) throw new CommandFailure('PERSISTENCE_FAILED', 'GM 设置无法保存')
        const nextMeta = { ...roomMeta, gmId: command.targetPlayerId, gmNickname: online?.get(command.targetPlayerId) ?? (command.targetPlayerId === actor ? nickname : roomMeta.gmNickname) }
        return { event: { type: 'room.gmChanged', requestId, seq, gmId: command.targetPlayerId }, write: () => this.db.updateMeta!(nextMeta) }
      }
      if (command.type === 'character.bindOwner') {
        const header = this.db.characterHeader(command.name)
        if (!header || header.generation !== command.generation) throw new CommandFailure('CHARACTER_REPLACED', '角色已重新投递，旧修改未应用')
        const bindings = this.db.characterBindings?.() ?? (meta.character_bindings_json ? JSON.parse(meta.character_bindings_json) as Record<string, string> : {})
        const currentOwner = bindings[header.name]
        if (command.playerId !== null) {
          if (command.playerId !== actor || currentOwner && currentOwner !== actor || Object.entries(bindings).some(([name, playerId]) => name !== header.name && playerId === actor)) throw new CommandFailure('INVALID_COMMAND', '角色已被绑定或账号已有角色')
          if (currentOwner === actor) return { event: null, write: () => undefined }
        } else {
          if (!currentOwner) return { event: null, write: () => undefined }
          if (currentOwner !== actor && actor !== currentGmId()) throw new CommandFailure('INVALID_COMMAND', '无权解绑该角色')
        }
        const next = { ...bindings }
        if (command.playerId === null) delete next[header.name]
        else next[header.name] = actor
        return { event: { type: 'character.ownerChanged', requestId, seq, name: header.name, playerId: command.playerId, bindings: next }, write: () => this.db.saveCharacterBindings?.(next) }
      }
      if (command.type === 'combat.sendDamagePrompt') {
        const automation = normalizeRoomAutomation(meta.automation_json ? JSON.parse(meta.automation_json) : null)
        const header = this.db.characterHeader(command.prompt.targetCharacterName)
        const bindings = this.db.characterBindings?.() ?? (meta.character_bindings_json ? JSON.parse(meta.character_bindings_json) as Record<string, string> : {})
        if (!currentGmId() || actor !== currentGmId() || !automation.enabled || !automation.mapEnabled || !automation.enemyEnabled || !automation.damagePromptOnHit || !header || header.generation !== command.prompt.targetCharacterGeneration || bindings[header.name] !== command.prompt.targetPlayerId || this.db.damagePrompt?.(command.prompt.id)) throw new CommandFailure('INVALID_COMMAND', '伤害提醒不可发送')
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
        if (!currentGmId() || actor !== currentGmId()) throw new CommandFailure('INVALID_COMMAND', '仅 GM 可修改自动化设置')
        const previous = normalizeRoomAutomation(meta.automation_json ? JSON.parse(meta.automation_json) : null)
        const automation = mergeRoomAutomation(previous, beta ? command.patch : { ...command.patch, actionEditor: false, autoEnemyDamage: false, mapEnabled: true, enemyEnabled: true })
        if (JSON.stringify(previous) === JSON.stringify(automation)) return { event: null, write: () => undefined }
        return { event: { type: 'room.automationChanged', requestId, seq, automation }, write: () => undefined }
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
        const value = Math.max(0, Math.min(12, meta.fear + command.delta))
        return value === meta.fear ? { event: null, write: () => undefined } : { event: { type: 'room.fearChanged', requestId, seq, fear: { value, max: 12 } }, write: () => undefined }
      }
      if (command.type === 'xcard.set') {
        const previous = meta.xcard_json ? JSON.parse(meta.xcard_json) as { active: boolean } : { active: false }
        if (previous.active === command.active) return { event: null, write: () => undefined }
        return { event: { type: 'xcard.changed', requestId, seq, xCard: { active: command.active, updatedAt: new Date().toISOString() } }, write: () => undefined }
      }
      if (command.type === 'dice.clearHistory') {
        return { event: { type: 'dice.historyCleared', requestId, seq }, write: () => this.db.clearDice() }
      }
      const rolled = rollDicePool(command.payload, { nextInt: this.options.randomInt ?? randomInt })
      const roll: DiceRollRecord = {
        id: crypto.randomUUID(), created_at: new Date().toISOString(), actor_player_id: actor, actor_name: nickname,
        normalized_formula: rolled.normalizedFormula, request: rolled.request, mode: rolled.request.mode,
        modifier_mode: rolled.request.modifier_mode, results: rolled.results,
        ...(rolled.request.reaction ? { reaction: true } : {}),
        ...(rolled.request.source_character_name ? { source_character_name: rolled.request.source_character_name } : {}),
      }
      const event: Extract<RoomEvent, { type: 'dice.rolled' }> = { type: 'dice.rolled', requestId, seq, roll }
      const automation = normalizeRoomAutomation(meta.automation_json ? JSON.parse(meta.automation_json) : null)
      let saveHope: (() => void) | undefined
      if (automation.enabled && roll.mode === 'dual' && !roll.reaction) {
        const outcome = roll.results[0]?.outcome
        const effects: DiceAutomationEffect[] = []
        if (automation.autoFearOnFearRoll && outcome === 'fear' && meta.fear < 12) {
          const value = Math.min(12, meta.fear + 1)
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
      return { event, write: () => { this.db.saveDice(seq, roll); saveHope?.(); if (roll.source_character_name) event.statuses = this.db.expireStatuses?.(`pc:${roll.source_character_name}`,'on_next_roll') } }
    }
  }
}
