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
  BUILTIN_STATUS_ID_SET,
  computeEffectiveCharacter,
  effectiveDamageScaleStat,
  effectiveStatusClearOn,
  findStatusDef,
  findTrait,
  isDualRollSuccess,
  removeStatusStacks,
  resolveActorStatusModifiers,
  statusDefToActorStatus,
  termZh,
  toActorKey,
  validateActionScript,
  validateStatusTargetCompatibility,
  MAP_SIZE,
  isTokenLineVfxId,
  mapTokenSize,
  MOVE_RANGE_RADIUS,
  VFX_BY_ID,
  type ActionBlock,
  type ActionCondition,
  type ActionScript,
  type CharacterAttribute,
  type DynamicInt,
  type DynamicStatRef,
  type DiceRollResult,
  type CharacterSummary,
  type ActorRef,
  type ActorStatus,
  type MapToken,
  type RoomEvent,
  type RoomNoticeStep,
  type RoomV2Model,
  type StatusRollScope,
  type VfxAnchor,
} from '@dhgc/shared/desktop'
import { tokenTouchesRange } from '../map/map-geometry'
import { parseDamageFormula, parseWeaponFormula, type ParsedDamageFormula } from '../combat/damage-formula'
import { damageSeverity } from '../combat/damage-severity'
import type { EnemyHandCard } from '../combat/enemy-types'
import { matchesMapTokenFaction, resolveAreaAroundSelfTokens, resolveAreaAroundTargetTokens } from './action-editor-helpers'
import type { RoomSync } from '../state/room-sync'
import { MAX_STATUS_TRIGGER_DEPTH, runStatusTriggers, runThresholdStatusTriggers } from '../status/status-triggers'

