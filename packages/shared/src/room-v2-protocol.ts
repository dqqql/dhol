import type { DiceRollRecord, DiceRollRequest } from './dice-types'
import { normalizeDiceRollRequest } from './dice'
import { characterNameKey } from './character-panel'
import { parseMapOperation, type MapChange, type MapOperation } from './room-map'
import { TOKEN_STATUS_SIDES, type CharacterResources, type CharacterSummary, type CountdownClock, type RoomAutomationPatch, type RoomAutomationSettings, type RoomLogEntry, type RoomMember, type RoomV2Model, type TrackResource } from './room-v2-model'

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
  createdAt: string
}
export type DamagePromptAction = 'mark_hp' | 'armor_and_hp' | 'ignore'
export type ResourceCommand = MutationEnvelope & CharacterIdentity & (
  | { type: 'character.adjustHope'; delta: 1 | -1 }
  | { type: 'character.setMark'; resource: TrackResource; index: number; marked: boolean }
  | { type: 'character.addIndicator'; id: string; indicatorName: string; value: number }
  | { type: 'character.adjustIndicator'; id: string; delta: 1 | -1 }
)
export type RoomCommand = MutationEnvelope & (
  | { type: 'room.adjustFear'; delta: 1 | -1 }
  | { type: 'room.updateAutomation'; patch: RoomAutomationPatch }
  | { type: 'room.setGm'; targetPlayerId: string }
  | { type: 'character.bindOwner'; name: string; generation: number; playerId: string | null }
  | { type: 'combat.sendDamagePrompt'; prompt: Omit<CombatDamagePrompt, 'createdAt'> }
  | { type: 'combat.resolveDamagePrompt'; promptId: string; characterName: string; generation: number; action: DamagePromptAction; hpMarks: number; armorMarks: number }
  | { type: 'dice.roll'; payload: DiceRollRequest }
  | { type: 'dice.clearHistory' }
  | { type: 'room.appendLog'; text: string; tag?: string }
  | { type: 'room.clearLog' }
  | { type: 'xcard.set'; active: boolean }
  | { type: 'character.delete'; name: string; generation: number }
  | { type: 'clock.create'; id: string; name: string; max: number; value?: number }
  | { type: 'clock.adjust'; id: string; delta: 1 | -1 }
  | { type: 'clock.reset'; id: string }
  | { type: 'clock.delete'; id: string }
)
export type MutationCommand = ResourceCommand | RoomCommand | (MutationEnvelope & MapOperation)
export interface SyncRequest { type: 'room.sync'; protocolVersion: 2; afterSeq: number; pendingRequestIds: string[]; mapEvents?: true }
export interface MutationAck { type: 'operation.ack'; requestId: string; seq: number }
export interface MutationError {
  type: 'operation.error'; requestId: string
  code: 'INVALID_COMMAND' | 'CHARACTER_REPLACED' | 'REQUEST_ID_REUSED' | 'PERSISTENCE_FAILED' | 'ROOM_EXPIRED'
  message: string
}
type EventBase = { seq: number; requestId: string; log?: RoomLogEntry }
export type RoomEvent = EventBase & (
  | { type: 'character.replaced'; name: string; generation: number; summary: CharacterSummary }
  | { type: 'character.resourcesChanged'; name: string; generation: number; resources: CharacterResources }
  | { type: 'character.deleted'; name: string; generation: number }
  | { type: 'character.ownerChanged'; name: string; playerId: string | null; bindings: Record<string, string> }
  | { type: 'combat.damagePrompted'; prompt: CombatDamagePrompt }
  | { type: 'combat.damageResolved'; promptId: string; characterName: string; generation: number; action: DamagePromptAction; hpMarked: number; armorMarked: number; resources?: CharacterResources }
  | { type: 'room.fearChanged'; fear: { value: number; max: number } }
  | { type: 'room.automationChanged'; automation: RoomAutomationSettings }
  | { type: 'room.gmChanged'; gmId: string }
  | { type: 'dice.rolled'; roll: DiceRollRecord; fear?: { value: number; max: number }; characterResources?: { name: string; generation: number; resources: CharacterResources } }
  | { type: 'dice.historyCleared' }
  | { type: 'room.logAppended'; entry: RoomLogEntry }
  | { type: 'room.logCleared' }
  | { type: 'xcard.changed'; xCard: { active: boolean; updatedAt: string | null } }
  | { type: 'clock.changed'; clock: CountdownClock }
  | { type: 'clock.deleted'; id: string }
  | MapChange
)
export interface RoomSnapshot { type: 'room.snapshot'; protocolVersion: 2; room: RoomV2Model; receipts: MutationAck[] }
export interface RoomPresence { type: 'room.presence'; protocolVersion: 2; members: RoomMember[] }
export type RoomServerMessage = RoomSnapshot | RoomPresence | RoomEvent | MutationAck | MutationError

export function parseSyncRequest(value: unknown): SyncRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_COMMAND')
  const request = value as Record<string, unknown>
  if (request.type !== 'room.sync' || request.protocolVersion !== 2 || !Number.isSafeInteger(request.afterSeq) || (request.afterSeq as number) < 0 ||
    (request.mapEvents !== undefined && request.mapEvents !== true) || !Array.isArray(request.pendingRequestIds) || request.pendingRequestIds.length > 256 ||
    request.pendingRequestIds.some(id => typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id))) throw new Error('INVALID_COMMAND')
  return request as unknown as SyncRequest
}

