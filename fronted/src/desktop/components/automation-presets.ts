import { DEFAULT_ROOM_AUTOMATION, type RoomAutomationPatch, type RoomAutomationSettings } from '@dhgc/shared/desktop'

export function automationPresetPatch(index: number, automation: RoomAutomationSettings, betaEnabled = true): RoomAutomationPatch | null {
  if (index === 0) {
    const manualDefaults: RoomAutomationPatch = { ...DEFAULT_ROOM_AUTOMATION }
    delete manualDefaults.mapEnabled
    delete manualDefaults.enemyEnabled
    delete manualDefaults.statusAutomationEnabled
    if (!betaEnabled) delete manualDefaults.mapVfxEnabled
    return manualDefaults
  }
  if (index === 1) return automation.enabled ? null : { enabled: true }
  if (index === 2) return {
    enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true,
    mapCombatBinding: true, damagePromptOnHit: true, actionEditor: true, autoEnemyDamage: true,
    ...(betaEnabled ? { mapVfxEnabled: true, statusAutomationEnabled: true } : {}),
    playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true },
  }
  return null
}
