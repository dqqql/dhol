import {
  STATUS_THRESHOLD_METRIC_ZH,
  STATUS_TRIGGER_WHEN_ZH,
  compareThreshold,
  computeEffectiveCharacter,
  computeEffectiveEnemy,
  findStatusDef,
  type ActorKey,
  type ActorRef,
  type ActorStatus,
  type RoomEvent,
  type RoomV2Model,
  type StatusThresholdMetric,
  type StatusTriggerWhen,
} from '@dhgc/shared/desktop'
import { applyRoomEvent } from '../state/room-store'
import { tokenActorKey } from '../map/map-geometry'
import { formatActionRoomSummary, runActionScript, tokenToActionTarget, type ActionRunOptions, type ActionTarget } from '../actions/action-runner'

export const MAX_STATUS_TRIGGER_DEPTH = 3

export interface StatusTriggerExecutionResult {
  executedCount: number
  logs: string[]
  entries: Array<{ text: string; hidden: boolean }>
}

function actorRefFromKey(actorKey: ActorKey, room: RoomV2Model): ActorRef {
  if (actorKey.startsWith('pc:')) {
    const name = actorKey.slice(3)
    const character = room.characters.find(item => item.name === name)
    const token = room.map?.tokens.find(t => t.binding?.kind === 'character' && t.binding.characterName === name)
    return { kind: 'character', name, generation: character?.generation, tokenId: token?.id }
  }
  const instanceId = actorKey.slice(6)
  const token = room.map?.tokens.find(t =>
    (t.binding?.kind === 'enemy' && t.binding.enemyId === instanceId) ||
    (!t.binding && t.id === instanceId),
  )
  return {
    kind: 'enemy',
    instanceId,
    enemyName: token?.binding?.kind === 'enemy' ? token.binding.enemyName : token?.name,
    tokenId: token?.id,
  }
}

function targetFromActorRef(ref: ActorRef, room: RoomV2Model): ActionTarget {
  if (ref.tokenId) {
    const token = room.map?.tokens.find(t => t.id === ref.tokenId)
    if (token) return tokenToActionTarget(token, room.characters)
  }
  if (ref.kind === 'character') {
    const character = room.characters.find(item => item.name === ref.name)
    return {
      name: character?.name ?? ref.name,
      actor: ref,
      defense: Number(character?.evasion) || 12,
      thresholdMajor: Number(character?.minorThreshold) || 7,
      thresholdSevere: Number(character?.majorThreshold) || 14,
    }
  }
  return {
    name: ref.enemyName ?? ref.instanceId,
    actor: ref,
    defense: 12,
    thresholdMajor: 7,
    thresholdSevere: 14,
  }
}

export async function runStatusTriggers(options: {
  when: StatusTriggerWhen
  actorKeys?: readonly ActorKey[]
  room: RoomV2Model
  sync?: ActionRunOptions['sync']
  mode?: 'live' | 'dry_run'
  statusesOverride?: readonly ActorStatus[]
  targetRefs?: readonly ActorRef[]
  draft?: RoomV2Model
  depth?: number
  roll?: (sides: number) => number
  suppressRoomLog?: boolean
}): Promise<StatusTriggerExecutionResult> {
  const depth = options.depth ?? 0
  if (!options.room.automation?.statusAutomationEnabled || depth >= MAX_STATUS_TRIGGER_DEPTH) {
    return { executedCount: 0, logs: [], entries: [] }
  }
  const mode = options.mode ?? 'live'
  const draft = options.draft ?? structuredClone(options.room)
  const activeStatuses = options.statusesOverride ?? options.room.statuses ?? []
  const keySet = options.actorKeys ? new Set(options.actorKeys) : null
  const matchingStatuses = activeStatuses.filter(status => !keySet || keySet.has(status.actorKey))
  const logs: string[] = []
  const entries: Array<{ text: string; hidden: boolean }> = []
  let executedCount = 0

  for (const status of matchingStatuses) {
    const def = findStatusDef(status.statusId, options.room.statusDefs)
    if (!def) continue
    const triggers = def.triggers.filter(trigger => (trigger.triggerMode ?? 'event') === 'event' && trigger.when === options.when && trigger.blocks.length > 0)
    if (!triggers.length) continue
    const actorRef = actorRefFromKey(status.actorKey, options.room)
    const actorDisplay = actorRef.kind === 'character' ? actorRef.name : (actorRef.enemyName ?? actorRef.instanceId)
    const targets = options.targetRefs?.length
      ? options.targetRefs.map(ref => targetFromActorRef(ref, options.room))
      : [targetFromActorRef(actorRef, options.room)]

    for (const trigger of triggers) {
      const result = await runActionScript({
        mode,
        script: {
          schemaVersion: 1,
          id: 'status_trigger',
          name: def.name.slice(0, 48),
          scope: 'any',
          equipped: false,
          trigger: { kind: 'on_manual_cast' },
          body: trigger.blocks,
        },
        actor: actorRef,
        room: draft,
        draft,
        sync: options.sync,
        targets,
        roll: options.roll,
        triggerDepth: depth + 1,
      })
      executedCount++
      const isHidden = status.visibility === 'gm_only'
      const summary = formatActionRoomSummary(result.trace, { includeHidden: isHidden })
      const logLine = `${actorDisplay}「${def.name}」（${STATUS_TRIGGER_WHEN_ZH[options.when]}）：${summary}`
      logs.push(logLine)
      entries.push({ text: logLine, hidden: isHidden })
      if (mode === 'live' && options.sync && !isHidden && !options.suppressRoomLog) {
        try {
          options.sync.submit({
            type: 'room.appendLog',
            text: logLine,
            tag: '状态',
            notice: {
              kind: 'status.triggered',
              actor: actorDisplay,
              action: `触发「${def.name}」`,
              result: summary.slice(0, 200),
              category: '状态',
              steps: [{ label: STATUS_TRIGGER_WHEN_ZH[options.when], value: summary.slice(0, 240) }],
            },
          })
        } catch {
          // ignore if connection dropped mid-trigger
        }
      }
    }
  }

  return { executedCount, logs, entries }
}


