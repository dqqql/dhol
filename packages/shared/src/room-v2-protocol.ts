import type { DiceRollRecord, DiceRollRequest } from './dice-types'
import { parseRoomSeatId, type RoomSeatId } from './room-seats'
import { normalizeDiceRollRequest } from './dice'
import { characterNameKey } from './character-panel'
import { parseMapName, parseMapOperation, parseTokenAssetDraft, type MapChange, type MapOperation, type MapToken, type RoomMap, type RoomMapEntry, type RoomTokenAsset, type TokenAssetCategory } from './room-map'
import { MAP_SIZE, type MapPoint } from './room-map'
import { VFX_BY_ID, isOneShotVfxId, isValidHexColor, type VfxId } from './vfx-catalog'
import { CHARACTER_REST_ACTIONS, DEFAULT_ROOM_AUTOMATION, DEFAULT_ROOM_PERMISSIONS, TOKEN_STATUS_SIDES, type CharacterResources, type CharacterRestAction, type CharacterSummary, type CountdownClock, type RoomPoll, type RoomAutomationPatch, type RoomAutomationSettings, type RoomLogEntry, type RoomMember, type RoomPermissions, type RoomPermissionsPatch, type RoomRestMode, type RoomV2Model, type TrackResource } from './room-v2-model'
import { validateActionPackJson, validateActorStatus, type ActionScript, type ActorKey, type ActorStatus, type StatusClearOn, type StatusPolarity } from './action-dsl'
import { BUILTIN_STATUS_ID_SET, STATUS_CLEAR_ON_VALUES, validateRoomStatusDef, type RoomStatusDef } from './status-dsl'
import { formatNoticeFallbackText, validateRoomNoticePayload, type RoomNoticePayload } from './room-notice-registry'
import { validateRoomEnemyTemplate, type RoomEnemyTemplate } from './enemy'

