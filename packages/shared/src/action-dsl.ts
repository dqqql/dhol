import type { CharacterAttribute } from './character-panel'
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
export type StatusEffectKind = 'grant_advantage_against' | 'impose_disadvantage_against' | 'resistance_physical' | 'resistance_magic' | 'prevent_movement' | 'evasion_mod' | 'damage_mod' | 'roll_advantage' | 'roll_disadvantage'
export interface StatusEffect { kind: StatusEffectKind; value?: number }
export interface ActorStatus { id: string; actorKey: ActorKey; statusId: string; label: string; polarity: StatusPolarity; stacks: number; visibility: 'public' | 'gm_only'; expiresOn: StatusExpiry; effects?: StatusEffect[]; createdAt?: string }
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
export type ActionResourceKind = 'hope' | 'fear' | 'meta_currency' | 'stress' | 'armor' | 'hp' | 'indicator'
export type ActionCondition =
  | { kind: 'last_roll'; outcome: 'hit' | 'miss' | 'critical' | 'hope' | 'fear' | 'reaction_fail' | 'reaction_success' }
  | { kind: 'has_status'; target: 'self' | 'target'; statusId: string; negated?: boolean }
  | { kind: 'hp_check'; target: 'self' | 'target'; op: 'gte_half' | 'full' | 'not_full' | 'gte'; value?: number }
  | { kind: 'resource_check'; target: 'self' | 'room'; resource: 'hope' | 'fear' | 'indicator'; indicatorName?: string; op: 'gte' | 'lte'; value: number }
export interface DamageConditionalBonus { id: string; condition?: ActionCondition; formula: string; scaleByProficiency?: boolean; scaleByStat?: DynamicStatRef | null; label?: string }
export type ActionBlock =
  | { kind: 'pay_resource'; id: string; actor: 'self' | 'room'; resource: ActionResourceKind; indicatorName?: string; amount: DynamicInt; onInsufficient?: 'warn' | 'abort' }
  | { kind: 'select_targets'; id: string; mode: 'self' | 'single' | 'multi' | 'area_around_self' | 'area_around_target'; faction: 'enemy' | 'ally' | 'any'; range: ActionRange; aoeRadius?: ActionRange; maxCount?: DynamicInt }
  | { kind: 'roll_action_check'; id: string; trait: 'primary_weapon' | 'secondary_weapon' | 'spellcast' | CharacterAttribute; modifier?: DynamicInt; advantage: 'auto' | 'normal' | 'advantage' | 'disadvantage'; difficulty?: number | 'target_defense' }
  | { kind: 'request_reaction_roll'; id: string; trait: CharacterAttribute; difficulty: number | 'last_roll_total' }
  | { kind: 'deal_damage'; id: string; formula: string; useWeapon?: 'primary' | 'secondary' | null; scaleByProficiency?: boolean; scaleByStat?: DynamicStatRef | null; damageType: 'physical' | 'magic'; bypassArmor?: boolean; halfDamage?: boolean; rollMode?: 'normal' | 'advantage' | 'disadvantage'; mode?: 'normal_threshold' | 'direct_hp_marks'; conditionalBonuses?: DamageConditionalBonus[] }
  | { kind: 'modify_resource'; id: string; target: 'self' | 'targets'; resource: 'hp' | 'stress' | 'armor' | 'hope' | 'fear' | 'indicator'; indicatorName?: string; mode: 'heal' | 'mark' | 'add' | 'subtract'; amount: DynamicInt }
  | { kind: 'apply_status'; id: string; target: 'self' | 'targets'; statusId: string; label: string; polarity: StatusPolarity; stacks?: DynamicInt; visibility?: 'public' | 'gm_only'; expiresOn: StatusExpiry; effects?: StatusEffect[] }
  | { kind: 'remove_status'; id: string; target: 'self' | 'targets'; statusId?: string; clearPolarity?: StatusPolarity; stacks?: number }
  | { kind: 'if_else'; id: string; condition: ActionCondition; thenBlocks: ActionBlock[]; elseBlocks?: ActionBlock[] }
  | { kind: 'prompt_choice'; id: string; title: string; skippable?: boolean; skipLabel?: string; options: Array<{ id: string; label: string; blocks: ActionBlock[] }> }
  | { kind: 'move_token'; id: string; target: 'self' | 'targets'; direction: 'knockback' | 'pull'; distanceMode?: 'cells' | 'to_range'; cells?: number; targetRange?: MoveRangeBand; collision?: 'pass_through' | 'stop' }
  | { kind: 'move_token'; id: string; target: 'area'; direction: 'knockback' | 'pull'; range: MoveRangeBand; faction?: 'all' | 'ally' | 'enemy'; collision?: 'pass_through' | 'stop'; distanceMode?: 'cells' | 'to_range'; cells?: number; targetRange?: MoveRangeBand }
  | { kind: 'adjust_clock'; id: string; clockName: string; mode: 'create' | 'tick' | 'reset' | 'delete'; delta?: DynamicInt; max?: DynamicInt }
  | { kind: 'broadcast_log'; id: string; title?: string; text: string; tag?: string }
