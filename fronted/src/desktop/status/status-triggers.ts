import {
  STATUS_TRIGGER_WHEN_ZH,
  findStatusDef,
  type ActorKey,
  type ActorRef,
  type ActorStatus,
  type RoomV2Model,
  type StatusTriggerWhen,
} from '@dhgc/shared/desktop'
import { formatActionRoomSummary, runActionScript, tokenToActionTarget, type ActionRunOptions, type ActionTarget } from '../actions/action-runner'

export const MAX_STATUS_TRIGGER_DEPTH = 3

export interface StatusTriggerExecutionResult {
  executedCount: number
  logs: string[]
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
    t.id === instanceId,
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
  depth?: number
  roll?: (sides: number) => number
}): Promise<StatusTriggerExecutionResult> {
  const depth = options.depth ?? 0
  if (!options.room.automation?.statusAutomationEnabled || depth >= MAX_STATUS_TRIGGER_DEPTH) {
    return { executedCount: 0, logs: [] }
  }
  const mode = options.mode ?? 'live'
  const activeStatuses = options.statusesOverride ?? options.room.statuses ?? []
  const keySet = options.actorKeys ? new Set(options.actorKeys) : null
  const matchingStatuses = activeStatuses.filter(status => !keySet || keySet.has(status.actorKey))
  const logs: string[] = []
  let executedCount = 0

  for (const status of matchingStatuses) {
    const def = findStatusDef(status.statusId, options.room.statusDefs)
    if (!def) continue
    const triggers = def.triggers.filter(trigger => trigger.when === options.when && trigger.blocks.length > 0)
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
          id: `status_trigger_${def.id}_${trigger.id}`,
          name: `${def.name}·${STATUS_TRIGGER_WHEN_ZH[options.when]}`,
          scope: 'any',
          equipped: false,
          trigger: { kind: 'on_manual_cast' },
          body: trigger.blocks,
        },
        actor: actorRef,
        room: options.room,
        sync: options.sync,
        targets,
        roll: options.roll,
        triggerDepth: depth + 1,
      })
      executedCount++
      const summary = formatActionRoomSummary(result.trace)
      const logLine = `${actorDisplay}「${def.name}」（${STATUS_TRIGGER_WHEN_ZH[options.when]}）：${summary}`
      logs.push(logLine)
      if (mode === 'live' && options.sync) {
        try {
          options.sync.submit({ type: 'room.appendLog', text: logLine, tag: '状态' })
        } catch {
          // ignore if connection dropped mid-trigger
        }
      }
    }
  }

  return { executedCount, logs }
}
