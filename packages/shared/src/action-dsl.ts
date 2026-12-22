import type { CharacterAttribute } from './character-panel'
import { VFX_BY_ID, isOneShotVfxId, isValidHexColor, type VfxId } from './vfx-catalog'
import { MAP_SIZE, type MapPoint } from './room-map'
import {
  ACTION_ADVANTAGE_ZH,
  ACTION_DAMAGE_TYPE_ZH,
  ACTION_DYNAMIC_STAT_ZH,
  ACTION_DIFFICULTY_ZH,
  ACTION_MODE_ZH,
  ACTION_OUTCOME_ZH,
  ACTION_POLARITY_ZH,
  ACTION_RANGE_ZH,
  ACTION_RESOURCE_ZH,
  ACTION_STATUS_ZH,
  ACTION_TRAIT_ZH,
  termZh,
} from './action-terms-zh'

export type ActorRef = { kind: 'character'; name: string; generation?: number; tokenId?: string } | { kind: 'enemy'; instanceId: string; enemyName?: string; tokenId?: string }
export type ActorKey = `pc:${string}` | `enemy:${string}`
export const toActorKey = (ref: ActorRef): ActorKey => ref.kind === 'character' ? `pc:${ref.name}` : `enemy:${ref.instanceId}`
export type StatusPolarity = 'buff' | 'debuff' | 'neutral'
export type StatusExpiry = 'manual' | 'on_next_roll' | 'on_hp_cleared' | 'end_of_scene'
export type StatusClearOn = 'manual' | 'scene_start' | 'scene_end' | 'spotlight_start' | 'spotlight_end' | 'on_roll' | 'short_rest' | 'long_rest' | 'any_rest'
export type StatusEffectKind = 'grant_advantage_against' | 'impose_disadvantage_against' | 'resistance_physical' | 'resistance_magic' | 'prevent_movement' | 'evasion_mod'
export interface StatusEffect { kind: StatusEffectKind; value?: number }
export interface ActorStatus {
  id: string
  actorKey: ActorKey
  statusId: string
  label: string
  polarity: StatusPolarity
  stacks: number
  visibility: 'public' | 'gm_only'
  expiresOn: StatusExpiry
  clearOn?: StatusClearOn
  remainingCount?: number
  reminderText?: string
  sourceTokenId?: string
  effects?: StatusEffect[]
  createdAt?: string
}
export const BUILTIN_STATUS_PRESETS = [
  { statusId: 'vulnerable', label: '脆弱', polarity: 'debuff', effects: [{ kind: 'grant_advantage_against' }] },
  { statusId: 'restrained', label: '束缚', polarity: 'debuff', effects: [{ kind: 'prevent_movement' }] },
  { statusId: 'hidden', label: '隐匿', polarity: 'neutral', effects: [{ kind: 'impose_disadvantage_against' }] },
] as const
export type ActionRange = 'self' | 'melee' | 'very_close' | 'close' | 'far' | 'very_far'
export type MoveRangeBand = 'melee' | 'very_close' | 'close' | 'far'
export const MOVE_RANGE_RADIUS: Record<MoveRangeBand, number> = { melee: 1, very_close: 3, close: 6, far: 12 }
export type DynamicStatRef = CharacterAttribute | 'proficiency' | 'spellcast'
export interface DynamicStatExpr { kind: 'stat'; stat: DynamicStatRef; offset?: number; min?: number; max?: number }
export type DynamicInt = number | DynamicStatExpr
export type ActionResourceKind = 'hope' | 'fear' | 'stress' | 'armor' | 'hp' | 'indicator'
export type ActionCondition =
  | { kind: 'last_roll'; outcome: 'hit' | 'miss' | 'critical' | 'hope' | 'fear' | 'reaction_fail' | 'reaction_success' }
  | { kind: 'has_status'; target: 'self' | 'target'; statusId: string; negated?: boolean }
  | { kind: 'hp_check'; target: 'self' | 'target'; op: 'gte_half' | 'full' | 'not_full' | 'gte'; value?: number }
  | { kind: 'resource_check'; target: 'self' | 'room'; resource: 'hope' | 'fear' | 'indicator'; indicatorName?: string; op: 'gte' | 'lte'; value: number }
export interface DamageConditionalBonus { id: string; condition?: ActionCondition; formula: string; scaleByProficiency?: boolean; scaleByStat?: DynamicStatRef | null; label?: string }
export type ActionBlock =
  | { kind: 'play_vfx'; id: string; fxId: VfxId; anchor: 'self' | 'selected_target' | 'line' | 'map_point'; targetMode?: 'first' | 'each'; point?: MapPoint; color?: string; scale?: number; speed?: number }
  | { kind: 'pay_resource'; id: string; actor: 'self' | 'room'; resource: ActionResourceKind; indicatorName?: string; amount: DynamicInt; onInsufficient?: 'warn' | 'abort' }
  | { kind: 'select_targets'; id: string; mode: 'self' | 'single' | 'multi' | 'area_around_self' | 'area_around_target'; faction: 'enemy' | 'ally' | 'any'; range: ActionRange; aoeRadius?: ActionRange; maxCount?: DynamicInt }
  | { kind: 'roll_action_check'; id: string; trait: 'primary_weapon' | 'secondary_weapon' | 'spellcast' | CharacterAttribute; modifier?: DynamicInt; advantage: 'auto' | 'normal' | 'advantage' | 'disadvantage'; difficulty?: number | 'target_defense' }
  | { kind: 'request_reaction_roll'; id: string; trait: CharacterAttribute; difficulty: number | 'last_roll_total' }
  | { kind: 'deal_damage'; id: string; formula: string; useWeapon?: 'primary' | 'secondary' | null; scaleByProficiency?: boolean; scaleByStat?: DynamicStatRef | null; damageType: 'physical' | 'magic'; bypassArmor?: boolean; halfDamage?: boolean; dropLowest?: boolean; serrated?: boolean; brutal?: boolean; mode?: 'normal_threshold' | 'direct_hp_marks'; conditionalBonuses?: DamageConditionalBonus[] }
  | { kind: 'modify_resource'; id: string; target: 'self' | 'targets'; resource: 'hp' | 'stress' | 'armor' | 'hope' | 'fear' | 'indicator'; indicatorName?: string; mode: 'heal' | 'mark' | 'add' | 'subtract'; amount: DynamicInt }
  | { kind: 'apply_status'; id: string; target: 'self' | 'targets'; statusId: string; label: string; polarity: StatusPolarity; stacks?: DynamicInt; visibility?: 'public' | 'gm_only'; expiresOn: StatusExpiry; effects?: StatusEffect[] }
  | { kind: 'remove_status'; id: string; target: 'self' | 'targets'; statusId?: string; clearPolarity?: StatusPolarity; stacks?: number }
  | { kind: 'if_else'; id: string; condition: ActionCondition; thenBlocks: ActionBlock[]; elseBlocks?: ActionBlock[] }
  | { kind: 'prompt_choice'; id: string; title: string; skippable?: boolean; skipLabel?: string; options: Array<{ id: string; label: string; blocks: ActionBlock[] }> }
  | { kind: 'move_token'; id: string; target: 'self' | 'targets'; direction: 'knockback' | 'pull'; distanceMode?: 'cells' | 'to_range'; cells?: number; targetRange?: MoveRangeBand; collision?: 'pass_through' | 'stop' }
  | { kind: 'move_token'; id: string; target: 'area'; direction: 'knockback' | 'pull'; range: MoveRangeBand; faction?: 'all' | 'ally' | 'enemy'; collision?: 'pass_through' | 'stop'; distanceMode?: 'cells' | 'to_range'; cells?: number; targetRange?: MoveRangeBand }
  | { kind: 'adjust_clock'; id: string; clockName: string; mode: 'create' | 'tick' | 'reset' | 'delete'; delta?: DynamicInt; max?: DynamicInt }
  | { kind: 'broadcast_log'; id: string; title?: string; text: string; tag?: string }