export function parseMutationCommand(value: unknown): MutationCommand {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_COMMAND')
  const command = { ...value as Record<string, unknown> }
  if (command.protocolVersion !== 2 || typeof command.requestId !== 'string' || !/^[\w-]{1,128}$/.test(command.requestId)) throw new Error('INVALID_COMMAND')
  if (typeof command.type === 'string' && command.type.startsWith('map.')) {
    return { ...parseMapOperation(command), protocolVersion: 2, requestId: command.requestId }
  }
  if (command.type === 'character.adjustHope' || command.type === 'character.setMark' || command.type === 'character.addIndicator' || command.type === 'character.adjustIndicator' || command.type === 'character.delete') {
    if (typeof command.name !== 'string' || !Number.isSafeInteger(command.generation) || (command.generation as number) < 1) throw new Error('INVALID_COMMAND')
    try { command.name = characterNameKey(command.name) } catch { throw new Error('INVALID_COMMAND') }
  }
  switch (command.type) {
    case 'room.appendLog':
      if (typeof command.text === 'string' && command.text.trim().length > 0 && command.text.length <= 1000 && (command.tag === undefined || (typeof command.tag === 'string' && command.tag.length <= 32))) {
        return { type: command.type, protocolVersion: 2, requestId: command.requestId, text: command.text.trim(), ...(command.tag === undefined ? {} : { tag: command.tag }) }
      }
      break
    case 'room.clearLog':
      return { type: command.type, protocolVersion: 2, requestId: command.requestId }
    case 'room.setGm':
      if (typeof command.targetPlayerId === 'string' && /^[\w-]{1,128}$/.test(command.targetPlayerId)) return { type: command.type, protocolVersion: 2, requestId: command.requestId, targetPlayerId: command.targetPlayerId }
      break
    case 'room.updateAutomation': {
      const patch = command.patch
      const keys = ['enabled', 'reactionRollToggle', 'autoFearOnFearRoll', 'autoHopeOnHopeRoll', 'mapCombatBinding', 'damagePromptOnHit']
      const plain = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
      const slot = (value: unknown): boolean => plain(value) && Object.entries(value).every(([key, item]) => key === 'enabled' ? typeof item === 'boolean' : key === 'side' && TOKEN_STATUS_SIDES.includes(item as typeof TOKEN_STATUS_SIDES[number]))
      const nested = (value: unknown, enemy: boolean): boolean => plain(value) && Object.entries(value).every(([key, item]) => key === 'enabled' || enemy && key === 'visibleToPlayers' ? typeof item === 'boolean' : (enemy ? ['hp', 'stress'] : ['hope', 'armor', 'stress', 'hp']).includes(key) && slot(item))
      if (patch && typeof patch === 'object' && !Array.isArray(patch) && (Object.getPrototypeOf(patch) === Object.prototype || Object.getPrototypeOf(patch) === null)) {
        const entries = Object.entries(patch)
        if (entries.length > 0 && entries.every(([key, item]) => keys.includes(key) ? typeof item === 'boolean' : key === 'playerTokenStatus' ? nested(item, false) : key === 'enemyTokenStatus' && nested(item, true))) {
          return { type: command.type, protocolVersion: 2, requestId: command.requestId, patch: patch as RoomAutomationPatch }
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
        try { return { ...command, name: characterNameKey(command.name) } as MutationCommand } catch { break }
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
        prompt.createdAt !== undefined) break
      try {
        return { ...command, prompt: { ...prompt, targetCharacterName: characterNameKey(prompt.targetCharacterName as string), attackerName: prompt.attackerName.trim(), damageDetail: prompt.damageDetail.trim() } } as MutationCommand
      } catch { break }
    }
    case 'combat.resolveDamagePrompt':
      if (typeof command.promptId === 'string' && /^[\w-]{1,128}$/.test(command.promptId) &&
        typeof command.characterName === 'string' && Number.isSafeInteger(command.generation) && (command.generation as number) > 0 &&
        ['mark_hp', 'armor_and_hp', 'ignore'].includes(String(command.action)) &&
        Number.isSafeInteger(command.hpMarks) && (command.hpMarks as number) >= 0 && (command.hpMarks as number) <= 3 &&
        Number.isSafeInteger(command.armorMarks) && (command.armorMarks as number) >= 0 && (command.armorMarks as number) <= 3) {
        try { return { ...command, characterName: characterNameKey(command.characterName) } as MutationCommand } catch { break }
      }
      break
    case 'xcard.set':
      if (typeof command.active === 'boolean') return command as unknown as MutationCommand
      break
    case 'dice.roll':
      if (command.payload && typeof command.payload === 'object' && !Array.isArray(command.payload)) {
        const payload = command.payload as Record<string, unknown>
        if ((payload.mode !== 'standard' && payload.mode !== 'dual') || !['normal', 'advantage', 'disadvantage'].includes(String(payload.modifier_mode)) ||
          typeof payload.repeat !== 'number' || !Number.isInteger(payload.repeat) || typeof payload.modifier !== 'number' || !Number.isInteger(payload.modifier) || !Array.isArray(payload.dice) ||
          (payload.reaction !== undefined && typeof payload.reaction !== 'boolean') ||
          (payload.source_character_name !== undefined && (typeof payload.source_character_name !== 'string' || payload.source_character_name.length > 64))) break
        try { return { ...command, payload: normalizeDiceRollRequest(payload as unknown as DiceRollRequest) } as MutationCommand }
        catch { break }
      }
      break
  }
  throw new Error('INVALID_COMMAND')
}
