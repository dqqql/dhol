import type { CharacterAttribute } from './character-panel'
import type { CharacterSummary } from './room-v2-model'
import {
  renderActionSummaryZh,
  validateStatusTriggerBlock,
  type ActorKey,
  type ActorStatus,
  type StatusClearOn,
  type StatusExpiry,
  type StatusPolarity,
  type StatusTriggerBlock,
} from './action-dsl'
import { ACTION_POLARITY_ZH, termZh } from './action-terms-zh'
import { VFX_BY_ID, clampVfxScale, clampVfxSpeed, isStatusVfxId, isValidHexColor, type VfxId } from './vfx-catalog'

export type StatusRollScope = 'all' | 'weapon' | 'spellcast'
export const STATUS_ROLL_SCOPES: readonly StatusRollScope[] = ['all', 'weapon', 'spellcast']

export type StatusTargetScope = 'player' | 'enemy'
export const STATUS_TARGET_SCOPES: readonly StatusTargetScope[] = ['player', 'enemy']
export const STATUS_TARGET_SCOPE_ZH: Record<StatusTargetScope, string> = {
  player: '玩家',
  enemy: '敌人',
}

export const STATUS_CLEAR_ON_VALUES: readonly StatusClearOn[] = [
  'manual',
  'scene_start',
  'scene_end',
  'spotlight_start',
  'spotlight_end',
  'on_roll',
  'short_rest',
  'long_rest',
  'any_rest',
]

export const STATUS_NUMERIC_MODIFIER_KINDS = [
  'evasion',
  'armorScore',
  'majorThreshold',
  'severeThreshold',
  'proficiency',
  'damageBonus',
  'difficulty',
  'attackModifier',
  'agility',
  'strength',
  'finesse',
  'instinct',
  'presence',
  'knowledge',
] as const
export type StatusNumericModifierKind = (typeof STATUS_NUMERIC_MODIFIER_KINDS)[number]

export const PLAYER_NUMERIC_MODIFIER_KINDS: readonly StatusNumericModifierKind[] = [
  'evasion',
  'armorScore',
  'majorThreshold',
  'severeThreshold',
  'proficiency',
  'damageBonus',
  'agility',
  'strength',
  'finesse',
  'instinct',
  'presence',
  'knowledge',
]
export const ENEMY_NUMERIC_MODIFIER_KINDS: readonly StatusNumericModifierKind[] = [
  'difficulty',
  'majorThreshold',
  'severeThreshold',
  'attackModifier',
  'damageBonus',
]

export const STATUS_BOOLEAN_MODIFIER_KINDS = [
  'rollAdvantage',
  'rollDisadvantage',
  'grantAdvantageAgainst',
  'imposeDisadvantageAgainst',
  'preventMovement',
  'preventArmorMark',
] as const
export type StatusBooleanModifierKind = (typeof STATUS_BOOLEAN_MODIFIER_KINDS)[number]

export const PLAYER_BOOLEAN_MODIFIER_KINDS: readonly StatusBooleanModifierKind[] = STATUS_BOOLEAN_MODIFIER_KINDS
export const ENEMY_BOOLEAN_MODIFIER_KINDS: readonly StatusBooleanModifierKind[] = [
  'rollAdvantage',
  'rollDisadvantage',
  'grantAdvantageAgainst',
  'imposeDisadvantageAgainst',
  'preventMovement',
]

export type StatusModifier =
  | { id: string; kind: StatusNumericModifierKind; value: number }
  | { id: string; kind: 'rollBonus'; value: number; rollScope: StatusRollScope }
  | { id: string; kind: StatusBooleanModifierKind }

export const STATUS_TRIGGER_WHEN_VALUES = [
  'scene_start',
  'scene_end',
  'spotlight_start',
  'spotlight_end',
  'on_roll',
  'on_hit',
  'on_damage_taken',
  'on_armor_marked',
  'on_applied',
  'short_rest',
  'long_rest',
  'any_rest',
] as const
export type StatusTriggerWhen = (typeof STATUS_TRIGGER_WHEN_VALUES)[number]

export type StatusTriggerMode = 'event' | 'threshold'
export const STATUS_TRIGGER_MODES: readonly StatusTriggerMode[] = ['event', 'threshold']

export const STATUS_THRESHOLD_OPS = ['<=', '<', '=', '>=', '>'] as const
export type StatusThresholdOp = (typeof STATUS_THRESHOLD_OPS)[number]
export const STATUS_THRESHOLD_OP_ZH: Record<StatusThresholdOp, string> = {
  '<=': '小于等于 (<=)',
  '<': '小于 (<)',
  '=': '等于 (=)',
  '>=': '大于等于 (>=)',
  '>': '大于 (>)',
}