export interface ActionScript { schemaVersion: 1; id: string; name: string; description?: string; scope: 'any' | 'character' | 'enemy'; equipped: boolean; range?: ActionRange; tags?: string[]; trigger: { kind: 'on_manual_cast' }; body: ActionBlock[] }
export const MAX_BLOCKS = 60
export const MAX_DEPTH = 3
export const MAX_ACTIONS_PER_CHARACTER = 64
export const MAX_ACTION_PACK_BYTES = 128 * 1024
const identifier = /^[\w-]{1,128}$/
const enums = <T extends string>(value: unknown, options: readonly T[]): value is T => options.includes(value as T)
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const str = (value: unknown, max: number, min = 1): value is string => typeof value === 'string' && value.trim().length >= min && value.length <= max
const int = (value: unknown, min: number, max: number): value is number => Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max
const traits = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'] as const
const dynamicStats = [...traits, 'proficiency', 'spellcast'] as const
export function effectiveDamageScaleStat(block: { scaleByProficiency?: boolean; scaleByStat?: DynamicStatRef | null }): DynamicStatRef | null {
  if (block.scaleByStat !== undefined) return block.scaleByStat
  return block.scaleByProficiency ? 'proficiency' : null
}
const dynamicIntValid = (value: unknown, min: number, max: number): boolean => int(value, min, max) || record(value) && value.kind === 'stat' && enums(value.stat, dynamicStats) && (value.offset === undefined || int(value.offset, -20, 20)) && (value.min === undefined || int(value.min, -99, 99)) && (value.max === undefined || int(value.max, -99, 99)) && (value.min === undefined || value.max === undefined || (value.min as number) <= (value.max as number))
export function diceFormulaValid(formula: unknown): formula is string {
  if (!str(formula, 80)) return false
  const compact = formula.replace(/\s+/g, '').toLowerCase()
  if (!/^(?:\d{1,2}d(?:4|6|8|10|12|20|100)|\d{1,4})(?:\+\d{1,2}d(?:4|6|8|10|12|20|100)|[+-]\d{1,3})*$/.test(compact)) return false
  const counts = new Map<string, number>()
  for (const match of compact.matchAll(/(\d+)d(\d+)/g)) {
    const count = (counts.get(match[2]) ?? 0) + Number(match[1])
    if (count > 20) return false
    counts.set(match[2], count)
  }
  return true
}
const ranges = ['self', 'melee', 'very_close', 'close', 'far', 'very_far'] as const
const aoeRanges = ['melee', 'very_close', 'close', 'far'] as const
const polarity = ['buff', 'debuff', 'neutral'] as const
const expiry = ['manual', 'on_next_roll', 'on_hp_cleared', 'end_of_scene'] as const
const clearOnValues = ['manual', 'scene_start', 'scene_end', 'spotlight_start', 'spotlight_end', 'on_roll', 'short_rest', 'long_rest', 'any_rest'] as const
const effectKinds = ['grant_advantage_against', 'impose_disadvantage_against', 'resistance_physical', 'resistance_magic', 'prevent_movement', 'evasion_mod'] as const
const effectsValid = (value: unknown) => value === undefined || Array.isArray(value) && value.length <= 8 && value.every(e => record(e) && enums(e.kind, effectKinds) && (e.value === undefined || int(e.value, -99, 99)))
export function removeStatusStacks(statuses: readonly ActorStatus[], command: {
  actorKey: ActorKey; id?: string; statusId?: string; clearPolarity?: StatusPolarity; stacks?: number
}): ActorStatus[] {
  return statuses.flatMap(item => {
    if (item.actorKey !== command.actorKey || (command.id !== undefined && item.id !== command.id) ||
        (command.statusId !== undefined && item.statusId !== command.statusId) ||
        (command.clearPolarity !== undefined && item.polarity !== command.clearPolarity)) return [item]
    return command.stacks && item.stacks > command.stacks ? [{ ...item, stacks: item.stacks - command.stacks }] : []
  })
}