export function readThresholdMetricValue(
  actorKey: ActorKey,
  metric: StatusThresholdMetric,
  room: RoomV2Model,
): number | null {
  const statuses = room.statuses ?? []
  const enabled = Boolean(room.automation?.statusAutomationEnabled)
  if (actorKey.startsWith('pc:')) {
    const name = actorKey.slice(3)
    const character = room.characters.find(item => item.name === name)
    if (!character) return null
    const eff = computeEffectiveCharacter(character, statuses, enabled, room.statusDefs)
    const hpMarked = character.resources.hp.filter(Boolean).length
    const stressMarked = character.resources.stress.filter(Boolean).length
    const armorMarked = character.resources.armor.filter(Boolean).length
    switch (metric) {
      case 'hpMarked': return hpMarked
      case 'hpRemaining': return Math.max(0, character.resources.hp.length - hpMarked)
      case 'stressMarked': return stressMarked
      case 'stressRemaining': return Math.max(0, character.resources.stress.length - stressMarked)
      case 'armorMarked': return armorMarked
      case 'armorScore': return eff.armorScore.effective
      case 'hope': return character.resources.hope
      case 'evasion': return eff.evasion.effective
      case 'majorThreshold': return eff.majorThreshold.effective
      case 'severeThreshold': return eff.severeThreshold.effective
      case 'agility': return eff.attributes.agility.effective
      case 'strength': return eff.attributes.strength.effective
      case 'finesse': return eff.attributes.finesse.effective
      case 'instinct': return eff.attributes.instinct.effective
      case 'presence': return eff.attributes.presence.effective
      case 'knowledge': return eff.attributes.knowledge.effective
      default: return null
    }
  }
  const instanceId = actorKey.slice(6)
  const token = room.map?.tokens.find(t =>
    (t.binding?.kind === 'enemy' && t.binding.enemyId === instanceId) ||
    (!t.binding && t.id === instanceId),
  )
  const st = token?.enemyStatus
  if (!st) return null
  const eff = computeEffectiveEnemy(st, actorKey, statuses, enabled, room.statusDefs)
  switch (metric) {
    case 'hpMarked': return st.hpMarked
    case 'hpRemaining': return Math.max(0, st.hpMax - st.hpMarked)
    case 'stressMarked': return st.stressMarked
    case 'stressRemaining': return Math.max(0, st.stressMax - st.stressMarked)
    case 'difficulty': return eff.difficulty.effective
    case 'majorThreshold': return eff.majorThreshold.effective
    case 'severeThreshold': return eff.severeThreshold.effective
    case 'attackModifier': return eff.attackModifier.effective
    case 'damageBonus': return eff.damageBonus.total
    default: return null
  }
}