export const ROOM_V2_PROTOCOL_VERSION = 2 as const
export const ROOM_V2_SESSION_AUDIENCE = 'dhol-room-v2' as const
export interface MutationEnvelope { requestId: string; protocolVersion: 2 }
export interface CharacterIdentity { name: string; generation: number }
export interface CombatDamagePrompt {
  id: string
  targetCharacterName: string
  targetCharacterGeneration: number
  targetPlayerId: string
  attackerName: string
  hitTotal: number
  evasion: number | null
  critical: boolean
  damageTotal: number
  damageDetail: string
  severity: 'minor' | 'major' | 'severe'
  suggestedHp: 1 | 2 | 3
  bypassArmor?: boolean
  createdAt: string
}
export type DamagePromptAction = 'mark_hp' | 'armor_and_hp' | 'ignore'
export interface ActionInteractionPrompt { id: string; kind: 'reaction_roll'; targetPlayerId: string; targetCharacterName: string; trait: import('./character-panel').CharacterAttribute; difficulty: number; actionName: string; attackerName: string; runId: string; createdAt: string }
export type ResourceCommand = MutationEnvelope & CharacterIdentity & (
  | { type: 'character.adjustHope'; delta: 1 | -1 }
  | { type: 'character.setMark'; resource: TrackResource; index: number; marked: boolean }
  | { type: 'character.addIndicator'; id: string; indicatorName: string; value: number }
  | { type: 'character.adjustIndicator'; id: string; delta: 1 | -1 }
)
export type RoomCommand = MutationEnvelope & (
  | { type: 'room.pollStart'; title: string; options: string[]; anonymous: boolean; durationSeconds: number }
  | { type: 'room.pollVote'; pollId: string; optionId: string }
  | { type: 'room.pollClose'; pollId: string }
  | { type: 'room.evictSeat'; seat: RoomSeatId }
  | { type: 'room.adjustFear'; delta: 1 | -1 }
  | { type: 'room.updateAutomation'; patch: RoomAutomationPatch }
  | { type: 'room.updatePermissions'; patch: RoomPermissionsPatch }
  | { type: 'room.setGm'; targetPlayerId: string }
  | { type: 'character.bindOwner'; name: string; generation: number; playerId: string | null }
  | { type: 'combat.sendDamagePrompt'; prompt: Omit<CombatDamagePrompt, 'createdAt'> }
  | { type: 'combat.resolveDamagePrompt'; promptId: string; characterName: string; generation: number; action: DamagePromptAction; hpMarks: number; armorMarks: number }
  | { type: 'dice.roll'; payload: DiceRollRequest; enemyId?: string; silentLog?: boolean }
  | { type: 'dice.clearHistory' }
  | { type: 'room.appendLog'; text: string; tag?: string; notice?: RoomNoticePayload }
  | { type: 'room.clearLog' }
  | { type: 'xcard.set'; active: boolean }
  | { type: 'character.delete'; name: string; generation: number }
  | { type: 'clock.create'; id: string; name: string; max: number; value?: number }
  | { type: 'clock.adjust'; id: string; delta: 1 | -1 }
  | { type: 'clock.reset'; id: string }
  | { type: 'clock.delete'; id: string }
  | { type: 'character.saveActions'; name: string; generation: number; actions: ActionScript[] }
  | { type: 'status.apply'; status: Omit<ActorStatus, 'createdAt'> }
  | { type: 'status.remove'; actorKey: ActorKey; statusId?: string; id?: string; clearPolarity?: StatusPolarity; stacks?: number }
  | { type: 'status.tickClear'; actorKey: ActorKey; clearOn: Exclude<StatusClearOn, 'manual'> }
  | { type: 'statusDef.save'; def: RoomStatusDef }
  | { type: 'statusDef.delete'; id: string }
  | { type: 'room.setScene'; active: boolean }
  | { type: 'room.setRest'; rest: RoomRestMode | null }
  | { type: 'character.restAction'; name: string; generation: number; action: CharacterRestAction }
  | { type: 'map.setSpotlight'; tokenId: string | null }
  | { type: 'map.create'; id: string; name: string }
  | { type: 'map.rename'; id: string; name: string }
  | { type: 'map.switch'; id: string }
  | { type: 'map.delete'; id: string }
  | { type: 'map.tokenAsset.create'; asset: Omit<RoomTokenAsset, 'createdAt' | 'createdBy'> }
  | { type: 'map.tokenAsset.delete'; id: string }
  | { type: 'action.sendInteraction'; interaction: Omit<ActionInteractionPrompt, 'createdAt'> }
  | { type: 'action.resolveInteraction'; interactionId: string; outcome: 'success' | 'fail' | 'ignore'; rollTotal?: number }
  | { type: 'enemy.upsert'; enemy: RoomEnemyTemplate }
  | { type: 'enemy.delete'; id: string }
)
type StripEnvelope<T> = T extends MutationEnvelope ? Omit<T, 'requestId' | 'protocolVersion'> : never
export type BatchSubCommand = StripEnvelope<Exclude<ResourceCommand | RoomCommand | (MutationEnvelope & MapOperation), { type: 'dice.roll' }>>
export type MutationCommand = ResourceCommand | RoomCommand | (MutationEnvelope & MapOperation) | (MutationEnvelope & { type: 'room.batch'; commands: BatchSubCommand[] })
export interface SyncRequest { type: 'room.sync'; protocolVersion: 2; afterSeq: number; pendingRequestIds: string[]; mapEvents?: true }
export interface MutationAck { type: 'operation.ack'; requestId: string; seq: number }
export interface MutationError {
  type: 'operation.error'; requestId: string
  code: 'INVALID_COMMAND' | 'FORBIDDEN' | 'CHARACTER_REPLACED' | 'REQUEST_ID_REUSED' | 'PERSISTENCE_FAILED' | 'ROOM_EXPIRED'
  message: string
}
// Set on one live socket only. Never part of a receipt or snapshot.
type EventBase = { statusExecutor?: 'all' | 'hidden'; seq: number; requestId: string; log?: RoomLogEntry }
export type RoomEvent = EventBase & (
  | { type: 'room.pollStarted'; poll: RoomPoll }
  | { type: 'room.pollUpdated'; poll: RoomPoll }
  | { type: 'room.pollResolved'; pollId: string }
  | { type: 'character.replaced'; name: string; generation: number; summary: CharacterSummary }
  | { type: 'character.resourcesChanged'; name: string; generation: number; resources: CharacterResources; statuses?: ActorStatus[] }
  | { type: 'character.deleted'; name: string; generation: number }
  | { type: 'character.ownerChanged'; name: string; playerId: string | null; bindings: Record<string, string> }
  | { type: 'combat.damagePrompted'; prompt: CombatDamagePrompt }
  | { type: 'combat.damageResolved'; promptId: string; characterName: string; generation: number; action: DamagePromptAction; hpMarked: number; armorMarked: number; resources?: CharacterResources }
  | { type: 'room.fearChanged'; fear: { value: number; max: number } }
  | { type: 'room.automationChanged'; automation: RoomAutomationSettings }
  | { type: 'room.permissionsChanged'; permissions: RoomPermissions }
  | { type: 'room.gmChanged'; gmId: string; statuses?: ActorStatus[]; enemies?: RoomEnemyTemplate[]; tokenLibrary?: RoomTokenAsset[] }
  | { type: 'dice.rolled'; statusActor?: ActorKey; roll: DiceRollRecord; fear?: { value: number; max: number }; characterResources?: { name: string; generation: number; resources: CharacterResources }; statuses?: ActorStatus[] }
  | { type: 'dice.historyCleared' }
  | { type: 'room.logAppended'; entry: RoomLogEntry }
  | { type: 'room.logCleared' }
  | { type: 'xcard.changed'; xCard: { active: boolean; updatedAt: string | null } }
  | { type: 'clock.changed'; clock: CountdownClock }
  | { type: 'clock.deleted'; id: string }
  | { type: 'character.actionsChanged'; name: string; generation: number; actions: ActionScript[] }
  | { type: 'status.changed'; statuses: ActorStatus[] }
  | { type: 'statusDef.changed'; statusDefs: RoomStatusDef[] }
  | { type: 'room.sceneChanged'; sceneActive: boolean; statuses?: ActorStatus[] }
  | { type: 'room.restChanged'; activeRest: RoomRestMode | null; fear?: { value: number; max: number }; roll?: DiceRollRecord; statuses?: ActorStatus[] }
  | { type: 'character.restActionResolved'; name: string; generation: number; rest: RoomRestMode; action: CharacterRestAction; resources: CharacterResources; roll?: DiceRollRecord; cleared?: number; hopeDelta?: number; statuses?: ActorStatus[] }
  | { type: 'map.spotlightChanged'; spotlightTokenId: string | null; statuses?: ActorStatus[] }
  | { type: 'map.created'; map: RoomMapEntry }
  | { type: 'map.renamed'; id: string; name: string }
  | { type: 'map.switched'; activeMapId: string; map: RoomMap; spotlightTokenId: string | null; sceneActive?: boolean; sceneEnded?: boolean; statuses?: ActorStatus[] }
  | { type: 'map.deleted'; id: string; activeMapId: string; map: RoomMap; spotlightTokenId: string | null; sceneActive?: boolean; sceneEnded?: boolean; statuses?: ActorStatus[] }
  | { type: 'map.tokenAsset.created'; asset: RoomTokenAsset }
  | { type: 'map.tokenAsset.deleted'; id: string; category: TokenAssetCategory; backfilledTokens?: Array<{ mapId: string; token: MapToken }> }
  | { type: 'room.batched'; events: RoomEvent[] }
  | { type: 'action.interactionPrompted'; interaction: ActionInteractionPrompt }
  | { type: 'action.interactionResolved'; interactionId: string; outcome: 'success' | 'fail' | 'ignore'; rollTotal?: number }
  | { type: 'enemy.upserted'; enemy: RoomEnemyTemplate }
  | { type: 'enemy.deleted'; id: string }
  | (MapChange & { statuses?: ActorStatus[] })
)
export interface RoomSnapshot { type: 'room.snapshot'; protocolVersion: 2; room: RoomV2Model; receipts: MutationAck[] }
export interface RoomSynced { type: 'room.synced'; protocolVersion: 2; seq: number; ackedRequestIds: string[] }
export interface RoomPresence { type: 'room.presence'; protocolVersion: 2; members: RoomMember[] }
export type VfxAnchor = { kind: 'point'; point: MapPoint } | { kind: 'token'; tokenId: string }
export interface VfxPlayRequest { type: 'vfx.play'; protocolVersion: 2; playId: string; fxId: VfxId; anchors: { self?: VfxAnchor; start?: VfxAnchor; end?: VfxAnchor }; color?: string; scale?: number; speed?: number }
export interface VfxPlayMessage extends VfxPlayRequest { createdBy: string }
export interface VfxErrorMessage { type: 'vfx.error'; playId: string; message: string }
export type RoomServerMessage = RoomSnapshot | RoomSynced | RoomPresence | RoomEvent | MutationAck | MutationError | VfxPlayMessage | VfxErrorMessage