export function validateActorStatus(input: unknown): ActorStatus {
  if (
    !record(input) || !str(input.id, 128) || !identifier.test(input.id) ||
    !str(input.actorKey, 128) || !/^(pc|enemy):[^:]{1,120}$/.test(input.actorKey) ||
    !str(input.statusId, 64) || !str(input.label, 64) || !enums(input.polarity, polarity) ||
    !int(input.stacks, 1, 99) || !enums(input.visibility, ['public', 'gm_only']) ||
    !enums(input.expiresOn, expiry) || !effectsValid(input.effects) ||
    (input.clearOn !== undefined && !enums(input.clearOn, clearOnValues)) ||
    (input.remainingCount !== undefined && !int(input.remainingCount, 1, 20)) ||
    (input.reminderText !== undefined && !str(input.reminderText, 160, 0)) ||
    (input.sourceTokenId !== undefined && (!str(input.sourceTokenId, 128) || !identifier.test(input.sourceTokenId)))
  ) throw new Error('INVALID_STATUS')
  return input as unknown as ActorStatus
}
export type StatusTriggerBlock = Extract<ActionBlock, { kind: 'deal_damage' | 'modify_resource' | 'adjust_clock' }>
export function validateStatusTriggerBlock(input: unknown): StatusTriggerBlock {
  if (!record(input) || !str(input.id, 128) || !identifier.test(input.id)) throw new Error('INVALID_STATUS_TRIGGER_BLOCK')
  const b = input
  let valid = false
  switch (b.kind) {
    case 'deal_damage':
      valid = diceFormulaValid(b.formula) && enums(b.damageType, ['physical', 'magic']) &&
        (b.useWeapon === undefined || b.useWeapon === null || enums(b.useWeapon, ['primary', 'secondary'])) &&
        (b.scaleByProficiency === undefined || typeof b.scaleByProficiency === 'boolean') &&
        (b.scaleByStat === undefined || b.scaleByStat === null || enums(b.scaleByStat, dynamicStats)) &&
        (b.bypassArmor === undefined || typeof b.bypassArmor === 'boolean') &&
        (b.halfDamage === undefined || typeof b.halfDamage === 'boolean') &&
        (b.dropLowest === undefined || typeof b.dropLowest === 'boolean') && (b.serrated === undefined || typeof b.serrated === 'boolean') && (b.brutal === undefined || typeof b.brutal === 'boolean') &&
        (b.mode === undefined || enums(b.mode, ['normal_threshold', 'direct_hp_marks'])) &&
        (b.conditionalBonuses === undefined || Array.isArray(b.conditionalBonuses) && b.conditionalBonuses.length <= 4 && b.conditionalBonuses.every(bonus => record(bonus) && str(bonus.id, 128) && identifier.test(bonus.id) && diceFormulaValid(bonus.formula) && (bonus.condition === undefined || conditionValid(bonus.condition)) && (bonus.scaleByProficiency === undefined || typeof bonus.scaleByProficiency === 'boolean') && (bonus.scaleByStat === undefined || bonus.scaleByStat === null || enums(bonus.scaleByStat, dynamicStats)) && (bonus.label === undefined || str(bonus.label, 32))))
      break
    case 'modify_resource':
      valid = enums(b.target, ['self', 'targets']) && enums(b.resource, ['hp', 'stress', 'armor', 'hope', 'fear', 'indicator']) &&
        enums(b.mode, ['heal', 'mark', 'add', 'subtract']) && dynamicIntValid(b.amount, 1, 99) &&
        (b.resource !== 'indicator' || str(b.indicatorName, 32))
      break
    case 'adjust_clock':
      valid = str(b.clockName, 60) && enums(b.mode, ['create', 'tick', 'reset', 'delete']) &&
        (b.delta === undefined || dynamicIntValid(b.delta, -12, 12)) &&
        (b.max === undefined || dynamicIntValid(b.max, 2, 12))
      break
  }
  if (!valid) throw new Error('INVALID_STATUS_TRIGGER_BLOCK')
  return input as unknown as StatusTriggerBlock
}
function conditionValid(c: unknown): boolean {
  if (!record(c)) return false
  switch (c.kind) {
    case 'last_roll': return enums(c.outcome, ['hit','miss','critical','hope','fear','reaction_fail','reaction_success'])
    case 'has_status': return enums(c.target, ['self','target']) && str(c.statusId, 64) && (c.negated === undefined || typeof c.negated === 'boolean')
    case 'hp_check': return enums(c.target, ['self','target']) && enums(c.op, ['gte_half','full','not_full','gte']) && (c.op !== 'gte' || int(c.value, 0, 99))
    case 'resource_check': return enums(c.target, ['self','room']) && enums(c.resource, ['hope','fear','indicator']) && enums(c.op, ['gte','lte']) && int(c.value, 0, 999) && (c.resource !== 'indicator' || str(c.indicatorName, 32))
    default: return false
  }
}
export function validateActionScript(input: unknown): ActionScript {
  if (!record(input) || input.schemaVersion !== 1 || !str(input.id, 128) || !identifier.test(input.id) || !str(input.name, 48) || (input.description !== undefined && !str(input.description, 240, 0)) || !enums(input.scope, ['any','character','enemy']) || typeof input.equipped !== 'boolean' || (input.range !== undefined && !enums(input.range, ranges)) || (input.tags !== undefined && (!Array.isArray(input.tags) || input.tags.length > 12 || input.tags.some(t => !str(t, 32)))) || !record(input.trigger) || input.trigger.kind !== 'on_manual_cast' || !Array.isArray(input.body)) throw new Error('INVALID_ACTION')
  let count = 0
  const blocks = (items: unknown[], depth: number): void => {
    if (depth > MAX_DEPTH) throw new Error('ACTION_DEPTH_LIMIT')
    for (const item of items) {
      if (++count > MAX_BLOCKS) throw new Error('ACTION_BLOCK_LIMIT')
      if (!record(item) || !str(item.id, 128) || !identifier.test(item.id)) throw new Error('INVALID_ACTION_BLOCK')
      const b = item
      let valid = false
      switch (b.kind) {
        case 'pay_resource': valid = enums(b.actor,['self','room']) && enums(b.resource,['hope','fear','stress','armor','hp','indicator']) && dynamicIntValid(b.amount,1,99) && (b.onInsufficient === undefined || enums(b.onInsufficient,['warn','abort'])) && (b.resource !== 'indicator' || str(b.indicatorName,32)); break
        case 'select_targets': valid = enums(b.mode,['self','single','multi','area_around_self','area_around_target']) && enums(b.faction,['enemy','ally','any']) && enums(b.range,ranges) && (b.aoeRadius === undefined || enums(b.aoeRadius,aoeRanges)) && (b.maxCount === undefined || dynamicIntValid(b.maxCount,1,12)); break
        case 'roll_action_check': valid = enums(b.trait,['primary_weapon','secondary_weapon','spellcast',...traits]) && enums(b.advantage,['auto','normal','advantage','disadvantage']) && (b.modifier === undefined || dynamicIntValid(b.modifier,-99,99)) && (b.difficulty === undefined || b.difficulty === 'target_defense' || int(b.difficulty,0,99)); break
        case 'request_reaction_roll': valid = enums(b.trait,traits) && (b.difficulty === 'last_roll_total' || int(b.difficulty,0,99)); break
        case 'deal_damage': valid = diceFormulaValid(b.formula) && enums(b.damageType,['physical','magic']) && (b.useWeapon === undefined || b.useWeapon === null || enums(b.useWeapon,['primary','secondary'])) && (b.scaleByProficiency === undefined || typeof b.scaleByProficiency === 'boolean') && (b.scaleByStat === undefined || b.scaleByStat === null || enums(b.scaleByStat,dynamicStats)) && (b.bypassArmor === undefined || typeof b.bypassArmor === 'boolean') && (b.halfDamage === undefined || typeof b.halfDamage === 'boolean') && (b.dropLowest === undefined || typeof b.dropLowest === 'boolean') && (b.serrated === undefined || typeof b.serrated === 'boolean') && (b.brutal === undefined || typeof b.brutal === 'boolean') && (b.mode === undefined || enums(b.mode,['normal_threshold','direct_hp_marks'])) && (b.conditionalBonuses === undefined || Array.isArray(b.conditionalBonuses) && b.conditionalBonuses.length <= 4 && b.conditionalBonuses.every(bonus => record(bonus) && str(bonus.id,128) && identifier.test(bonus.id) && diceFormulaValid(bonus.formula) && (bonus.condition === undefined || conditionValid(bonus.condition)) && (bonus.scaleByProficiency === undefined || typeof bonus.scaleByProficiency === 'boolean') && (bonus.scaleByStat === undefined || bonus.scaleByStat === null || enums(bonus.scaleByStat,dynamicStats)) && (bonus.label === undefined || str(bonus.label,32)))); break
        case 'modify_resource': valid = enums(b.target,['self','targets']) && enums(b.resource,['hp','stress','armor','hope','fear','indicator']) && enums(b.mode,['heal','mark','add','subtract']) && dynamicIntValid(b.amount,1,99) && (b.resource !== 'indicator' || str(b.indicatorName,32)); break
        case 'apply_status': valid = enums(b.target,['self','targets']) && str(b.statusId,64) && str(b.label,64) && enums(b.polarity,polarity) && enums(b.expiresOn,expiry) && (b.stacks === undefined || dynamicIntValid(b.stacks,1,99)) && (b.visibility === undefined || enums(b.visibility,['public','gm_only'])) && effectsValid(b.effects); break
        case 'remove_status': valid = enums(b.target,['self','targets']) && (b.statusId !== undefined || b.clearPolarity !== undefined) && (b.statusId === undefined || str(b.statusId,64)) && (b.clearPolarity === undefined || enums(b.clearPolarity,polarity)) && (b.stacks === undefined || int(b.stacks,1,99)); break
        case 'if_else': valid = conditionValid(b.condition) && Array.isArray(b.thenBlocks) && (b.elseBlocks === undefined || Array.isArray(b.elseBlocks)); if (valid) { blocks(b.thenBlocks as unknown[],depth+1); if (b.elseBlocks) blocks(b.elseBlocks as unknown[],depth+1) } break
        case 'prompt_choice': valid = str(b.title,80) && (b.skippable === undefined || typeof b.skippable === 'boolean') && (b.skipLabel === undefined || str(b.skipLabel,32)) && Array.isArray(b.options) && b.options.length >= (b.skippable === true ? 1 : 2) && b.options.length <= 4 && b.options.every(o => record(o) && str(o.id,128) && identifier.test(o.id) && o.id !== '__skip__' && str(o.label,64) && Array.isArray(o.blocks)); if (valid) for (const o of b.options as Array<{blocks: unknown[]}>) blocks(o.blocks,depth+1); break
        case 'move_token': { const mode = b.distanceMode ?? 'cells'; const distanceValid = mode === 'to_range' ? enums(b.targetRange,aoeRanges) && b.cells === undefined : mode === 'cells' && b.targetRange === undefined && (b.target === 'area' ? b.cells === undefined || int(b.cells,1,30) : int(b.cells,1,30)); valid = enums(b.direction,['knockback','pull']) && (b.distanceMode === undefined || enums(b.distanceMode,['cells','to_range'])) && (b.collision === undefined || enums(b.collision,['pass_through','stop'])) && distanceValid && (b.target === 'targets' || b.target === 'self' || b.target === 'area' && enums(b.range,aoeRanges) && (b.faction === undefined || enums(b.faction,['all','ally','enemy']))); break }
        case 'adjust_clock': valid = str(b.clockName,60) && enums(b.mode,['create','tick','reset','delete']) && (b.delta === undefined || dynamicIntValid(b.delta,-12,12)) && (b.max === undefined || dynamicIntValid(b.max,2,12)); break
        case 'broadcast_log': valid = str(b.text,1000) && (b.title === undefined || str(b.title,80)) && (b.tag === undefined || str(b.tag,32)); break
        case 'play_vfx': {
          const spatial = VFX_BY_ID[b.fxId as VfxId]?.spatial
          const isDirectional = spatial === 'line' || spatial === 'cone'
          valid = isOneShotVfxId(b.fxId) && enums(b.anchor, ['self', 'selected_target', 'line', 'map_point']) &&
            (b.targetMode === undefined || (b.anchor === 'selected_target' || b.anchor === 'line') && enums(b.targetMode, ['first', 'each'])) &&
            (b.point === undefined && b.anchor !== 'map_point' || b.anchor === 'map_point' && Array.isArray(b.point) && b.point.length === 2 && b.point.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= MAP_SIZE)) &&
            (b.color === undefined || isValidHexColor(b.color)) && (b.scale === undefined || typeof b.scale === 'number' && Number.isFinite(b.scale) && b.scale >= 0.25 && b.scale <= 3) &&
            (b.speed === undefined || typeof b.speed === 'number' && Number.isFinite(b.speed) && b.speed >= 0.25 && b.speed <= 3) &&
            (!isDirectional || b.anchor !== 'self') &&
            (isDirectional || b.anchor !== 'line')
          break
        }
      }
      if (!valid) throw new Error('INVALID_ACTION_BLOCK')
    }
  }
  blocks(input.body,0)
  return input as unknown as ActionScript
}
export function validateActionPackJson(input: unknown): ActionScript[] {
  if (!Array.isArray(input) || input.length > MAX_ACTIONS_PER_CHARACTER) throw new Error('INVALID_ACTION_PACK')
  const actions = input.map(validateActionScript)
  if (new Set(actions.map(a => a.id)).size !== actions.length || new TextEncoder().encode(JSON.stringify(actions)).length > MAX_ACTION_PACK_BYTES) throw new Error('INVALID_ACTION_PACK')
  return actions
}
export function renderDynamicIntZh(value: DynamicInt): string {
  return typeof value === 'number'
    ? String(value)
    : `${termZh(ACTION_DYNAMIC_STAT_ZH, value.stat)}${value.offset ? `${value.offset > 0 ? '+' : ''}${value.offset}` : ''}${value.min !== undefined ? `（至少 ${value.min}）` : ''}`
}
export function renderActionSummaryZh(script: ActionScript): string[] {
  const lines: string[] = []
  const resourceName = (resource: ActionResourceKind, indicatorName?: string) =>
    resource === 'indicator' ? (indicatorName || ACTION_RESOURCE_ZH.indicator) : termZh(ACTION_RESOURCE_ZH, resource)
  const conditionLabel = (c: ActionCondition): string => {
    if (c.kind === 'last_roll') return `上次掷骰为${termZh(ACTION_OUTCOME_ZH, c.outcome)}`
    if (c.kind === 'has_status') return `${c.target === 'self' ? '自身' : '目标'}${c.negated ? '不具有' : '具有'}「${termZh(ACTION_STATUS_ZH, c.statusId)}」状态`
    if (c.kind === 'hp_check') return `${c.target === 'self' ? '自身' : '目标'}生命${c.op === 'full' ? '已满' : c.op === 'not_full' ? '未满' : c.op === 'gte_half' ? '不少于一半' : `不少于 ${c.value ?? 0}`}`
    return `${c.target === 'room' ? '房间' : '自身'}${resourceName(c.resource, c.indicatorName)}${c.op === 'gte' ? '不少于' : '不超过'} ${c.value}`
  }
  const walk = (items: ActionBlock[], prefix = '', continuation = false): void => { items.forEach((b, index) => {
    const last = index === items.length - 1 && !continuation
    const branch = `${prefix}${last ? '└─ ' : '├─ '}`
    const childPrefix = `${prefix}${last ? '   ' : '│  '}`
    const text = (() => { switch (b.kind) {
      case 'pay_resource': return `支付${renderDynamicIntZh(b.amount)}点${resourceName(b.resource, b.indicatorName)}`
      case 'select_targets': {
        const rangeLabel = termZh(ACTION_RANGE_ZH, b.range)
        if (b.mode === 'self') return `选择自身（${rangeLabel}）`
        const factionLabel = b.faction === 'enemy' ? '敌方' : b.faction === 'ally' ? '友方' : '任意'
        if (b.mode === 'area_around_target') {
          const aoeLabel = termZh(ACTION_RANGE_ZH, b.aoeRadius ?? 'very_close')
          return `选择目标及其${aoeLabel}范围内的${factionLabel}目标（施法射程：${rangeLabel}）`
        }
        const modeLabel = b.mode === 'area_around_self' ? '自身周围' : b.mode === 'single' ? '一名' : '多名'
        const maxPart = b.mode !== 'single' && b.maxCount !== undefined ? `，最多 ${renderDynamicIntZh(b.maxCount)} 个` : ''
        return `选择${modeLabel}${factionLabel}目标（${rangeLabel}${maxPart}）`
      }
      case 'roll_action_check': {
        const traitLabel = termZh(ACTION_TRAIT_ZH, b.trait)
        const advText = b.advantage !== 'auto' ? termZh(ACTION_ADVANTAGE_ZH, b.advantage) : ''
        const modText = b.modifier === undefined || b.modifier === 0 ? '' : typeof b.modifier === 'number' ? (b.modifier > 0 ? `+${b.modifier}` : String(b.modifier)) : `+${renderDynamicIntZh(b.modifier)}`
        const qualifiers = [advText, modText].filter(Boolean).join('，')
        const qualLabel = qualifiers ? `（${qualifiers}）` : ''
        const diffLabel = b.difficulty === undefined
          ? ''
          : `，难度${typeof b.difficulty === 'number' ? b.difficulty : termZh(ACTION_DIFFICULTY_ZH, b.difficulty)}`
        return `进行${traitLabel}动作检定${qualLabel}${diffLabel}`
      }
      case 'request_reaction_roll': {
        const traitLabel = termZh(ACTION_TRAIT_ZH, b.trait)
        const diffLabel = typeof b.difficulty === 'number' ? b.difficulty : termZh(ACTION_DIFFICULTY_ZH, b.difficulty)
        return `请目标进行${traitLabel}反应掷骰，难度${diffLabel}`
      }
      case 'deal_damage': {
        const weaponPrefix = b.useWeapon === 'primary' ? `主手武器（${b.formula}）` : b.useWeapon === 'secondary' ? `副手武器（${b.formula}）` : b.formula
        const scaleStat = effectiveDamageScaleStat(b)
        const mods = [
          scaleStat ? `按${termZh(ACTION_DYNAMIC_STAT_ZH, scaleStat)}缩放` : '',
          b.bypassArmor ? '无视护甲' : '',
          b.halfDamage ? '减半' : '',
          b.dropLowest ? '额外掷1弃最小' : '',
          b.serrated ? '锯齿' : '',
          b.brutal ? '残暴' : '',
          b.mode === 'direct_hp_marks' ? '直接标记生命' : '',
        ].filter(Boolean)
        const modLabel = mods.length ? `（${mods.join('、')}）` : ''
        const bonusText = (b.conditionalBonuses ?? []).map(bonus => {
          const bonusScale = effectiveDamageScaleStat(bonus)
          return `；${bonus.condition ? `若${conditionLabel(bonus.condition)}，` : ''}额外造成${bonus.formula}伤害${bonusScale ? `（按${termZh(ACTION_DYNAMIC_STAT_ZH, bonusScale)}缩放）` : ''}`
        }).join('')
        return `造成${weaponPrefix}${termZh(ACTION_DAMAGE_TYPE_ZH, b.damageType)}伤害${modLabel}${bonusText}`
      }
      case 'modify_resource': return `${b.target === 'self' ? '自身' : '目标'}${termZh(ACTION_MODE_ZH, b.mode)}${renderDynamicIntZh(b.amount)}点${resourceName(b.resource, b.indicatorName)}`
      case 'apply_status': {
        const label = b.label || termZh(ACTION_STATUS_ZH, b.statusId)
        return `施加${label}状态${b.stacks !== undefined && b.stacks !== 1 ? `（${renderDynamicIntZh(b.stacks)}层）` : ''}`
      }
      case 'remove_status': {
        const what = b.statusId
          ? termZh(ACTION_STATUS_ZH, b.statusId)
          : b.clearPolarity
            ? `全部${termZh(ACTION_POLARITY_ZH, b.clearPolarity)}`
            : ''
        return `移除${what}状态`
      }
      case 'move_token': {
        const distance = b.distanceMode === 'to_range' ? `至${termZh(ACTION_RANGE_ZH, b.targetRange!)}` : b.cells === undefined ? b.direction === 'knockback' ? '至范围外' : '至身边' : ` ${b.cells} 格`
        const stopSuffix = b.collision === 'stop' ? '（遇阻停止）' : ''
        if (b.target === 'self') {
          return `将自身${b.direction === 'pull' ? '移向目标' : '远离目标'}${distance}${stopSuffix}`
        }
        const who = b.target === 'area' ? `${termZh(ACTION_RANGE_ZH, b.range)}范围内所有${b.faction === 'enemy' ? '敌人' : b.faction === 'ally' ? '友方' : '目标'}` : '已选目标'
        return `将${who}${termZh(ACTION_MODE_ZH, b.direction)}${distance}${stopSuffix}`
      }
      case 'adjust_clock': {
        const maxLabel = b.mode === 'create' && b.max !== undefined ? `（最大 ${renderDynamicIntZh(b.max)} 格）` : ''
        const deltaLabel = b.mode === 'tick' && b.delta !== undefined ? `（变化 ${typeof b.delta === 'number' && b.delta > 0 ? `+${b.delta}` : renderDynamicIntZh(b.delta)} 格）` : ''
        return `${termZh(ACTION_MODE_ZH, b.mode)}倒计时「${b.clockName}」${maxLabel}${deltaLabel}`
      }
      case 'broadcast_log': return `${b.title ? `${b.title}：` : ''}${b.text}`
      case 'play_vfx': {
        const effect = VFX_BY_ID[b.fxId]
        const modifiers: string[] = []
        if (b.scale !== undefined) modifiers.push(`${b.scale} 倍`)
        if (b.speed !== undefined && b.speed !== 1) modifiers.push(`${b.speed} 倍速`)
        const suffix = modifiers.length ? `（${modifiers.join(' · ')}）` : ''
        if (b.anchor === 'line' || ((effect.spatial === 'line' || effect.spatial === 'cone') && b.anchor !== 'map_point')) {
          return `以连线方式播放「${effect.nameZh}」${suffix}`
        }
        if (effect.spatial === 'line' || effect.spatial === 'cone') {
          return `从自身向地图落点播放「${effect.nameZh}」${suffix}`
        }
        const origin = b.anchor === 'self' ? '自身' : b.anchor === 'map_point' ? '地图落点' : '目标'
        return `在${origin}播放「${effect.nameZh}」${suffix}`
      }
      case 'if_else': return `如果${conditionLabel(b.condition)}`
      case 'prompt_choice': return `选择：${b.title}${b.skippable ? `（可${b.skipLabel ?? '跳过'}）` : ''}`
    } })()
    lines.push(`${branch}${text}`)
    if (b.kind === 'if_else') {
      walk(b.thenBlocks, childPrefix, Boolean(b.elseBlocks?.length))
      if (b.elseBlocks?.length) {
        lines.push(`${childPrefix}└─ 否则`)
        walk(b.elseBlocks, `${childPrefix}   `)
      }
    }
    if (b.kind === 'prompt_choice') b.options.forEach((option, optionIndex) => {
      const optionLast = optionIndex === b.options.length - 1
      lines.push(`${childPrefix}${optionLast ? '└─ ' : '├─ '}${option.label}`)
      walk(option.blocks, `${childPrefix}${optionLast ? '   ' : '│  '}`)
    })
  }) }
  walk(script.body)
  return lines
}
export const PLAYER_ACTION_PRESETS: ActionScript[] = [
  {
    "schemaVersion": 1,
    "id": "preset_01_unleash_chaos",
    "name": "释放混沌",
    "description": "花费 1~3 枚「混沌」指示物对远距离目标施法，命中造成等量 d10 魔法伤害；标记 1 压力按施法属性补满混沌指示物。",
    "scope": "character",
    "equipped": false,
    "range": "far",
    "tags": ["奥秘", "Lv1"],
    "trigger": { "kind": "on_manual_cast" },
    "body": [
      {
        "kind": "prompt_choice",
        "id": "uc_choice",
        "title": "选择释放混沌方式",
        "skippable": false,
        "options": [
          {
            "id": "uc_opt_1",
            "label": "发射 1 发 (1d10)",
            "blocks": [
              { "kind": "pay_resource", "id": "uc_1_pay", "actor": "self", "resource": "indicator", "indicatorName": "混沌", "amount": 1, "onInsufficient": "abort" },
              { "kind": "select_targets", "id": "uc_1_sel", "mode": "single", "faction": "enemy", "range": "far", "maxCount": 1 },
              { "kind": "roll_action_check", "id": "uc_1_roll", "trait": "spellcast", "advantage": "auto", "difficulty": "target_defense" },
              { "kind": "if_else", "id": "uc_1_if", "condition": { "kind": "last_roll", "outcome": "hit" }, "thenBlocks": [{ "kind": "deal_damage", "id": "uc_1_dmg", "formula": "1d10", "damageType": "magic" }] }
            ]
          },
          {
            "id": "uc_opt_2",
            "label": "发射 2 发 (2d10)",
            "blocks": [
              { "kind": "pay_resource", "id": "uc_2_pay", "actor": "self", "resource": "indicator", "indicatorName": "混沌", "amount": 2, "onInsufficient": "abort" },
              { "kind": "select_targets", "id": "uc_2_sel", "mode": "single", "faction": "enemy", "range": "far", "maxCount": 1 },
              { "kind": "roll_action_check", "id": "uc_2_roll", "trait": "spellcast", "advantage": "auto", "difficulty": "target_defense" },
              { "kind": "if_else", "id": "uc_2_if", "condition": { "kind": "last_roll", "outcome": "hit" }, "thenBlocks": [{ "kind": "deal_damage", "id": "uc_2_dmg", "formula": "2d10", "damageType": "magic" }] }
            ]
          },
          {
            "id": "uc_opt_3",
            "label": "发射 3 发 (3d10)",
            "blocks": [
              { "kind": "pay_resource", "id": "uc_3_pay", "actor": "self", "resource": "indicator", "indicatorName": "混沌", "amount": 3, "onInsufficient": "abort" },
              { "kind": "select_targets", "id": "uc_3_sel", "mode": "single", "faction": "enemy", "range": "far", "maxCount": 1 },
              { "kind": "roll_action_check", "id": "uc_3_roll", "trait": "spellcast", "advantage": "auto", "difficulty": "target_defense" },
              { "kind": "if_else", "id": "uc_3_if", "condition": { "kind": "last_roll", "outcome": "hit" }, "thenBlocks": [{ "kind": "deal_damage", "id": "uc_3_dmg", "formula": "3d10", "damageType": "magic" }] }
            ]
          },
          {
            "id": "uc_opt_refill",
            "label": "标 1 压力补满混沌指示物",
            "blocks": [
              { "kind": "modify_resource", "id": "uc_refill_stress", "target": "self", "resource": "stress", "mode": "mark", "amount": 1 },
              { "kind": "modify_resource", "id": "uc_refill_indicator", "target": "self", "resource": "indicator", "indicatorName": "混沌", "mode": "add", "amount": { "kind": "stat", "stat": "spellcast", "min": 1 } }
            ]
          }
        ]
      }
    ]
  },
  {
    "schemaVersion": 1,
    "id": "preset_02_preservation_blast",
    "name": "护身爆发",
    "description": "对近战范围所有目标施法，命中者被击退至远距离并受施法属性值个 d8+3 魔法伤害。",
    "scope": "character",
    "equipped": false,
    "range": "melee",
    "tags": ["奥秘", "Lv4"],
    "trigger": { "kind": "on_manual_cast" },
    "body": [
      { "kind": "select_targets", "id": "pb_sel", "mode": "area_around_self", "faction": "any", "range": "melee" },
      { "kind": "roll_action_check", "id": "pb_roll", "trait": "spellcast", "advantage": "auto", "difficulty": "target_defense" },
      {
        "kind": "if_else",
        "id": "pb_if",
        "condition": { "kind": "last_roll", "outcome": "hit" },
        "thenBlocks": [
          { "kind": "deal_damage", "id": "pb_dmg", "formula": "1d8+3", "damageType": "magic", "scaleByStat": "spellcast" },
          { "kind": "move_token", "id": "pb_push", "target": "targets", "direction": "knockback", "distanceMode": "cells", "cells": 6 }
        ]
      }
    ]
  },
  {
    "schemaVersion": 1,
    "id": "preset_03_whirlwind",
    "name": "旋风猛袭",
    "description": "邻近武器命中造成主武器伤害；可花 1 希望横扫邻近其他敌人，造成一半伤害。",
    "scope": "character",
    "equipped": false,
    "range": "very_close",
    "tags": ["剑刃", "Lv1"],
    "trigger": { "kind": "on_manual_cast" },
    "body": [
      { "kind": "select_targets", "id": "ww_sel_1", "mode": "single", "faction": "enemy", "range": "very_close", "maxCount": 1 },
      { "kind": "roll_action_check", "id": "ww_roll", "trait": "primary_weapon", "advantage": "auto", "difficulty": "target_defense", "modifier": 0 },
      {
        "kind": "if_else",
        "id": "ww_if",
        "condition": { "kind": "last_roll", "outcome": "hit" },
        "thenBlocks": [
          { "kind": "deal_damage", "id": "ww_dmg_1", "formula": "1d8", "damageType": "physical", "useWeapon": "primary", "scaleByStat": "proficiency" },
          {
            "kind": "prompt_choice",
            "id": "ww_sweep_choice",
            "title": "是否花费 1 希望横扫邻近其他敌人",
            "skippable": true,
            "skipLabel": "跳过横扫",
            "options": [
              {
                "id": "ww_opt_sweep",
                "label": "花 1 希望旋风横扫（半伤）",
                "blocks": [
                  { "kind": "pay_resource", "id": "ww_pay", "actor": "self", "resource": "hope", "amount": 1, "onInsufficient": "abort" },
                  { "kind": "select_targets", "id": "ww_sel_2", "mode": "area_around_self", "faction": "enemy", "range": "very_close" },
                  { "kind": "deal_damage", "id": "ww_dmg_2", "formula": "1d8", "damageType": "physical", "useWeapon": "primary", "scaleByStat": "proficiency", "halfDamage": true }
                ]
              }
            ]
          }
        ]
      }
    ]
  },
  {
    "schemaVersion": 1,
    "id": "preset_04_a_soldiers_bond",
    "name": "老兵羁绊",
    "description": "每长休一次，赞美或询问盟友擅长事物后，自身与该盟友各获得 3 点希望。",
    "scope": "character",
    "equipped": false,
    "range": "very_far",
    "tags": ["剑刃", "Lv2"],
    "trigger": { "kind": "on_manual_cast" },
    "body": [
      { "kind": "select_targets", "id": "sb_sel", "mode": "single", "faction": "ally", "range": "very_far", "maxCount": 1 },
      { "kind": "modify_resource", "id": "sb_self_hope", "target": "self", "resource": "hope", "mode": "add", "amount": 3 },
      { "kind": "modify_resource", "id": "sb_ally_hope", "target": "targets", "resource": "hope", "mode": "add", "amount": 3 }
    ]
  },
  {
    "schemaVersion": 1,
    "id": "preset_05_reckless",
    "name": "鲁莽攻击",
    "description": "标记 1 点压力，使一次主手武器攻击获得优势。",
    "scope": "character",
    "equipped": false,
    "range": "melee",
    "tags": ["剑刃", "Lv2"],
    "trigger": { "kind": "on_manual_cast" },
    "body": [
      { "kind": "modify_resource", "id": "rk_stress", "target": "self", "resource": "stress", "mode": "mark", "amount": 1 },
      { "kind": "select_targets", "id": "rk_sel", "mode": "single", "faction": "enemy", "range": "melee", "maxCount": 1 },
      { "kind": "roll_action_check", "id": "rk_roll", "trait": "primary_weapon", "advantage": "advantage", "difficulty": "target_defense" },
      {
        "kind": "if_else",
        "id": "rk_if",
        "condition": { "kind": "last_roll", "outcome": "hit" },
        "thenBlocks": [
          { "kind": "deal_damage", "id": "rk_dmg", "formula": "1d8", "damageType": "physical", "useWeapon": "primary", "scaleByStat": "proficiency" }
        ]
      }
    ]
  },
  {
    "schemaVersion": 1,
    "id": "preset_06_deft_maneuvers",
    "name": "灵巧机动",
    "description": "每休一次标记 1 压力无检定冲刺至远距离；进入敌人近战并立即攻击获得 +1 命中。",
    "scope": "character",
    "equipped": false,
    "range": "far",
    "tags": ["骸骨", "Lv1"],
    "trigger": { "kind": "on_manual_cast" },
    "body": [
      { "kind": "modify_resource", "id": "dm_stress", "target": "self", "resource": "stress", "mode": "mark", "amount": 1 },
      { "kind": "select_targets", "id": "dm_sel", "mode": "single", "faction": "enemy", "range": "far", "maxCount": 1 },
      { "kind": "move_token", "id": "dm_dash", "target": "self", "direction": "pull", "distanceMode": "to_range", "targetRange": "melee" },
      { "kind": "roll_action_check", "id": "dm_roll", "trait": "primary_weapon", "advantage": "auto", "difficulty": "target_defense", "modifier": 1 },
      {
        "kind": "if_else",
        "id": "dm_if",
        "condition": { "kind": "last_roll", "outcome": "hit" },
        "thenBlocks": [
          { "kind": "deal_damage", "id": "dm_dmg", "formula": "1d8", "damageType": "physical", "useWeapon": "primary", "scaleByStat": "proficiency" }
        ]
      }
    ]
  },
  {
    "schemaVersion": 1,
    "id": "preset_07_ice_spike",
    "name": "冰刺",
    "description": "法典 Lv1（艾娃之书）：施法(12)在远距离召唤大型冰刺；若直接作武器投射，改对目标难度施法命中造成熟练值 d6 物理伤害。",
    "scope": "character",
    "equipped": false,
    "range": "far",
    "tags": ["法典", "Lv1"],
    "trigger": { "kind": "on_manual_cast" },
    "body": [
      {
        "kind": "prompt_choice",
        "id": "is_choice",
        "title": "选择冰刺用法",
        "skippable": false,
        "options": [
          {
            "id": "is_opt_attack",
            "label": "作为武器投射攻击",
            "blocks": [
              { "kind": "select_targets", "id": "is_sel", "mode": "single", "faction": "enemy", "range": "far", "maxCount": 1 },
              { "kind": "roll_action_check", "id": "is_atk_roll", "trait": "spellcast", "advantage": "auto", "difficulty": "target_defense" },
              { "kind": "if_else", "id": "is_atk_if", "condition": { "kind": "last_roll", "outcome": "hit" }, "thenBlocks": [{ "kind": "deal_damage", "id": "is_dmg", "formula": "1d6", "damageType": "physical", "scaleByStat": "proficiency" }] }
            ]
          },
          {
            "id": "is_opt_summon",
            "label": "远距离召唤冰刺（难度 12）",
            "blocks": [
              { "kind": "roll_action_check", "id": "is_sum_roll", "trait": "spellcast", "advantage": "auto", "difficulty": 12 },
              { "kind": "if_else", "id": "is_sum_if", "condition": { "kind": "last_roll", "outcome": "hit" }, "thenBlocks": [{ "kind": "broadcast_log", "id": "is_log", "text": "成功在远距离召唤大型冰刺，可用于投掷攻击或作掩体。" }] }
            ]
          }
        ]
      }
    ]
  },
  {
    "schemaVersion": 1,
    "id": "preset_08_wild_flame",
    "name": "狂野明焰",
    "description": "法典 Lv1（提法之书）：对近战范围内最多 3 名敌人施法，命中目标受到 2d6 魔法伤害并标记 1 点压力。",
    "scope": "character",
    "equipped": false,
    "range": "melee",
    "tags": ["法典", "Lv1"],
    "trigger": { "kind": "on_manual_cast" },
    "body": [
      { "kind": "select_targets", "id": "wf_sel", "mode": "multi", "faction": "enemy", "range": "melee", "maxCount": 3 },
      { "kind": "roll_action_check", "id": "wf_roll", "trait": "spellcast", "advantage": "auto", "difficulty": "target_defense" },
      {
        "kind": "if_else",
        "id": "wf_if",
        "condition": { "kind": "last_roll", "outcome": "hit" },
        "thenBlocks": [
          { "kind": "deal_damage", "id": "wf_dmg", "formula": "2d6", "damageType": "magic" },
          { "kind": "modify_resource", "id": "wf_stress", "target": "targets", "resource": "stress", "mode": "mark", "amount": 1 }
        ]
      }
    ]
  },
  {
    "schemaVersion": 1,
    "id": "preset_09_fireball",
    "name": "火球术",
    "description": "法典 Lv3（诺莱伊之书）：向极远目标施法，命中后令目标及其邻近所有生物进行难度 13 敏捷反应掷骰：失败受熟练值 d20+5 魔法伤害，成功减半。",
    "scope": "character",
    "equipped": false,
    "range": "very_far",
    "tags": ["法典", "Lv3"],
    "trigger": { "kind": "on_manual_cast" },
    "body": [
      { "kind": "select_targets", "id": "fb_sel_primary", "mode": "single", "faction": "enemy", "range": "very_far", "maxCount": 1 },
      { "kind": "roll_action_check", "id": "fb_roll", "trait": "spellcast", "advantage": "auto", "difficulty": "target_defense" },
      {
        "kind": "if_else",
        "id": "fb_hit_if",
        "condition": { "kind": "last_roll", "outcome": "hit" },
        "thenBlocks": [
          { "kind": "select_targets", "id": "fb_sel_aoe", "mode": "area_around_target", "faction": "any", "range": "very_far", "aoeRadius": "very_close" },
          { "kind": "request_reaction_roll", "id": "fb_react", "trait": "agility", "difficulty": 13 },
          {
            "kind": "if_else",
            "id": "fb_react_if",
            "condition": { "kind": "last_roll", "outcome": "reaction_fail" },
            "thenBlocks": [{ "kind": "deal_damage", "id": "fb_dmg_full", "formula": "1d20+5", "damageType": "magic", "scaleByStat": "proficiency" }],
            "elseBlocks": [{ "kind": "deal_damage", "id": "fb_dmg_half", "formula": "1d20+5", "damageType": "magic", "scaleByStat": "proficiency", "halfDamage": true }]
          }
        ]
      }
    ]
  },
  {
    "schemaVersion": 1,
    "id": "preset_10_deft_deceiver",
    "name": "欺瞒熟手",
    "description": "花费 1 点希望，在欺瞒或哄骗他人的动作检定中获得优势。",
    "scope": "character",
    "equipped": false,
    "range": "close",
    "tags": ["优雅", "Lv1"],
    "trigger": { "kind": "on_manual_cast" },
    "body": [
      { "kind": "pay_resource", "id": "dd_pay", "actor": "self", "resource": "hope", "amount": 1, "onInsufficient": "abort" },
      { "kind": "roll_action_check", "id": "dd_roll", "trait": "presence", "advantage": "advantage", "difficulty": "target_defense" }
    ]
  },
  {
    "schemaVersion": 1,
    "id": "preset_11_rain_of_blades",
    "name": "滂沱剑雨",
    "description": "花 1 希望向邻近所有敌人施法，造成熟练值 d8+2 魔法伤害；目标处于「脆弱」时额外 +1d8。",
    "scope": "character",
    "equipped": false,
    "range": "very_close",
    "tags": ["午夜", "Lv1"],
    "trigger": { "kind": "on_manual_cast" },
    "body": [
      { "kind": "pay_resource", "id": "rob_pay", "actor": "self", "resource": "hope", "amount": 1, "onInsufficient": "abort" },
      { "kind": "select_targets", "id": "rob_sel", "mode": "area_around_self", "faction": "enemy", "range": "very_close" },
      { "kind": "roll_action_check", "id": "rob_roll", "trait": "spellcast", "advantage": "auto", "difficulty": "target_defense" },
      {
        "kind": "if_else",
        "id": "rob_if",
        "condition": { "kind": "last_roll", "outcome": "hit" },
        "thenBlocks": [
          {
            "kind": "deal_damage",
            "id": "rob_dmg",
            "formula": "1d8+2",
            "damageType": "magic",
            "scaleByStat": "proficiency",
            "conditionalBonuses": [
              { "id": "rob_vuln_bonus", "formula": "1d8", "condition": { "kind": "has_status", "target": "target", "statusId": "vulnerable" }, "label": "脆弱增伤" }
            ]
          }
        ]
      }
    ]
  },
  {
    "schemaVersion": 1,
    "id": "preset_12_bolt_beacon",
    "name": "曳光信标",
    "description": "远距离施法命中后花 1 希望，造成熟练值 d8+2 魔法伤害并使目标「脆弱」发光。",
    "scope": "character",
    "equipped": false,
    "range": "far",
    "tags": ["光辉", "Lv1"],
    "trigger": { "kind": "on_manual_cast" },
    "body": [
      { "kind": "select_targets", "id": "bb_sel", "mode": "single", "faction": "enemy", "range": "far", "maxCount": 1 },
      { "kind": "roll_action_check", "id": "bb_roll", "trait": "spellcast", "advantage": "auto", "difficulty": "target_defense" },
      {
        "kind": "if_else",
        "id": "bb_if",
        "condition": { "kind": "last_roll", "outcome": "hit" },
        "thenBlocks": [
          { "kind": "pay_resource", "id": "bb_pay", "actor": "self", "resource": "hope", "amount": 1, "onInsufficient": "abort" },
          { "kind": "deal_damage", "id": "bb_dmg", "formula": "1d8+2", "damageType": "magic", "scaleByStat": "proficiency" },
          { "kind": "apply_status", "id": "bb_vuln", "target": "targets", "statusId": "vulnerable", "label": "脆弱", "polarity": "debuff", "expiresOn": "manual", "effects": [{ "kind": "grant_advantage_against" }] }
        ]
      }
    ]
  }
]
