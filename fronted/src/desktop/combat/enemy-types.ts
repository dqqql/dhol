import type { DiceModifierMode, EnemyFeature, RoomEnemyTemplate, RoomNoticeTone } from '@dhgc/shared/desktop'
import type { ResourceUndoEntry } from '../actions/action-runner'

export type EnemyTemplate = RoomEnemyTemplate

export interface EnemyHandCard {
  instanceId: string
  templateId: string
  name: string
  hpMax: number
  hpMarked: number
  stressMax: number
  stressMarked: number
  majorThreshold: number
  severeThreshold: number
  difficulty: number
  attackModifier: number
  damageFormula: string
  subtitle?: string
  tier?: string | number
  enemyType?: string
  description?: string
  motives?: string
  attackWeapon?: string
  attackRange?: string
  attackDamageType?: string
  experiences?: string
  features?: EnemyFeature[]
  source?: 'manual' | 'pbdh'
  sourceId?: string
}

export type AttackRollAdvantage = DiceModifierMode

export interface CombatToastData {
  id: string
  enemyName: string
  targetName: string
  hitFormula: string
  hitTotal: number
  naturalD20?: number
  evasion: number | null
  outcome: 'hit' | 'crit' | 'miss' | 'unverified'
  damageFormula?: string
  damageTotal?: number
  damageDetail?: string
  actionSummary?: string
  undoEntries?: ResourceUndoEntry[]
}

export interface TopToastData {
  id: string
  actor: string
  action: string
  result: string
  tone: RoomNoticeTone
  undoEntries?: ResourceUndoEntry[]
  isLocalInitiator?: boolean
}

export interface LightAbsorbFlight {
  id: string
  fromX: number
  fromY: number
  toX: number
  toY: number
}
