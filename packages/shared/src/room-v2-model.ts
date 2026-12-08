import type { DiceRollRecord } from './dice-types'
import type { RoomMap } from './room-map'

export type RuleSetId = 'daggerheart' | 'rhodes-island'
export type TrackResource = 'hp' | 'stress' | 'armor' | 'gold'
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
  experiences?: Array<{ name: string; bonus: string | null; kind: 'standard' | 'ancestry' }>
}
export interface RoomMember {
  id: string
  nickname: string
  online: boolean
}
export interface CountdownClock { id: string; name: string; value: number; max: number }
export interface RoomLogEntry { id: string; text: string; createdAt: string; actorId: string; actorName: string; tag?: string }
export interface RoomAutomationSettings {
  enabled: boolean
  reactionRollToggle: boolean
  autoFearOnFearRoll: boolean
  autoHopeOnHopeRoll: boolean
  mapCombatBinding: boolean
  damagePromptOnHit: boolean
}
export const DEFAULT_ROOM_AUTOMATION: RoomAutomationSettings = {
  enabled: false, reactionRollToggle: false, autoFearOnFearRoll: false, autoHopeOnHopeRoll: false,
  mapCombatBinding: false, damagePromptOnHit: false,
}
export function normalizeRoomAutomation(value?: Partial<RoomAutomationSettings> | null): RoomAutomationSettings {
  return {
    enabled: Boolean(value?.enabled),
    reactionRollToggle: Boolean(value?.reactionRollToggle),
    autoFearOnFearRoll: Boolean(value?.autoFearOnFearRoll),
    autoHopeOnHopeRoll: Boolean(value?.autoHopeOnHopeRoll),
    mapCombatBinding: Boolean(value?.mapCombatBinding),
    damagePromptOnHit: Boolean(value?.damagePromptOnHit),
  }
}
export interface RoomV2Model {
  protocolVersion: 2
  roomId: string
  name: string
  inviteCode: string
  expiresAt: string
  seq: number
  members: RoomMember[]
  characters: CharacterSummary[]
  fear: { value: number; max: number }
  automation?: RoomAutomationSettings
  characterBindings?: Record<string, string>
  clocks: CountdownClock[]
  dice: DiceRollRecord[]
  roomLog?: RoomLogEntry[]
  xCard: { active: boolean; updatedAt: string | null }
  map?: RoomMap
}