export const PLAYER_THRESHOLD_METRICS = [
  'hpMarked',
  'hpRemaining',
  'stressMarked',
  'stressRemaining',
  'armorMarked',
  'armorScore',
  'hope',
  'evasion',
  'majorThreshold',
  'severeThreshold',
  'agility',
  'strength',
  'finesse',
  'instinct',
  'presence',
  'knowledge',
] as const
export const ENEMY_THRESHOLD_METRICS = [
  'hpMarked',
  'hpRemaining',
  'stressMarked',
  'stressRemaining',
  'difficulty',
  'majorThreshold',
  'severeThreshold',
  'attackModifier',
  'damageBonus',
] as const
export const STATUS_THRESHOLD_METRICS = [
  'hpMarked',
  'hpRemaining',
  'stressMarked',
  'stressRemaining',
  'armorMarked',
  'armorScore',
  'hope',
  'evasion',
  'difficulty',
  'majorThreshold',
  'severeThreshold',
  'attackModifier',
  'damageBonus',
  'agility',
  'strength',
  'finesse',
  'instinct',
  'presence',
  'knowledge',
] as const
export type StatusThresholdMetric = (typeof STATUS_THRESHOLD_METRICS)[number]

export const STATUS_THRESHOLD_METRIC_ZH: Record<StatusThresholdMetric, string> = {
  hpMarked: '生命已标记',
  hpRemaining: '剩余生命',
  stressMarked: '压力已标记',
  stressRemaining: '剩余压力',
  armorMarked: '护甲已标记',
  armorScore: '护甲值',
  hope: '希望点',
  evasion: '闪避',
  difficulty: '难度',
  majorThreshold: '重伤阈值',
  severeThreshold: '严重阈值',
  attackModifier: '攻击加值',
  damageBonus: '伤害骰加值',
  agility: '敏捷',
  strength: '力量',
  finesse: '灵巧',
  instinct: '本能',
  presence: '风度',
  knowledge: '知识',
}

export interface StatusThresholdCondition {
  metric: StatusThresholdMetric
  op: StatusThresholdOp
  value: number
}

export interface StatusTrigger {
  id: string
  when: StatusTriggerWhen
  triggerMode?: StatusTriggerMode
  threshold?: StatusThresholdCondition
  blocks: StatusTriggerBlock[]
}

export interface StatusVfxConfig {
  fxId: VfxId
  color?: string
  scale?: number
  speed?: number
}

export interface RoomStatusDef {
  id: string
  name: string
  polarity: StatusPolarity
  targetScope?: StatusTargetScope
  reminderText?: string
  clearOn: StatusClearOn
  clearCount?: number
  vfx?: StatusVfxConfig
  modifiers: StatusModifier[]
  triggers: StatusTrigger[]
}

export const MAX_ROOM_STATUS_DEFS = 64
export const MAX_ROOM_STATUS_DEFS_BYTES = 128 * 1024
export const MAX_STATUS_MODIFIERS = 16
export const MAX_STATUS_TRIGGERS = 8
export const MAX_STATUS_TRIGGER_BLOCKS = 8

export const STATUS_CLEAR_ON_ZH: Record<StatusClearOn, string> = {
  manual: '手动解除',
  scene_start: '场景开始',
  scene_end: '场景结束',
  spotlight_start: '聚焦开始',
  spotlight_end: '聚焦结束',
  on_roll: '进行掷骰',
  short_rest: '短休时',
  long_rest: '长休时',
  any_rest: '休息时',
}

export const STATUS_ROLL_SCOPE_ZH: Record<StatusRollScope, string> = {
  all: '全部检定',
  weapon: '武器攻击',
  spellcast: '施法检定',
}

export const STATUS_MODIFIER_ZH: Record<StatusNumericModifierKind | 'rollBonus' | StatusBooleanModifierKind, string> = {
  evasion: '闪避',
  armorScore: '护甲值',
  majorThreshold: '重度阈值',
  severeThreshold: '严重阈值',
  proficiency: '熟练度',
  damageBonus: '伤害加值',
  difficulty: '难度',
  attackModifier: '攻击加值',
  agility: '敏捷',
  strength: '力量',
  finesse: '灵巧',
  instinct: '本能',
  presence: '风度',
  knowledge: '知识',
  rollBonus: '检定加值',
  rollAdvantage: '自身检定优势',
  rollDisadvantage: '自身检定劣势',
  grantAdvantageAgainst: '受击优势',
  imposeDisadvantageAgainst: '受击劣势',
  preventMovement: '禁止移动',
  preventArmorMark: '禁止标记护甲槽',
}

export const STATUS_TRIGGER_WHEN_ZH: Record<StatusTriggerWhen, string> = {
  scene_start: '场景开始时',
  scene_end: '场景结束时',
  spotlight_start: '聚焦开始时',
  spotlight_end: '聚焦结束时',
  on_roll: '进行掷骰时',
  on_hit: '攻击命中时',
  on_damage_taken: '受到伤害时',
  on_armor_marked: '标记护甲槽时',
  on_applied: '施加状态时',
  short_rest: '短休时',
  long_rest: '长休时',
  any_rest: '休息时',
}