export async function runThresholdStatusTriggers(options: {
  actorKeys?: readonly ActorKey[]
  beforeRoom?: RoomV2Model
  afterRoom: RoomV2Model
  sync?: ActionRunOptions['sync']
  mode?: 'live' | 'dry_run'
  statusesOverride?: readonly ActorStatus[]
  draft?: RoomV2Model
  depth?: number
  roll?: (sides: number) => number
  suppressRoomLog?: boolean
}): Promise<StatusTriggerExecutionResult> {
  const depth = options.depth ?? 0
  if (!options.afterRoom.automation?.statusAutomationEnabled || depth >= MAX_STATUS_TRIGGER_DEPTH) {
    return { executedCount: 0, logs: [], entries: [] }
  }
  const mode = options.mode ?? 'live'
  const draft = options.draft ?? structuredClone(options.afterRoom)
  const activeStatuses = options.statusesOverride ?? options.afterRoom.statuses ?? []
  const keySet = options.actorKeys ? new Set(options.actorKeys) : null
  const matchingStatuses = activeStatuses.filter(status => !keySet || keySet.has(status.actorKey))
  const logs: string[] = []
  const entries: Array<{ text: string; hidden: boolean }> = []
  let executedCount = 0

  for (const status of matchingStatuses) {
    const def = findStatusDef(status.statusId, options.afterRoom.statusDefs)
    if (!def) continue
    const triggers = def.triggers.filter(trigger => trigger.triggerMode === 'threshold' && trigger.threshold && trigger.blocks.length > 0)
    if (!triggers.length) continue
    const actorRef = actorRefFromKey(status.actorKey, options.afterRoom)
    const actorDisplay = actorRef.kind === 'character' ? actorRef.name : (actorRef.enemyName ?? actorRef.instanceId)
    const targets = [targetFromActorRef(actorRef, options.afterRoom)]

    for (const trigger of triggers) {
      const cond = trigger.threshold!
      const afterVal = readThresholdMetricValue(status.actorKey, cond.metric, options.afterRoom)
      if (afterVal === null) continue
      const afterMet = compareThreshold(afterVal, cond.op, cond.value)
      if (!afterMet) continue
      if (options.beforeRoom) {
        const beforeVal = readThresholdMetricValue(status.actorKey, cond.metric, options.beforeRoom)
        if (beforeVal !== null && compareThreshold(beforeVal, cond.op, cond.value)) continue
      }
      const condLabel = `${STATUS_THRESHOLD_METRIC_ZH[cond.metric]} ${cond.op} ${cond.value}`
      const result = await runActionScript({
        mode,
        script: {
          schemaVersion: 1,
          id: 'status_trigger',
          name: def.name.slice(0, 48),
          scope: 'any',
          equipped: false,
          trigger: { kind: 'on_manual_cast' },
          body: trigger.blocks,
        },
        actor: actorRef,
        room: draft,
        draft,
        sync: options.sync,
        targets,
        roll: options.roll,
        triggerDepth: depth + 1,
      })
      executedCount++
      const isHidden = status.visibility === 'gm_only'
      const summary = formatActionRoomSummary(result.trace, { includeHidden: isHidden })
      const logLine = `${actorDisplay}「${def.name}」（${condLabel}）：${summary}`
      logs.push(logLine)
      entries.push({ text: logLine, hidden: isHidden })
      if (mode === 'live' && options.sync && !isHidden && !options.suppressRoomLog) {
        try {
          options.sync.submit({
            type: 'room.appendLog',
            text: logLine,
            tag: '状态',
            notice: {
              kind: 'status.triggered',
              actor: actorDisplay,
              action: `触发「${def.name}」`,
              result: summary.slice(0, 200),
              category: '状态',
              steps: [{ label: condLabel, value: summary.slice(0, 240) }],
            },
          })
        } catch {
          // ignore if connection dropped mid-trigger
        }
      }
    }
  }

  return { executedCount, logs, entries }
}