export const MAX_STEPS = 120
export const MAX_TARGETS = 12
export interface ActionTarget { name: string; actor?: ActorRef; defense: number; thresholdMajor: number; thresholdSevere: number; statuses?: ActorStatus[] }
export interface DryRunStep { blockId: string; kind: ActionBlock['kind']; text: string; detail?: string; summary?: string; total?: number; outcome?: string; hidden?: boolean }
const ROOM_LOG_OMITTED_KINDS = new Set<ActionBlock['kind']>(['select_targets', 'if_else'])
const ACTION_STEP_LABEL_ZH: Partial<Record<ActionBlock['kind'], string>> = {
  pay_resource: '消耗',
  roll_action_check: '掷骰',
  request_reaction_roll: '反应',
  deal_damage: '伤害',
  modify_resource: '资源',
  apply_status: '状态',
  remove_status: '状态',
  move_token: '移动',
  adjust_clock: '倒计时',
  broadcast_log: '播报',
  play_vfx: '特效',
}
export function formatActionNoticeSteps(trace: readonly DryRunStep[], options?: { includeHidden?: boolean }): RoomNoticeStep[] {
  return trace
    .filter(step => !ROOM_LOG_OMITTED_KINDS.has(step.kind) && step.kind !== 'prompt_choice' && (options?.includeHidden || !step.hidden))
    .map(step => {
      const value = (step.detail ?? step.text).replace(/（引用[^）]*）/g, '').trim()
      if (!value) return null
      const label = ACTION_STEP_LABEL_ZH[step.kind]
      return { ...(label ? { label } : {}), value: value.slice(0, 240) } as RoomNoticeStep
    })
    .filter((step): step is RoomNoticeStep => Boolean(step))
    .slice(0, 12)
}
const CONCISE_SECONDARY_KINDS = new Set<ActionBlock['kind']>(['request_reaction_roll', 'pay_resource', 'play_vfx'])
export function formatActionConciseSummary(trace: readonly DryRunStep[], options?: { includeHidden?: boolean }): string {
  const visible = trace.filter(step => !ROOM_LOG_OMITTED_KINDS.has(step.kind) && step.kind !== 'prompt_choice' && (options?.includeHidden || !step.hidden))
  const hasDamage = visible.some(step => step.kind === 'deal_damage')
  const parts: string[] = []
  for (const step of visible) {
    if (CONCISE_SECONDARY_KINDS.has(step.kind)) continue
    if (step.kind === 'roll_action_check' || step.kind === 'deal_damage') {
      const piece = (step.summary ?? step.text).replace(/（引用[^）]*）/g, '').trim()
      if (piece) parts.push(piece)
      continue
    }
    if (!hasDamage) {
      const piece = (step.summary ?? step.text).replace(/（引用[^）]*）/g, '').trim()
      if (piece) parts.push(piece)
    }
  }
  return parts.join(' · ') || formatActionRoomSummary(trace, options)
}
export function formatActionRoomSummary(trace: readonly DryRunStep[], options?: { includeHidden?: boolean }): string {
  return (
    trace
      .filter(step => !ROOM_LOG_OMITTED_KINDS.has(step.kind) && step.kind !== 'prompt_choice' && (options?.includeHidden || !step.hidden))
      .map(step => step.text.replace(/（引用[^）]*）/g, ''))
      .filter(Boolean)
      .join(' · ') || '已执行'
  )
}
export class ActionInterruptedError extends Error {
  readonly confirmedBatches: number
  readonly pendingBatches: number
  readonly undo: ResourceUndoEntry[]
  readonly trace: DryRunStep[]
  constructor(
    message: string,
    confirmedBatches: number,
    pendingBatches: number,
    undo: ResourceUndoEntry[],
    trace: DryRunStep[],
  ) {
    super(message)
    this.confirmedBatches = confirmedBatches
    this.pendingBatches = pendingBatches
    this.undo = undo
    this.trace = trace
  }
}
export function resolveDynamicInt(
  expr: DynamicInt,
  actor: CharacterSummary | undefined,
  minClamp: number,
  maxClamp: number,
  effective?: ReturnType<typeof computeEffectiveCharacter>,
): { value: number; detail: string } {
  if (typeof expr === 'number') return { value: Math.max(minClamp, Math.min(maxClamp, expr)), detail: '' }
  const stat = expr.stat === 'spellcast' ? actor?.spellcastTrait : expr.stat
  const raw = expr.stat === 'proficiency'
    ? (effective?.proficiency.effective ?? actor?.proficiency ?? 0)
    : stat
      ? (effective?.attributes[stat as keyof CharacterSummary['attributes']]?.effective ?? (Number(actor?.attributes[stat as keyof CharacterSummary['attributes']]) || 0))
      : 0
  const shifted = raw + (expr.offset ?? 0)
  const value = Math.max(minClamp, Math.min(maxClamp, Math.max(expr.min ?? -99, Math.min(expr.max ?? 99, shifted))))
  const name = termZh(ACTION_DYNAMIC_STAT_ZH, expr.stat)
  return { value, detail: `引用${name} ${raw}${shifted !== raw ? `，调整后 ${shifted}` : ''}${value !== shifted ? `，按保底或上限取 ${value}` : ''}` }
}
export interface ResourceUndoEntry { name: string; resource: string; delta: number; index?: number; generation?: number; enemyId?: string }
export function resolveEnemyUndoPatches(
  tokens: readonly MapToken[] | undefined,
  entries: readonly ResourceUndoEntry[],
): Array<{ tokenId: string; enemyId?: string; enemyStatus: NonNullable<MapToken['enemyStatus']> }> {
  const patches = new Map<string, { enemyId?: string; enemyStatus: NonNullable<MapToken['enemyStatus']> }>()
  for (const entry of [...entries].reverse()) {
    const match = /^enemy:(.+):(hp|stress)$/.exec(entry.resource)
    if (!match) continue
    const [, tokenId, track] = match
    const token = tokens?.find(t => t.id === tokenId)
    if (!token?.enemyStatus || entry.enemyId && (token.binding?.kind !== 'enemy' || token.binding.enemyId !== entry.enemyId)) continue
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
  draft?: RoomV2Model
  sync?: Pick<RoomSync, 'submit'> & Partial<Pick<RoomSync, 'waitForEvent' | 'waitForCommit' | 'playVfx' | 'options'>>
  targets?: ActionTarget[]
  selectTargets?: (block: Extract<ActionBlock, { kind: 'select_targets' }>) => Promise<ActionTarget[] | null>
  mockTarget?: ActionTarget
  roll?: (sides: number) => number
  choose?: (title: string, options: Array<{id:string;label:string}>) => Promise<string> | string
  awaitInteraction?: (interactionId: string) => Promise<{ outcome: 'success' | 'fail' | 'ignore'; rollTotal?: number }>
  promptGmReaction?: (request: { targets: ActionTarget[]; trait: CharacterAttribute; difficulty: number; actionName: string; attackerName: string }) => Promise<'individual' | 'group' | 'ignore'>
  onNotice?: (message: string) => void
  onStatusIncompatible?: (info: { statusName: string; targetName: string; reason: string }) => void
  onTokenMove?: (tokenId: string, direction: 'knockback' | 'pull') => void
  mapSize?: number
  getImprovised?: () => { advantageCount: number; experienceBonus: number; experienceCount: number }
  triggerDepth?: number
}
export interface ActionRunResult { trace: DryRunStep[]; undo: ResourceUndoEntry[]; statuses: ActorStatus[]; targets: ActionTarget[]; aborted: boolean; mapTokens?: MapToken[]; sentBatchIds?: string[]; confirmedBatches?: number; pendingBatches?: number }
const number = (value: string | null | undefined): number => Number(value) || 0
export function tokenToActionTarget(
  token: MapToken,
  characters: readonly CharacterSummary[],
  enemyHand?: readonly EnemyHandCard[],
): ActionTarget {
  const binding = token.binding
  if (binding?.kind === 'character') {
    const character = characters.find(item => item.name === binding.characterName)
    return {
      name: character?.name ?? token.name,
      actor: { kind: 'character', name: binding.characterName, generation: character?.generation, tokenId: token.id },
      defense: number(character?.evasion) || 12,
      thresholdMajor: number(character?.minorThreshold) || 7,
      thresholdSevere: number(character?.majorThreshold) || 14,
    }
  }
  const enemy = binding?.kind === 'enemy' ? enemyHand?.find(item => item.instanceId === binding.enemyId) : undefined
  const name = enemy?.name ?? (enemyHand && binding?.kind === 'enemy' ? binding.enemyName : token.name)
  const instanceId = binding?.kind === 'enemy' ? binding.enemyId : `unbound:${token.id}`
  return {
    name,
    actor: { kind: 'enemy', instanceId, enemyName: name, tokenId: token.id },
    defense: enemy?.difficulty ?? token.enemyStatus?.difficulty ?? 12,
    thresholdMajor: enemy?.majorThreshold ?? token.enemyStatus?.majorThreshold ?? 7,
    thresholdSevere: enemy?.severeThreshold ?? token.enemyStatus?.severeThreshold ?? 14,
  }
}

export async function runActionScript(options: ActionRunOptions): Promise<ActionRunResult> {
  const script = validateActionScript(options.script)
  if (options.mode === 'live' && !options.sync) throw new Error('RoomSync required')
  const room = options.draft ?? structuredClone(options.room)
  const characterFor = ({ actor: ref, name }: Pick<ActionTarget, 'actor' | 'name'>) => {
    if (ref?.kind === 'enemy') return undefined
    return room.characters.find(c => c.name === (ref?.name ?? name) && (ref?.generation === undefined || c.generation === ref.generation))
  }
  const actor = characterFor({ actor: options.actor, name: '' })
  const trace: DryRunStep[] = [], undo: ResourceUndoEntry[] = []
  let experienceHopeSpent = false
  let statuses = [...(room.statuses ?? [])]
  let initialSelection = Boolean(options.targets?.length)
  let targets = (options.targets ?? (options.mockTarget ? [options.mockTarget] : [])).slice(0,MAX_TARGETS)
  let lastRoll: {
    total: number
    outcome: 'hit' | 'miss' | 'critical' | 'hope' | 'fear' | 'reaction_fail' | 'reaction_success'
    critical: boolean
    hopeOrFear: 'critical' | 'hope' | 'fear'
    hitTargets?: ActionTarget[]
    missedTargets?: ActionTarget[]
    reactionSucceededTargets?: ActionTarget[]
    reactionFailedTargets?: ActionTarget[]
  } = { total: 0, outcome: 'miss', critical: false, hopeOrFear: 'fear' }
  let aborted = false
  let allowMissDamage = false
  let steps = 0
  let vfxCount = 0
  const roll = (sides: number) => Math.max(1,Math.min(sides,Math.floor(options.roll?.(sides) ?? (Math.floor(Math.random()*sides)+1))))
  type Draft = Parameters<NonNullable<ActionRunOptions['sync']>['submit']>[0]
  const pending: Draft[] = []
  const confirmedUndo: ResourceUndoEntry[] = []
  const sentBatchIds: string[] = []
  let confirmedBatches = 0
  let pendingBatches = 0
  const flush = async (from = 0) => {
    if (options.mode !== 'live') return true
    let changed = !options.sync!.waitForCommit
    while (pending.length) {
      const commands = pending.splice(0, 8)
      const chunkFrom = from
      from -= commands.length
      const id = options.sync!.submit({ type: 'room.batch', commands } as Draft)
      sentBatchIds.push(id)
      pendingBatches++
      if (options.sync!.waitForCommit) {
        const event = await options.sync!.waitForCommit(id)
        pendingBatches--
        confirmedBatches++
        if (event?.type !== 'room.batched') continue
        for (const item of event.events) {
          const index = Number(item.requestId.slice(id.length + 1))
          const cmd = commands[index]
          if (index >= chunkFrom) changed = true
          if (item.type === 'character.resourcesChanged') {
            const character = characterFor({ name: item.name, actor: { kind: 'character', name: item.name, generation: item.generation } })
            if (character) character.resources = structuredClone(item.resources)
            const owner = { name: item.name, generation: item.generation }
            if (cmd?.type === 'character.setMark') confirmedUndo.push({ ...owner, resource: cmd.resource, index: cmd.index, delta: cmd.marked ? -1 : 1 })
            if (cmd?.type === 'character.adjustHope') confirmedUndo.push({ ...owner, resource: 'hope', delta: -cmd.delta })
          } else if (item.type === 'room.fearChanged' && cmd?.type === 'room.adjustFear') {
            room.fear.value = item.fear.value
            confirmedUndo.push({ name: 'room', resource: 'fear', delta: -cmd.delta })
          }
        }
      }
    }
    return changed
  }
  const submit = (command: Draft) => {
    if (options.mode !== 'live') return undefined
    if (command.type === 'dice.roll' || command.type === 'action.sendInteraction' || command.type === 'combat.sendDamagePrompt') return options.sync!.submit(command)
    pending.push(command)
    return undefined
  }
  const actorName = options.actor.kind === 'character' ? options.actor.name : options.actor.enemyName ?? options.actor.instanceId
  const actorCharName = options.actor.kind === 'character' ? options.actor.name : undefined
  const findSourceToken = (): MapToken | undefined =>
    room.map?.tokens.find(t => t.id === options.actor.tokenId) ??
    (actorCharName !== undefined
      ? room.map?.tokens.find(t => t.binding?.kind === 'character' && t.binding.characterName === actorCharName)
      : undefined)
  const resolveTokenTarget = (token: MapToken) =>
    targets.find(target => target.actor?.tokenId === token.id) ?? tokenToActionTarget(token, room.characters)
  const statusAutomationEnabled = Boolean(room.automation?.statusAutomationEnabled)
  const triggerDepth = options.triggerDepth ?? 0
  const actorKey = toActorKey(options.actor)
  let pendingOnRollTick = false
  const flushPendingOnRollTick = () => {
    if (!pendingOnRollTick) return
    pendingOnRollTick = false
    for (let i = statuses.length - 1; i >= 0; i--) {
      const s = statuses[i]
      if (s.actorKey !== actorKey || effectiveStatusClearOn(s) !== 'on_roll') continue
      const rem = (s.remainingCount ?? 1) - 1
      if (rem > 0) statuses[i] = { ...s, remainingCount: rem }
      else statuses.splice(i, 1)
    }
  }
  const getEffectiveActor = () => actor ? computeEffectiveCharacter(actor, statuses, statusAutomationEnabled, room.statusDefs) : undefined
  const getActorMods = () => resolveActorStatusModifiers(actorKey, statuses, statusAutomationEnabled, room.statusDefs)
  const effectiveTargetDefense = (target: ActionTarget): number => {
    const key = target.actor ? toActorKey(target.actor) : `pc:${target.name}` as const
    const mods = resolveActorStatusModifiers(key, [...statuses, ...(target.statuses ?? [])], statusAutomationEnabled, room.statusDefs)
    return target.defense + (target.actor?.kind === 'enemy' ? mods.numeric.difficulty.total : mods.numeric.evasion.total)
  }
  const effectiveTargetThresholds = (target: ActionTarget): { major: number; severe: number } => {
    const key = target.actor ? toActorKey(target.actor) : `pc:${target.name}` as const
    const mods = resolveActorStatusModifiers(key, [...statuses, ...(target.statuses ?? [])], statusAutomationEnabled, room.statusDefs)
    return {
      major: Math.max(0, target.thresholdMajor + mods.numeric.majorThreshold.total),
      severe: Math.max(0, target.thresholdSevere + mods.numeric.severeThreshold.total),
    }
  }
  const findEnemyToken = ({ actor: ref }: Pick<ActionTarget, 'actor'>): MapToken | undefined => {
    if (ref?.kind !== 'enemy') return
    return room.map?.tokens.find(t => t.binding?.kind === 'enemy'
      ? t.binding.enemyId === ref.instanceId
      : !t.binding && t.id === ref.tokenId && ref.instanceId === `unbound:${t.id}`)
  }
  const applyEnemyTokenTrack = (
    target: Pick<ActionTarget, 'actor'>,
    resource: 'hp' | 'stress',
    amount: number,
    marked: boolean,
  ): { status: 'applied' | 'no_track' | 'not_enemy'; note?: string; hpMarkedDelta?: number } => {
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
      if (stressDelta !== 0) undo.push({ name: token.name, enemyId: token.binding?.kind === 'enemy' ? token.binding.enemyId : undefined, resource: `enemy:${token.id}:stress`, delta: stressDelta })
      if (hpDelta !== 0) undo.push({ name: token.name, enemyId: token.binding?.kind === 'enemy' ? token.binding.enemyId : undefined, resource: `enemy:${token.id}:hp`, delta: hpDelta })
      submit({ type: 'map.token.update', id: token.id, patch: { enemyStatus: next } })
    }
    const note = resource === 'hp'
      ? `${token.name}(${next.hpMarked}/${next.hpMax})`
      : overflowed
        ? `${token.name}(压力已满，溢出至生命 ${next.hpMarked}/${next.hpMax})`
        : `${token.name}(${next.stressMarked}/${next.stressMax})`
    return { status: 'applied', note, hpMarkedDelta: next.hpMarked - prev.hpMarked }
  }
  const applyTrack = (name: string, resource: 'hp'|'stress'|'armor', amount: number, marked: boolean): number => {
    const character = room.characters.find(item => item.name === name)
    if (!character) return 0
    const track = [...character.resources[resource]]
    let applied = 0
    for (let n=0;n<amount;n++) {
      const index = marked ? track.findIndex(value => !value) : track.findLastIndex(value => value)
      if (index < 0) {
        if (resource === 'stress' && marked) applyTrack(name,'hp',1,true)
        break
      }
      track[index] = marked
      applied++
      undo.push({name,resource,delta:marked ? -1 : 1,index})
      submit({type:'character.setMark',name,generation:character.generation,resource,index,marked})
    }
    character.resources[resource] = track
    return applied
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
      const enemyHp = !marks && c.target === 'target' && target ? findEnemyToken(target)?.enemyStatus : undefined
      const max = marks?.length ?? enemyHp?.hpMax
      if (max === undefined) return false
      const available = max - (marks?.filter(Boolean).length ?? enemyHp?.hpMarked ?? 0)
      return c.op === 'full' ? available === max
        : c.op === 'not_full' ? available < max
          : c.op === 'gte_half' ? available >= Math.ceil(max / 2)
            : available >= (c.value ?? 0)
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
      const pendingStart = pending.length
      switch (block.kind) {
        case 'pay_resource': {
          const amount = resolveDynamicInt(block.amount, actor, 0, 99, getEffectiveActor())
          if (amount.value <= 0) { step.text = `无需支付${amount.detail ? `（${amount.detail}）` : ''}`; break }
          if (statusAutomationEnabled && block.actor !== 'room' && block.resource === 'armor' && getActorMods().flags.preventArmorMark) {
            step.text = block.onInsufficient === 'abort' ? '当前状态禁止标记护甲槽，已中止' : '当前状态禁止标记护甲槽'
            if (block.onInsufficient === 'abort') aborted = true
            break
          }
          const current = block.actor === 'room' ? room.fear.value : block.resource === 'hope' ? actor?.resources.hope ?? 0 : block.resource === 'indicator' ? actor?.resources.indicators?.find(item => item.name === block.indicatorName)?.value ?? 0 : block.resource === 'hp' || block.resource === 'stress' || block.resource === 'armor' ? actor?.resources[block.resource].filter(value => !value).length ?? 0 : 0
          if (current < amount.value) { step.text = block.onInsufficient === 'abort' ? '资源不足，已中止' : '资源不足'; if (block.onInsufficient === 'abort') aborted = true; break }
          step.text = `支付 ${amount.value} 点${resourceLabel(block.resource, block.indicatorName)}${amount.detail ? `（${amount.detail}）` : ''}`
          if (block.actor === 'room' && block.resource === 'fear') { for(let n=0;n<amount.value;n++) submit({type:'room.adjustFear',delta:-1}); room.fear.value -= amount.value; undo.push({name:'room',resource:'fear',delta:amount.value}) }
          else if (actor && block.resource === 'hope') { for(let n=0;n<amount.value;n++) submit({type:'character.adjustHope',name:actor.name,generation:actor.generation,delta:-1}); actor.resources.hope -= amount.value; undo.push({name:actor.name,resource:'hope',delta:amount.value}) }
          else if (actor && (block.resource === 'hp' || block.resource === 'stress' || block.resource === 'armor')) {
            const applied = applyTrack(actor.name, block.resource, amount.value, true)
            if (applied > 0 && statusAutomationEnabled && triggerDepth < MAX_STATUS_TRIGGER_DEPTH && (block.resource === 'hp' || block.resource === 'armor')) {
              if (!await flush(pendingStart)) break
              room.statuses = [...statuses]
              const payTriggers = await runStatusTriggers({
                when: block.resource === 'armor' ? 'on_armor_marked' : 'on_damage_taken',
                actorKeys: [actorKey],
                room,
                draft: room, sync: options.sync,
                mode: options.mode,
                statusesOverride: statuses,
                depth: triggerDepth,
                roll: options.roll,
                suppressRoomLog: true,
              })
              for (const entry of payTriggers.entries) {
                trace.push({ blockId: `${block.id}_${block.resource}`, kind: 'broadcast_log', text: entry.text, ...(entry.hidden ? { hidden: true } : {}) })
              }
            }
          }
          else if (actor && block.resource === 'indicator') { const indicator=actor.resources.indicators?.find(item=>item.name===block.indicatorName); if(indicator) { for(let n=0;n<amount.value;n++) submit({type:'character.adjustIndicator',name:actor.name,generation:actor.generation,id:indicator.id,delta:-1}); indicator.value-=amount.value; undo.push({name:actor.name,resource:`indicator:${indicator.name}`,delta:amount.value}) } }
          break
        }
        case 'select_targets': {
          lastRoll.hitTargets = undefined
          lastRoll.missedTargets = undefined
          if (options.mode === 'live' && targets.length === 0 && options.selectTargets && (block.mode === 'single' || block.mode === 'multi' || block.mode === 'area_around_target')) {
            await flush()
            const selected = await options.selectTargets(block)
            if (selected === null) { aborted = true; step.text = '已取消选择目标'; break }
            targets = selected.slice(0, MAX_TARGETS)
          }
          const maxCount = block.maxCount === undefined ? MAX_TARGETS : resolveDynamicInt(block.maxCount, actor, 1, 12, getEffectiveActor()).value
          const source = block.mode === 'area_around_self' ? findSourceToken() : undefined
          const primary = block.mode === 'area_around_target' && targets.length === 1
            ? room.map?.tokens.find(token => token.id === targets[0].actor?.tokenId)
            : undefined
          if (block.mode === 'self') {
            targets = [{name:actorName,actor:options.actor,defense:number(actor?.evasion),thresholdMajor:number(actor?.minorThreshold),thresholdSevere:number(actor?.majorThreshold)}]
          } else if (initialSelection && block.mode === 'area_around_self') {
            targets = targets.slice(0, maxCount)
          } else if (source && room.map) {
            targets = resolveAreaAroundSelfTokens(room.map.tokens, source, block.faction, block.range, maxCount).map(resolveTokenTarget)
          } else if (primary && room.map) {
            targets = resolveAreaAroundTargetTokens(room.map.tokens, primary, block.faction, block.aoeRadius ?? 'very_close', maxCount).map(resolveTokenTarget)
          } else {
            targets = targets.filter(({ actor }) => !actor || matchesMapTokenFaction({ binding: actor }, block.faction)).slice(0, block.mode === 'single' ? 1 : maxCount)
          }
          initialSelection = false
          const namesText = targets.length > 0 ? `（${targets.map(t => t.name).join('、')}）` : ''
          const dynamicText = block.maxCount && typeof block.maxCount !== 'number' ? `（${resolveDynamicInt(block.maxCount, actor, 1, 12, getEffectiveActor()).detail}）` : ''
          step.text = `选择 ${targets.length} 个目标${namesText}${dynamicText}`
          break
        }
        case 'roll_action_check': {
          flushPendingOnRollTick()
          const effectiveActor = getEffectiveActor()
          const actorMods = getActorMods()
          const modifier = block.modifier === undefined ? { value: 0, detail: '' } : resolveDynamicInt(block.modifier, actor, -99, 99, effectiveActor)
          const improvised = options.getImprovised?.() ?? { advantageCount: 0, experienceBonus: 0, experienceCount: 0 }
          const rollScope: StatusRollScope = block.trait === 'primary_weapon' || block.trait === 'secondary_weapon'
            ? 'weapon'
            : block.trait === 'spellcast'
              ? 'spellcast'
              : 'all'
          const statusRollBonus = actorMods.rollBonus.forScope(rollScope).total
          const configuredAdvantage = (() => {
            if (block.advantage !== 'auto') return block.advantage
            let hasAdv = actorMods.flags.rollAdvantage
            let hasDisadv = actorMods.flags.rollDisadvantage
            for (const t of targets) {
              const key = t.actor ? toActorKey(t.actor) : `pc:${t.name}` as const
              const targetMods = resolveActorStatusModifiers(key, [...statuses, ...(t.statuses ?? [])], statusAutomationEnabled, room.statusDefs)
              if (targetMods.flags.grantAdvantageAgainst) hasAdv = true
              if (targetMods.flags.imposeDisadvantageAgainst) hasDisadv = true
            }
            if (hasAdv && !hasDisadv) return 'advantage'
            if (hasDisadv && !hasAdv) return 'disadvantage'
            return 'normal'
          })()
          const advantage = improvised.advantageCount > 0 ? 'advantage' : improvised.advantageCount < 0 ? 'disadvantage' : configuredAdvantage
          const advantageCount = improvised.advantageCount ? Math.abs(improvised.advantageCount) : 1
          const trait = block.trait === 'primary_weapon' ? findTrait(actor?.primaryWeaponTrait) : block.trait === 'secondary_weapon' ? findTrait(actor?.secondaryWeaponTrait) : block.trait === 'spellcast' ? actor?.spellcastTrait : block.trait
          const traitBonus = trait
            ? (effectiveActor?.attributes[trait as keyof CharacterSummary['attributes']]?.effective ?? number(actor?.attributes[trait as keyof CharacterSummary['attributes']]))
            : 0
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
          if (options.mode === 'live' && actor && improvised.experienceCount > 0 && !experienceHopeSpent) {
            for (let i = 0; i < improvised.experienceCount; i++) submit({ type: 'character.adjustHope', name: actor.name, generation: actor.generation, delta: -1 })
            actor.resources.hope -= improvised.experienceCount
            undo.push({ name: actor.name, resource: 'hope', delta: improvised.experienceCount })
            experienceHopeSpent = true
          }
          const totalRollModifier = traitBonus + modifier.value + statusRollBonus + improvised.experienceBonus
          await flush()
          const requestId=submit({type:'dice.roll',silentLog:true,payload:{mode:'dual',source_character_name:actor?.name,label:script.name.slice(0,48),modifier_mode:advantage,...(advantage === 'normal' ? {} : { advantage_count: advantageCount }),repeat:1,modifier:totalRollModifier,dice:[]}})
          let result: Pick<DiceRollResult, 'total' | 'critical' | 'outcome' | 'hope' | 'fear' | 'advantage_roll' | 'advantage_rolls'>
          if (requestId && options.sync?.waitForEvent) {
            const event = await options.sync.waitForEvent(
              (item): item is Extract<RoomEvent, { type: 'dice.rolled' }> => item.type === 'dice.rolled' && item.requestId === requestId,
              { requestId, timeoutMs: 15_000, timeoutMessage: 'ACTION_ROLL_TIMEOUT' },
            )
            result = event.roll.results[0]
          } else {
            const a = roll(12), b = roll(12)
            const advRolls = advantage === 'normal' ? [] : Array.from({ length: advantageCount }, () => roll(6))
            const advMax = advRolls.length ? Math.max(...advRolls) : undefined
            const bonus = advMax === undefined ? 0 : advMax * (advantage === 'advantage' ? 1 : -1)
            result = {
              total: a + b + bonus + totalRollModifier,
              critical: a === b,
              outcome: a === b ? 'critical' : a > b ? 'hope' : 'fear',
              hope: a,
              fear: b,
              ...(advMax !== undefined ? { advantage_roll: advMax, advantage_rolls: advRolls } : {}),
            }
          }
          const { text, ...outcome } = resolveRollOutcome(result.total, result.critical, result.outcome ?? 'fear')
          lastRoll = outcome
          step.total = outcome.total
          step.outcome = outcome.outcome
          step.text = text
          step.summary = `动作检定 ${outcome.total} · ${termZh(ACTION_OUTCOME_ZH, outcome.outcome)}`
          const advDetail = result.advantage_roll !== undefined
            ? ` ${advantage === 'disadvantage' ? '−' : '+'} ${(result.advantage_rolls ?? [result.advantage_roll]).length}d6[${(result.advantage_rolls ?? [result.advantage_roll]).join(',')}]取高${result.advantage_roll}`
            : ''
          const modDetail = totalRollModifier !== 0 ? ` ${totalRollModifier > 0 ? '+' : '−'} ${Math.abs(totalRollModifier)}` : ''
          const hopeFearTag = outcome.critical ? '关键成功' : outcome.hopeOrFear === 'hope' ? '希望' : '恐惧'
          const faceDetail = result.hope !== undefined && result.fear !== undefined
            ? `希望[${result.hope}] + 恐惧[${result.fear}]${advDetail}${modDetail} = ${outcome.total}`
            : `总计 ${outcome.total}`
          const targetDetail = outcome.hitTargets && targets.length > 1
            ? `；命中 ${outcome.hitTargets.map(t => t.name).join('、') || '无'}${outcome.missedTargets?.length ? `，未中 ${outcome.missedTargets.map(t => `${t.name}(${effectiveTargetDefense(t)})`).join('、')}` : ''}`
            : ''
          step.detail = `${faceDetail}（${termZh(ACTION_OUTCOME_ZH, outcome.outcome)} · ${hopeFearTag}${targetDetail}）`
          // Strict order: 1. Enjoy modifiers (done above) -> 2. Run on_roll & on_hit triggers -> 3. Tick/clear on_roll statuses.
          if (statusAutomationEnabled && triggerDepth < MAX_STATUS_TRIGGER_DEPTH) {
            room.statuses = [...statuses]
            const rollTriggers = await runStatusTriggers({
              when: 'on_roll',
              actorKeys: [actorKey],
              room,
              draft: room, sync: options.sync,
              mode: options.mode,
              statusesOverride: statuses,
              depth: triggerDepth,
              roll: options.roll,
              suppressRoomLog: true,
            })
            for (const entry of rollTriggers.entries) {
              trace.push({ blockId: `${block.id}_on_roll`, kind: 'broadcast_log', text: entry.text, ...(entry.hidden ? { hidden: true } : {}) })
            }
            if (outcome.outcome === 'hit' || outcome.outcome === 'critical') {
              const hitRefs = (outcome.hitTargets ?? targets).map(t => t.actor).filter((ref): ref is ActorRef => Boolean(ref))
              const hitTriggers = await runStatusTriggers({
                when: 'on_hit',
                actorKeys: [actorKey],
                room,
                draft: room, sync: options.sync,
                mode: options.mode,
                statusesOverride: statuses,
                targetRefs: hitRefs.length ? hitRefs : undefined,
                depth: triggerDepth,
                roll: options.roll,
                suppressRoomLog: true,
              })
              for (const entry of hitTriggers.entries) {
                trace.push({ blockId: `${block.id}_on_hit`, kind: 'broadcast_log', text: entry.text, ...(entry.hidden ? { hidden: true } : {}) })
              }
            }
            // Defer on_roll clear until after subsequent deal_damage in the same action (or before a second roll / self apply_status)
            pendingOnRollTick = true
          }
          break
        }
        case 'request_reaction_roll': {
          const difficulty = block.difficulty === 'last_roll_total' ? lastRoll.total : block.difficulty
          const traitZh = termZh(ACTION_TRAIT_ZH, block.trait)
          const succeededTargets: ActionTarget[] = []
          const failedTargets: ActionTarget[] = []
          const ignoredTargets: ActionTarget[] = []
          const targetRecords: Array<{ name: string; status: 'success' | 'fail' | 'ignore'; total?: number; rollDetail?: string }> = []
          const formatReactionFaces = (hope: number | undefined, fear: number | undefined, mod: number, total: number): string => {
            if (hope === undefined || fear === undefined) return `${total}`
            const modText = mod > 0 ? `+${mod}` : mod < 0 ? `${mod}` : ''
            return `希望[${hope}]+恐惧[${fear}]${modText}=${total}`
          }
          const rollReactionFor = async (t: ActionTarget | undefined): Promise<{ total: number; critical: boolean; succeeded: boolean; rollDetail: string }> => {
            const targetChar = t ? characterFor(t) : undefined
            const effectiveTarget = targetChar ? computeEffectiveCharacter(targetChar, statuses, statusAutomationEnabled, room.statusDefs) : undefined
            const traitBonus = targetChar ? (effectiveTarget?.attributes[block.trait]?.effective ?? number(targetChar.attributes[block.trait])) : 0
            if (options.mode === 'live' && options.sync?.waitForEvent) {
              const reqId = submit({
                type: 'dice.roll',
                silentLog: true,
                payload: {
                  mode: 'dual',
                  reaction: true,
                  ...(targetChar ? { source_character_name: targetChar.name } : {}),
                  label: `${t ? `${t.name} · ` : ''}${traitZh}反应`.slice(0, 48),
                  modifier_mode: 'normal',
                  repeat: 1,
                  modifier: traitBonus,
                  dice: [],
                },
              })
              if (reqId) {
                try {
                  const rolled = await options.sync.waitForEvent(
                    (event): event is Extract<RoomEvent, { type: 'dice.rolled' }> => event.type === 'dice.rolled' && event.requestId === reqId,
                    { requestId: reqId, timeoutMs: 10_000 },
                  )
                  const first = rolled.roll.results[0]
                  if (first) {
                    return {
                      total: first.total,
                      critical: Boolean(first.critical),
                      succeeded: isDualRollSuccess(first, difficulty),
                      rollDetail: formatReactionFaces(first.hope, first.fear, traitBonus, first.total),
                    }
                  }
                } catch { /* fall back to local dice on timeout */ }
              }
            }
            const a = roll(12), b = roll(12)
            const total = a + b + traitBonus
            const critical = a === b
            return {
              total,
              critical,
              succeeded: isDualRollSuccess({ total, critical }, difficulty),
              rollDetail: formatReactionFaces(a, b, traitBonus, total),
            }
          }
          if (options.mode === 'dry_run') {
            const pool = targets.length > 0 ? targets : [undefined]
            let lastTotal = 0
            const summaries: string[] = []
            const details: string[] = []
            for (const t of pool) {
              const res = await rollReactionFor(t)
              lastTotal = res.total
              if (t) (res.succeeded ? succeededTargets : failedTargets).push(t)
              const targetLabel = t ? t.name : '目标'
              summaries.push(`${targetLabel} ${res.total}(${res.succeeded ? '成功' : '失败'})`)
              details.push(`${targetLabel} ${res.rollDetail}（${res.succeeded ? '成功' : '失败'}）`)
            }
            const outcome = failedTargets.length > 0 ? 'reaction_fail' : succeededTargets.length > 0 ? 'reaction_success' : (lastTotal >= difficulty ? 'reaction_success' : 'reaction_fail')
            lastRoll = { ...lastRoll, total: lastTotal, outcome, reactionSucceededTargets: succeededTargets, reactionFailedTargets: failedTargets }
            step.total = lastTotal
            step.outcome = outcome
            step.text = `模拟${traitZh}反应掷骰（难度 ${difficulty}）：${summaries.join('、')}，${termZh(ACTION_OUTCOME_ZH, outcome)}`
            step.detail = `${traitZh}反应（难度 ${difficulty}）｜ ${details.join('、')}`
            break
          }
          await flush()
          const boundTargets = targets.filter(t => Boolean(characterFor(t) && room.characterBindings?.[t.name]))
          const gmTargets = targets.filter(t => !boundTargets.includes(t))
          let lastTotal = 0
          if (boundTargets.length > 0) {
            const results = await Promise.all(boundTargets.map(async t => {
              const playerId = room.characterBindings![t.name]
              const id = crypto.randomUUID()
              submit({ type: 'action.sendInteraction', interaction: { id, kind: 'reaction_roll', targetPlayerId: playerId, targetCharacterName: t.name, trait: block.trait, difficulty, actionName: script.name, attackerName: actorName, runId: script.id } })
              if (!options.awaitInteraction) return { target: t, outcome: 'ignore' as const, rollTotal: 0 }
              const res = await options.awaitInteraction(id)
              return { target: t, outcome: res.outcome, rollTotal: res.rollTotal ?? 0 }
            }))
            for (const item of results) {
              if (item.rollTotal) lastTotal = item.rollTotal
              if (item.outcome === 'success') succeededTargets.push(item.target)
              else if (item.outcome === 'fail') failedTargets.push(item.target)
              else ignoredTargets.push(item.target)
              targetRecords.push({
                name: item.target.name,
                status: item.outcome,
                ...(item.rollTotal ? { total: item.rollTotal } : {}),
              })
            }
          }
          if (gmTargets.length > 0) {
            if (options.promptGmReaction) {
              const gmMode = await options.promptGmReaction({ targets: gmTargets, trait: block.trait, difficulty, actionName: script.name, attackerName: actorName })
              if (gmMode === 'individual') {
                for (const t of gmTargets) {
                  const res = await rollReactionFor(t)
                  lastTotal = res.total
                  ;(res.succeeded ? succeededTargets : failedTargets).push(t)
                  targetRecords.push({ name: t.name, status: res.succeeded ? 'success' : 'fail', total: res.total, rollDetail: res.rollDetail })
                }
              } else if (gmMode === 'group') {
                const res = await rollReactionFor(gmTargets[0])
                lastTotal = res.total
                if (res.succeeded) succeededTargets.push(...gmTargets)
                else failedTargets.push(...gmTargets)
                for (const t of gmTargets) {
                  targetRecords.push({ name: t.name, status: res.succeeded ? 'success' : 'fail', total: res.total, rollDetail: res.rollDetail })
                }
              } else {
                ignoredTargets.push(...gmTargets)
                for (const t of gmTargets) targetRecords.push({ name: t.name, status: 'ignore' })
              }
            } else {
              for (const t of gmTargets) {
                const res = await rollReactionFor(t)
                lastTotal = res.total
                ;(res.succeeded ? succeededTargets : failedTargets).push(t)
                targetRecords.push({ name: t.name, status: res.succeeded ? 'success' : 'fail', total: res.total, rollDetail: res.rollDetail })
              }
            }
          }
          const outcome = failedTargets.length > 0 ? 'reaction_fail' : 'reaction_success'
          lastRoll = { ...lastRoll, total: lastTotal, outcome, reactionSucceededTargets: succeededTargets, reactionFailedTargets: failedTargets }
          step.total = lastTotal
          step.outcome = outcome
          const parts: string[] = []
          if (succeededTargets.length) parts.push(`成功：${succeededTargets.map(t => t.name).join('、')}`)
          if (failedTargets.length) parts.push(`失败：${failedTargets.map(t => t.name).join('、')}`)
          if (ignoredTargets.length) parts.push(`已忽略：${ignoredTargets.map(t => t.name).join('、')}`)
          step.text = `${traitZh}反应掷骰（难度 ${difficulty}）${parts.length ? ` · ${parts.join('；')}` : ''}`
          if (targetRecords.length > 0) {
            const detailList = targetRecords.map(rec => rec.status === 'ignore'
              ? `${rec.name}（已忽略）`
              : `${rec.name} ${rec.rollDetail ?? rec.total ?? '?'}（${rec.status === 'success' ? '成功' : '失败'}）`)
            step.detail = `${traitZh}反应（难度 ${difficulty}）｜ ${detailList.join('、')}`
          }
          break
        }
        case 'deal_damage': {
          const effectiveActor = getEffectiveActor()
          const actorMods = getActorMods()
          const rollDamage = async (formula: ParsedDamageFormula, scale: { scaleByProficiency?: boolean; scaleByStat?: DynamicStatRef | null }, dropLowest = false, rollLabel?: string) => {
            if (formula.kind === 'error') throw new Error('INVALID_DICE_FORMULA')
            if (formula.kind === 'flat') return { total: formula.value, detail: '', dropNote: '', breakdown: `固定 ${formula.value}` }
            const stat = formula.dice.some(({ count }) => count > 0) ? effectiveDamageScaleStat(scale) : null
            const multiplier = stat ? resolveDynamicInt({ kind: 'stat', stat, min: 1 }, actor, 1, 20, effectiveActor) : null
            const scaledDice = formula.dice
              .map(({ count, sides }) => ({ sides, count: multiplier ? Math.min(20, count * multiplier.value) : count }))
              .filter(entry => entry.count > 0)
            const critBonus = lastRoll.critical ? scaledDice.reduce((sum, entry) => sum + entry.sides, 0) : 0
            const modSuffix = formula.modifier !== 0 ? ` ${formula.modifier > 0 ? '+' : '−'} ${Math.abs(formula.modifier)}` : ''
            const critSuffix = critBonus > 0 ? ` + 暴击${critBonus}` : ''

            if (options.mode === 'live' && options.sync?.waitForEvent && scaledDice.length > 0) {
              const requestDice = dropLowest
                ? scaledDice.map(entry => ({ sides: entry.sides, count: entry.count + 1 }))
                : scaledDice
              const reqId = submit({
                type: 'dice.roll',
                silentLog: true,
                payload: {
                  mode: 'standard',
                  label: (rollLabel ?? `${script.name} · 伤害`).slice(0, 48),
                  modifier_mode: 'normal',
                  repeat: 1,
                  modifier: formula.modifier,
                  dice: requestDice,
                },
              })
              if (reqId) {
                try {
                  const rolledEvent = await options.sync.waitForEvent(
                    (event): event is Extract<RoomEvent, { type: 'dice.rolled' }> => event.type === 'dice.rolled' && event.requestId === reqId,
                    { requestId: reqId, timeoutMs: 10_000 },
                  )
                  const first = rolledEvent.roll.results[0]
                  if (first) {
                    let total = formula.modifier + critBonus
                    const dropNotes: string[] = []
                    const termTexts: string[] = []
                    for (const term of first.terms) {
                      if (dropLowest && term.rolls.length > 1) {
                        const minVal = Math.min(...term.rolls)
                        const minIdx = term.rolls.indexOf(minVal)
                        for (let i = 0; i < term.rolls.length; i++) {
                          if (i !== minIdx) total += term.rolls[i]
                        }
                        const note = `掷 ${term.count}d${term.sides}[${term.rolls.join(',')}] 弃最小 ${minVal}`
                        dropNotes.push(note)
                        termTexts.push(note)
                      } else {
                        total += term.subtotal
                        termTexts.push(`${term.notation}[${term.rolls.join(',')}]`)
                      }
                    }
                    return {
                      total,
                      detail: multiplier?.detail ?? '',
                      dropNote: dropNotes.join('，'),
                      breakdown: `${termTexts.join(' + ')}${modSuffix}${critSuffix} = ${total}`,
                    }
                  }
                } catch { /* fall back to local dice on timeout */ }
              }
            }

            let total = formula.modifier + critBonus
            const dropNotes: string[] = []
            const termTexts: string[] = []
            for (const { count: scaledCount, sides } of scaledDice) {
              if (dropLowest && scaledCount > 0) {
                const rolled: number[] = []
                for (let i = 0; i < scaledCount + 1; i++) rolled.push(roll(sides))
                const minVal = Math.min(...rolled)
                const minIdx = rolled.indexOf(minVal)
                for (let i = 0; i < rolled.length; i++) {
                  if (i !== minIdx) total += rolled[i]
                }
                const note = `掷 ${scaledCount + 1}d${sides}[${rolled.join(',')}] 弃最小 ${minVal}`
                dropNotes.push(note)
                termTexts.push(note)
              } else {
                const rolled: number[] = []
                for (let i = 0; i < scaledCount; i++) {
                  const face = roll(sides)
                  rolled.push(face)
                  total += face
                }
                termTexts.push(`${scaledCount}d${sides}[${rolled.join(',')}]`)
              }
            }
            const breakdown = termTexts.length
              ? `${termTexts.join(' + ')}${modSuffix}${critSuffix} = ${total}`
              : `${total}`
            return { total, detail: multiplier?.detail ?? '', dropNote: dropNotes.join('，'), breakdown }
          }
          const weaponDamage = block.useWeapon === 'primary' ? actor?.primaryWeaponDamage : block.useWeapon === 'secondary' ? actor?.secondaryWeaponDamage : null
          const weapon = weaponDamage ? parseWeaponFormula(weaponDamage) : null
          const base = await rollDamage(weapon && weapon.kind !== 'error' ? weapon : parseDamageFormula(block.formula, 0), block, Boolean(block.dropLowest))
          const statusDamageBonus = triggerDepth === 0 ? actorMods.numeric.damageBonus.total : 0
          const baseTotal = Math.max(0, base.total + statusDamageBonus)
          const bonusRolls = new Map<string, { total: number; detail: string; breakdown: string }>()
          const targetDamages: Array<{ name: string; total: number; hpNote?: string; modifiers: string[] }> = []
          for (const target of allowMissDamage ? targets : lastRoll.hitTargets ?? targets) {
            let total = baseTotal
            const parts = [`基础 ${base.breakdown}${base.detail ? `（${base.detail}）` : ''}`]
            const targetMods: string[] = []
            if (statusDamageBonus !== 0) {
              const modText = `状态伤害修正 ${statusDamageBonus >= 0 ? `+${statusDamageBonus}` : statusDamageBonus}`
              parts.push(modText)
              targetMods.push(modText)
            }
            for (const bonus of block.conditionalBonuses ?? []) {
              if (bonus.condition && !condition(bonus.condition,target)) continue
              if (!bonusRolls.has(bonus.id)) {
                bonusRolls.set(bonus.id, await rollDamage(parseDamageFormula(bonus.formula, 0), bonus, false, `${script.name} · ${bonus.label ?? '附加伤害'}`))
              }
              const extra = bonusRolls.get(bonus.id)!
              total += extra.total
              const bonusText = `${bonus.label ?? bonus.formula} ${extra.breakdown}`
              parts.push(bonusText)
              targetMods.push(`+${extra.total}(${bonus.label ?? bonus.formula})`)
            }
            if (block.halfDamage) { total = Math.floor(total / 2); parts.push('半伤'); targetMods.push('半伤') }
            const key = target.actor ? toActorKey(target.actor) : `pc:${target.name}` as const
            if (statusAutomationEnabled && [...statuses,...(target.statuses ?? [])].some(s=>s.actorKey===key && s.effects?.some(e=>e.kind===(block.damageType==='physical'?'resistance_physical':'resistance_magic')))) { total = Math.floor(total / 2); parts.push('抗性减半'); targetMods.push('抗性减半') }
            const thresholds = effectiveTargetThresholds(target)
            const severity = damageSeverity(total, thresholds.major, thresholds.severe)
            let enemyHpNote = ''
            const damageStart = pending.length
            const beforeDamageRoom = statusAutomationEnabled && triggerDepth < MAX_STATUS_TRIGGER_DEPTH ? structuredClone(room) : undefined
            let damagedDirectly = false
            if (block.mode === 'direct_hp_marks') {
              const pc = characterFor(target)
              if (pc) { damagedDirectly = applyTrack(pc.name,'hp',Math.max(0,total),true) > 0 }
              else if (options.mode === 'live' && room.automation?.enabled && room.automation.actionEditor && room.automation.autoEnemyDamage) { const res = applyEnemyTokenTrack(target, 'hp', Math.max(0, total), true); enemyHpNote = res.note ?? ''; damagedDirectly = (res.hpMarkedDelta ?? 0) > 0 }
            }
            else if (options.mode === 'live' && room.automation?.enabled && room.automation.actionEditor && room.automation.autoEnemyDamage && findEnemyToken(target)?.enemyStatus) {
              const marks = total > 0 || severity.severity !== 'minor' ? severity.suggestedHp : 0
              if (marks) { const res = applyEnemyTokenTrack(target, 'hp', marks, true); enemyHpNote = res.note ?? ''; damagedDirectly = (res.hpMarkedDelta ?? 0) > 0 }
            }
            else if (options.mode === 'live') {
              const character = characterFor(target)
              const playerId = character && room.characterBindings?.[character.name]
              const canSendTriggerPrompt = triggerDepth === 0 || (
                Boolean(room.automation?.enabled && room.automation.mapEnabled && room.automation.enemyEnabled && room.automation.damagePromptOnHit) &&
                (!options.sync?.options?.actorId || !room.gmId || options.sync.options.actorId === room.gmId)
              )
              if (character && playerId && canSendTriggerPrompt) {
                await flush()
                submit({type:'combat.sendDamagePrompt',prompt:{id:crypto.randomUUID(),targetCharacterName:character.name,targetCharacterGeneration:character.generation,targetPlayerId:playerId,attackerName:actorName,hitTotal:lastRoll.total,evasion:effectiveTargetDefense(target),critical:lastRoll.critical,damageTotal:total,damageDetail:parts.join('，'),...severity,...(block.bypassArmor ? { bypassArmor: true } : {})}})
              }
            }
            if (damagedDirectly && statusAutomationEnabled && triggerDepth < MAX_STATUS_TRIGGER_DEPTH && await flush(damageStart)) {
              room.statuses = [...statuses]
              const dmgTriggers = await runStatusTriggers({
                when: 'on_damage_taken',
                actorKeys: [key],
                room,
                draft: room, sync: options.sync,
                mode: options.mode,
                statusesOverride: statuses,
                targetRefs: [options.actor],
                depth: triggerDepth,
                roll: options.roll,
                suppressRoomLog: true,
              })
              for (const entry of dmgTriggers.entries) {
                trace.push({ blockId: `${block.id}_on_damage_taken`, kind: 'broadcast_log', text: entry.text, ...(entry.hidden ? { hidden: true } : {}) })
              }
              const threshTriggers = await runThresholdStatusTriggers({
                actorKeys: [key],
                beforeRoom: beforeDamageRoom,
                afterRoom: room,
                draft: room,
                sync: options.sync,
                mode: options.mode,
                statusesOverride: statuses,
                depth: triggerDepth,
                roll: options.roll,
                suppressRoomLog: true,
              })
              for (const entry of threshTriggers.entries) {
                trace.push({ blockId: `${block.id}_threshold`, kind: 'broadcast_log', text: entry.text, ...(entry.hidden ? { hidden: true } : {}) })
              }
            }
            targetDamages.push({ name: target.name, total, hpNote: enemyHpNote, modifiers: targetMods })
          }
          const damageLabel = `${termZh(ACTION_DAMAGE_TYPE_ZH, block.damageType)}伤害`
          step.total = targetDamages.length === 1 ? targetDamages[0].total : undefined
          const dropSuffix = base.dropNote ? `（${base.dropNote}）` : ''
          if (targetDamages.length === 0) {
            const noTargetTotal = block.halfDamage ? Math.floor(baseTotal / 2) : baseTotal
            step.text = `造成 ${noTargetTotal} 点${damageLabel}${dropSuffix}`
            step.summary = `造成 ${noTargetTotal} 伤害`
          } else if (targetDamages.length === 1) {
            step.text = `对 ${targetDamages[0].name} 造成 ${targetDamages[0].total} 点${damageLabel}${dropSuffix}`
            step.summary = `对 ${targetDamages[0].name} 造成 ${targetDamages[0].total} 伤害`
          } else if (targetDamages.every(item => item.total === targetDamages[0].total)) {
            const names = targetDamages.map(item => item.name).join('、')
            step.text = `对 ${names} 各造成 ${targetDamages[0].total} 点${damageLabel}${dropSuffix}`
            step.summary = `对 ${names} 造成 ${targetDamages[0].total} 伤害`
          } else {
            const names = targetDamages.map(item => item.name).join('、')
            const totals = targetDamages.map(item => item.total).join('、')
            step.text = `对 ${targetDamages.map(item => `${item.name} 造成 ${item.total} 点`).join('、')}${damageLabel}${dropSuffix}`
            step.summary = `对 ${names} 分别造成 ${totals} 伤害`
          }
          const hpNotes = targetDamages.map(item => item.hpNote).filter(Boolean)
          if (hpNotes.length) step.text += `；自动扣血 ${hpNotes.join('、')}`
          const statusModSuffix = statusDamageBonus !== 0 ? `，状态修正 ${statusDamageBonus >= 0 ? `+${statusDamageBonus}` : statusDamageBonus}` : ''
          const targetDetailParts = targetDamages.map(item => {
            const modNote = item.modifiers.length ? `（${item.modifiers.join('、')}）` : ''
            const hpSuffix = item.hpNote ? ` · 扣血 ${item.hpNote}` : ''
            return `${item.name} ${item.total}${modNote}${hpSuffix}`
          })
          step.detail = `${damageLabel} ${base.breakdown}${statusModSuffix}${targetDetailParts.length ? `｜ ${targetDetailParts.join('、')}` : ''}`
          break
        }
        case 'modify_resource': {
          const amount=resolveDynamicInt(block.amount,actor,0,99,getEffectiveActor())
          if (amount.value<=0) { step.text=`无需调整资源${amount.detail ? `（${amount.detail}）` : ''}`; break }
          const marked = block.mode === 'mark' || block.mode === 'subtract'
          const enemyNotes: string[] = []
          let missingTrackCount = 0
          const recipients = block.target === 'self' ? [{ name: actorName, actor: options.actor }] : targets
          const delta = marked ? -1 : 1
          let blockedArmorCount = 0
          for (const target of recipients) {
            const resourceStart = pending.length
            const pc = characterFor(target)
            const name = pc?.name ?? target.name
            const resource = block.resource
            if (!pc && resource !== 'fear' && (target.actor?.kind !== 'enemy' || (resource !== 'hp' && resource !== 'stress'))) continue
            const targetKey = target.actor ? toActorKey(target.actor) : `pc:${name}` as const
            const beforeResRoom = statusAutomationEnabled && triggerDepth < MAX_STATUS_TRIGGER_DEPTH && (resource === 'hp' || resource === 'stress' || resource === 'armor' || resource === 'hope')
              ? structuredClone(room)
              : undefined
            let resourceChanged = false
            if (resource === 'hp' || resource === 'stress' || resource === 'armor') {
              let triggeredWhen: 'on_damage_taken' | 'on_armor_marked' | null = null
              if (pc || resource === 'armor') {
                if (resource === 'armor' && marked && statusAutomationEnabled && resolveActorStatusModifiers(targetKey, statuses, true, room.statusDefs).flags.preventArmorMark) {
                  blockedArmorCount++
                } else {
                  const applied = applyTrack(name, resource, amount.value, marked)
                  if (applied > 0) resourceChanged = true
                  if (applied > 0 && marked && (resource === 'hp' || resource === 'armor')) {
                    triggeredWhen = resource === 'armor' ? 'on_armor_marked' : 'on_damage_taken'
                  }
                }
              } else {
                const result = applyEnemyTokenTrack(target, resource, amount.value, marked)
                if (result.note) enemyNotes.push(result.note)
                if (result.status === 'no_track') missingTrackCount++
                if (result.status === 'applied') resourceChanged = true
                if (marked && (result.hpMarkedDelta ?? 0) > 0) triggeredWhen = 'on_damage_taken'
              }
              if (triggeredWhen && statusAutomationEnabled && triggerDepth < MAX_STATUS_TRIGGER_DEPTH && await flush(resourceStart)) {
                room.statuses = [...statuses]
                const resTriggers = await runStatusTriggers({
                  when: triggeredWhen,
                  actorKeys: [targetKey],
                  room,
                  draft: room, sync: options.sync,
                  mode: options.mode,
                  statusesOverride: statuses,
                  targetRefs: block.target === 'targets' ? [options.actor] : undefined,
                  depth: triggerDepth,
                  roll: options.roll,
                  suppressRoomLog: true,
                })
                for (const entry of resTriggers.entries) {
                  trace.push({ blockId: `${block.id}_${triggeredWhen}`, kind: 'broadcast_log', text: entry.text, ...(entry.hidden ? { hidden: true } : {}) })
                }
              }
            } else if (resource === 'hope') {
              if (!pc) continue
              const next = Math.max(0, Math.min(pc.resources.hopeMax, pc.resources.hope + delta * amount.value))
              const applied = next - pc.resources.hope
              for (let n = 0; n < Math.abs(applied); n++) submit({ type: 'character.adjustHope', name, generation: pc.generation, delta })
              pc.resources.hope = next
              if (applied) {
                resourceChanged = true
                undo.push({ name, resource: 'hope', delta: -applied })
              }
            } else if (resource === 'fear') {
              const next = Math.max(0, Math.min(room.fear.max, room.fear.value + delta * amount.value))
              const applied = next - room.fear.value
              for (let n = 0; n < Math.abs(applied); n++) submit({ type: 'room.adjustFear', delta })
              room.fear.value = next
              if (applied) undo.push({ name: 'room', resource: 'fear', delta: -applied })
            } else if (resource === 'indicator') {
              applyCharacterIndicator(name, block.indicatorName, block.mode, amount.value)
            }
            if (resourceChanged && beforeResRoom && statusAutomationEnabled && triggerDepth < MAX_STATUS_TRIGGER_DEPTH && await flush(resourceStart)) {
              room.statuses = [...statuses]
              const threshTriggers = await runThresholdStatusTriggers({
                actorKeys: [targetKey],
                beforeRoom: beforeResRoom,
                afterRoom: room,
                draft: room,
                sync: options.sync,
                mode: options.mode,
                statusesOverride: statuses,
                depth: triggerDepth,
                roll: options.roll,
                suppressRoomLog: true,
              })
              for (const entry of threshTriggers.entries) {
                trace.push({ blockId: `${block.id}_threshold`, kind: 'broadcast_log', text: entry.text, ...(entry.hidden ? { hidden: true } : {}) })
              }
            }
          }
          const enemySuffix = enemyNotes.length > 0 ? `：${enemyNotes.join('、')}` : ''
          const noTrackSuffix = missingTrackCount > 0 ? '（部分敌人未配置生命/压力槽，需主持人手动记录）' : ''
          const blockedArmorSuffix = blockedArmorCount > 0 ? '（当前状态禁止标记护甲槽，已拦截）' : ''
          step.text=`${termZh(ACTION_MODE_ZH, block.mode)}${resourceLabel(block.resource, block.indicatorName)} ${amount.value}${enemySuffix}${noTrackSuffix}${blockedArmorSuffix}${amount.detail ? `（${amount.detail}）` : ''}`; break
        }
        case 'apply_status': {
          const stacks = resolveDynamicInt(block.stacks ?? 1, actor, 1, 99, getEffectiveActor())
          const matchedDef = findStatusDef(block.statusId, room.statusDefs)
          const sourceTokenId = findSourceToken()?.id
          const isHidden = block.visibility === 'gm_only'
          if (isHidden) step.hidden = true
          const unboundNames: string[] = []
          const incompatibleNotes: string[] = []
          for (const target of block.target === 'self' ? [{ name: actorName, actor: options.actor }] : targets) {
            if (target.actor?.kind === 'enemy' && target.actor.instanceId.startsWith('unbound:')) {
              unboundNames.push(target.name)
              continue
            }
            const targetKey = target.actor ? toActorKey(target.actor) : `pc:${target.name}` as const
            if (matchedDef) {
              const targetKind = targetKey.startsWith('pc:') ? 'player' : 'enemy'
              const compat = validateStatusTargetCompatibility(matchedDef, targetKind)
              if (!compat.ok) {
                incompatibleNotes.push(`${target.name}：${compat.reason}`)
                options.onStatusIncompatible?.({ statusName: matchedDef.name, targetName: target.name, reason: compat.reason })
                continue
              }
            }
            if (targetKey === actorKey) flushPendingOnRollTick()
            const status: ActorStatus = matchedDef
              ? statusDefToActorStatus(matchedDef, targetKey, {
                  stacks: stacks.value,
                  visibility: block.visibility ?? 'public',
                  sourceTokenId,
                  ...(BUILTIN_STATUS_ID_SET.has(matchedDef.id) ? { expiresOn: block.expiresOn } : {}),
                })
              : {
                  id: crypto.randomUUID(),
                  actorKey: targetKey,
                  statusId: block.statusId,
                  label: block.label,
                  polarity: block.polarity,
                  stacks: stacks.value,
                  visibility: block.visibility ?? 'public',
                  expiresOn: block.expiresOn,
                  effects: block.effects,
                  ...(sourceTokenId ? { sourceTokenId } : {}),
                }
            const statusStart = pending.length
            statuses.push(status)
            submit({ type: 'status.apply', status })
            if (statusAutomationEnabled && triggerDepth < MAX_STATUS_TRIGGER_DEPTH) {
              if (!await flush(statusStart)) continue
              room.statuses = [...statuses]
              const appliedTriggers = await runStatusTriggers({
                when: 'on_applied',
                actorKeys: [targetKey],
                room,
                draft: room, sync: options.sync,
                mode: options.mode,
                statusesOverride: [status],
                depth: triggerDepth,
                roll: options.roll,
                suppressRoomLog: true,
              })
              for (const entry of appliedTriggers.entries) {
                trace.push({ blockId: `${block.id}_on_applied`, kind: 'broadcast_log', text: entry.text, ...(isHidden || entry.hidden ? { hidden: true } : {}) })
              }
              const thresholdTriggers = await runThresholdStatusTriggers({
                actorKeys: [targetKey],
                afterRoom: room,
                draft: room,
                sync: options.sync,
                mode: options.mode,
                statusesOverride: [status],
                depth: triggerDepth,
                roll: options.roll,
                suppressRoomLog: true,
              })
              for (const entry of thresholdTriggers.entries) {
                trace.push({ blockId: `${block.id}_threshold`, kind: 'broadcast_log', text: entry.text, ...(isHidden || entry.hidden ? { hidden: true } : {}) })
              }
            }
          }
          if (unboundNames.length > 0) {
            options.onNotice?.(`棋子「${unboundNames.join('、')}」未绑定角色或敌人，请先绑定后再施加状态`)
          }
          const unboundNote = unboundNames.length > 0 ? `（跳过未绑定棋子：${unboundNames.join('、')}，请先绑定）` : ''
          const incompatibleNote = incompatibleNotes.length > 0 ? `（类型不匹配已拦截：${incompatibleNotes.join('；')}）` : ''
          step.text = `施加${block.label}状态${stacks.detail ? `（${stacks.detail}）` : ''}${unboundNote}${incompatibleNote}`
          break
        }
        case 'remove_status': {
          const unboundNames: string[] = []
          for (const target of block.target === 'self' ? [{ name: actorName, actor: options.actor }] : targets) {
            if (target.actor?.kind === 'enemy' && target.actor.instanceId.startsWith('unbound:')) {
              unboundNames.push(target.name)
              continue
            }
            const actorKey = target.actor ? toActorKey(target.actor) : `pc:${target.name}` as const
            const command = { type: 'status.remove', actorKey, statusId: block.statusId, clearPolarity: block.clearPolarity, stacks: block.stacks } as const
            submit(command)
            statuses = removeStatusStacks(statuses, command)
          }
          if (unboundNames.length > 0) {
            options.onNotice?.(`棋子「${unboundNames.join('、')}」未绑定角色或敌人，已跳过状态移除`)
          }
          const what = block.statusId ? termZh(ACTION_STATUS_ZH, block.statusId) : block.clearPolarity ? `全部${termZh(ACTION_POLARITY_ZH, block.clearPolarity)}` : ''
          step.text=`移除${what}状态${unboundNames.length > 0 ? `（跳过未绑定棋子：${unboundNames.join('、')}）` : ''}`; break
        }
        case 'if_else': {
          if (
            block.condition.kind === 'last_roll' &&
            (block.condition.outcome === 'reaction_fail' || block.condition.outcome === 'reaction_success') &&
            lastRoll.reactionSucceededTargets !== undefined &&
            lastRoll.reactionFailedTargets !== undefined
          ) {
            const thenTargets = block.condition.outcome === 'reaction_fail' ? lastRoll.reactionFailedTargets : lastRoll.reactionSucceededTargets
            const elseTargets = block.condition.outcome === 'reaction_fail' ? lastRoll.reactionSucceededTargets : lastRoll.reactionFailedTargets
            step.text = `条件判断：反应分组（满足 ${thenTargets.length}，其余 ${elseTargets.length}）`
            const prevTargets = targets
            const previousMissDamage = allowMissDamage
            allowMissDamage = true
            try {
              if (thenTargets.length > 0) {
                targets = thenTargets
                await execute(block.thenBlocks)
              }
              if (elseTargets.length > 0 && block.elseBlocks?.length) {
                targets = elseTargets
                await execute(block.elseBlocks)
              }
            } finally {
              allowMissDamage = previousMissDamage
              targets = prevTargets
            }
            break
          }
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
          const previousMissDamage = allowMissDamage
          allowMissDamage = previousMissDamage || !passed || block.condition.kind === 'last_roll' && block.condition.outcome === 'miss'
          try {
            await execute(passed ? block.thenBlocks : block.elseBlocks ?? [])
          } finally {
            allowMissDamage = previousMissDamage
            if (scopedTargets && targets === scopedTargets) targets = prevTargets
          }
          break
        }
        case 'prompt_choice': {
          await flush()
          const choices = block.options.map(({ id, label }) => ({ id, label }))
          if (block.skippable) choices.push({ id: '__skip__', label: block.skipLabel ?? '跳过' })
          const preChosen = preselectedChoices.get(block.id)
          let chosen: string
          if (preChosen !== undefined) {
            chosen = preChosen
          } else {
            try {
              chosen = await options.choose?.(block.title, choices) ?? choices[0].id
            } catch (cause) {
              if (cause instanceof Error && cause.message === 'ACTION_CANCELLED' && sentBatchIds.length > 0) {
                throw new ActionInterruptedError('ACTION_CANCELLED', confirmedBatches, pendingBatches, options.mode === 'live' && options.sync?.waitForCommit ? confirmedUndo : undo, trace)
              }
              throw cause
            }
          }
          if (block.skippable && chosen === '__skip__') { step.text = `跳过：${block.title}`; break }
          const option = block.options.find(item => item.id === chosen)
          if (!option) throw new Error('INVALID_CHOICE')
          step.text = `选择：${option.label}`
          await execute(option.blocks)
          break
        }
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
                matchesMapTokenFaction(token, block.faction ?? 'all'))
              : targets.map(target => room.map?.tokens.find(token => token.id === target.actor?.tokenId)).filter((token): token is typeof source => !!token)
          const direction = block.direction === 'knockback' ? -1 : 1
          moving.sort((a, b) => direction * (centerDistance(a) - centerDistance(b)) || a.id.localeCompare(b.id))
          const tokenHasPreventMovement = (token: MapToken): boolean => {
            if (!statusAutomationEnabled) return false
            const keys = new Set<`pc:${string}` | `enemy:${string}`>()
            if (token.binding?.kind === 'character') keys.add(`pc:${token.binding.characterName}`)
            else if (token.binding?.kind === 'enemy') keys.add(`enemy:${token.binding.enemyId}`)
            else {
              keys.add(`enemy:${token.id}`)
              keys.add(`enemy:unbound:${token.id}`)
            }
            const matchedTarget = targets.find(t => t.actor?.tokenId === token.id)
            if (matchedTarget?.actor) keys.add(toActorKey(matchedTarget.actor))
            const pool = matchedTarget?.statuses?.length ? [...statuses, ...matchedTarget.statuses] : statuses
            for (const key of keys) {
              if (resolveActorStatusModifiers(key, pool, true, room.statusDefs).flags.preventMovement) return true
            }
            return false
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
            const max=resolveDynamicInt(block.max??4,actor,2,12,getEffectiveActor())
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
            const delta=resolveDynamicInt(block.delta??1,actor,-12,12,getEffectiveActor())
            for(let n=0;n<Math.abs(delta.value);n++) submit({type:'clock.adjust',id:clock.id,delta:delta.value>0?1:-1})
            clock.value=Math.max(0,Math.min(clock.max,clock.value+delta.value))
            detail=` ${delta.value} 格${delta.detail ? `（${delta.detail}）` : ''}`
          }
          step.text=`${termZh(ACTION_MODE_ZH, block.mode)}倒计时「${block.clockName}」${detail}`
          break
        }
        case 'broadcast_log': step.text=block.title?`${block.title}：${block.text}`:block.text; break
        case 'play_vfx': {
          if (options.mode === 'live' && (room.betaFeaturesEnabled === false || !room.automation?.mapVfxEnabled)) { step.text = '地图特效未开启，已跳过'; break }
          const source = findSourceToken()
          const asAnchor = (token: MapToken | undefined): VfxAnchor | undefined => token ? { kind: 'token', tokenId: token.id } : undefined
          const sourceAnchor = asAnchor(source)
          const destinations: Array<VfxAnchor | undefined> = block.anchor === 'self' ? [sourceAnchor]
            : block.anchor === 'map_point' ? [{ kind: 'point', point: block.point! }]
              : (block.targetMode === 'first' ? targets.slice(0, 1) : targets).map(target => asAnchor(room.map?.tokens.find(token => token.id === target.actor?.tokenId)))
          const spatial = VFX_BY_ID[block.fxId].spatial
          const isLine = block.anchor === 'line' || (block.anchor !== 'self' && (spatial === 'line' || spatial === 'cone'))
          const valid = destinations.filter((anchor): anchor is VfxAnchor => !!anchor && (!isLine || !!sourceAnchor))
          if (!valid.length) { step.text = '未找到特效落点'; break }
          const available = Math.max(0, 12 - vfxCount)
          const selected = valid.slice(0, available)
          if (!selected.length) { step.text = '已达到单次行动特效上限'; break }
          step.text = `播放「${VFX_BY_ID[block.fxId].nameZh}」${selected.length > 1 ? ` × ${selected.length}` : ''}`
          vfxCount += selected.length
          if (options.mode === 'live' && room.automation?.mapVfxEnabled) {
            if (isTokenLineVfxId(block.fxId)) {
              if (sourceAnchor?.kind === 'token') {
                await flush()
                let created = 0
                let failed = 0
                for (const end of selected) {
                  if (end.kind !== 'token' || end.tokenId === sourceAnchor.tokenId) continue
                  try {
                    const vfxReqId = options.sync!.submit({
                      type: 'map.vfx.create',
                      vfx: {
                        id: crypto.randomUUID(),
                        fxId: block.fxId,
                        geometry: { kind: 'token_line', fromTokenId: sourceAnchor.tokenId, toTokenId: end.tokenId },
                        ...(block.color !== undefined ? { color: block.color } : {}),
                        ...(block.scale !== undefined ? { scale: block.scale } : {}),
                        ...(block.speed !== undefined ? { speed: block.speed } : {}),
                      },
                    })
                    if (options.sync!.waitForCommit) await options.sync!.waitForCommit(vfxReqId)
                    created++
                  } catch {
                    failed++
                  }
                }
                if (failed > 0) {
                  options.onNotice?.('部分持久特效未创建（可能已达地图特效上限或棋子已移除）')
                  step.text = created > 0 ? `${step.text}（${failed} 条未创建）` : '持久特效未创建（已跳过）'
                } else if (created === 0) {
                  step.text = '未找到可连线的不同目标棋子'
                }
              }
            } else if (options.sync?.playVfx) {
              await flush()
              for (const end of selected) {
                const anchors = isLine
                  ? { self: sourceAnchor!, start: sourceAnchor!, end }
                  : { self: end, start: sourceAnchor ?? end, end }
                options.sync.playVfx({ fxId: block.fxId, anchors, color: block.color, scale: block.scale, speed: block.speed })
              }
            }
          }
          break
        }
      }
    }
  }
  const preselectedChoices = new Map<string, string>()
  if (options.mode === 'live' && options.choose && script.body.length >= 2 && script.body[0].kind === 'pay_resource' && script.body[1].kind === 'prompt_choice') {
    const choiceBlock = script.body[1]
    const choices = choiceBlock.options.map(({ id, label }) => ({ id, label }))
    if (choiceBlock.skippable) choices.push({ id: '__skip__', label: choiceBlock.skipLabel ?? '跳过' })
    const chosen = await options.choose(choiceBlock.title, choices)
    preselectedChoices.set(choiceBlock.id, chosen)
  }
  await execute(script.body)
  flushPendingOnRollTick()
  await flush()
  if (options.mode === 'live' && options.sync?.waitForCommit) {
    for (const entry of undo) {
      if (entry.resource.startsWith('indicator:')) confirmedUndo.push({ ...entry, generation: room.characters.find(c => c.name === entry.name)?.generation })
      if (entry.resource.startsWith('enemy:')) confirmedUndo.push(entry)
    }
    undo.splice(0, undo.length, ...confirmedUndo)
  }
  return {trace,undo,statuses,targets,aborted,mapTokens:room.map?.tokens,sentBatchIds,confirmedBatches,pendingBatches}
}
