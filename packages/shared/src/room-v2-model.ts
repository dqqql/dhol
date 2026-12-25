import type { DiceRollRecord } from './dice-types'
import type { RoomMap, RoomMapEntry, RoomTokenAsset } from './room-map'
import type { ActionScript, ActorStatus } from './action-dsl'
import type { RoomStatusDef } from './status-dsl'
import type { CharacterAttribute } from './character-panel'
import type { RoomNoticePayload } from './room-notice-registry'
import type { RoomEnemyTemplate } from './enemy'

export type RuleSetId = 'daggerheart' | 'rhodes-island'
export type TrackResource = 'hp' | 'stress' | 'armor' | 'gold'
export type RoomRestMode = 'short' | 'long'
export const CHARACTER_REST_ACTIONS = ['heal_hp', 'clear_stress', 'repair_armor', 'gain_hope_1', 'gain_hope_2'] as const
export type CharacterRestAction = (typeof CHARACTER_REST_ACTIONS)[number]

export function characterTierFromLevel(level: string | number | null | undefined): 1 | 2 | 3 | 4 {
  const parsed = typeof level === 'number'
    ? Math.trunc(level)
    : typeof level === 'string'
      ? Number.parseInt(level.match(/-?\d+/)?.[0] ?? '', 10)
      : Number.NaN
  if (!Number.isFinite(parsed) || parsed <= 1) return 1
  if (parsed <= 4) return 2
  if (parsed <= 7) return 3
  return 4
}
export interface CharacterIndicator { id: string; name: string; value: number }
export interface CharacterResources {
  hope: number
  hopeMax: number
  hp: boolean[]
  stress: boolean[]
  armor: boolean[]
  /** Twenty handful/bag slots followed by the chest slot. Optional for older room snapshots. */
  gold?: boolean[]
  /** Synchronized counters attached to this character. */
  indicators?: CharacterIndicator[]
}
export interface CharacterSummary {
  proficiency?: number | null
  spellcastTrait?: CharacterAttribute | null
  name: string
  ruleSetId: RuleSetId
  generation: number
  position: number
  resources: CharacterResources
  level: string | null
  profession: string | null
  evasion: string | null
  armorValue: string | null
  minorThreshold: string | null
  majorThreshold: string | null
  attributes: Record<'agility' | 'strength' | 'finesse' | 'instinct' | 'presence' | 'knowledge', string | null>
  primaryWeaponName: string | null
  primaryWeaponTrait: string | null
  primaryWeaponRange: string | null
  primaryWeaponDamage: string | null
  secondaryWeaponName: string | null
  secondaryWeaponTrait: string | null
  secondaryWeaponRange: string | null
  secondaryWeaponDamage: string | null
  avatar?: string | null
  experiences?: Array<{ name: string; bonus: string | null; kind: 'standard' | 'ancestry' }>
}
export interface RoomMember {
  id: string
  nickname: string
  online: boolean
}
export interface RoomPollOption { id: string; label: string; votes: number; voters?: string[] }
export interface RoomPoll {
  id: string; title: string; anonymous: boolean; durationSeconds: number
  createdAt: number; expiresAt: number; createdById: string; createdByName: string
  eligibleCount: number; votedCount: number; votedPlayerIds?: string[]
  options: RoomPollOption[]
}
export interface CountdownClock { id: string; name: string; value: number; max: number }
export interface RoomLogEntry { id: string; text: string; createdAt: string; actorId: string; actorName: string; tag?: string; notice?: RoomNoticePayload }
export type TokenStatusSide = 'top' | 'bottom' | 'left' | 'right'
export const TOKEN_STATUS_SIDES: readonly TokenStatusSide[] = ['top', 'bottom', 'left', 'right']
export interface TokenResourceSlotConfig { enabled: boolean; side: TokenStatusSide }
export interface PlayerTokenStatusConfig { enabled: boolean; hope: TokenResourceSlotConfig; armor: TokenResourceSlotConfig; stress: TokenResourceSlotConfig; hp: TokenResourceSlotConfig }
export interface EnemyTokenStatusConfig { enabled: boolean; hp: TokenResourceSlotConfig; stress: TokenResourceSlotConfig; visibleToPlayers: boolean }
export interface RoomAutomationSettings {
  mapEnabled: boolean
  mapVfxEnabled: boolean
  statusAutomationEnabled: boolean
  enemyEnabled: boolean
  actionEditor: boolean
  autoEnemyDamage: boolean
  enabled: boolean
  reactionRollToggle: boolean
  autoFearOnFearRoll: boolean
  autoHopeOnHopeRoll: boolean
  mapCombatBinding: boolean
  damagePromptOnHit: boolean
  playerTokenStatus: PlayerTokenStatusConfig
  enemyTokenStatus: EnemyTokenStatusConfig
}
export const DEFAULT_ROOM_AUTOMATION: RoomAutomationSettings = {
  mapEnabled: true,
  mapVfxEnabled: false,
  statusAutomationEnabled: false,
  enemyEnabled: true,
  actionEditor: false,
  autoEnemyDamage: false,
  enabled: false, reactionRollToggle: false, autoFearOnFearRoll: false, autoHopeOnHopeRoll: false,
  mapCombatBinding: false, damagePromptOnHit: false,
  playerTokenStatus: { enabled: false, hope: { enabled: true, side: 'top' }, armor: { enabled: true, side: 'left' }, stress: { enabled: true, side: 'right' }, hp: { enabled: true, side: 'bottom' } },
  enemyTokenStatus: { enabled: false, hp: { enabled: true, side: 'bottom' }, stress: { enabled: true, side: 'top' }, visibleToPlayers: false },
}
type AutomationInput = Partial<Omit<RoomAutomationSettings, 'playerTokenStatus' | 'enemyTokenStatus'>> & {
  playerTokenStatus?: Partial<Omit<PlayerTokenStatusConfig, 'hope' | 'armor' | 'stress' | 'hp'>> & { hope?: Partial<TokenResourceSlotConfig>; armor?: Partial<TokenResourceSlotConfig>; stress?: Partial<TokenResourceSlotConfig>; hp?: Partial<TokenResourceSlotConfig> }
  enemyTokenStatus?: Partial<Omit<EnemyTokenStatusConfig, 'hp' | 'stress'>> & { hp?: Partial<TokenResourceSlotConfig>; stress?: Partial<TokenResourceSlotConfig> }
}
export type RoomAutomationPatch = AutomationInput
const asRecord = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const asBoolean = (value: unknown, fallback: boolean): boolean => typeof value === 'boolean' ? value : fallback
function slot(value: unknown, defaults: TokenResourceSlotConfig): TokenResourceSlotConfig {
  const input = asRecord(value)
  return { enabled: asBoolean(input.enabled, defaults.enabled), side: TOKEN_STATUS_SIDES.includes(input.side as TokenStatusSide) ? input.side as TokenStatusSide : defaults.side }
}
export function normalizeRoomAutomation(value?: unknown): RoomAutomationSettings {
  const input = asRecord(value)
  const player = asRecord(input.playerTokenStatus)
  const enemy = asRecord(input.enemyTokenStatus)
  const p = DEFAULT_ROOM_AUTOMATION.playerTokenStatus
  const e = DEFAULT_ROOM_AUTOMATION.enemyTokenStatus
  return {
    mapEnabled: asBoolean(input.mapEnabled, true),
    mapVfxEnabled: asBoolean(input.mapVfxEnabled, false),
    statusAutomationEnabled: asBoolean(input.statusAutomationEnabled, false),
    enemyEnabled: asBoolean(input.enemyEnabled, true),
    actionEditor: asBoolean(input.actionEditor, false),
    autoEnemyDamage: asBoolean(input.autoEnemyDamage, false),
    enabled: asBoolean(input.enabled, false),
    reactionRollToggle: asBoolean(input.reactionRollToggle, false),
    autoFearOnFearRoll: asBoolean(input.autoFearOnFearRoll, false),
    autoHopeOnHopeRoll: asBoolean(input.autoHopeOnHopeRoll, false),
    mapCombatBinding: asBoolean(input.mapCombatBinding, false),
    damagePromptOnHit: asBoolean(input.damagePromptOnHit, false),
    playerTokenStatus: { enabled: asBoolean(player.enabled, false), hope: slot(player.hope, p.hope), armor: slot(player.armor, p.armor), stress: slot(player.stress, p.stress), hp: slot(player.hp, p.hp) },
    enemyTokenStatus: { enabled: asBoolean(enemy.enabled, false), hp: slot(enemy.hp, e.hp), stress: slot(enemy.stress, e.stress), visibleToPlayers: asBoolean(enemy.visibleToPlayers, false) },
  }
}
export function mergeRoomAutomation(previous: RoomAutomationSettings, patch: RoomAutomationPatch): RoomAutomationSettings {
  const p = patch.playerTokenStatus
  const e = patch.enemyTokenStatus
  return normalizeRoomAutomation({ ...previous, ...patch,
    playerTokenStatus: { ...previous.playerTokenStatus, ...p, hope: { ...previous.playerTokenStatus.hope, ...p?.hope }, armor: { ...previous.playerTokenStatus.armor, ...p?.armor }, stress: { ...previous.playerTokenStatus.stress, ...p?.stress }, hp: { ...previous.playerTokenStatus.hp, ...p?.hp } },
    enemyTokenStatus: { ...previous.enemyTokenStatus, ...e, hp: { ...previous.enemyTokenStatus.hp, ...e?.hp }, stress: { ...previous.enemyTokenStatus.stress, ...e?.stress } },
  })
}
export interface RoomPermissions {
  playerCountdown: boolean
  playerFear: boolean
  playerUnboundCharacter: boolean
  playerStatusEditor: boolean
  playerActionEditor: boolean
  playerMapOverlay: boolean
}
export const DEFAULT_ROOM_PERMISSIONS: RoomPermissions = {
  playerCountdown: true,
  playerFear: true,
  playerUnboundCharacter: true,
  playerStatusEditor: true,
  playerActionEditor: true,
  playerMapOverlay: true,
}
export type RoomPermissionsPatch = Partial<RoomPermissions>
export function normalizeRoomPermissions(value?: unknown): RoomPermissions {
  const input = asRecord(value)
  return {
    playerCountdown: asBoolean(input.playerCountdown, true),
    playerFear: asBoolean(input.playerFear, true),
    playerUnboundCharacter: asBoolean(input.playerUnboundCharacter, true),
    playerStatusEditor: asBoolean(input.playerStatusEditor, true),
    playerActionEditor: asBoolean(input.playerActionEditor, true),
    playerMapOverlay: asBoolean(input.playerMapOverlay, true),
  }
}
export function mergeRoomPermissions(previous: RoomPermissions, patch: RoomPermissionsPatch): RoomPermissions {
  return normalizeRoomPermissions({ ...previous, ...patch })
}
export type BetaGateMode = 'whitelist' | 'all'
export interface BetaGateRoomEntry { inviteCode: string; note?: string; createdAt: string }
export interface BetaGateConfig { mode: BetaGateMode; rooms: BetaGateRoomEntry[]; releases?: import('./app-release').ReleaseChannels }

export interface RoomV2Model {
  activePoll?: RoomPoll | null
  statuses?: ActorStatus[]
  statusDefs?: RoomStatusDef[]
  sceneActive?: boolean
  activeRest?: RoomRestMode | null
  spotlightTokenId?: string | null
  betaFeaturesEnabled?: boolean
  characterActions?: Record<string, ActionScript[]>
  protocolVersion: 2
  roomId: string
  name: string
  inviteCode: string
  expiresAt: string
  seq: number
  members: RoomMember[]
  gmId?: string | null
  characters: CharacterSummary[]
  fear: { value: number; max: number }
  automation?: RoomAutomationSettings
  permissions?: RoomPermissions
  characterBindings?: Record<string, string>
  clocks: CountdownClock[]
  dice: DiceRollRecord[]
  roomLog?: RoomLogEntry[]
  xCard: { active: boolean; updatedAt: string | null }
  map?: RoomMap
  maps?: RoomMapEntry[]
  activeMapId?: string
  tokenLibrary?: RoomTokenAsset[]
  enemies?: RoomEnemyTemplate[]
}