export const BUILTIN_ROOM_STATUS_DEFS: readonly RoomStatusDef[] = [
  {
    id: 'vulnerable',
    name: '脆弱',
    polarity: 'debuff',
    reminderText: '针对该目标的攻击检定获得优势。',
    clearOn: 'manual',
    modifiers: [{ id: 'builtin_vulnerable_adv', kind: 'grantAdvantageAgainst' }],
    triggers: [],
  },
  {
    id: 'restrained',
    name: '束缚',
    polarity: 'debuff',
    reminderText: '无法移动，但仍可进行无需移动的行动。',
    clearOn: 'manual',
    modifiers: [{ id: 'builtin_restrained_move', kind: 'preventMovement' }],
    triggers: [],
  },
  {
    id: 'hidden',
    name: '隐匿',
    polarity: 'neutral',
    reminderText: '针对该目标的攻击检定承受劣势。',
    clearOn: 'manual',
    modifiers: [{ id: 'builtin_hidden_disadv', kind: 'imposeDisadvantageAgainst' }],
    triggers: [],
  },
]

export const BUILTIN_STATUS_ID_SET = new Set<string>(BUILTIN_ROOM_STATUS_DEFS.map(def => def.id))

const identifier = /^[\w-]{1,128}$/
const statusIdPattern = /^[\w-]{1,64}$/
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const isEnum = <T extends string>(value: unknown, options: readonly T[]): value is T => options.includes(value as T)
const isInt = (value: unknown, min: number, max: number): value is number => Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max

function validateModifier(input: unknown): StatusModifier {
  if (!isRecord(input) || typeof input.id !== 'string' || !identifier.test(input.id)) {
    throw new Error('INVALID_STATUS_MODIFIER')
  }
  if (input.kind === 'rollBonus') {
    const scope = input.rollScope ?? 'all'
    if (!isInt(input.value, -20, 20) || !isEnum(scope, STATUS_ROLL_SCOPES)) {
      throw new Error('INVALID_STATUS_MODIFIER')
    }
    return { id: input.id, kind: 'rollBonus', value: input.value, rollScope: scope }
  }
  if (isEnum(input.kind, STATUS_NUMERIC_MODIFIER_KINDS)) {
    if (!isInt(input.value, -20, 20)) throw new Error('INVALID_STATUS_MODIFIER')
    return { id: input.id, kind: input.kind, value: input.value }
  }
  if (isEnum(input.kind, STATUS_BOOLEAN_MODIFIER_KINDS)) {
    return { id: input.id, kind: input.kind }
  }
  throw new Error('INVALID_STATUS_MODIFIER')
}

function validateTrigger(input: unknown): StatusTrigger {
  if (!isRecord(input) || typeof input.id !== 'string' || !identifier.test(input.id) || !Array.isArray(input.blocks) || input.blocks.length > MAX_STATUS_TRIGGER_BLOCKS) {
    throw new Error('INVALID_STATUS_TRIGGER')
  }
  const triggerMode: StatusTriggerMode = input.triggerMode === undefined ? 'event' : (isEnum(input.triggerMode, STATUS_TRIGGER_MODES) ? input.triggerMode : (() => { throw new Error('INVALID_STATUS_TRIGGER') })())
  const rawWhen = input.when ?? (triggerMode === 'threshold' ? 'on_roll' : undefined)
  if (!isEnum(rawWhen, STATUS_TRIGGER_WHEN_VALUES)) {
    throw new Error('INVALID_STATUS_TRIGGER')
  }
  let threshold: StatusThresholdCondition | undefined
  if (triggerMode === 'threshold') {
    if (!isRecord(input.threshold) || !isEnum(input.threshold.metric, STATUS_THRESHOLD_METRICS) || !isEnum(input.threshold.op, STATUS_THRESHOLD_OPS) || !isInt(input.threshold.value, -50, 999)) {
      throw new Error('INVALID_STATUS_TRIGGER')
    }
    threshold = { metric: input.threshold.metric, op: input.threshold.op, value: input.threshold.value }
  } else if (input.threshold !== undefined) {
    if (!isRecord(input.threshold) || !isEnum(input.threshold.metric, STATUS_THRESHOLD_METRICS) || !isEnum(input.threshold.op, STATUS_THRESHOLD_OPS) || !isInt(input.threshold.value, -50, 999)) {
      throw new Error('INVALID_STATUS_TRIGGER')
    }
    threshold = { metric: input.threshold.metric, op: input.threshold.op, value: input.threshold.value }
  }
  const blocks = input.blocks.map(validateStatusTriggerBlock)
  if (new Set(blocks.map(block => block.id)).size !== blocks.length) {
    throw new Error('INVALID_STATUS_TRIGGER')
  }
  return {
    id: input.id,
    when: rawWhen,
    ...(triggerMode === 'threshold' ? { triggerMode } : {}),
    ...(threshold ? { threshold } : {}),
    blocks,
  }
}