export interface ActionScript { schemaVersion: 1; id: string; name: string; description?: string; groupName?: string; scope: 'any' | 'character' | 'enemy'; equipped: boolean; range?: ActionRange; tags?: string[]; trigger: { kind: 'on_manual_cast'; buttonLabel?: string }; body: ActionBlock[] }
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
export const diceFormulaValid = (formula: unknown): formula is string => str(formula, 80) && /^(?:\d{1,2}d(?:4|6|8|10|12|20|100)|\d{1,4})(?:\s*[+-]\s*\d{1,3})?$/.test(formula) && (!formula.includes('d') || Number(formula.split('d')[0]) <= 20)
const ranges = ['self', 'melee', 'very_close', 'close', 'far', 'very_far'] as const
const aoeRanges = ['melee', 'very_close', 'close', 'far'] as const
const polarity = ['buff', 'debuff', 'neutral'] as const
const expiry = ['manual', 'on_next_roll', 'on_hp_cleared', 'end_of_scene'] as const
const effectKinds = ['grant_advantage_against', 'impose_disadvantage_against', 'resistance_physical', 'resistance_magic', 'prevent_movement', 'evasion_mod', 'damage_mod', 'roll_advantage', 'roll_disadvantage'] as const
const effectsValid = (value: unknown) => value === undefined || Array.isArray(value) && value.length <= 8 && value.every(e => record(e) && enums(e.kind, effectKinds) && (e.value === undefined || int(e.value, -99, 99)))
export function validateActorStatus(input: unknown): ActorStatus {
  if (!record(input) || !str(input.id, 128) || !identifier.test(input.id) || !str(input.actorKey, 128) || !/^(pc|enemy):[^:]{1,120}$/.test(input.actorKey) || !str(input.statusId, 64) || !str(input.label, 64) || !enums(input.polarity, polarity) || !int(input.stacks, 1, 99) || !enums(input.visibility, ['public', 'gm_only']) || !enums(input.expiresOn, expiry) || !effectsValid(input.effects)) throw new Error('INVALID_STATUS')
  return input as unknown as ActorStatus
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
  if (!record(input) || input.schemaVersion !== 1 || !str(input.id, 128) || !identifier.test(input.id) || !str(input.name, 48) || (input.description !== undefined && !str(input.description, 240, 0)) || (input.groupName !== undefined && !str(input.groupName, 32)) || !enums(input.scope, ['any','character','enemy']) || typeof input.equipped !== 'boolean' || (input.range !== undefined && !enums(input.range, ranges)) || (input.tags !== undefined && (!Array.isArray(input.tags) || input.tags.length > 12 || input.tags.some(t => !str(t, 32)))) || !record(input.trigger) || input.trigger.kind !== 'on_manual_cast' || (input.trigger.buttonLabel !== undefined && !str(input.trigger.buttonLabel, 32)) || !Array.isArray(input.body)) throw new Error('INVALID_ACTION')
  let count = 0
  const blocks = (items: unknown[], depth: number): void => {
    if (depth > MAX_DEPTH) throw new Error('ACTION_DEPTH_LIMIT')
    for (const item of items) {
      if (++count > MAX_BLOCKS) throw new Error('ACTION_BLOCK_LIMIT')
      if (!record(item) || !str(item.id, 128) || !identifier.test(item.id)) throw new Error('INVALID_ACTION_BLOCK')
      const b = item
      let valid = false
      switch (b.kind) {
        case 'pay_resource': valid = enums(b.actor,['self','room']) && enums(b.resource,['hope','fear','meta_currency','stress','armor','hp','indicator']) && dynamicIntValid(b.amount,1,99) && (b.onInsufficient === undefined || enums(b.onInsufficient,['warn','abort'])) && (b.resource !== 'indicator' || str(b.indicatorName,32)); break
        case 'select_targets': valid = enums(b.mode,['self','single','multi','area_around_self','area_around_target']) && enums(b.faction,['enemy','ally','any']) && enums(b.range,ranges) && (b.aoeRadius === undefined || enums(b.aoeRadius,aoeRanges)) && (b.maxCount === undefined || dynamicIntValid(b.maxCount,1,12)); break
        case 'roll_action_check': valid = enums(b.trait,['primary_weapon','secondary_weapon','spellcast',...traits]) && enums(b.advantage,['auto','normal','advantage','disadvantage']) && (b.modifier === undefined || dynamicIntValid(b.modifier,-99,99)) && (b.difficulty === undefined || b.difficulty === 'target_defense' || int(b.difficulty,0,99)); break
        case 'request_reaction_roll': valid = enums(b.trait,traits) && (b.difficulty === 'last_roll_total' || int(b.difficulty,0,99)); break
        case 'deal_damage': valid = diceFormulaValid(b.formula) && enums(b.damageType,['physical','magic']) && (b.useWeapon === undefined || b.useWeapon === null || enums(b.useWeapon,['primary','secondary'])) && (b.scaleByProficiency === undefined || typeof b.scaleByProficiency === 'boolean') && (b.scaleByStat === undefined || b.scaleByStat === null || enums(b.scaleByStat,dynamicStats)) && (b.bypassArmor === undefined || typeof b.bypassArmor === 'boolean') && (b.halfDamage === undefined || typeof b.halfDamage === 'boolean') && (b.rollMode === undefined || enums(b.rollMode,['normal','advantage','disadvantage'])) && (b.mode === undefined || enums(b.mode,['normal_threshold','direct_hp_marks'])) && (b.conditionalBonuses === undefined || Array.isArray(b.conditionalBonuses) && b.conditionalBonuses.length <= 4 && b.conditionalBonuses.every(bonus => record(bonus) && str(bonus.id,128) && identifier.test(bonus.id) && diceFormulaValid(bonus.formula) && (bonus.condition === undefined || conditionValid(bonus.condition)) && (bonus.scaleByProficiency === undefined || typeof bonus.scaleByProficiency === 'boolean') && (bonus.scaleByStat === undefined || bonus.scaleByStat === null || enums(bonus.scaleByStat,dynamicStats)) && (bonus.label === undefined || str(bonus.label,32)))); break
        case 'modify_resource': valid = enums(b.target,['self','targets']) && enums(b.resource,['hp','stress','armor','hope','fear','indicator']) && enums(b.mode,['heal','mark','add','subtract']) && dynamicIntValid(b.amount,1,99) && (b.resource !== 'indicator' || str(b.indicatorName,32)); break
        case 'apply_status': valid = enums(b.target,['self','targets']) && str(b.statusId,64) && str(b.label,64) && enums(b.polarity,polarity) && enums(b.expiresOn,expiry) && (b.stacks === undefined || dynamicIntValid(b.stacks,1,99)) && (b.visibility === undefined || enums(b.visibility,['public','gm_only'])) && effectsValid(b.effects); break
        case 'remove_status': valid = enums(b.target,['self','targets']) && (b.statusId !== undefined || b.clearPolarity !== undefined) && (b.statusId === undefined || str(b.statusId,64)) && (b.clearPolarity === undefined || enums(b.clearPolarity,polarity)) && (b.stacks === undefined || int(b.stacks,1,99)); break
        case 'if_else': valid = conditionValid(b.condition) && Array.isArray(b.thenBlocks) && (b.elseBlocks === undefined || Array.isArray(b.elseBlocks)); if (valid) { blocks(b.thenBlocks as unknown[],depth+1); if (b.elseBlocks) blocks(b.elseBlocks as unknown[],depth+1) } break
        case 'prompt_choice': valid = str(b.title,80) && (b.skippable === undefined || typeof b.skippable === 'boolean') && (b.skipLabel === undefined || str(b.skipLabel,32)) && Array.isArray(b.options) && b.options.length >= (b.skippable === true ? 1 : 2) && b.options.length <= 4 && b.options.every(o => record(o) && str(o.id,128) && identifier.test(o.id) && o.id !== '__skip__' && str(o.label,64) && Array.isArray(o.blocks)); if (valid) for (const o of b.options as Array<{blocks: unknown[]}>) blocks(o.blocks,depth+1); break
        case 'move_token': { const mode = b.distanceMode ?? 'cells'; const distanceValid = mode === 'to_range' ? enums(b.targetRange,aoeRanges) && b.cells === undefined : mode === 'cells' && b.targetRange === undefined && (b.target === 'area' ? b.cells === undefined || int(b.cells,1,30) : int(b.cells,1,30)); valid = enums(b.direction,['knockback','pull']) && (b.distanceMode === undefined || enums(b.distanceMode,['cells','to_range'])) && (b.collision === undefined || enums(b.collision,['pass_through','stop'])) && distanceValid && (b.target === 'targets' || b.target === 'self' || b.target === 'area' && enums(b.range,aoeRanges) && (b.faction === undefined || enums(b.faction,['all','ally','enemy']))); break }
        case 'adjust_clock': valid = str(b.clockName,60) && enums(b.mode,['create','tick','reset','delete']) && (b.delta === undefined || dynamicIntValid(b.delta,-12,12)) && (b.max === undefined || dynamicIntValid(b.max,2,12)); break
        case 'broadcast_log': valid = str(b.text,1000) && (b.title === undefined || str(b.title,80)) && (b.tag === undefined || str(b.tag,32)); break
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
export function renderActionSummaryZh(script: ActionScript): string[] {
  const lines: string[] = []
  const dynamicLabel = (value: DynamicInt): string => typeof value === 'number' ? String(value) : `${termZh(ACTION_DYNAMIC_STAT_ZH, value.stat)}${value.offset ? `${value.offset > 0 ? '+' : ''}${value.offset}` : ''}${value.min !== undefined ? `（至少 ${value.min}）` : ''}`
  const conditionLabel = (c: ActionCondition): string => c.kind === 'has_status' ? `${c.target === 'self' ? '自身' : '目标'}${c.negated ? '不具有' : '具有'}「${termZh(ACTION_STATUS_ZH, c.statusId)}」状态` : c.kind === 'hp_check' ? `${c.target === 'self' ? '自身' : '目标'}生命${c.op === 'full' ? '已满' : c.op === 'not_full' ? '未满' : c.op === 'gte_half' ? '不少于一半' : `不少于 ${c.value ?? 0}`}` : c.kind === 'last_roll' ? `上次掷骰为${termZh(ACTION_OUTCOME_ZH, c.outcome)}` : `${c.target === 'self' ? '自身' : '房间'}资源符合条件`
  const resourceName = (resource: ActionResourceKind, indicatorName?: string) =>
    resource === 'indicator' ? (indicatorName || ACTION_RESOURCE_ZH.indicator) : termZh(ACTION_RESOURCE_ZH, resource)
  const walk = (items: ActionBlock[], prefix = ''): void => { for (const b of items) {
    const text = (() => { switch (b.kind) {
      case 'pay_resource': return `支付${dynamicLabel(b.amount)}点${resourceName(b.resource, b.indicatorName)}`
      case 'select_targets': {
        const rangeLabel = termZh(ACTION_RANGE_ZH, b.range)
        if (b.mode === 'self') return `选择自身（${rangeLabel}）`
        const factionLabel = b.faction === 'enemy' ? '敌方' : b.faction === 'ally' ? '友方' : '任意'
        if (b.mode === 'area_around_target') {
          const aoeLabel = termZh(ACTION_RANGE_ZH, b.aoeRadius ?? 'very_close')
          return `选择目标及其${aoeLabel}范围内的${factionLabel}目标（施法射程：${rangeLabel}）`
        }
        const modeLabel = b.mode === 'area_around_self' ? '自身周围' : b.mode === 'single' ? '一名' : '多名'
        const maxPart = b.mode !== 'single' && b.maxCount !== undefined ? `，最多 ${dynamicLabel(b.maxCount)} 个` : ''
        return `选择${modeLabel}${factionLabel}目标（${rangeLabel}${maxPart}）`
      }
      case 'roll_action_check': {
        const traitLabel = termZh(ACTION_TRAIT_ZH, b.trait)
        const advText = b.advantage !== 'auto' ? termZh(ACTION_ADVANTAGE_ZH, b.advantage) : ''
        const modText = b.modifier === undefined || b.modifier === 0 ? '' : typeof b.modifier === 'number' ? (b.modifier > 0 ? `+${b.modifier}` : String(b.modifier)) : `+${dynamicLabel(b.modifier)}`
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
          b.mode === 'direct_hp_marks' ? '直接标记生命' : '',
        ].filter(Boolean)
        const modLabel = mods.length ? `（${mods.join('、')}）` : ''
        const bonusText = (b.conditionalBonuses ?? []).map(bonus => {
          const bonusScale = effectiveDamageScaleStat(bonus)
          return `；${bonus.condition ? `若${conditionLabel(bonus.condition)}，` : ''}额外造成${bonus.formula}伤害${bonusScale ? `（按${termZh(ACTION_DYNAMIC_STAT_ZH, bonusScale)}缩放）` : ''}`
        }).join('')
        return `造成${weaponPrefix}${termZh(ACTION_DAMAGE_TYPE_ZH, b.damageType)}伤害${modLabel}${bonusText}`
      }
      case 'modify_resource': return `${b.target === 'self' ? '自身' : '目标'}${termZh(ACTION_MODE_ZH, b.mode)}${dynamicLabel(b.amount)}点${resourceName(b.resource, b.indicatorName)}`
      case 'apply_status': {
        const label = b.statusId === 'vulnerable' && b.label === '易伤'
          ? ACTION_STATUS_ZH.vulnerable
          : (b.label || termZh(ACTION_STATUS_ZH, b.statusId))
        return `施加${label}状态${b.stacks !== undefined && b.stacks !== 1 ? `（${dynamicLabel(b.stacks)}层）` : ''}`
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
        const maxLabel = b.mode === 'create' && b.max !== undefined ? `（最大 ${dynamicLabel(b.max)} 格）` : ''
        const deltaLabel = b.mode === 'tick' && b.delta !== undefined ? `（变化 ${typeof b.delta === 'number' && b.delta > 0 ? `+${b.delta}` : dynamicLabel(b.delta)} 格）` : ''
        return `${termZh(ACTION_MODE_ZH, b.mode)}倒计时「${b.clockName}」${maxLabel}${deltaLabel}`
      }
      case 'broadcast_log': return `${b.title ? `${b.title}：` : ''}${b.text}`
      case 'if_else': {
        const c = b.condition
        if (c.kind === 'last_roll') return `如果上次掷骰为${termZh(ACTION_OUTCOME_ZH, c.outcome)}`
        if (c.kind === 'has_status') {
          const who = c.target === 'self' ? '自身' : '目标'
          return `如果${who}${c.negated ? '不具有' : '具有'}${termZh(ACTION_STATUS_ZH, c.statusId)}状态`
        }
        if (c.kind === 'hp_check') {
          const who = c.target === 'self' ? '自身' : '目标'
          const opText = c.op === 'full' ? '已满' : c.op === 'not_full' ? '未满' : c.op === 'gte_half' ? '不少于一半' : `不少于 ${c.value ?? 0}`
          return `如果${who}生命${opText}`
        }
        const who = c.target === 'room' ? '房间' : '自身'
        const opText = c.op === 'gte' ? '不少于' : '不超过'
        return `如果${who}${resourceName(c.resource, c.indicatorName)}${opText} ${c.value}`
      }
      case 'prompt_choice': return `选择：${b.title}${b.skippable ? `（可${b.skipLabel ?? '跳过'}）` : ''}`
    } })()
    lines.push(prefix ? `${prefix}- ${text}` : text)
    if (b.kind === 'if_else') {
      lines.push(`${prefix}  - 若条件满足：`)
      walk(b.thenBlocks, prefix + '    ')
      if (b.elseBlocks?.length) { lines.push(`${prefix}  - 否则：`); walk(b.elseBlocks, prefix + '    ') }
    }
    if (b.kind === 'prompt_choice') for (const option of b.options) {
      lines.push(`${prefix}  - ${option.label}`)
      walk(option.blocks, prefix + '    ')
    }
  } }
  walk(script.body)
  return lines
}
const preset = (id: string, name: string, body: ActionBlock[], extra: Partial<ActionScript> = {}): ActionScript => validateActionScript({ schemaVersion: 1, id, name, scope: 'character', equipped: false, trigger: { kind: 'on_manual_cast' }, body, ...extra })
export const PLAYER_ACTION_PRESETS: ActionScript[] = [
  preset('weapon_attack','常规武器攻击',[{kind:'select_targets',id:'target',mode:'single',faction:'enemy',range:'melee'},{kind:'roll_action_check',id:'roll',trait:'primary_weapon',advantage:'auto',difficulty:'target_defense'},{kind:'if_else',id:'hit',condition:{kind:'last_roll',outcome:'hit'},thenBlocks:[{kind:'deal_damage',id:'damage',formula:'1d8',useWeapon:'primary',scaleByProficiency:true,damageType:'physical'}]}]),
  preset('whirlwind','旋风斩 (Whirlwind)',[{kind:'pay_resource',id:'cost',actor:'self',resource:'hope',amount:1,onInsufficient:'abort'},{kind:'select_targets',id:'targets',mode:'area_around_self',faction:'enemy',range:'very_close'},{kind:'roll_action_check',id:'roll',trait:'primary_weapon',advantage:'auto',difficulty:'target_defense'},{kind:'if_else',id:'hit',condition:{kind:'last_roll',outcome:'hit'},thenBlocks:[{kind:'deal_damage',id:'damage',formula:'1d8',useWeapon:'primary',scaleByProficiency:true,damageType:'physical',halfDamage:true}]}]),
  preset('mending_touch','愈合之触 (Mending Touch)',[{kind:'pay_resource',id:'cost',actor:'self',resource:'hope',amount:1,onInsufficient:'abort'},{kind:'select_targets',id:'target',mode:'single',faction:'ally',range:'melee'},{kind:'prompt_choice',id:'choice',title:'选择愈合效果',options:[{id:'hp',label:'恢复 1 生命',blocks:[{kind:'modify_resource',id:'heal1',target:'targets',resource:'hp',mode:'heal',amount:1}]},{id:'stress',label:'清除 1 压力',blocks:[{kind:'modify_resource',id:'stress1',target:'targets',resource:'stress',mode:'heal',amount:1}]},{id:'roleplay',label:'扮演互动恢复 2 生命',blocks:[{kind:'modify_resource',id:'heal2',target:'targets',resource:'hp',mode:'heal',amount:2}]}]}]),
  preset('frost_arrow','艾娃之书 · 冰霜箭',[{kind:'select_targets',id:'target',mode:'single',faction:'enemy',range:'far'},{kind:'roll_action_check',id:'roll',trait:'spellcast',advantage:'auto',difficulty:'target_defense'},{kind:'if_else',id:'hit',condition:{kind:'last_roll',outcome:'hit'},thenBlocks:[{kind:'deal_damage',id:'damage',formula:'2d6',damageType:'magic'},{kind:'apply_status',id:'freeze',target:'targets',statusId:'restrained',label:'束缚',polarity:'debuff',expiresOn:'manual',effects:[{kind:'prevent_movement'}]}]}],{groupName:'艾娃之书'}),
  preset('armor_break','精准破甲 / 脆弱打击',[{kind:'select_targets',id:'target',mode:'single',faction:'enemy',range:'melee'},{kind:'if_else',id:'check',condition:{kind:'has_status',target:'target',statusId:'vulnerable'},thenBlocks:[{kind:'deal_damage',id:'bonus',formula:'1d8+2',damageType:'physical'}],elseBlocks:[{kind:'apply_status',id:'vulnerable',target:'targets',statusId:'vulnerable',label:'脆弱',polarity:'debuff',expiresOn:'on_hp_cleared',effects:[{kind:'grant_advantage_against'}]}]}]),
  preset('narrative','纯叙事领域卡',[{kind:'broadcast_log',id:'narrative',text:'描述领域卡效果，由 GM 裁定。'}]),
]
