import type { ActorStatus, MutationCommand, RoomEvent, RoomNoticePayload, RoomNoticeStep } from '@dhgc/shared/desktop'

export interface RoomActionLogContext {
  actorName?: string
  deletedClockName?: string
  deletedTokenName?: string
  previousStatuses?: readonly ActorStatus[]
  resolveActorName?: (actorKey: string) => string
}

export interface BuiltRoomActionLog {
  text: string
  tag?: string
  notice?: RoomNoticePayload
}

function defaultResolveActorName(actorKey: string): string {
  if (actorKey.startsWith('pc:')) return actorKey.slice(3)
  if (actorKey.startsWith('enemy:')) return actorKey.slice(6)
  return actorKey
}

function formatStacks(stacks: number): string {
  return stacks > 1 ? `×${stacks}` : '×1'
}

function buildPublicStatusDiff(
  previous: readonly ActorStatus[],
  next: readonly ActorStatus[],
  resolveActorName: (actorKey: string) => string,
): { action: string; target?: string; result?: string; steps: RoomNoticeStep[]; text: string } | null {
  const prevPublic = previous.filter(status => status.visibility !== 'gm_only')
  const nextPublic = next.filter(status => status.visibility !== 'gm_only')
  const prevById = new Map(prevPublic.map(status => [status.id, status]))
  const nextById = new Map(nextPublic.map(status => [status.id, status]))

  const changes: Array<{ actorKey: string; actorLabel: string; verb: 'apply' | 'update' | 'remove'; detail: string; shortResult: string }> = []

  for (const status of nextPublic) {
    const old = prevById.get(status.id)
    const actorLabel = resolveActorName(status.actorKey)
    if (!old) {
      changes.push({
        actorKey: status.actorKey,
        actorLabel,
        verb: 'apply',
        detail: `施加【${status.label}】${formatStacks(status.stacks)}`,
        shortResult: `【${status.label}】${formatStacks(status.stacks)}`,
      })
    } else if (old.stacks !== status.stacks || old.label !== status.label || old.polarity !== status.polarity) {
      const stackChange = old.stacks !== status.stacks
        ? `${formatStacks(old.stacks)} → ${formatStacks(status.stacks)}`
        : formatStacks(status.stacks)
      changes.push({
        actorKey: status.actorKey,
        actorLabel,
        verb: 'update',
        detail: `更新【${status.label}】${stackChange}`,
        shortResult: `【${status.label}】${stackChange}`,
      })
    }
  }

  for (const status of prevPublic) {
    if (nextById.has(status.id)) continue
    const actorLabel = resolveActorName(status.actorKey)
    changes.push({
      actorKey: status.actorKey,
      actorLabel,
      verb: 'remove',
      detail: `移除【${status.label}】`,
      shortResult: `移除【${status.label}】`,
    })
  }

  if (changes.length === 0) return null

  const uniqueActors = new Set(changes.map(item => item.actorKey))
  const singleTarget = uniqueActors.size === 1 ? changes[0].actorLabel : undefined
  const verbs = new Set(changes.map(item => item.verb))
  const action = verbs.size === 1
    ? (changes[0].verb === 'apply' ? '施加状态' : changes[0].verb === 'remove' ? '移除状态' : '更新状态')
    : '更新状态'
  const steps: RoomNoticeStep[] = changes.slice(0, 12).map(item => ({
    ...(singleTarget ? {} : { label: item.actorLabel }),
    value: item.detail,
  }))
  const text = changes
    .map(item => `${item.actorLabel} ${item.detail}`)
    .join('；')
    .slice(0, 1000)

  return {
    action,
    ...(singleTarget ? { target: singleTarget } : {}),
    ...(changes.length === 1 ? { result: changes[0].shortResult } : { result: `共 ${changes.length} 项` }),
    steps,
    text,
  }
}