export function validateRoomStatusDef(input: unknown): RoomStatusDef {
  if (!isRecord(input) || typeof input.id !== 'string' || !statusIdPattern.test(input.id) || BUILTIN_STATUS_ID_SET.has(input.id)) {
    throw new Error('INVALID_STATUS_DEF')
  }
  if (typeof input.name !== 'string') throw new Error('INVALID_STATUS_DEF')
  const name = input.name.trim()
  if (name.length < 1 || [...name].length > 32) throw new Error('INVALID_STATUS_DEF')
  if (!isEnum(input.polarity, ['buff', 'debuff', 'neutral'] as const)) throw new Error('INVALID_STATUS_DEF')
  let targetScope: StatusTargetScope | undefined
  if (input.targetScope !== undefined) {
    if (!isEnum(input.targetScope, STATUS_TARGET_SCOPES)) throw new Error('INVALID_STATUS_DEF')
    targetScope = input.targetScope
  }
  let reminderText: string | undefined
  if (input.reminderText !== undefined) {
    if (typeof input.reminderText !== 'string' || input.reminderText.length > 160) throw new Error('INVALID_STATUS_DEF')
    const trimmed = input.reminderText.trim()
    if (trimmed) reminderText = trimmed
  }
  if (!isEnum(input.clearOn, STATUS_CLEAR_ON_VALUES)) throw new Error('INVALID_STATUS_DEF')
  let clearCount: number | undefined
  if (input.clearOn !== 'manual') {
    const count = input.clearCount ?? 1
    if (!isInt(count, 1, 20)) throw new Error('INVALID_STATUS_DEF')
    clearCount = count
  } else if (input.clearCount !== undefined) {
    if (!isInt(input.clearCount, 1, 20)) throw new Error('INVALID_STATUS_DEF')
  }
  if (!Array.isArray(input.modifiers) || input.modifiers.length > MAX_STATUS_MODIFIERS) throw new Error('INVALID_STATUS_DEF')
  const modifiers = input.modifiers.map(validateModifier)
  if (new Set(modifiers.map(item => item.id)).size !== modifiers.length) throw new Error('INVALID_STATUS_DEF')
  if (!Array.isArray(input.triggers) || input.triggers.length > MAX_STATUS_TRIGGERS) throw new Error('INVALID_STATUS_DEF')
  const triggers = input.triggers.map(validateTrigger)
  if (new Set(triggers.map(item => item.id)).size !== triggers.length) throw new Error('INVALID_STATUS_DEF')
  let vfx: StatusVfxConfig | undefined
  if (input.vfx !== undefined) {
    if (!isRecord(input.vfx) || !isStatusVfxId(input.vfx.fxId)) throw new Error('INVALID_STATUS_DEF')
    if (input.vfx.color !== undefined && !isValidHexColor(input.vfx.color)) throw new Error('INVALID_STATUS_DEF')
    if (input.vfx.scale !== undefined && (typeof input.vfx.scale !== 'number' || !Number.isFinite(input.vfx.scale) || input.vfx.scale < 0.25 || input.vfx.scale > 3)) {
      throw new Error('INVALID_STATUS_DEF')
    }
    if (input.vfx.speed !== undefined && (typeof input.vfx.speed !== 'number' || !Number.isFinite(input.vfx.speed) || input.vfx.speed < 0.25 || input.vfx.speed > 3)) {
      throw new Error('INVALID_STATUS_DEF')
    }
    vfx = {
      fxId: input.vfx.fxId,
      ...(input.vfx.color !== undefined ? { color: input.vfx.color } : {}),
      ...(input.vfx.scale !== undefined ? { scale: clampVfxScale(input.vfx.scale) } : {}),
      ...(input.vfx.speed !== undefined ? { speed: clampVfxSpeed(input.vfx.speed) } : {}),
    }
  }
  return {
    id: input.id,
    name,
    polarity: input.polarity,
    ...(targetScope !== undefined ? { targetScope } : {}),
    ...(reminderText !== undefined ? { reminderText } : {}),
    clearOn: input.clearOn,
    ...(clearCount !== undefined ? { clearCount } : {}),
    ...(vfx !== undefined ? { vfx } : {}),
    modifiers,
    triggers,
  }
}

export function validateRoomStatusDefs(input: unknown): RoomStatusDef[] {
  if (!Array.isArray(input) || input.length > MAX_ROOM_STATUS_DEFS) throw new Error('INVALID_STATUS_DEFS')
  const defs = input.map(validateRoomStatusDef)
  if (new Set(defs.map(item => item.id)).size !== defs.length) throw new Error('INVALID_STATUS_DEFS')
  if (new TextEncoder().encode(JSON.stringify(defs)).byteLength > MAX_ROOM_STATUS_DEFS_BYTES) throw new Error('INVALID_STATUS_DEFS')
  return defs
}

export function findStatusDef(statusId: string, statusDefs?: readonly RoomStatusDef[]): RoomStatusDef | undefined {
  return statusDefs?.find(def => def.id === statusId) ?? BUILTIN_ROOM_STATUS_DEFS.find(def => def.id === statusId)
}

export function clearOnToLegacyExpiry(clearOn: StatusClearOn): StatusExpiry {
  if (clearOn === 'scene_end') return 'end_of_scene'
  if (clearOn === 'on_roll') return 'on_next_roll'
  return 'manual'
}

