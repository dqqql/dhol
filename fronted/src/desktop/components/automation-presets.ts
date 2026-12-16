import { DEFAULT_ROOM_AUTOMATION, type RoomAutomationPatch, type RoomAutomationSettings } from '@dhgc/shared/desktop'

export function automationPresetPatch(index: number, automation: RoomAutomationSettings): RoomAutomationPatch | null {
  if (index === 0) {
    const manualDefaults: RoomAutomationPatch = { ...DEFAULT_ROOM_AUTOMATION }
    delete manualDefaults.mapEnabled
    delete manualDefaults.enemyEnabled
    delete manualDefaults.statusAutomationEnabled
    return manualDefaults
  }
  if (index === 1) return automation.enabled ? null : { enabled: true }
  if (index === 2) return {
    enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true,
    mapCombatBinding: true, damagePromptOnHit: true, actionEditor: true, autoEnemyDamage: true,
    mapVfxEnabled: true, statusAutomationEnabled: true,
    playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true },
  }
  return null
}