export function parseVfxPlayRequest(value: unknown): VfxPlayRequest {
  const invalid = (): never => { throw new Error('INVALID_VFX') }
  const record = (item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item)
  const id = (item: unknown): item is string => typeof item === 'string' && /^[\w-]{1,128}$/.test(item)
  const anchor = (item: unknown): VfxAnchor => {
    if (!record(item)) return invalid()
    if (item.kind === 'token' && id(item.tokenId)) return { kind: 'token', tokenId: item.tokenId }
    if (item.kind === 'point' && Array.isArray(item.point) && item.point.length === 2 && item.point.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= MAP_SIZE)) return { kind: 'point', point: [item.point[0], item.point[1]] }
    return invalid()
  }
  if (!record(value) || value.type !== 'vfx.play' || value.protocolVersion !== 2 || !id(value.playId) || !isOneShotVfxId(value.fxId) || !record(value.anchors)) return invalid()
  if (value.color !== undefined && !isValidHexColor(value.color)
    || value.scale !== undefined && (typeof value.scale !== 'number' || !Number.isFinite(value.scale) || value.scale < 0.25 || value.scale > 3)
    || value.speed !== undefined && (typeof value.speed !== 'number' || !Number.isFinite(value.speed) || value.speed < 0.25 || value.speed > 3)) return invalid()
  const shape = VFX_BY_ID[value.fxId].spatial
  const anchors = Object.fromEntries(Object.entries(value.anchors).map(([key, item]) => [key, anchor(item)])) as VfxPlayRequest['anchors']
  if (Object.keys(anchors).some(key => key !== 'self' && key !== 'start' && key !== 'end') || shape === 'self' && !anchors.self || shape === 'point' && !anchors.end || (shape === 'line' || shape === 'cone') && (!anchors.start || !anchors.end)) return invalid()
  return { type: 'vfx.play', protocolVersion: 2, playId: value.playId, fxId: value.fxId, anchors, ...(value.color === undefined ? {} : { color: value.color }), ...(value.scale === undefined ? {} : { scale: value.scale }), ...(value.speed === undefined ? {} : { speed: value.speed }) }
}