export function effectiveStatusClearOn(status: Pick<ActorStatus, 'clearOn' | 'expiresOn'>): StatusClearOn {
  if (status.clearOn) return status.clearOn
  if (status.expiresOn === 'end_of_scene') return 'scene_end'
  if (status.expiresOn === 'on_next_roll') return 'on_roll'
  return 'manual'
}

export function statusDefToActorStatus(
  def: RoomStatusDef,
  actorKey: ActorKey,
  options?: { id?: string; stacks?: number; visibility?: 'public' | 'gm_only'; sourceTokenId?: string; expiresOn?: StatusExpiry },
): Omit<ActorStatus, 'createdAt'> {
  const expiresOn = options?.expiresOn ?? clearOnToLegacyExpiry(def.clearOn)
  const clearOn = options?.expiresOn ? effectiveStatusClearOn({ expiresOn: options.expiresOn }) : def.clearOn
  const remainingCount = clearOn !== 'manual' ? (options?.expiresOn ? 1 : (def.clearCount ?? 1)) : undefined
  return {
    id: options?.id ?? crypto.randomUUID(),
    actorKey,
    statusId: def.id,
    label: def.name,
    polarity: def.polarity,
    stacks: options?.stacks ?? 1,
    visibility: options?.visibility ?? 'public',
    expiresOn,
    clearOn,
    ...(remainingCount !== undefined ? { remainingCount } : {}),
    ...(def.reminderText ? { reminderText: def.reminderText } : {}),
    ...(options?.sourceTokenId ? { sourceTokenId: options.sourceTokenId } : {}),
  }
}

export function renderStatusSummaryZh(def: RoomStatusDef): string[] {
  const lines: string[] = []
  const clearLabel = def.clearOn === 'manual'
    ? STATUS_CLEAR_ON_ZH.manual
    : `${STATUS_CLEAR_ON_ZH[def.clearOn]}（${def.clearCount ?? 1} 次后解除）`
  lines.push(`├─ 性质：${termZh(ACTION_POLARITY_ZH, def.polarity)} · 目标：${STATUS_TARGET_SCOPE_ZH[def.targetScope ?? 'player']} · 解除：${clearLabel}`)
  if (def.reminderText?.trim()) {
    lines.push(`├─ 提醒：${def.reminderText.trim()}`)
  }
  const hasModifiers = def.modifiers.length > 0
  const hasTriggers = def.triggers.length > 0
  if (def.vfx) {
    const entry = VFX_BY_ID[def.vfx.fxId]
    const vfxBranch = hasModifiers || hasTriggers ? '├─ ' : '└─ '
    lines.push(`${vfxBranch}持续播放「${entry.nameZh}」（跟随目标自身）`)
  }
  if (hasModifiers) {
    const modBranch = hasTriggers ? '├─ ' : '└─ '
    const modChildPrefix = hasTriggers ? '│  ' : '   '
    lines.push(`${modBranch}常驻修正（${def.modifiers.length} 项）`)
    def.modifiers.forEach((mod, index) => {
      const last = index === def.modifiers.length - 1
      const branch = `${modChildPrefix}${last ? '└─ ' : '├─ '}`
      if (mod.kind === 'rollBonus') {
        const sign = mod.value >= 0 ? `+${mod.value}` : String(mod.value)
        lines.push(`${branch}${STATUS_ROLL_SCOPE_ZH[mod.rollScope]} ${sign}`)
      } else if ('value' in mod) {
        const sign = mod.value >= 0 ? `+${mod.value}` : String(mod.value)
        lines.push(`${branch}${STATUS_MODIFIER_ZH[mod.kind]} ${sign}`)
      } else {
        lines.push(`${branch}${STATUS_MODIFIER_ZH[mod.kind]}`)
      }
    })
  }
  if (hasTriggers) {
    lines.push(`└─ 触发器（${def.triggers.length} 项）`)
    def.triggers.forEach((trigger, tIndex) => {
      const lastTrigger = tIndex === def.triggers.length - 1
      const tBranch = `   ${lastTrigger ? '└─ ' : '├─ '}`
      const tChildPrefix = `   ${lastTrigger ? '   ' : '│  '}`
      const triggerTitle = trigger.triggerMode === 'threshold' && trigger.threshold
        ? `当${STATUS_THRESHOLD_METRIC_ZH[trigger.threshold.metric]} ${trigger.threshold.op} ${trigger.threshold.value} 时`
        : STATUS_TRIGGER_WHEN_ZH[trigger.when]
      lines.push(`${tBranch}${triggerTitle}`)
      if (trigger.blocks.length === 0) {
        lines.push(`${tChildPrefix}└─ （未添加效果积木）`)
      } else {
        const rendered = renderActionSummaryZh({
          schemaVersion: 1,
          id: 'status_preview',
          name: def.name,
          scope: 'any',
          equipped: false,
          trigger: { kind: 'on_manual_cast' },
          body: trigger.blocks,
        })
        for (const blockLine of rendered) {
          lines.push(`${tChildPrefix}${blockLine}`)
        }
      }
    })
  }
  if (!def.vfx && def.modifiers.length === 0 && def.triggers.length === 0) {
    lines.push('└─ 纯标记状态（无常驻修正或触发器）')
  }
  return lines
}

