import type { MutationCommand, RoomEvent } from '@dhgc/shared/desktop'

// Describe committed values, so clamped counters and rejected operations cannot
// produce misleading history. Actor identity and timestamps come from the server.
export function roomActionText(command: MutationCommand, event: RoomEvent, deletedClockName?: string): string | null {
  switch (event.type) {
    case 'character.deleted': return `已移除角色【${event.name}】`
    case 'character.actionsChanged': return `保存【${event.name}】的 ${event.actions.length} 个动作`
    case 'status.changed': return '更新状态'
    case 'statusDef.changed': return command.type === 'statusDef.delete' ? '删除自定义状态' : command.type === 'statusDef.save' ? `保存状态「${command.def.name}」` : '更新状态库'
    case 'room.sceneChanged': return event.sceneActive ? '开始场景' : '结束场景'
    case 'map.spotlightChanged': return event.spotlightTokenId ? '切换聚焦目标' : '取消聚焦'
    case 'room.batched': return `执行 ${event.events.length} 项动作效果`
    case 'action.interactionPrompted': return `请求【${event.interaction.targetCharacterName}】进行反应掷骰`
    case 'action.interactionResolved': return `反应掷骰已${event.outcome === 'ignore' ? '忽略' : event.outcome === 'success' ? '成功' : '失败'}`
    case 'character.ownerChanged': return `${event.playerId ? '绑定' : '解绑'}角色【${event.name}】`
    case 'combat.damageResolved': return event.action === 'ignore' ? `【${event.characterName}】忽略本次伤害提醒` : event.armorMarked ? `【${event.characterName}】标记 ${event.armorMarked} 护甲并标记 ${event.hpMarked} 点生命` : `【${event.characterName}】承受伤害：标记 ${event.hpMarked} 点生命`
    case 'character.resourcesChanged': {
      if (command.type === 'character.adjustHope') return `${event.name} 希望点 → ${event.resources.hope}`
      if (command.type === 'character.setMark') {
        const label = { hp: '生命', stress: '压力', armor: '护甲', gold: '金币' }[command.resource]
        return `${event.name} ${command.marked ? '标记' : '清除'}${label}${command.resource === 'gold' && command.index === 20 ? '箱' : `第 ${command.index + 1} 格`}`
      }
      if (command.type === 'character.addIndicator') return `${event.name} 新建指示物【${command.indicatorName}】(${command.value})`
      if (command.type === 'character.adjustIndicator') {
        const indicator = event.resources.indicators?.find(item => item.id === command.id)
        return indicator ? `${event.name} 指示物【${indicator.name}】→ ${indicator.value}` : `${event.name} 指示物归零，已移除`
      }
      return null
    }
    case 'room.fearChanged': return `恐惧点 → ${event.fear.value}`
    case 'room.automationChanged': return `更新自动化设置${event.automation.enabled ? '（已启用）' : '（已暂停）'}`
    case 'room.gmChanged': return 'GM 权限已更新'
    case 'xcard.changed': return event.xCard.active ? 'X卡已激活（战局暂停）' : 'X卡已解除'
    case 'clock.changed': return `${command.type === 'clock.create' ? '新建' : command.type === 'clock.reset' ? '重置' : '调整'}倒计时【${event.clock.name}】${event.clock.value}/${event.clock.max}${event.clock.value === event.clock.max ? '，已满格触发！' : ''}`
    case 'clock.deleted': return `已删除倒计时【${deletedClockName ?? event.id}】`
    case 'dice.rolled': {
      const effects = event.roll.automation_effects?.map(effect => effect.type === 'fear' ? '恐惧 +1' : `${effect.characterName} 希望 +1`).join('、')
      return `掷骰 ${event.roll.reaction ? '[反应] ' : ''}${event.roll.normalized_formula}${effects ? `（自动：${effects}）` : ''}`
    }
    case 'dice.historyCleared': return '已清空掷骰记录'
    case 'map.overlay.changed': return event.image ? '应用地图覆盖图' : '移除地图覆盖图'
    case 'map.token.changed': return `${command.type === 'map.token.create' ? '新增' : '更新'} Token【${event.token.name}】`
    case 'map.token.deleted': return '已删除 Token'
    case 'map.stroke.added': return '添加地图笔迹'
    case 'map.stroke.deleted': return '擦除地图笔迹'
    default: return null
  }
}