// Describe committed values, so clamped counters and rejected operations cannot
// produce misleading history. Actor identity and timestamps come from the server.
export function buildRoomActionLog(
  command: MutationCommand,
  event: RoomEvent,
  context: RoomActionLogContext = {},
): BuiltRoomActionLog | null {
  const actor = context.actorName?.trim() || '房间成员'
  const resolveActorName = context.resolveActorName ?? defaultResolveActorName

  switch (event.type) {
    case 'character.deleted':
      return {
        text: `已移除角色【${event.name}】`,
        tag: '角色',
        notice: { kind: 'character.deleted', actor, action: '移除角色', target: event.name, tone: 'warn', category: '角色' },
      }
    case 'character.actionsChanged':
      return {
        text: `保存【${event.name}】的 ${event.actions.length} 个动作`,
        tag: '角色',
        notice: { kind: 'character.actionsChanged', actor, action: '保存角色动作', target: event.name, result: `共 ${event.actions.length} 个`, category: '角色' },
      }
    case 'status.changed': {
      if (context.previousStatuses !== undefined) {
        const diff = buildPublicStatusDiff(context.previousStatuses, event.statuses, resolveActorName)
        if (!diff) return null
        return {
          text: diff.text,
          tag: '状态',
          notice: {
            kind: 'status.changed',
            actor,
            action: diff.action,
            ...(diff.target ? { target: diff.target } : {}),
            ...(diff.result ? { result: diff.result } : {}),
            category: '状态',
            steps: diff.steps,
          },
        }
      }
      return {
        text: '更新状态',
        tag: '状态',
        notice: { kind: 'status.changed', actor, action: '更新状态', category: '状态' },
      }
    }
    case 'statusDef.changed': {
      if (command.type === 'statusDef.delete') {
        return {
          text: '删除自定义状态',
          tag: '状态',
          notice: { kind: 'statusDef.changed', actor, action: '删除自定义状态', tone: 'warn', category: '状态' },
        }
      }
      if (command.type === 'statusDef.save') {
        return {
          text: `保存状态「${command.def.name}」`,
          tag: '状态',
          notice: { kind: 'statusDef.changed', actor, action: '保存状态定义', target: command.def.name, category: '状态' },
        }
      }
      return {
        text: '更新状态库',
        tag: '状态',
        notice: { kind: 'statusDef.changed', actor, action: '更新状态库', category: '状态' },
      }
    }
    case 'room.sceneChanged': {
      const action = event.sceneActive ? '开始场景' : '结束场景'
      return {
        text: action,
        tag: '房间',
        notice: { kind: 'room.sceneChanged', actor, action, category: '房间' },
      }
    }
    case 'map.spotlightChanged': {
      const action = event.spotlightTokenId ? '切换聚焦目标' : '取消聚焦'
      return {
        text: action,
        tag: '地图',
        notice: { kind: 'map.spotlightChanged', actor, action, category: '地图' },
      }
    }
    case 'room.batched':
      return {
        text: `执行 ${event.events.length} 项动作效果`,
        tag: '行动',
        notice: { kind: 'room.batched', actor, action: '执行动作效果', result: `共 ${event.events.length} 项`, category: '行动' },
      }
    case 'action.interactionPrompted':
      return {
        text: `请求【${event.interaction.targetCharacterName}】进行反应掷骰`,
        tag: '行动',
        notice: {
          kind: 'action.interactionPrompted',
          actor: event.interaction.attackerName || actor,
          action: '请求反应掷骰',
          target: event.interaction.targetCharacterName,
          result: `难度 ${event.interaction.difficulty}`,
          category: '行动',
        },
      }
    case 'action.interactionResolved': {
      const outcomeZh = event.outcome === 'ignore' ? '忽略' : event.outcome === 'success' ? '成功' : '失败'
      const result = event.rollTotal !== undefined ? `${outcomeZh} · ${event.rollTotal}` : outcomeZh
      return {
        text: `反应掷骰已${outcomeZh}`,
        tag: '行动',
        notice: {
          kind: 'action.interactionResolved',
          actor,
          action: '反应掷骰',
          result,
          tone: event.outcome === 'success' ? 'hit' : event.outcome === 'fail' ? 'miss' : 'info',
          category: '行动',
        },
      }
    }
    case 'character.ownerChanged': {
      const action = event.playerId ? '绑定角色' : '解绑角色'
      return {
        text: `${event.playerId ? '绑定' : '解绑'}角色【${event.name}】`,
        tag: '角色',
        notice: { kind: 'character.ownerChanged', actor, action, target: event.name, category: '角色' },
      }
    }
    case 'combat.damageResolved': {
      const text = event.action === 'ignore'
        ? `【${event.characterName}】忽略本次伤害提醒`
        : event.armorMarked
          ? `【${event.characterName}】标记 ${event.armorMarked} 护甲并标记 ${event.hpMarked} 点生命`
          : `【${event.characterName}】承受伤害：标记 ${event.hpMarked} 点生命`
      const result = event.action === 'ignore'
        ? '忽略伤害提醒'
        : event.armorMarked
          ? `护甲 ${event.armorMarked} · 生命 ${event.hpMarked}`
          : `标记 ${event.hpMarked} 点生命`
      return {
        text,
        tag: '战斗',
        notice: {
          kind: 'combat.damageResolved',
          actor: event.characterName,
          action: '结算伤害',
          result,
          tone: event.action === 'ignore' ? 'info' : 'warn',
          category: '战斗',
        },
      }
    }
    case 'character.resourcesChanged': {
      if (command.type === 'character.adjustHope') {
        return {
          text: `${event.name} 希望点 → ${event.resources.hope}`,
          tag: '资源',
          notice: { kind: 'character.resourceChanged', actor: event.name, action: '希望点', result: `→ ${event.resources.hope}`, category: '资源' },
        }
      }
      if (command.type === 'character.setMark') {
        const label = { hp: '生命', stress: '压力', armor: '护甲', gold: '金币' }[command.resource]
        const slot = command.resource === 'gold' && command.index === 20 ? '箱' : `第 ${command.index + 1} 格`
        return {
          text: `${event.name} ${command.marked ? '标记' : '清除'}${label}${slot}`,
          tag: '资源',
          notice: { kind: 'character.resourceChanged', actor: event.name, action: `${command.marked ? '标记' : '清除'}${label}`, result: slot, category: '资源' },
        }
      }
      if (command.type === 'character.addIndicator') {
        return {
          text: `${event.name} 新建指示物【${command.indicatorName}】(${command.value})`,
          tag: '资源',
          notice: { kind: 'character.resourceChanged', actor: event.name, action: '新建指示物', target: command.indicatorName, result: `${command.value}`, category: '资源' },
        }
      }
      if (command.type === 'character.adjustIndicator') {
        const indicator = event.resources.indicators?.find(item => item.id === command.id)
        return {
          text: indicator ? `${event.name} 指示物【${indicator.name}】→ ${indicator.value}` : `${event.name} 指示物归零，已移除`,
          tag: '资源',
          notice: {
            kind: 'character.resourceChanged',
            actor: event.name,
            action: indicator ? '调整指示物' : '移除指示物',
            ...(indicator ? { target: indicator.name, result: `→ ${indicator.value}` } : { result: '归零已移除' }),
            category: '资源',
          },
        }
      }
      return null
    }
    case 'room.fearChanged':
      return {
        text: `恐惧点 → ${event.fear.value}`,
        tag: '房间',
        notice: { kind: 'room.fearChanged', actor, action: '恐惧点', result: `→ ${event.fear.value}`, category: '房间' },
      }
    case 'room.automationChanged':
      return {
        text: `更新自动化设置${event.automation.enabled ? '（已启用）' : '（已暂停）'}`,
        tag: '房间',
        notice: { kind: 'room.automationChanged', actor, action: '更新自动化设置', result: event.automation.enabled ? '已启用' : '已暂停', category: '房间' },
      }
    case 'room.gmChanged':
      return {
        text: 'GM 权限已更新',
        tag: '房间',
        notice: { kind: 'room.gmChanged', actor, action: '更新 GM 权限', category: '房间' },
      }
    case 'xcard.changed':
      return {
        text: event.xCard.active ? 'X卡已激活（战局暂停）' : 'X卡已解除',
        tag: '房间',
        notice: {
          kind: 'room.xcardChanged',
          actor,
          action: event.xCard.active ? '激活 X 卡' : '解除 X 卡',
          result: event.xCard.active ? '战局暂停' : '恢复进行',
          tone: event.xCard.active ? 'warn' : 'info',
          category: '房间',
        },
      }
    case 'clock.changed': {
      const verb = command.type === 'clock.create' ? '新建' : command.type === 'clock.reset' ? '重置' : '调整'
      const full = event.clock.value === event.clock.max
      return {
        text: `${verb}倒计时【${event.clock.name}】${event.clock.value}/${event.clock.max}${full ? '，已满格触发！' : ''}`,
        tag: '倒计时',
        notice: {
          kind: 'clock.changed',
          actor,
          action: `${verb}倒计时`,
          target: event.clock.name,
          result: `${event.clock.value}/${event.clock.max}${full ? ' · 已满格' : ''}`,
          tone: full ? 'warn' : 'info',
          category: '倒计时',
        },
      }
    }
    case 'clock.deleted': {
      const name = context.deletedClockName ?? event.id
      return {
        text: `已删除倒计时【${name}】`,
        tag: '倒计时',
        notice: { kind: 'clock.deleted', actor, action: '删除倒计时', target: name, tone: 'warn', category: '倒计时' },
      }
    }
    case 'dice.rolled': {
      const roll = event.roll
      const effects = roll.automation_effects?.map(effect => effect.type === 'fear' ? '恐惧 +1' : `${effect.characterName} 希望 +1`).join('、')
      const label = roll.request.label
      const reactionPrefix = roll.reaction ? '[反应] ' : ''
      const first = roll.results[0]
      const totals = roll.results.map(item => item.total).join('、')
      let outcomeText = ''
      let tone: RoomNoticePayload['tone'] = 'info'
      if (first && roll.mode === 'dual' && !roll.reaction) {
        if (first.critical) { outcomeText = '关键成功'; tone = 'crit' }
        else if (first.outcome === 'hope') { outcomeText = '希望'; tone = 'hit' }
        else if (first.outcome === 'fear') { outcomeText = '恐惧'; tone = 'warn' }
      } else if (first?.critical) {
        outcomeText = '暴击'
        tone = 'crit'
      }
      const rollerName = roll.source_character_name || actor
      const actionTitle = label ? `${reactionPrefix}掷${label}` : `${reactionPrefix}掷骰`
      const resultText = first ? `${totals}${outcomeText ? `（${outcomeText}）` : ''}` : undefined
      const steps: RoomNoticeStep[] = [{ label: '公式', value: roll.normalized_formula }]
      if (effects) steps.push({ label: '自动', value: effects })
      const text = `${label ? `掷${label} ` : '掷骰 '}${reactionPrefix}${roll.normalized_formula}${first ? ` = ${totals}` : ''}${effects ? `（自动：${effects}）` : ''}`
      return {
        text,
        tag: '掷骰',
        notice: {
          kind: 'dice.rolled',
          actor: rollerName,
          action: actionTitle,
          ...(resultText ? { result: resultText } : {}),
          tone,
          category: '掷骰',
          steps,
        },
      }
    }
    case 'dice.historyCleared':
      return {
        text: '已清空掷骰记录',
        tag: '掷骰',
        notice: { kind: 'dice.historyCleared', actor, action: '清空掷骰记录', category: '掷骰' },
      }
    case 'map.overlay.changed': {
      const action = event.image ? '应用地图覆盖图' : '移除地图覆盖图'
      return {
        text: action,
        tag: '地图',
        notice: { kind: 'map.overlayChanged', actor, action, category: '地图' },
      }
    }
    case 'map.token.changed': {
      const verb = command.type === 'map.token.create' ? '新增' : '更新'
      return {
        text: `${verb} Token【${event.token.name}】`,
        tag: '地图',
        notice: { kind: 'map.tokenChanged', actor, action: `${verb} Token`, target: event.token.name, category: '地图' },
      }
    }
    case 'map.token.deleted': {
      const tokenName = context.deletedTokenName
      return {
        text: tokenName ? `移除 Token【${tokenName}】` : '已删除 Token',
        tag: '地图',
        notice: {
          kind: 'map.tokenDeleted',
          actor,
          action: '移除 Token',
          ...(tokenName ? { target: tokenName } : {}),
          tone: 'warn',
          category: '地图',
        },
      }
    }
    case 'map.stroke.added':
      return {
        text: '添加地图笔迹',
        tag: '地图',
        notice: { kind: 'map.strokeChanged', actor, action: '添加地图笔迹', category: '地图' },
      }
    case 'map.stroke.deleted':
      return {
        text: '擦除地图笔迹',
        tag: '地图',
        notice: { kind: 'map.strokeChanged', actor, action: '擦除地图笔迹', category: '地图' },
      }
    case 'map.created':
      return {
        text: `新建地图【${event.map.name}】`,
        tag: '地图',
      }
    case 'map.renamed':
      return {
        text: `重命名地图为【${event.name}】`,
        tag: '地图',
      }
    case 'map.switched':
      return {
        text: event.sceneEnded ? '切换地图并结束当前场景' : '切换地图',
        tag: '地图',
      }
    case 'map.deleted':
      return {
        text: event.sceneEnded ? '删除地图并结束当前场景' : '删除地图',
        tag: '地图',
      }
    default:
      return null
  }
}

export function roomActionText(command: MutationCommand, event: RoomEvent, deletedClockName?: string): string | null {
  return buildRoomActionLog(command, event, { deletedClockName })?.text ?? null
}