export function parseSyncRequest(value: unknown): SyncRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_COMMAND')
  const request = value as Record<string, unknown>
  if (request.type !== 'room.sync' || request.protocolVersion !== 2 || !Number.isSafeInteger(request.afterSeq) || (request.afterSeq as number) < 0 ||
    (request.mapEvents !== undefined && request.mapEvents !== true) || !Array.isArray(request.pendingRequestIds) || request.pendingRequestIds.length > 256 ||
    request.pendingRequestIds.some(id => typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id))) throw new Error('INVALID_COMMAND')
  return request as unknown as SyncRequest
}

const ROOM_MAP_META_COMMANDS = new Set([
  'map.setSpotlight',
  'map.create',
  'map.rename',
  'map.switch',
  'map.delete',
  'map.tokenAsset.create',
  'map.tokenAsset.delete',
])

export function parseMutationCommand(value: unknown): MutationCommand {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_COMMAND')
  const command = { ...value as Record<string, unknown> }
  if (command.protocolVersion !== 2 || typeof command.requestId !== 'string' || !/^[\w-]{1,128}$/.test(command.requestId)) throw new Error('INVALID_COMMAND')
  if (typeof command.type === 'string' && command.type.startsWith('map.') && !ROOM_MAP_META_COMMANDS.has(command.type)) {
    return { ...parseMapOperation(command), protocolVersion: 2, requestId: command.requestId }
  }
  if (command.type === 'character.adjustHope' || command.type === 'character.setMark' || command.type === 'character.addIndicator' || command.type === 'character.adjustIndicator' || command.type === 'character.delete') {
    if (typeof command.name !== 'string' || !Number.isSafeInteger(command.generation) || (command.generation as number) < 1) throw new Error('INVALID_COMMAND')
    try { command.name = characterNameKey(command.name) } catch { throw new Error('INVALID_COMMAND') }
  }
  switch (command.type) {
    case 'room.pollStart': {
      const title = typeof command.title === 'string' ? command.title.trim() : ''
      const options = Array.isArray(command.options) ? command.options.map(item => typeof item === 'string' ? item.trim() : '') : []
      if (title.length > 0 && title.length <= 120 && options.length >= 2 && options.length <= 6 && options.every(item => item.length > 0 && item.length <= 80) && typeof command.anonymous === 'boolean' && Number.isSafeInteger(command.durationSeconds) && (command.durationSeconds as number) >= 10 && (command.durationSeconds as number) <= 300 && (command.durationSeconds as number) % 10 === 0) return { type: command.type, protocolVersion: 2, requestId: command.requestId, title, options, anonymous: command.anonymous, durationSeconds: command.durationSeconds as number }
      break
    }
    case 'room.pollVote':
      if (typeof command.pollId === 'string' && /^[\w-]{1,128}$/.test(command.pollId) && typeof command.optionId === 'string' && /^[\w-]{1,128}$/.test(command.optionId)) return { type: command.type, protocolVersion: 2, requestId: command.requestId, pollId: command.pollId, optionId: command.optionId }
      break
    case 'room.pollClose':
      if (typeof command.pollId === 'string' && /^[\w-]{1,128}$/.test(command.pollId)) return { type: command.type, protocolVersion: 2, requestId: command.requestId, pollId: command.pollId }
      break
    case 'room.evictSeat':
      return { type: command.type, protocolVersion: 2, requestId: command.requestId, seat: parseRoomSeatId(command.seat) }
    case 'character.saveActions':
      if (typeof command.name === 'string' && Number.isSafeInteger(command.generation) && (command.generation as number) > 0) {
        try {
          const actions = validateActionPackJson(command.actions)
          if (actions.filter(action => action.equipped).length > 6) break
          return { ...command, name: characterNameKey(command.name), actions } as unknown as MutationCommand
        } catch { break }
      }
      break
    case 'status.apply':
      try { return { ...command, status: validateActorStatus(command.status) } as unknown as MutationCommand } catch { break }
    case 'status.remove':
      if (typeof command.actorKey === 'string' && /^(pc|enemy):[^:]{1,120}$/.test(command.actorKey) &&
        (command.statusId !== undefined || command.id !== undefined || command.clearPolarity !== undefined) &&
        (command.statusId === undefined || (typeof command.statusId === 'string' && command.statusId.trim().length > 0 && command.statusId.length <= 64)) &&
        (command.id === undefined || (typeof command.id === 'string' && /^[\w-]{1,128}$/.test(command.id))) &&
        (command.clearPolarity === undefined || ['buff','debuff','neutral'].includes(String(command.clearPolarity))) &&
        (command.stacks === undefined || Number.isSafeInteger(command.stacks) && (command.stacks as number) >= 1 && (command.stacks as number) <= 99)) return command as unknown as MutationCommand
      break
    case 'status.tickClear':
      if (typeof command.actorKey === 'string' && /^(pc|enemy):[^:]{1,120}$/.test(command.actorKey) &&
        typeof command.clearOn === 'string' && command.clearOn !== 'manual' && STATUS_CLEAR_ON_VALUES.includes(command.clearOn as StatusClearOn)) {
        return { type: command.type, protocolVersion: 2, requestId: command.requestId, actorKey: command.actorKey as ActorKey, clearOn: command.clearOn as Exclude<StatusClearOn, 'manual'> }
      }
      break
    case 'statusDef.save':
      try {
        return { type: command.type, protocolVersion: 2, requestId: command.requestId, def: validateRoomStatusDef(command.def) }
      } catch { break }
    case 'statusDef.delete':
      if (typeof command.id === 'string' && /^[\w-]{1,64}$/.test(command.id) && !BUILTIN_STATUS_ID_SET.has(command.id)) {
        return { type: command.type, protocolVersion: 2, requestId: command.requestId, id: command.id }
      }
      break
    case 'room.setScene':
      if (typeof command.active === 'boolean') {
        return { type: command.type, protocolVersion: 2, requestId: command.requestId, active: command.active }
      }
      break
    case 'room.setRest':
      if (command.rest === null || command.rest === 'short' || command.rest === 'long') {
        return { type: command.type, protocolVersion: 2, requestId: command.requestId, rest: command.rest }
      }
      break
    case 'character.restAction':
      if (typeof command.name === 'string' && Number.isSafeInteger(command.generation) && (command.generation as number) > 0 && CHARACTER_REST_ACTIONS.includes(command.action as CharacterRestAction)) {
        try {
          return {
            type: command.type,
            protocolVersion: 2,
            requestId: command.requestId,
            name: characterNameKey(command.name),
            generation: command.generation as number,
            action: command.action as CharacterRestAction,
          }
        } catch { break }
      }
      break
    case 'map.setSpotlight':
      if (command.tokenId === null || (typeof command.tokenId === 'string' && /^[\w-]{1,128}$/.test(command.tokenId))) {
        return { type: command.type, protocolVersion: 2, requestId: command.requestId, tokenId: command.tokenId }
      }
      break
    case 'map.create':
      if (typeof command.id === 'string' && /^[\w-]{1,128}$/.test(command.id)) {
        try {
          return { type: command.type, protocolVersion: 2, requestId: command.requestId, id: command.id, name: parseMapName(command.name) }
        } catch { break }
      }
      break
    case 'map.rename':
      if (typeof command.id === 'string' && /^[\w-]{1,128}$/.test(command.id)) {
        try {
          return { type: command.type, protocolVersion: 2, requestId: command.requestId, id: command.id, name: parseMapName(command.name) }
        } catch { break }
      }
      break
    case 'map.switch':
    case 'map.delete':
      if (typeof command.id === 'string' && /^[\w-]{1,128}$/.test(command.id)) {
        return { type: command.type, protocolVersion: 2, requestId: command.requestId, id: command.id }
      }
      break
    case 'map.tokenAsset.create':
      try {
        return { type: command.type, protocolVersion: 2, requestId: command.requestId, asset: parseTokenAssetDraft(command.asset) }
      } catch { break }
    case 'map.tokenAsset.delete':
      if (typeof command.id === 'string' && /^[\w-]{1,128}$/.test(command.id)) {
        return { type: command.type, protocolVersion: 2, requestId: command.requestId, id: command.id }
      }
      break
    case 'room.batch':
      if (Array.isArray(command.commands) && command.commands.length >= 1 && command.commands.length <= 8) {
        try {
          const commands = command.commands.map((item, index) => {
            if (!item || typeof item !== 'object' || Array.isArray(item) || 'requestId' in item || 'protocolVersion' in item || (item as Record<string,unknown>).type === 'room.batch' || (item as Record<string,unknown>).type === 'dice.roll') throw new Error('INVALID_COMMAND')
            const { requestId: _requestId, protocolVersion: _protocolVersion, ...subcommand } = parseMutationCommand({ ...item, requestId: `${command.requestId}-${index}`, protocolVersion: 2 })
            return subcommand as BatchSubCommand
          })
          return { ...command, commands } as unknown as MutationCommand
        } catch { break }
      }
      break
    case 'action.sendInteraction': {
      const p = command.interaction
      if (p && typeof p === 'object' && !Array.isArray(p)) {
        const v = p as Record<string, unknown>
        if (v.kind === 'reaction_roll' && typeof v.id === 'string' && /^[\w-]{1,128}$/.test(v.id) && typeof v.targetPlayerId === 'string' && /^[\w-]{1,128}$/.test(v.targetPlayerId) && typeof v.targetCharacterName === 'string' && v.targetCharacterName.length <= 80 && ['agility','strength','finesse','instinct','presence','knowledge'].includes(String(v.trait)) && Number.isSafeInteger(v.difficulty) && (v.difficulty as number) >= 0 && (v.difficulty as number) <= 99 && typeof v.actionName === 'string' && v.actionName.length <= 48 && typeof v.attackerName === 'string' && v.attackerName.length <= 80 && typeof v.runId === 'string' && /^[\w-]{1,128}$/.test(v.runId)) return command as unknown as MutationCommand
      }
      break
    }
    case 'action.resolveInteraction':
      if (typeof command.interactionId === 'string' && /^[\w-]{1,128}$/.test(command.interactionId) && ['success','fail','ignore'].includes(String(command.outcome)) && (command.rollTotal === undefined || Number.isSafeInteger(command.rollTotal) && (command.rollTotal as number) >= 0 && (command.rollTotal as number) <= 999)) return command as unknown as MutationCommand
      break
    case 'enemy.upsert':
      try {
        return { type: command.type, protocolVersion: 2, requestId: command.requestId, enemy: validateRoomEnemyTemplate(command.enemy) }
      } catch { break }
    case 'enemy.delete':
      if (typeof command.id === 'string' && /^[\w-]{1,128}$/.test(command.id)) {
        return { type: command.type, protocolVersion: 2, requestId: command.requestId, id: command.id }
      }
      break
    case 'room.appendLog': {
      let notice: RoomNoticePayload | undefined
      if (command.notice !== undefined) {
        try { notice = validateRoomNoticePayload(command.notice) } catch { break }
      }
      const rawText = typeof command.text === 'string' ? command.text.trim() : ''
      const text = rawText || (notice ? formatNoticeFallbackText(notice).slice(0, 1000) : '')
      if (text.length > 0 && text.length <= 1000 && (command.tag === undefined || (typeof command.tag === 'string' && command.tag.length <= 32))) {
        return {
          type: command.type,
          protocolVersion: 2,
          requestId: command.requestId,
          text,
          ...(command.tag === undefined ? {} : { tag: command.tag }),
          ...(notice ? { notice } : {}),
        }
      }
      break
    }
    case 'room.clearLog':
      return { type: command.type, protocolVersion: 2, requestId: command.requestId }
    case 'room.setGm':
      if (typeof command.targetPlayerId === 'string' && /^[\w-]{1,128}$/.test(command.targetPlayerId)) return { type: command.type, protocolVersion: 2, requestId: command.requestId, targetPlayerId: command.targetPlayerId }
      break
    case 'room.updateAutomation': {
      const patch = command.patch
      const booleanKeys = Object.keys(DEFAULT_ROOM_AUTOMATION).filter(key => typeof DEFAULT_ROOM_AUTOMATION[key as keyof RoomAutomationSettings] === 'boolean')
      const playerSlotKeys = Object.keys(DEFAULT_ROOM_AUTOMATION.playerTokenStatus).filter(key => key !== 'enabled')
      const enemySlotKeys = Object.keys(DEFAULT_ROOM_AUTOMATION.enemyTokenStatus).filter(key => key !== 'enabled' && key !== 'visibleToPlayers')
      const plain = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
      const slot = (value: unknown): boolean => plain(value) && Object.entries(value).every(([key, item]) => key === 'enabled' ? typeof item === 'boolean' : key === 'side' && TOKEN_STATUS_SIDES.includes(item as typeof TOKEN_STATUS_SIDES[number]))
      const nested = (value: unknown, enemy: boolean): boolean => plain(value) && Object.entries(value).every(([key, item]) => key === 'enabled' || enemy && key === 'visibleToPlayers' ? typeof item === 'boolean' : (enemy ? enemySlotKeys : playerSlotKeys).includes(key) && slot(item))
      if (plain(patch)) {
        const entries = Object.entries(patch)
        if (entries.length > 0 && entries.every(([key, item]) => booleanKeys.includes(key) ? typeof item === 'boolean' : key === 'playerTokenStatus' ? nested(item, false) : key === 'enemyTokenStatus' && nested(item, true))) {
          return { type: command.type, protocolVersion: 2, requestId: command.requestId, patch: patch as RoomAutomationPatch }
        }
      }
      break
    }
    case 'room.updatePermissions': {
      const patch = command.patch
      const booleanKeys = Object.keys(DEFAULT_ROOM_PERMISSIONS)
      const plain = Boolean(patch) && typeof patch === 'object' && !Array.isArray(patch) && (Object.getPrototypeOf(patch) === Object.prototype || Object.getPrototypeOf(patch) === null)
      if (plain) {
        const entries = Object.entries(patch as Record<string, unknown>)
        if (entries.length > 0 && entries.every(([key, item]) => booleanKeys.includes(key) && typeof item === 'boolean')) {
          return { type: command.type, protocolVersion: 2, requestId: command.requestId, patch: patch as RoomPermissionsPatch }
        }
      }
      break
    }
    case 'clock.create':
      if (typeof command.id === 'string' && /^[\w-]{1,128}$/.test(command.id) && typeof command.name === 'string' && command.name.trim().length > 0 && command.name.trim().length <= 60 && Number.isSafeInteger(command.max) && (command.max as number) >= 2 && (command.max as number) <= 12 && (command.value === undefined || (Number.isSafeInteger(command.value) && (command.value as number) >= 0 && (command.value as number) <= (command.max as number)))) {
        command.name = command.name.trim()
        return command as unknown as MutationCommand
      }
      break
    case 'clock.adjust':
      if (typeof command.id === 'string' && /^[\w-]{1,128}$/.test(command.id) && (command.delta === 1 || command.delta === -1)) return command as unknown as MutationCommand
      break
    case 'clock.reset':
    case 'clock.delete':
      if (typeof command.id === 'string' && /^[\w-]{1,128}$/.test(command.id)) return command as unknown as MutationCommand
      break
    case 'character.adjustHope':
    case 'room.adjustFear':
      if (command.delta !== 1 && command.delta !== -1) break
      return command as unknown as MutationCommand
    case 'character.setMark':
      if (!['hp', 'stress', 'armor', 'gold'].includes(String(command.resource)) || !Number.isSafeInteger(command.index) || (command.index as number) < 0 || typeof command.marked !== 'boolean') break
      return command as unknown as MutationCommand
    case 'character.addIndicator':
      if (typeof command.id === 'string' && /^[\w-]{1,128}$/.test(command.id) && typeof command.indicatorName === 'string' && command.indicatorName.trim().length > 0 && command.indicatorName.trim().length <= 32 && Number.isSafeInteger(command.value) && (command.value as number) >= 1 && (command.value as number) <= 999) {
        command.indicatorName = command.indicatorName.trim()
        return command as unknown as MutationCommand
      }
      break
    case 'character.adjustIndicator':
      if (typeof command.id === 'string' && /^[\w-]{1,128}$/.test(command.id) && (command.delta === 1 || command.delta === -1)) return command as unknown as MutationCommand
      break
    case 'character.delete':
    case 'dice.clearHistory':
      return command as unknown as MutationCommand
    case 'character.bindOwner':
      if (typeof command.name === 'string' && Number.isSafeInteger(command.generation) && (command.generation as number) > 0 &&
        (command.playerId === null || (typeof command.playerId === 'string' && /^[\w-]{1,128}$/.test(command.playerId)))) {
        try { return { ...command, name: characterNameKey(command.name) } as unknown as MutationCommand } catch { break }
      }
      break
    case 'combat.sendDamagePrompt': {
      if (!command.prompt || typeof command.prompt !== 'object' || Array.isArray(command.prompt)) break
      const prompt = command.prompt as Record<string, unknown>
      if (typeof prompt.id !== 'string' || !/^[\w-]{1,128}$/.test(prompt.id) ||
        typeof prompt.targetCharacterName !== 'string' || !prompt.targetCharacterName.trim() || prompt.targetCharacterName.trim().length > 80 ||
        !Number.isSafeInteger(prompt.targetCharacterGeneration) || (prompt.targetCharacterGeneration as number) < 1 ||
        typeof prompt.targetPlayerId !== 'string' || !/^[\w-]{1,128}$/.test(prompt.targetPlayerId) ||
        typeof prompt.attackerName !== 'string' || !prompt.attackerName.trim() || prompt.attackerName.trim().length > 80 ||
        typeof prompt.hitTotal !== 'number' || !Number.isFinite(prompt.hitTotal) ||
        (prompt.evasion !== null && (typeof prompt.evasion !== 'number' || !Number.isFinite(prompt.evasion))) ||
        typeof prompt.critical !== 'boolean' || typeof prompt.damageTotal !== 'number' || !Number.isFinite(prompt.damageTotal) || prompt.damageTotal <= 0 ||
        typeof prompt.damageDetail !== 'string' || !prompt.damageDetail.trim() || prompt.damageDetail.trim().length > 256 ||
        !['minor', 'major', 'severe'].includes(String(prompt.severity)) || (prompt.suggestedHp !== 1 && prompt.suggestedHp !== 2 && prompt.suggestedHp !== 3) ||
        (prompt.bypassArmor !== undefined && typeof prompt.bypassArmor !== 'boolean') ||
        prompt.createdAt !== undefined) break
      try {
        return { ...command, prompt: { ...prompt, targetCharacterName: characterNameKey(prompt.targetCharacterName as string), attackerName: prompt.attackerName.trim(), damageDetail: prompt.damageDetail.trim() } } as unknown as MutationCommand
      } catch { break }
    }
    case 'combat.resolveDamagePrompt':
      if (typeof command.promptId === 'string' && /^[\w-]{1,128}$/.test(command.promptId) &&
        typeof command.characterName === 'string' && Number.isSafeInteger(command.generation) && (command.generation as number) > 0 &&
        ['mark_hp', 'armor_and_hp', 'ignore'].includes(String(command.action)) &&
        Number.isSafeInteger(command.hpMarks) && (command.hpMarks as number) >= 0 && (command.hpMarks as number) <= 3 &&
        Number.isSafeInteger(command.armorMarks) && (command.armorMarks as number) >= 0 && (command.armorMarks as number) <= 3) {
        try { return { ...command, characterName: characterNameKey(command.characterName) } as unknown as MutationCommand } catch { break }
      }
      break
    case 'xcard.set':
      if (typeof command.active === 'boolean') return command as unknown as MutationCommand
      break
    case 'dice.roll':
      if (command.payload && typeof command.payload === 'object' && !Array.isArray(command.payload)) {
        const payload = command.payload as Record<string, unknown>
        if (command.enemyId !== undefined && (typeof command.enemyId !== 'string' || !/^[\w-]{1,120}$/.test(command.enemyId))) break
        if (command.silentLog !== undefined && typeof command.silentLog !== 'boolean') break
        if ((payload.mode !== 'standard' && payload.mode !== 'dual') || !['normal', 'advantage', 'disadvantage'].includes(String(payload.modifier_mode)) ||
          typeof payload.repeat !== 'number' || !Number.isInteger(payload.repeat) || typeof payload.modifier !== 'number' || !Number.isInteger(payload.modifier) || !Array.isArray(payload.dice) ||
          (payload.reaction !== undefined && typeof payload.reaction !== 'boolean') ||
          (payload.source_character_name !== undefined && (typeof payload.source_character_name !== 'string' || payload.source_character_name.length > 64)) ||
          (payload.label !== undefined && (typeof payload.label !== 'string' || payload.label.length > 48))) break
        try { return { ...command, payload: normalizeDiceRollRequest(payload as unknown as DiceRollRequest) } as unknown as MutationCommand }
        catch { break }
      }
      break
  }
  throw new Error('INVALID_COMMAND')
}
