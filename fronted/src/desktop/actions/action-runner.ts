import {
  ACTION_BLOCK_ZH,
  ACTION_DAMAGE_TYPE_ZH,
  ACTION_DYNAMIC_STAT_ZH,
  ACTION_MODE_ZH,
  ACTION_OUTCOME_ZH,
  ACTION_POLARITY_ZH,
  ACTION_RANGE_ZH,
  ACTION_RESOURCE_ZH,
  ACTION_STATUS_ZH,
  ACTION_TRAIT_ZH,
  effectiveDamageScaleStat,
  termZh,
  toActorKey,
  validateActionScript,
  MAP_SIZE,
  mapTokenSize,
  MOVE_RANGE_RADIUS,
  type ActionBlock,
  type ActionCondition,
  type ActionScript,
  type DynamicInt,
  type DynamicStatRef,
  type CharacterSummary,
  type ActorRef,
  type ActorStatus,
  type MapToken,
  type RoomV2Model,
} from '@dhgc/shared/desktop'
import { tokenTouchesRange } from '../map/map-geometry'
import { resolveAreaAroundSelfTokens, resolveAreaAroundTargetTokens } from './action-editor-helpers'
import type { RoomSync } from '../state/room-sync'

export const MAX_STEPS = 120
export const MAX_TARGETS = 12
export interface ActionTarget { name: string; actor?: ActorRef; defense: number; thresholdMajor: number; thresholdSevere: number; statuses?: ActorStatus[] }
export interface DryRunStep { blockId: string; kind: ActionBlock['kind']; text: string; total?: number; outcome?: string }
const ROOM_LOG_OMITTED_KINDS = new Set<ActionBlock['kind']>(['select_targets', 'if_else'])
export function formatActionRoomSummary(trace: readonly DryRunStep[]): string {
  return (
    trace
      .filter(step => !ROOM_LOG_OMITTED_KINDS.has(step.kind) && step.kind !== 'prompt_choice')
      .map(step => step.text.replace(/（引用[^）]*）/g, ''))
      .filter(Boolean)
      .join(' · ') || '已执行'
  )
}
export function resolveDynamicInt(expr: DynamicInt, actor: CharacterSummary | undefined, minClamp: number, maxClamp: number): { value: number; detail: string } {
  if (typeof expr === 'number') return { value: Math.max(minClamp, Math.min(maxClamp, expr)), detail: '' }
  const stat = expr.stat === 'spellcast' ? actor?.spellcastTrait : expr.stat
  const raw = expr.stat === 'proficiency' ? actor?.proficiency ?? 0 : stat ? Number(actor?.attributes[stat as keyof CharacterSummary['attributes']]) || 0 : 0
  const shifted = raw + (expr.offset ?? 0)
  const value = Math.max(minClamp, Math.min(maxClamp, Math.max(expr.min ?? -99, Math.min(expr.max ?? 99, shifted))))
  const name = termZh(ACTION_DYNAMIC_STAT_ZH, expr.stat)
  return { value, detail: `引用${name} ${raw}${shifted !== raw ? `，调整后 ${shifted}` : ''}${value !== shifted ? `，按保底或上限取 ${value}` : ''}` }
}
export interface ResourceUndoEntry { name: string; resource: string; delta: number; index?: number }
export function resolveEnemyUndoPatches(
  tokens: readonly MapToken[] | undefined,
  entries: readonly ResourceUndoEntry[],
): Array<{ tokenId: string; enemyId?: string; enemyStatus: NonNullable<MapToken['enemyStatus']> }> {
  const patches = new Map<string, { enemyId?: string; enemyStatus: NonNullable<MapToken['enemyStatus']> }>()
  for (const entry of entries) {
    const match = /^enemy:(.+):(hp|stress)$/.exec(entry.resource)
    if (!match) continue
    const [, tokenId, track] = match
    const token = tokens?.find(t => t.id === tokenId)
    if (!token?.enemyStatus) continue
    const current = patches.get(tokenId) ?? {
      enemyId: token.binding?.kind === 'enemy' ? token.binding.enemyId : undefined,
      enemyStatus: { ...token.enemyStatus },
    }
    if (track === 'hp') current.enemyStatus.hpMarked = Math.max(0, Math.min(current.enemyStatus.hpMax, current.enemyStatus.hpMarked + entry.delta))
    else current.enemyStatus.stressMarked = Math.max(0, Math.min(current.enemyStatus.stressMax, current.enemyStatus.stressMarked + entry.delta))
    patches.set(tokenId, current)
  }
  return [...patches.entries()].map(([tokenId, item]) => ({ tokenId, ...item }))
}
export interface ActionRunOptions {
  mode: 'live' | 'dry_run'
  script: ActionScript
  actor: ActorRef
  room: RoomV2Model
  sync?: Pick<RoomSync, 'submit'> & Partial<Pick<RoomSync, 'subscribeEvent'>>
  targets?: ActionTarget[]
  selectTargets?: (block: Extract<ActionBlock, { kind: 'select_targets' }>) => Promise<ActionTarget[] | null>
  mockTarget?: ActionTarget
  roll?: (sides: number) => number
  choose?: (title: string, options: Array<{id:string;label:string}>) => Promise<string> | string
  awaitInteraction?: (interactionId: string) => Promise<{ outcome: 'success' | 'fail' | 'ignore'; rollTotal?: number }>
  onTokenMove?: (tokenId: string, direction: 'knockback' | 'pull') => void
  mapSize?: number
  getImprovised?: () => { advantageCount: number; experienceBonus: number; experienceCount: number }
}
export interface ActionRunResult { trace: DryRunStep[]; undo: ResourceUndoEntry[]; statuses: ActorStatus[]; targets: ActionTarget[]; aborted: boolean; mapTokens?: MapToken[] }
const number = (value: string | null | undefined): number => Number(value) || 0
const parseFormula = (formula: string): { count: number; sides: number; modifier: number } => {
  const match = /^\s*(?:(\d*)d(\d+)|(\d+))(?:\s*([+-])\s*(\d+))?(?=\s|[（(]|$)/i.exec(formula.trim())
  if (!match) throw new Error('INVALID_DICE_FORMULA')
  return { count: match[2] ? Number(match[1] || 1) : 0, sides: match[2] ? Number(match[2]) : 0, modifier: Number(match[3] ?? 0) + (match[4] ? Number(match[5]) * (match[4] === '-' ? -1 : 1) : 0) }
}
export async function runActionScript(options: ActionRunOptions): Promise<ActionRunResult> {
  const script = validateActionScript(options.script)
  if (options.mode === 'live' && !options.sync) throw new Error('RoomSync required')
  const room: RoomV2Model = structuredClone(options.room)
  const actor = room.characters.find(item => options.actor.kind === 'character' && item.name === options.actor.name)
  const trace: DryRunStep[] = [], undo: ResourceUndoEntry[] = []
  let experienceHopeSpent = false
  const statuses = [...(room.statuses ?? [])]
  let targets = (options.targets ?? (options.mockTarget ? [options.mockTarget] : [])).slice(0,MAX_TARGETS)
  let lastRoll: {
    total: number
    outcome: 'hit' | 'miss' | 'critical' | 'hope' | 'fear' | 'reaction_fail' | 'reaction_success'
    critical: boolean
    hopeOrFear: 'critical' | 'hope' | 'fear'
    hitTargets?: ActionTarget[]
    missedTargets?: ActionTarget[]
  } = { total: 0, outcome: 'miss', critical: false, hopeOrFear: 'fear' }
  let aborted = false
  let allowMissDamage = false
  let steps = 0
  const roll = (sides: number) => Math.max(1,Math.min(sides,Math.floor(options.roll?.(sides) ?? (Math.floor(Math.random()*sides)+1))))
  type Draft = Parameters<NonNullable<ActionRunOptions['sync']>['submit']>[0]
  const pending: Draft[] = []
  const flush = () => { if (options.mode !== 'live') return; while (pending.length) options.sync!.submit({type:'room.batch',commands:pending.splice(0,8)} as unknown as Draft) }
  const submit = (command: Draft) => {
    if (options.mode !== 'live') return undefined
    if (command.type === 'dice.roll' || command.type === 'action.sendInteraction' || command.type === 'combat.sendDamagePrompt') { flush(); return options.sync!.submit(command) }
    else pending.push(command)
    return undefined
  }
  const actorName = options.actor.kind === 'character' ? options.actor.name : options.actor.enemyName ?? options.actor.instanceId
  const actorCharName = options.actor.kind === 'character' ? options.actor.name : undefined
  const findSourceToken = (): MapToken | undefined =>
    room.map?.tokens.find(t => t.id === options.actor.tokenId) ??
    (actorCharName !== undefined
      ? room.map?.tokens.find(t => t.binding?.kind === 'character' && t.binding.characterName === actorCharName)
      : undefined)
  const matchesTargetFaction = (target: ActionTarget, faction: 'enemy' | 'ally' | 'any'): boolean => {
    if (faction === 'any' || !target.actor) return true
    return faction === 'ally' ? target.actor.kind === 'character' : target.actor.kind === 'enemy'
  }
  const tokenToActionTarget = (token: MapToken, existing: ActionTarget[]): ActionTarget => {
    const matched = existing.find(t => t.actor?.tokenId === token.id)
    if (matched) return matched
    const binding = token.binding
    if (binding?.kind === 'character') {
      const char = room.characters.find(c => c.name === binding.characterName)
      return { name: char?.name ?? token.name, actor: { kind: 'character' as const, name: char?.name ?? binding.characterName, generation: char?.generation, tokenId: token.id }, defense: number(char?.evasion) || 12, thresholdMajor: number(char?.minorThreshold) || 7, thresholdSevere: number(char?.majorThreshold) || 14 }
    }
    const enemyId = binding?.kind === 'enemy' ? binding.enemyId : `unbound:${token.id}`
    return { name: token.name, actor: { kind: 'enemy' as const, instanceId: enemyId, enemyName: token.name, tokenId: token.id }, defense: 12, thresholdMajor: 7, thresholdSevere: 14 }
  }
  const effectiveTargetDefense = (target: ActionTarget): number => {
    const key = target.actor ? toActorKey(target.actor) : `pc:${target.name}`
    const mod = [...statuses, ...(target.statuses ?? [])]
      .filter(s => s.actorKey === key)
      .flatMap(s => s.effects ?? [])
      .filter(e => e.kind === 'evasion_mod')
      .reduce((sum, e) => sum + (e.value ?? 0), 0)
    return target.defense + mod
  }
  const findEnemyToken = (target: ActionTarget): MapToken | undefined =>
    room.map?.tokens.find(t =>
      (target.actor?.tokenId && t.id === target.actor.tokenId) ||
      (target.actor?.kind === 'enemy' && t.binding?.kind === 'enemy' && t.binding.enemyId === target.actor.instanceId)
    )
  const applyEnemyTokenTrack = (
    target: ActionTarget,
    resource: 'hp' | 'stress',
    amount: number,
    marked: boolean,
  ): { status: 'applied' | 'no_track' | 'not_enemy'; note?: string } => {
    const token = findEnemyToken(target)
    if (!token || token.binding?.kind === 'character') return { status: 'not_enemy' }
    if (!token.enemyStatus) return { status: 'no_track' }
    const prev = token.enemyStatus
    const next = { ...prev }
    let overflowed = false
    if (resource === 'hp') {
      next.hpMarked = Math.max(0, Math.min(next.hpMax, next.hpMarked + (marked ? amount : -amount)))
    } else if (marked) {
      const freeStress = next.stressMax - next.stressMarked
      if (amount <= freeStress) {
        next.stressMarked += amount
      } else {
        next.stressMarked = next.stressMax
        const overflow = amount - freeStress
        next.hpMarked = Math.min(next.hpMax, next.hpMarked + overflow)
        overflowed = overflow > 0
      }
    } else {
      next.stressMarked = Math.max(0, next.stressMarked - amount)
    }
    const stressDelta = prev.stressMarked - next.stressMarked
    const hpDelta = prev.hpMarked - next.hpMarked
    if (stressDelta !== 0 || hpDelta !== 0) {
      token.enemyStatus = next
      if (stressDelta !== 0) undo.push({ name: token.name, resource: `enemy:${token.id}:stress`, delta: stressDelta })
      if (hpDelta !== 0) undo.push({ name: token.name, resource: `enemy:${token.id}:hp`, delta: hpDelta })
      submit({ type: 'map.token.update', id: token.id, patch: { enemyStatus: next } })
    }
    const note = resource === 'hp'
      ? `${token.name}(${next.hpMarked}/${next.hpMax})`
      : overflowed
        ? `${token.name}(压力已满，溢出至生命 ${next.hpMarked}/${next.hpMax})`
        : `${token.name}(${next.stressMarked}/${next.stressMax})`
    return { status: 'applied', note }
  }
  const applyTrack = (name: string, resource: 'hp'|'stress'|'armor', amount: number, marked: boolean) => {
    const character = room.characters.find(item => item.name === name)
    if (!character) return
    const track = [...character.resources[resource]]
    for (let n=0;n<amount;n++) {
      const index = marked ? track.findIndex(value => !value) : track.findLastIndex(value => value)
      if (index < 0) {
        if (resource === 'stress' && marked) applyTrack(name,'hp',1,true)
        break
      }
      track[index] = marked
      undo.push({name,resource,delta:marked ? -1 : 1,index})
      submit({type:'character.setMark',name,generation:character.generation,resource,index,marked})
    }
    character.resources[resource] = track
  }
  const applyCharacterIndicator = (
    characterName: string,
    indicatorName: string | undefined,
    mode: 'heal' | 'mark' | 'add' | 'subtract',
    amount: number,
  ) => {
    const targetName = indicatorName?.trim()
    if (!targetName || amount <= 0) return
    const character = room.characters.find(c => c.name === characterName)
    if (!character) return
    const indicators = character.resources.indicators ?? (character.resources.indicators = [])
    const indicator = indicators.find(item => item.name === targetName)
    const isAdd = mode === 'add' || mode === 'heal'
    if (indicator) {
      const delta = isAdd ? 1 : -1
      const applied = isAdd ? Math.min(amount, 999 - indicator.value) : Math.min(amount, indicator.value)
      for (let n = 0; n < applied; n++) {
        submit({ type: 'character.adjustIndicator', name: character.name, generation: character.generation, id: indicator.id, delta })
      }
      indicator.value += delta * applied
      if (indicator.value <= 0) {
        const idx = indicators.indexOf(indicator)
        if (idx >= 0) indicators.splice(idx, 1)
      }
      if (applied > 0) {
        undo.push({ name: character.name, resource: `indicator:${indicator.name}`, delta: -delta * applied })
      }
      return
    }
    if (isAdd && indicators.length < 6) {
      const id = crypto.randomUUID()
      const createdValue = Math.min(999, amount)
      submit({ type: 'character.addIndicator', name: character.name, generation: character.generation, id, indicatorName: targetName, value: createdValue })
      indicators.push({ id, name: targetName, value: createdValue })
      undo.push({ name: character.name, resource: `indicator:${targetName}`, delta: -createdValue })
    }
  }
  const condition = (c: ActionCondition, targetOverride?: ActionTarget): boolean => {
    if (c.kind === 'last_roll') return c.outcome === lastRoll.outcome || c.outcome === 'hit' && lastRoll.outcome === 'critical' || c.outcome === lastRoll.hopeOrFear
    if (c.kind === 'has_status') { const target = targetOverride ?? targets[0]; const key = c.target === 'self' ? toActorKey(options.actor) : target?.actor ? toActorKey(target.actor) : `pc:${target?.name ?? ''}`; const found = [...statuses, ...(target?.statuses ?? [])].some(s => s.actorKey === key && s.statusId === c.statusId); return c.negated ? !found : found }
    if (c.kind === 'hp_check') {
      const target = targetOverride ?? targets[0]
      const name = c.target === 'self' ? actorName : target?.name
      const marks = room.characters.find(item => item.name === name)?.resources.hp
      if (marks) {
        const available = marks.length - marks.filter(Boolean).length
        return c.op === 'full' ? available === marks.length : c.op === 'not_full' ? available < marks.length : c.op === 'gte_half' ? available >= Math.ceil(marks.length / 2) : available >= (c.value ?? 0)
      }
      if (c.target === 'target' && target) {
        const enemyToken = findEnemyToken(target)
        if (enemyToken?.enemyStatus) {
          const { hpMarked, hpMax } = enemyToken.enemyStatus
          const available = hpMax - hpMarked
          return c.op === 'full' ? available === hpMax : c.op === 'not_full' ? available < hpMax : c.op === 'gte_half' ? available >= Math.ceil(hpMax / 2) : available >= (c.value ?? 0)
        }
      }
      return false
    }
    const value = c.target === 'room' ? room.fear.value : c.resource === 'hope' ? actor?.resources.hope ?? 0 : actor?.resources.indicators?.find(item => item.name === c.indicatorName)?.value ?? 0
    return c.op === 'gte' ? value >= c.value : value <= c.value
  }
  const resourceLabel = (resource: string, indicatorName?: string) =>
    resource === 'indicator' ? (indicatorName || ACTION_RESOURCE_ZH.indicator) : termZh(ACTION_RESOURCE_ZH, resource)
  const execute = async (blocks: ActionBlock[]): Promise<void> => {
    for (const block of blocks) {
      if (++steps > MAX_STEPS) throw new Error('ACTION_STEP_LIMIT')
      if (aborted) break
      const step: DryRunStep = {blockId:block.id,kind:block.kind,text:termZh(ACTION_BLOCK_ZH, block.kind)}
      trace.push(step)
      switch (block.kind) {
        case 'pay_resource': {
          const amount = resolveDynamicInt(block.amount, actor, 0, 99)
          if (amount.value <= 0) { step.text = `无需支付${amount.detail ? `（${amount.detail}）` : ''}`; break }
          const current = block.actor === 'room' ? room.fear.value : block.resource === 'hope' ? actor?.resources.hope ?? 0 : block.resource === 'indicator' ? actor?.resources.indicators?.find(item => item.name === block.indicatorName)?.value ?? 0 : block.resource === 'hp' || block.resource === 'stress' || block.resource === 'armor' ? actor?.resources[block.resource].filter(value => !value).length ?? 0 : 0
          if (current < amount.value) { step.text = block.onInsufficient === 'abort' ? '资源不足，已中止' : '资源不足'; if (block.onInsufficient === 'abort') aborted = true; break }
          step.text = `支付 ${amount.value} 点${resourceLabel(block.resource, block.indicatorName)}${amount.detail ? `（${amount.detail}）` : ''}`
          if (block.actor === 'room' && block.resource === 'fear') { for(let n=0;n<amount.value;n++) submit({type:'room.adjustFear',delta:-1}); room.fear.value -= amount.value; undo.push({name:'room',resource:'fear',delta:amount.value}) }
          else if (actor && block.resource === 'hope') { for(let n=0;n<amount.value;n++) submit({type:'character.adjustHope',name:actor.name,generation:actor.generation,delta:-1}); actor.resources.hope -= amount.value; undo.push({name:actor.name,resource:'hope',delta:amount.value}) }
          else if (actor && (block.resource === 'hp' || block.resource === 'stress' || block.resource === 'armor')) applyTrack(actor.name,block.resource,amount.value,true)
          else if (actor && block.resource === 'indicator') { const indicator=actor.resources.indicators?.find(item=>item.name===block.indicatorName); if(indicator) { for(let n=0;n<amount.value;n++) submit({type:'character.adjustIndicator',name:actor.name,generation:actor.generation,id:indicator.id,delta:-1}); indicator.value-=amount.value; undo.push({name:actor.name,resource:`indicator:${indicator.name}`,delta:amount.value}) } }
          break
        }
        case 'select_targets': {
          lastRoll.hitTargets = undefined
          lastRoll.missedTargets = undefined
          if (options.mode === 'live' && targets.length === 0 && options.selectTargets && (block.mode === 'single' || block.mode === 'multi' || block.mode === 'area_around_target')) {
            flush()
            const selected = await options.selectTargets(block)
            if (selected === null) { aborted = true; step.text = '已取消选择目标'; break }
            targets = selected.slice(0, MAX_TARGETS)
          }
          const maxCount = block.maxCount === undefined ? MAX_TARGETS : resolveDynamicInt(block.maxCount, actor, 1, 12).value
          if (block.mode === 'self') {
            targets = [{name:actorName,actor:options.actor,defense:number(actor?.evasion),thresholdMajor:number(actor?.minorThreshold),thresholdSevere:number(actor?.majorThreshold)}]
          } else if (block.mode === 'single') {
            targets = targets.filter(t => matchesTargetFaction(t, block.faction)).slice(0, 1)
          } else if (block.mode === 'area_around_self') {
            const sourceToken = findSourceToken()
            if (room.map && sourceToken) {
              const collected = resolveAreaAroundSelfTokens(room.map.tokens, sourceToken, block.faction, block.range, maxCount)
              targets = collected.map(token => tokenToActionTarget(token, targets))
            } else {
              targets = targets.filter(t => matchesTargetFaction(t, block.faction)).slice(0, maxCount)
            }
          } else if (block.mode === 'area_around_target' && room.map && targets.length === 1 && targets[0]?.actor?.tokenId) {
            const primaryToken = room.map.tokens.find(token => token.id === targets[0].actor?.tokenId)
            if (primaryToken) {
              const collected = resolveAreaAroundTargetTokens(room.map.tokens, primaryToken, block.faction, block.aoeRadius ?? 'very_close', maxCount)
              targets = collected.map((token, idx) => idx === 0 ? targets[0] : tokenToActionTarget(token, targets))
            } else {
              targets = targets.filter(t => matchesTargetFaction(t, block.faction)).slice(0, maxCount)
            }
          } else {
            targets = targets.filter(t => matchesTargetFaction(t, block.faction)).slice(0, maxCount)
          }
          const namesText = targets.length > 0 ? `（${targets.map(t => t.name).join('、')}）` : ''
          const dynamicText = block.maxCount && typeof block.maxCount !== 'number' ? `（${resolveDynamicInt(block.maxCount, actor, 1, 12).detail}）` : ''
          step.text = `选择 ${targets.length} 个目标${namesText}${dynamicText}`
          break
        }
        case 'roll_action_check': {
          const modifier = block.modifier === undefined ? { value: 0, detail: '' } : resolveDynamicInt(block.modifier, actor, -99, 99)
          const improvised = options.getImprovised?.() ?? { advantageCount: 0, experienceBonus: 0, experienceCount: 0 }
          const configuredAdvantage = block.advantage === 'auto' ? (targets.some(t => (t.statuses ?? statuses).some(s => s.actorKey === (t.actor ? toActorKey(t.actor) : `pc:${t.name}`) && s.effects?.some(e => e.kind === 'grant_advantage_against'))) ? 'advantage' : targets.some(t => (t.statuses ?? statuses).some(s => s.actorKey === (t.actor ? toActorKey(t.actor) : `pc:${t.name}`) && s.effects?.some(e => e.kind === 'impose_disadvantage_against'))) ? 'disadvantage' : 'normal') : block.advantage
          const advantage = improvised.advantageCount > 0 ? 'advantage' : improvised.advantageCount < 0 ? 'disadvantage' : configuredAdvantage
          const advantageCount = improvised.advantageCount ? Math.abs(improvised.advantageCount) : 1
          const a=roll(12), b=roll(12), bonus = advantage === 'normal' ? 0 : Math.max(...Array.from({ length: advantageCount }, () => roll(6)))*(advantage === 'advantage' ? 1 : -1)
          const trait = block.trait === 'primary_weapon' ? actor?.primaryWeaponTrait : block.trait === 'secondary_weapon' ? actor?.secondaryWeaponTrait : block.trait === 'spellcast' ? actor?.spellcastTrait : block.trait
          const traitBonus=number(trait ? actor?.attributes[trait as keyof typeof actor.attributes] : null)
          const resolveRollOutcome = (total: number, critical: boolean, hopeOrFear: 'critical' | 'hope' | 'fear') => {
            if (block.difficulty === 'target_defense' && targets.length > 0) {
              const hitTargets = targets.filter(t => critical || total >= effectiveTargetDefense(t))
              const missedTargets = targets.filter(t => !critical && total < effectiveTargetDefense(t))
              const outcome: 'hit' | 'miss' | 'critical' = critical ? 'critical' : hitTargets.length > 0 ? 'hit' : 'miss'
              const breakdown = targets.length > 1
                ? `（命中 ${hitTargets.length}/${targets.length}：${hitTargets.map(t => t.name).join('、') || '无'}${missedTargets.length ? `；未中：${missedTargets.map(t => `${t.name}(难度${effectiveTargetDefense(t)})`).join('、')}` : ''}）`
                : ''
              return { total, outcome, critical, hopeOrFear, hitTargets, missedTargets, text: `动作检定 ${total}，${termZh(ACTION_OUTCOME_ZH, outcome)}${breakdown}${modifier.detail ? `（${modifier.detail}）` : ''}` }
            }
            const difficulty = block.difficulty === 'target_defense' ? (options.mockTarget?.defense ?? 0) : block.difficulty ?? 0
            const outcome: 'hit' | 'miss' | 'critical' = critical ? 'critical' : total >= difficulty ? 'hit' : 'miss'
            return { total, outcome, critical, hopeOrFear, hitTargets: undefined, missedTargets: undefined, text: `动作检定 ${total}，${termZh(ACTION_OUTCOME_ZH, outcome)}${modifier.detail ? `（${modifier.detail}）` : ''}` }
          }
          const initialTotal = a + b + bonus + traitBonus + modifier.value + improvised.experienceBonus
          const initialResolved = resolveRollOutcome(initialTotal, a === b, a === b ? 'critical' : a > b ? 'hope' : 'fear')
          lastRoll = { total: initialResolved.total, outcome: initialResolved.outcome, critical: initialResolved.critical, hopeOrFear: initialResolved.hopeOrFear, hitTargets: initialResolved.hitTargets, missedTargets: initialResolved.missedTargets }
          step.total = lastRoll.total; step.outcome = lastRoll.outcome; step.text = initialResolved.text
          if (options.mode === 'live' && actor && improvised.experienceCount > 0 && !experienceHopeSpent) {
            for (let i = 0; i < improvised.experienceCount; i++) submit({ type: 'character.adjustHope', name: actor.name, generation: actor.generation, delta: -1 })
            actor.resources.hope -= improvised.experienceCount
            undo.push({ name: actor.name, resource: 'hope', delta: improvised.experienceCount })
            experienceHopeSpent = true
          }
          const requestId=submit({type:'dice.roll',payload:{mode:'dual',source_character_name:actor?.name,modifier_mode:advantage,...(advantage === 'normal' ? {} : { advantage_count: advantageCount }),repeat:1,modifier:traitBonus+modifier.value+improvised.experienceBonus,dice:[]}})
          if (requestId && options.sync?.subscribeEvent) {
            const result = await new Promise<{total:number;critical:boolean;outcome?:string}>((resolve,reject) => {
              const stop=options.sync!.subscribeEvent!(event => {
                if (event.type !== 'dice.rolled' || event.requestId !== requestId) return
                clearTimeout(timer); stop(); resolve(event.roll.results[0])
              })
              const timer=setTimeout(() => { stop(); reject(new Error('ACTION_ROLL_TIMEOUT')) },15000)
            })
            const liveResolved = resolveRollOutcome(result.total, result.critical, (result.outcome as 'critical' | 'hope' | 'fear') ?? 'fear')
            lastRoll = { total: liveResolved.total, outcome: liveResolved.outcome, critical: liveResolved.critical, hopeOrFear: liveResolved.hopeOrFear, hitTargets: liveResolved.hitTargets, missedTargets: liveResolved.missedTargets }
            step.total = lastRoll.total; step.outcome = lastRoll.outcome; step.text = liveResolved.text
          }
          break
        }
        case 'request_reaction_roll': {
          const target = targets[0]
          const difficulty = block.difficulty === 'last_roll_total' ? lastRoll.total : block.difficulty
          const traitZh = termZh(ACTION_TRAIT_ZH, block.trait)
          if (options.mode === 'dry_run') {
            const targetChar = target ? room.characters.find(c => c.name === target.name) : undefined
            const traitBonus = targetChar ? number(targetChar.attributes[block.trait]) : 0
            const a = roll(12), b = roll(12)
            const total = a + b + traitBonus
            const succeeded = a === b || total >= difficulty
            lastRoll = { ...lastRoll, total, outcome: succeeded ? 'reaction_success' : 'reaction_fail' }
            step.total = total
            step.outcome = lastRoll.outcome
            step.text = `模拟${target ? `目标「${target.name}」` : '目标'}进行${traitZh}反应掷骰 ${total}（难度 ${difficulty}），${termZh(ACTION_OUTCOME_ZH, lastRoll.outcome)}`
            break
          }
          const playerId = target ? room.characterBindings?.[target.name] : undefined
          if (target && playerId) {
            const id = crypto.randomUUID()
            submit({type:'action.sendInteraction',interaction:{id,kind:'reaction_roll',targetPlayerId:playerId,targetCharacterName:target.name,trait:block.trait,difficulty,actionName:script.name,attackerName:actorName,runId:script.id}})
            if (options.awaitInteraction) {
              const response = await options.awaitInteraction(id)
              lastRoll = { ...lastRoll, outcome: response.outcome === 'success' ? 'reaction_success' : 'reaction_fail', total: response.rollTotal ?? 0 }
            }
            step.text = `请求「${target.name}」进行${traitZh}反应掷骰（难度 ${difficulty}）`
          } else {
            step.text = `请主持人为${target ? `「${target.name}」` : '目标'}进行${traitZh}反应掷骰（难度 ${difficulty}）`
          }
          break
        }
        case 'deal_damage': {
          const resolveScaleCount = (
            baseCount: number,
            targetBlock: { scaleByProficiency?: boolean; scaleByStat?: DynamicStatRef | null },
          ): { count: number; detail: string } => {
            const stat = effectiveDamageScaleStat(targetBlock)
            if (!stat || baseCount <= 0) return { count: baseCount, detail: '' }
            const mult = resolveDynamicInt({ kind: 'stat', stat, min: 1 }, actor, 1, 20)
            return { count: Math.min(20, baseCount * mult.value), detail: mult.detail }
          }
          const weaponFormula = block.useWeapon === 'primary' ? actor?.primaryWeaponDamage : block.useWeapon === 'secondary' ? actor?.secondaryWeaponDamage : null
          let f: ReturnType<typeof parseFormula>
          try { f = parseFormula(weaponFormula || block.formula) }
          catch { f = parseFormula(block.formula) }
          const scaledBase = resolveScaleCount(f.count, block)
          const baseTotal=f.modifier+Array.from({length:scaledBase.count},()=>roll(f.sides)).reduce((a,b)=>a+b,0)+(lastRoll.critical && f.sides ? f.sides : 0)
          const bonusRolls=new Map<string,{ total: number; detail: string }>()
          const targetDamages: Array<{ name: string; total: number; hpNote?: string }> = []
          for (const target of allowMissDamage ? targets : lastRoll.hitTargets ?? targets) {
            let total=baseTotal
            const parts=[`基础 ${block.formula}${scaledBase.detail ? `（${scaledBase.detail}）` : ''} = ${baseTotal}`]
            for (const bonus of block.conditionalBonuses ?? []) {
              if (bonus.condition && !condition(bonus.condition,target)) continue
              if (!bonusRolls.has(bonus.id)) {
                const formula=parseFormula(bonus.formula)
                const scaledBonus = resolveScaleCount(formula.count, bonus)
                bonusRolls.set(bonus.id, {
                  total: formula.modifier+Array.from({length:scaledBonus.count},()=>roll(formula.sides)).reduce((a,b)=>a+b,0)+(lastRoll.critical && formula.sides ? formula.sides : 0),
                  detail: scaledBonus.detail,
                })
              }
              const extra=bonusRolls.get(bonus.id)!
              total+=extra.total
              parts.push(`${bonus.label ?? bonus.formula}${extra.detail ? `（${extra.detail}）` : ''} +${extra.total}`)
            }
            if (block.halfDamage) { total=Math.floor(total/2); parts.push('半伤') }
            const key=target.actor ? toActorKey(target.actor) : `pc:${target.name}`
            if ([...statuses,...(target.statuses ?? [])].some(s=>s.actorKey===key && s.effects?.some(e=>e.kind===(block.damageType==='physical'?'resistance_physical':'resistance_magic')))) { total=Math.floor(total/2); parts.push('抗性减半') }
            let enemyHpNote = ''
            if (block.mode === 'direct_hp_marks') {
              if (room.characters.some(item => item.name === target.name)) applyTrack(target.name,'hp',Math.max(0,total),true)
              else if (options.mode === 'live' && room.automation?.enabled && room.automation.actionEditor && room.automation.autoEnemyDamage) enemyHpNote = applyEnemyTokenTrack(target, 'hp', Math.max(0, total), true).note ?? ''
            }
            else if (options.mode === 'live' && room.automation?.enabled && room.automation.actionEditor && room.automation.autoEnemyDamage && findEnemyToken(target)?.enemyStatus) {
              const marks = total >= target.thresholdSevere ? 3 : total >= target.thresholdMajor ? 2 : total > 0 ? 1 : 0
              if (marks) enemyHpNote = applyEnemyTokenTrack(target, 'hp', marks, true).note ?? ''
            }
            else if (options.mode === 'live') { const character=room.characters.find(item=>item.name===target.name); const playerId=room.characterBindings?.[target.name]; if (character && playerId) submit({type:'combat.sendDamagePrompt',prompt:{id:crypto.randomUUID(),targetCharacterName:target.name,targetCharacterGeneration:character.generation,targetPlayerId:playerId,attackerName:actorName,hitTotal:lastRoll.total,evasion:target.defense,critical:lastRoll.critical,damageTotal:total,damageDetail:parts.join('，'),severity:total>=target.thresholdSevere?'severe':total>=target.thresholdMajor?'major':'minor',suggestedHp:total>=target.thresholdSevere?3:total>=target.thresholdMajor?2:1,...(block.bypassArmor ? { bypassArmor: true } : {})}}) }
            targetDamages.push({ name: target.name, total, hpNote: enemyHpNote })
          }
          const damageLabel = `${termZh(ACTION_DAMAGE_TYPE_ZH, block.damageType)}伤害`
          step.total = targetDamages.length === 1 ? targetDamages[0].total : undefined
          if (targetDamages.length === 0) {
            const noTargetTotal = block.halfDamage ? Math.floor(baseTotal / 2) : baseTotal
            step.text = `造成 ${noTargetTotal} 点${damageLabel}`
          } else if (targetDamages.length === 1) {
            step.text = `对 ${targetDamages[0].name} 造成 ${targetDamages[0].total} 点${damageLabel}`
          } else if (targetDamages.every(item => item.total === targetDamages[0].total)) {
            step.text = `对 ${targetDamages.map(item => item.name).join('、')} 各造成 ${targetDamages[0].total} 点${damageLabel}`
          } else {
            step.text = `对 ${targetDamages.map(item => `${item.name} 造成 ${item.total} 点`).join('、')}${damageLabel}`
          }
          const hpNotes = targetDamages.map(item => item.hpNote).filter(Boolean)
          if (hpNotes.length) step.text += `；自动扣血 ${hpNotes.join('、')}`
          break
        }
        case 'modify_resource': {
          const amount=resolveDynamicInt(block.amount,actor,0,99)
          if (amount.value<=0) { step.text=`无需调整资源${amount.detail ? `（${amount.detail}）` : ''}`; break }
          const marked = block.mode === 'mark' || block.mode === 'subtract'
          const enemyNotes: string[] = []
          let missingTrackCount = 0
          if (block.target === 'self') {
            if (block.resource==='hp'||block.resource==='stress'||block.resource==='armor') applyTrack(actorName,block.resource,amount.value,marked)
            else if (block.resource==='hope') { const character=room.characters.find(c=>c.name===actorName); if(character) for(let n=0;n<amount.value;n++) { const delta=block.mode==='heal'||block.mode==='add'?1:-1; submit({type:'character.adjustHope',name:actorName,generation:character.generation,delta}); character.resources.hope+=delta; undo.push({name:actorName,resource:'hope',delta:-delta}) } }
            else if (block.resource==='fear') { const delta=block.mode==='heal'||block.mode==='add'?1:-1; for(let n=0;n<amount.value;n++) submit({type:'room.adjustFear',delta}); room.fear.value+=delta*amount.value; undo.push({name:'room',resource:'fear',delta:-delta*amount.value}) }
            else if (block.resource==='indicator') applyCharacterIndicator(actorName, block.indicatorName, block.mode, amount.value)
          } else {
            for (const target of targets) {
              const name = target.name
              if (block.resource==='hp'||block.resource==='stress') {
                if (room.characters.some(c => c.name === name)) {
                  applyTrack(name, block.resource, amount.value, marked)
                } else {
                  const res = applyEnemyTokenTrack(target, block.resource, amount.value, marked)
                  if (res.status === 'applied' && res.note) enemyNotes.push(res.note)
                  else if (res.status === 'no_track') missingTrackCount++
                }
              }
              else if (block.resource==='armor') applyTrack(name,block.resource,amount.value,marked)
              else if (block.resource==='hope') { const character=room.characters.find(c=>c.name===name); if(character) for(let n=0;n<amount.value;n++) { const delta=block.mode==='heal'||block.mode==='add'?1:-1; submit({type:'character.adjustHope',name,generation:character.generation,delta}); character.resources.hope+=delta; undo.push({name,resource:'hope',delta:-delta}) } }
              else if (block.resource==='fear') { const delta=block.mode==='heal'||block.mode==='add'?1:-1; for(let n=0;n<amount.value;n++) submit({type:'room.adjustFear',delta}); room.fear.value+=delta*amount.value; undo.push({name:'room',resource:'fear',delta:-delta*amount.value}) }
              else if (block.resource==='indicator') applyCharacterIndicator(name, block.indicatorName, block.mode, amount.value)
            }
          }
          const enemySuffix = enemyNotes.length > 0 ? `：${enemyNotes.join('、')}` : ''
          const noTrackSuffix = missingTrackCount > 0 ? '（部分敌人未配置生命/压力槽，需主持人手动记录）' : ''
          step.text=`${termZh(ACTION_MODE_ZH, block.mode)}${resourceLabel(block.resource, block.indicatorName)} ${amount.value}${enemySuffix}${noTrackSuffix}${amount.detail ? `（${amount.detail}）` : ''}`; break
        }
        case 'apply_status': { const stacks=resolveDynamicInt(block.stacks??1,actor,1,99); for(const target of block.target==='self'?[{name:actorName,actor:options.actor}]:targets) { const status: ActorStatus={id:crypto.randomUUID(),actorKey:target.actor?toActorKey(target.actor):`pc:${target.name}`,statusId:block.statusId,label:block.label,polarity:block.polarity,stacks:stacks.value,visibility:block.visibility??'public',expiresOn:block.expiresOn,effects:block.effects}; statuses.push(status); submit({type:'status.apply',status}) } step.text=`施加${block.label}状态${stacks.detail ? `（${stacks.detail}）` : ''}`; break }
        case 'remove_status': {
          for(const target of block.target==='self'?[{name:actorName,actor:options.actor}]:targets) { const actorKey=target.actor?toActorKey(target.actor):`pc:${target.name}` as const; submit({type:'status.remove',actorKey,statusId:block.statusId,clearPolarity:block.clearPolarity,stacks:block.stacks}); for(let i=statuses.length-1;i>=0;i--) if(statuses[i].actorKey===actorKey && (block.statusId===undefined||statuses[i].statusId===block.statusId) && (block.clearPolarity===undefined||statuses[i].polarity===block.clearPolarity)) statuses.splice(i,1) }
          const what = block.statusId ? termZh(ACTION_STATUS_ZH, block.statusId) : block.clearPolarity ? `全部${termZh(ACTION_POLARITY_ZH, block.clearPolarity)}` : ''
          step.text=`移除${what}状态`; break
        }
        case 'if_else': {
          const passed = condition(block.condition)
          const prevTargets = targets
          const scopedTargets =
            passed &&
            block.condition.kind === 'last_roll' &&
            (block.condition.outcome === 'hit' || block.condition.outcome === 'critical') &&
            lastRoll.hitTargets !== undefined
              ? lastRoll.hitTargets
              : undefined
          if (scopedTargets) {
            targets = scopedTargets
            step.text = `条件判断：满足（命中 ${scopedTargets.length}/${prevTargets.length} 个目标）`
          } else {
            step.text = `条件判断：${passed ? '满足' : '不满足'}`
          }
          try {
            const previousMissDamage = allowMissDamage
            allowMissDamage = previousMissDamage || !passed || block.condition.kind === 'last_roll' && block.condition.outcome === 'miss'
            try {
            await execute(passed ? block.thenBlocks : block.elseBlocks ?? [])
            } finally { allowMissDamage = previousMissDamage }
          } finally {
            if (scopedTargets && targets === scopedTargets) targets = prevTargets
          }
          break
        }
        case 'prompt_choice': { flush(); const choices=block.options.map(({id,label})=>({id,label})); if(block.skippable) choices.push({id:'__skip__',label:block.skipLabel??'跳过'}); const chosen=await options.choose?.(block.title,choices) ?? choices[0].id; if(block.skippable && chosen==='__skip__') { step.text=`跳过：${block.title}`; break } const option=block.options.find(item=>item.id===chosen); if(!option) throw new Error('INVALID_CHOICE'); step.text=`选择：${option.label}`; await execute(option.blocks); break }
        case 'move_token': {
          const source = findSourceToken()
          if (!source || !room.map) { step.text='未找到来源棋子'; break }
          const anchor = block.target === 'self'
            ? (targets[0]?.actor?.tokenId ? room.map.tokens.find(t => t.id === targets[0].actor?.tokenId) : undefined)
            : source
          if (!anchor) { step.text = '未找到参照目标棋子'; break }
          const radius = block.target === 'area' ? MOVE_RANGE_RADIUS[block.range] : undefined
          const centerDistance = (token: typeof source) => Math.hypot(
            token.x+mapTokenSize(token)/2-anchor.x-mapTokenSize(anchor)/2,
            token.y+mapTokenSize(token)/2-anchor.y-mapTokenSize(anchor)/2,
          )
          const moving = block.target === 'self'
            ? [source]
            : block.target === 'area'
              ? room.map.tokens.filter(token => token.id !== anchor.id && radius !== undefined && tokenTouchesRange(anchor,radius,token) &&
                (block.faction === undefined || block.faction === 'all' || (block.faction === 'ally' ? token.binding?.kind === 'character' : token.binding?.kind !== 'character')))
                .sort((a,b) => (block.direction === 'knockback' ? centerDistance(b)-centerDistance(a) : centerDistance(a)-centerDistance(b)) || a.id.localeCompare(b.id))
              : targets.map(target => room.map?.tokens.find(token => token.id === target.actor?.tokenId)).filter((token): token is typeof source => !!token).sort((a,b) => (block.direction === 'knockback' ? centerDistance(b)-centerDistance(a) : centerDistance(a)-centerDistance(b)) || a.id.localeCompare(b.id))
          const tokenHasPreventMovement = (token: MapToken): boolean => {
            const keys = new Set<string>()
            if (token.binding?.kind === 'character') keys.add(`pc:${token.binding.characterName}`)
            else if (token.binding?.kind === 'enemy') keys.add(`enemy:${token.binding.enemyId}`)
            else {
              keys.add(`enemy:${token.id}`)
              keys.add(`enemy:unbound:${token.id}`)
            }
            const matchedTarget = targets.find(t => t.actor?.tokenId === token.id)
            if (matchedTarget?.actor) keys.add(toActorKey(matchedTarget.actor))
            const pool = matchedTarget?.statuses?.length ? [...statuses, ...matchedTarget.statuses] : statuses
            return pool.some(s => keys.has(s.actorKey) && s.effects?.some(e => e.kind === 'prevent_movement'))
          }
          for(const token of moving) {
            if(token.id === anchor.id) continue
            if(tokenHasPreventMovement(token)) continue
            const dx=token.x+mapTokenSize(token)/2-anchor.x-mapTokenSize(anchor)/2
            const dy=token.y+mapTokenSize(token)/2-anchor.y-mapTokenSize(anchor)/2
            const dist=Math.hypot(dx,dy)
            if(dist===0) continue
            const ux=dx/dist, uy=dy/dist
            const targetRadius=block.distanceMode==='to_range' ? MOVE_RANGE_RADIUS[block.targetRange!] : undefined
            if (targetRadius !== undefined && (block.direction === 'pull' ? tokenTouchesRange(anchor,targetRadius,token) : !tokenTouchesRange(anchor,targetRadius,token))) continue
            const steps=targetRadius !== undefined ? Math.min((options.mapSize ?? MAP_SIZE)*2, Math.ceil(dist)+(options.mapSize ?? MAP_SIZE)) : block.target === 'area'
              ? block.cells ?? (block.direction === 'knockback' ? Math.max(1,Math.ceil(radius!+1-dist)) : Math.max(0,Math.ceil(dist-1)))
              : block.direction === 'knockback' ? block.cells! : Math.min(block.cells!,Math.max(0,Math.floor(dist)-1))
            const sign=block.direction === 'knockback' ? 1 : -1
            const collision=block.collision ?? 'pass_through'
            const origin={x:token.x,y:token.y}
            let destination=origin
            let previous=origin
            for(let cell=1;cell<=steps;cell++) {
              const candidate={x:Math.round(origin.x+ux*sign*cell),y:Math.round(origin.y+uy*sign*cell)}
              if(candidate.x===previous.x && candidate.y===previous.y) continue
              previous=candidate
              const size=mapTokenSize(token)
              const mapSize=options.mapSize ?? MAP_SIZE
              if(candidate.x<0 || candidate.y<0 || candidate.x>mapSize-size || candidate.y>mapSize-size) break
              const occupied=room.map.tokens.some(other => other.id !== token.id &&
                candidate.x < other.x+mapTokenSize(other) && candidate.x+size > other.x &&
                candidate.y < other.y+mapTokenSize(other) && candidate.y+size > other.y)
              // Pulls end on the anchor-facing edge, even if pass-through is enabled.
              if(block.direction==='pull' && occupied &&
                candidate.x < anchor.x+mapTokenSize(anchor) && candidate.x+size > anchor.x &&
                candidate.y < anchor.y+mapTokenSize(anchor) && candidate.y+size > anchor.y) break
              if(occupied && collision==='stop') break
              if(!occupied) destination=candidate
              if(targetRadius !== undefined && (block.direction === 'pull' ? tokenTouchesRange(anchor,targetRadius,{...token,...candidate}) : !tokenTouchesRange(anchor,targetRadius,{...token,...candidate}))) break
            }
            const {x,y}=destination
            if(x===token.x && y===token.y) continue
            options.onTokenMove?.(token.id,block.direction)
            submit({type:'map.token.update',id:token.id,patch:{x,y}})
            token.x=x; token.y=y
          }
          if (block.target === 'self') {
            const dirText = block.direction === 'pull' ? '移向目标' : '远离目标'
            step.text = block.distanceMode === 'to_range'
              ? `将自身${dirText}至${termZh(ACTION_RANGE_ZH, block.targetRange!)}`
              : `将自身${dirText} ${block.cells} 格`
          } else {
            step.text=block.distanceMode === 'to_range' ? `${termZh(ACTION_MODE_ZH, block.direction)}${block.target === 'area' ? '范围目标' : '已选目标'}至${termZh(ACTION_RANGE_ZH, block.targetRange!)}` : block.target === 'area' ? `${termZh(ACTION_MODE_ZH, block.direction)}${termZh(ACTION_MODE_ZH, block.faction ?? 'all')}范围目标` : `${termZh(ACTION_MODE_ZH, block.direction)} ${block.cells} 格`
          }
          break
        }
        case 'adjust_clock': {
          const clock=room.clocks.find(item=>item.name===block.clockName)
          let detail=''
          if(block.mode==='create'&&!clock) {
            const max=resolveDynamicInt(block.max??4,actor,2,12)
            const created={id:crypto.randomUUID(),name:block.clockName,value:0,max:max.value}
            submit({type:'clock.create',id:created.id,name:created.name,max:created.max})
            room.clocks.push(created)
            detail=`，共 ${max.value} 格${max.detail ? `（${max.detail}）` : ''}`
          } else if(clock&&block.mode==='reset') {
            submit({type:'clock.reset',id:clock.id})
            clock.value=0
          } else if(clock&&block.mode==='delete') {
            submit({type:'clock.delete',id:clock.id})
            room.clocks.splice(room.clocks.indexOf(clock),1)
          } else if(clock&&block.mode==='tick') {
            const delta=resolveDynamicInt(block.delta??1,actor,-12,12)
            for(let n=0;n<Math.abs(delta.value);n++) submit({type:'clock.adjust',id:clock.id,delta:delta.value>0?1:-1})
            clock.value=Math.max(0,Math.min(clock.max,clock.value+delta.value))
            detail=` ${delta.value} 格${delta.detail ? `（${delta.detail}）` : ''}`
          }
          step.text=`${termZh(ACTION_MODE_ZH, block.mode)}倒计时「${block.clockName}」${detail}`
          break
        }
        case 'broadcast_log': submit({type:'room.appendLog',text:block.title?`${block.title}：${block.text}`:block.text,tag:block.tag}); step.text=block.title?`${block.title}：${block.text}`:block.text; break
      }
    }
  }
  await execute(script.body)
  flush()
  return {trace,undo,statuses,targets,aborted,mapTokens:room.map?.tokens}
}