export interface StatContribution {
  statusId: string
  label: string
  value: number
}

export interface EffectiveStatDetail {
  base: number | null
  effective: number | null
  delta: number
  modified: boolean
  contributions: StatContribution[]
}

export interface RollBonusContribution extends StatContribution {
  rollScope: StatusRollScope
}

export interface ResolvedActorStatusModifiers {
  numeric: Record<StatusNumericModifierKind, { total: number; contributions: StatContribution[] }>
  rollBonus: {
    all: number
    weapon: number
    spellcast: number
    contributions: RollBonusContribution[]
    forScope: (scope: StatusRollScope) => { total: number; contributions: RollBonusContribution[] }
  }
  flags: Record<StatusBooleanModifierKind, boolean>
  flagSources: Record<StatusBooleanModifierKind, string[]>
}

function emptyResolvedModifiers(): ResolvedActorStatusModifiers {
  const numeric = Object.fromEntries(
    STATUS_NUMERIC_MODIFIER_KINDS.map(kind => [kind, { total: 0, contributions: [] as StatContribution[] }]),
  ) as ResolvedActorStatusModifiers['numeric']
  const flags = Object.fromEntries(
    STATUS_BOOLEAN_MODIFIER_KINDS.map(kind => [kind, false]),
  ) as ResolvedActorStatusModifiers['flags']
  const flagSources = Object.fromEntries(
    STATUS_BOOLEAN_MODIFIER_KINDS.map(kind => [kind, [] as string[]]),
  ) as ResolvedActorStatusModifiers['flagSources']
  return {
    numeric,
    rollBonus: {
      all: 0,
      weapon: 0,
      spellcast: 0,
      contributions: [],
      forScope: () => ({ total: 0, contributions: [] }),
    },
    flags,
    flagSources,
  }
}

export function resolveActorStatusModifiers(
  actorKey: ActorKey,
  activeStatuses: readonly ActorStatus[],
  enabled: boolean,
  statusDefs?: readonly RoomStatusDef[],
): ResolvedActorStatusModifiers {
  const resolved = emptyResolvedModifiers()
  if (!enabled) return resolved

  const matching = activeStatuses.filter(status => status.actorKey === actorKey)
  for (const status of matching) {
    const def = findStatusDef(status.statusId, statusDefs)
    const label = status.label || def?.name || status.statusId
    if (def) {
      for (const mod of def.modifiers) {
        if (mod.kind === 'rollBonus') {
          if (mod.value === 0) continue
          resolved.rollBonus[mod.rollScope] += mod.value
          resolved.rollBonus.contributions.push({ statusId: status.statusId, label, value: mod.value, rollScope: mod.rollScope })
        } else if ('value' in mod) {
          if (mod.value === 0) continue
          resolved.numeric[mod.kind].total += mod.value
          resolved.numeric[mod.kind].contributions.push({ statusId: status.statusId, label, value: mod.value })
        } else {
          resolved.flags[mod.kind] = true
          if (!resolved.flagSources[mod.kind].includes(label)) {
            resolved.flagSources[mod.kind].push(label)
          }
        }
      }
    } else if (status.effects?.length) {
      for (const effect of status.effects) {
        if (effect.kind === 'evasion_mod' && effect.value) {
          resolved.numeric.evasion.total += effect.value
          resolved.numeric.evasion.contributions.push({ statusId: status.statusId, label, value: effect.value })
        } else if (effect.kind === 'grant_advantage_against') {
          resolved.flags.grantAdvantageAgainst = true
          if (!resolved.flagSources.grantAdvantageAgainst.includes(label)) resolved.flagSources.grantAdvantageAgainst.push(label)
        } else if (effect.kind === 'impose_disadvantage_against') {
          resolved.flags.imposeDisadvantageAgainst = true
          if (!resolved.flagSources.imposeDisadvantageAgainst.includes(label)) resolved.flagSources.imposeDisadvantageAgainst.push(label)
        } else if (effect.kind === 'prevent_movement') {
          resolved.flags.preventMovement = true
          if (!resolved.flagSources.preventMovement.includes(label)) resolved.flagSources.preventMovement.push(label)
        }
      }
    }
  }

  resolved.rollBonus.forScope = (scope: StatusRollScope) => {
    const contributions = resolved.rollBonus.contributions.filter(item => item.rollScope === 'all' || item.rollScope === scope)
    const total = contributions.reduce((sum, item) => sum + item.value, 0)
    return { total, contributions }
  }

  return resolved
}