// The server nominates a single connection. Resolve expiry against the state immediately
// before this committed event, while applying resource effects to the post-event draft.
export async function runCommittedTriggers(previous: RoomV2Model, event: RoomEvent, sync: ActionRunOptions['sync']) {
  if (!event.statusExecutor || !previous.automation?.statusAutomationEnabled) return
  const draft = structuredClone(applyRoomEvent(previous, event))
  const hiddenOnly = event.statusExecutor === 'hidden'
  let before = previous
  for (const item of event.type === 'room.batched' ? event.events : [event]) {
    const after = applyRoomEvent(before, item)
    const statuses = (before.statuses ?? []).filter(status => !hiddenOnly || status.visibility === 'gm_only')
    const afterStatuses = (after.statuses ?? []).filter(status => !hiddenOnly || status.visibility === 'gm_only')
    const run = async (when: StatusTriggerWhen, key?: ActorKey, active = statuses) => {
      await runStatusTriggers({ when, actorKeys: key ? [key] : undefined, statusesOverride: active, room: draft, draft, sync })
    }
    const runThreshold = async (key?: ActorKey, beforeRoom: RoomV2Model | undefined = before, active = afterStatuses) => {
      await runThresholdStatusTriggers({ actorKeys: key ? [key] : undefined, beforeRoom, afterRoom: after, statusesOverride: active, draft, sync })
    }
    if (item.type === 'room.sceneChanged') {
      await run(item.sceneActive ? 'scene_start' : 'scene_end')
    } else if ((item.type === 'map.switched' || item.type === 'map.deleted') && item.sceneEnded) {
      // Execute all old-map scene_end triggers (PC and enemy) in pre-switch map context,
      // while filtering out any map token/VFX writes so they cannot mutate the newly active map.
      const isMapMutationType = (type: string) =>
        type.startsWith('map.token.') || type.startsWith('map.vfx.') || type === 'map.setSpotlight'
      const isolatedSync: ActionRunOptions['sync'] = sync
        ? {
            ...sync,
            submit(command) {
              if (isMapMutationType(command.type)) return ''
              if (command.type === 'room.batch') {
                const kept = command.commands.filter(sub => !isMapMutationType(sub.type))
                if (!kept.length) return ''
                return sync.submit({ ...command, commands: kept })
              }
              return sync.submit(command)
            },
          }
        : undefined
      const oldMapContext: RoomV2Model = { ...draft, map: before.map }
      await runStatusTriggers({
        when: 'scene_end',
        statusesOverride: statuses,
        room: oldMapContext,
        draft: oldMapContext,
        sync: isolatedSync,
      })
    } else if (item.type === 'room.restChanged' && item.activeRest) {
      await run(item.activeRest === 'short' ? 'short_rest' : 'long_rest')
      await run('any_rest')
    } else if (item.type === 'map.spotlightChanged' || item.type === 'map.token.deleted' && before.spotlightTokenId === item.id) {
      const prev = before.map?.tokens.find(token => token.id === before.spotlightTokenId)
      const next = after.map?.tokens.find(token => token.id === after.spotlightTokenId)
      const prevKey = prev && tokenActorKey(prev)
      const nextKey = next && tokenActorKey(next)
      if (prevKey) await run('spotlight_end', prevKey)
      if (nextKey) await run('spotlight_start', nextKey)
    } else if (item.type === 'status.changed') {
      const applied = item.statuses.filter(status => (!hiddenOnly || status.visibility === 'gm_only') &&
        !before.statuses?.some(old => old.id === status.id && old.createdAt === status.createdAt))
      if (applied.length) {
        await run('on_applied', undefined, applied)
        await runThreshold(undefined, undefined, applied)
      }
      const existing = afterStatuses.filter(status => !applied.some(added => added.id === status.id))
      if (existing.length) {
        await runThreshold(undefined, before, existing)
      }
    } else if (item.type === 'dice.rolled' && item.statusActor) {
      await run('on_roll', item.statusActor)
    } else if (item.type === 'character.resourcesChanged' || item.type === 'combat.damageResolved') {
      const name = item.type === 'character.resourcesChanged' ? item.name : item.characterName
      const old = before.characters.find(c => c.name === name && c.generation === item.generation)?.resources
      if (old && item.resources) {
        if (item.resources.hp.some((mark, i) => mark && !old.hp[i])) await run('on_damage_taken', `pc:${name}`)
        if (item.resources.armor.some((mark, i) => mark && !old.armor[i])) await run('on_armor_marked', `pc:${name}`)
        await runThreshold(`pc:${name}`, before)
      }
    } else if (item.type === 'character.restActionResolved') {
      await runThreshold(`pc:${item.name}`, before)
    } else if (item.type === 'map.token.changed' && item.token.binding?.kind === 'enemy') {
      const old = before.map?.tokens.find(token => token.id === item.token.id)?.enemyStatus
      const key = `enemy:${item.token.binding.enemyId}` as const
      if (old && (item.token.enemyStatus?.hpMarked ?? 0) > old.hpMarked) await run('on_damage_taken', key)
      if (item.token.enemyStatus) await runThreshold(key, before)
    }
    before = after
  }
}
