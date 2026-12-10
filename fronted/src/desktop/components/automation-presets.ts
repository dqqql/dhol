import { DEFAULT_ROOM_AUTOMATION, type RoomAutomationPatch, type RoomAutomationSettings } from '@dhgc/shared/desktop'

export function automationPresetPatch(index: number, automation: RoomAutomationSettings): RoomAutomationPatch | null {
  if (index === 0) {
    return {
      actionEditor: DEFAULT_ROOM_AUTOMATION.actionEditor,
      autoEnemyDamage: DEFAULT_ROOM_AUTOMATION.autoEnemyDamage,
      enabled: DEFAULT_ROOM_AUTOMATION.enabled,
      reactionRollToggle: DEFAULT_ROOM_AUTOMATION.reactionRollToggle,
      autoFearOnFearRoll: DEFAULT_ROOM_AUTOMATION.autoFearOnFearRoll,
      autoHopeOnHopeRoll: DEFAULT_ROOM_AUTOMATION.autoHopeOnHopeRoll,
      mapCombatBinding: DEFAULT_ROOM_AUTOMATION.mapCombatBinding,
      damagePromptOnHit: DEFAULT_ROOM_AUTOMATION.damagePromptOnHit,
      playerTokenStatus: DEFAULT_ROOM_AUTOMATION.playerTokenStatus,
      enemyTokenStatus: DEFAULT_ROOM_AUTOMATION.enemyTokenStatus,
    }
  }
  if (index === 1) return automation.enabled ? null : { enabled: true }
  if (index === 2) return {
    enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true,
    mapCombatBinding: true, damagePromptOnHit: true, actionEditor: true, autoEnemyDamage: true,
    playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true },
  }
  return null
}