function parseNumericStat(value: string | number | null | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

function buildStatDetail(base: number | null, bucket: { total: number; contributions: StatContribution[] }, minFloor?: number): EffectiveStatDetail {
  if (base === null) {
    return { base: null, effective: null, delta: 0, modified: false, contributions: [] }
  }
  const rawEffective = base + bucket.total
  const effective = minFloor !== undefined ? Math.max(minFloor, rawEffective) : rawEffective
  return {
    base,
    effective,
    delta: effective - base,
    modified: bucket.contributions.length > 0 && effective !== base,
    contributions: bucket.contributions,
  }
}

export interface EffectiveCharacterResult {
  evasion: EffectiveStatDetail
  armorScore: EffectiveStatDetail
  majorThreshold: EffectiveStatDetail
  severeThreshold: EffectiveStatDetail
  proficiency: EffectiveStatDetail
  attributes: Record<CharacterAttribute, EffectiveStatDetail>
  damageBonus: { total: number; contributions: StatContribution[] }
  rollBonus: ResolvedActorStatusModifiers['rollBonus']
  flags: ResolvedActorStatusModifiers['flags']
  flagSources: ResolvedActorStatusModifiers['flagSources']
}

export function formatStatBreakdownTooltip(detail: EffectiveStatDetail, signed = false): string {
  if (!detail.modified || detail.base === null) return ''
  const formatNum = (n: number) => (signed && n > 0 ? `+${n}` : String(n))
  const parts = [`基础 ${formatNum(detail.base)}`]
  for (const item of detail.contributions) {
    parts.push(`「${item.label}」${item.value >= 0 ? `+${item.value}` : item.value}`)
  }
  return parts.join(' · ')
}

export function computeEffectiveCharacter(
  character: CharacterSummary,
  activeStatuses: readonly ActorStatus[],
  enabled: boolean,
  statusDefs?: readonly RoomStatusDef[],
): EffectiveCharacterResult {
  const resolved = resolveActorStatusModifiers(`pc:${character.name}`, activeStatuses, enabled, statusDefs)
  const evasion = buildStatDetail(parseNumericStat(character.evasion), resolved.numeric.evasion)
  const armorScore = buildStatDetail(parseNumericStat(character.armorValue), resolved.numeric.armorScore, 0)
  // Note: CharacterSummary stores Major cutoff in `minorThreshold` and Severe cutoff in `majorThreshold`.
  const majorThreshold = buildStatDetail(parseNumericStat(character.minorThreshold), resolved.numeric.majorThreshold, 0)
  const severeThreshold = buildStatDetail(parseNumericStat(character.majorThreshold), resolved.numeric.severeThreshold, 0)
  const proficiency = buildStatDetail(parseNumericStat(character.proficiency), resolved.numeric.proficiency, 1)
  const attributes: Record<CharacterAttribute, EffectiveStatDetail> = {
    agility: buildStatDetail(parseNumericStat(character.attributes.agility), resolved.numeric.agility),
    strength: buildStatDetail(parseNumericStat(character.attributes.strength), resolved.numeric.strength),
    finesse: buildStatDetail(parseNumericStat(character.attributes.finesse), resolved.numeric.finesse),
    instinct: buildStatDetail(parseNumericStat(character.attributes.instinct), resolved.numeric.instinct),
    presence: buildStatDetail(parseNumericStat(character.attributes.presence), resolved.numeric.presence),
    knowledge: buildStatDetail(parseNumericStat(character.attributes.knowledge), resolved.numeric.knowledge),
  }

  return {
    evasion,
    armorScore,
    majorThreshold,
    severeThreshold,
    proficiency,
    attributes,
    damageBonus: resolved.numeric.damageBonus,
    rollBonus: resolved.rollBonus,
    flags: resolved.flags,
    flagSources: resolved.flagSources,
  }
}

export function effectiveStatusTargetScope(def: Pick<RoomStatusDef, 'targetScope'>): StatusTargetScope {
  return def.targetScope ?? 'player'
}

export function statusModifierKindsForTarget(target: StatusTargetScope): {
  numeric: readonly StatusNumericModifierKind[]
  boolean: readonly StatusBooleanModifierKind[]
} {
  return target === 'enemy'
    ? { numeric: ENEMY_NUMERIC_MODIFIER_KINDS, boolean: ENEMY_BOOLEAN_MODIFIER_KINDS }
    : { numeric: PLAYER_NUMERIC_MODIFIER_KINDS, boolean: PLAYER_BOOLEAN_MODIFIER_KINDS }
}

export function thresholdMetricsForTarget(target: StatusTargetScope): readonly StatusThresholdMetric[] {
  return target === 'enemy' ? ENEMY_THRESHOLD_METRICS : PLAYER_THRESHOLD_METRICS
}

const PLAYER_ONLY_MODIFIERS = new Set<string>(['evasion', 'armorScore', 'proficiency', 'agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge', 'preventArmorMark'])
const ENEMY_ONLY_MODIFIERS = new Set<string>(['difficulty', 'attackModifier'])
const PLAYER_ONLY_METRICS = new Set<string>(['armorMarked', 'armorScore', 'hope', 'evasion', 'agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'])
const ENEMY_ONLY_METRICS = new Set<string>(['difficulty', 'attackModifier', 'damageBonus'])
const PLAYER_ONLY_RESOURCES: Record<string, string> = {
  hope: '希望点',
  armor: '护甲槽',
  indicator: '指示物',
}

export function collectStatusTargetIncompatibilities(
  def: Pick<RoomStatusDef, 'id' | 'name' | 'modifiers' | 'triggers'>,
  targetKind: StatusTargetScope,
): string[] {
  if (BUILTIN_STATUS_ID_SET.has(def.id)) return []
  const reasons: string[] = []
  const seen = new Set<string>()
  const push = (reason: string) => {
    if (!seen.has(reason)) {
      seen.add(reason)
      reasons.push(reason)
    }
  }
  for (const mod of def.modifiers) {
    if (targetKind === 'enemy' && PLAYER_ONLY_MODIFIERS.has(mod.kind)) {
      push(`状态「${def.name}」包含玩家专属属性「${STATUS_MODIFIER_ZH[mod.kind]}」，无法应用到敌人`)
    } else if (targetKind === 'player' && ENEMY_ONLY_MODIFIERS.has(mod.kind)) {
      push(`状态「${def.name}」包含敌人专属属性「${STATUS_MODIFIER_ZH[mod.kind]}」，无法应用到玩家`)
    }
  }
  for (const trigger of def.triggers) {
    if (trigger.triggerMode === 'threshold' && trigger.threshold) {
      const metric = trigger.threshold.metric
      if (targetKind === 'enemy' && PLAYER_ONLY_METRICS.has(metric)) {
        push(`状态「${def.name}」的阈值触发包含玩家专属属性「${STATUS_THRESHOLD_METRIC_ZH[metric]}」，无法应用到敌人`)
      } else if (targetKind === 'player' && ENEMY_ONLY_METRICS.has(metric)) {
        push(`状态「${def.name}」的阈值触发包含敌人专属属性「${STATUS_THRESHOLD_METRIC_ZH[metric]}」，无法应用到玩家`)
      }
    }
    for (const block of trigger.blocks) {
      if (block.kind === 'modify_resource' && block.target === 'self') {
        const resLabel = PLAYER_ONLY_RESOURCES[block.resource]
        if (targetKind === 'enemy' && resLabel) {
          push(`状态「${def.name}」包含玩家专属属性「${resLabel}」，无法应用到敌人`)
        }
      }
    }
  }
  return reasons
}

export function validateStatusTargetCompatibility(
  def: RoomStatusDef,
  targetKind: StatusTargetScope,
): { ok: true } | { ok: false; reason: string } {
  if (BUILTIN_STATUS_ID_SET.has(def.id)) return { ok: true }
  const fieldReasons = collectStatusTargetIncompatibilities(def, targetKind)
  if (fieldReasons.length > 0) {
    return { ok: false, reason: fieldReasons[0] }
  }
  if (def.targetScope !== undefined && def.targetScope !== targetKind) {
    return {
      ok: false,
      reason: `状态「${def.name}」仅适用于${STATUS_TARGET_SCOPE_ZH[def.targetScope]}，无法应用到${STATUS_TARGET_SCOPE_ZH[targetKind]}`,
    }
  }
  return { ok: true }
}

export function compareThreshold(actual: number, op: StatusThresholdOp, target: number): boolean {
  switch (op) {
    case '<=': return actual <= target
    case '<': return actual < target
    case '=': return actual === target
    case '>=': return actual >= target
    case '>': return actual > target
  }
}

export interface EffectiveEnemyResult {
  difficulty: EffectiveStatDetail
  majorThreshold: EffectiveStatDetail
  severeThreshold: EffectiveStatDetail
  attackModifier: EffectiveStatDetail
  damageBonus: { total: number; contributions: StatContribution[] }
  flags: ResolvedActorStatusModifiers['flags']
  flagSources: ResolvedActorStatusModifiers['flagSources']
}

export function computeEffectiveEnemy(
  enemy: { difficulty?: number; majorThreshold?: number; severeThreshold?: number; attackModifier?: number },
  actorKey: ActorKey,
  activeStatuses: readonly ActorStatus[],
  enabled: boolean,
  statusDefs?: readonly RoomStatusDef[],
): EffectiveEnemyResult {
  const resolved = resolveActorStatusModifiers(actorKey, activeStatuses, enabled, statusDefs)
  const attackRollBonus = resolved.rollBonus.forScope('weapon')
  const combinedAttack = {
    total: resolved.numeric.attackModifier.total + attackRollBonus.total,
    contributions: [...resolved.numeric.attackModifier.contributions, ...attackRollBonus.contributions],
  }
  return {
    difficulty: buildStatDetail(parseNumericStat(enemy.difficulty), resolved.numeric.difficulty, 0),
    majorThreshold: buildStatDetail(parseNumericStat(enemy.majorThreshold), resolved.numeric.majorThreshold, 0),
    severeThreshold: buildStatDetail(parseNumericStat(enemy.severeThreshold), resolved.numeric.severeThreshold, 0),
    attackModifier: buildStatDetail(parseNumericStat(enemy.attackModifier), combinedAttack),
    damageBonus: resolved.numeric.damageBonus,
    flags: resolved.flags,
    flagSources: resolved.flagSources,
  }
}
