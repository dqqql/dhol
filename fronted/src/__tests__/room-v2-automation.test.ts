import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { DEFAULT_ROOM_AUTOMATION, normalizeRoomAutomation, type CharacterResources, type CombatDamagePrompt, type DiceRollRecord } from '@dhgc/shared/desktop'
import { createRoomV2Fixture } from '../../../packages/shared/src/__tests__/fixtures/room-v2-fixture'
import { applyRoomEvent } from '../desktop/state/room-store'
import DicePanel from '../desktop/components/DicePanel'
import AutomationDialog from '../desktop/components/AutomationDialog'
import { automationPresetPatch } from '../desktop/components/automation-presets'
import RoomToolbar from '../desktop/components/RoomToolbar'
import CombatDamageModal from '../desktop/combat/CombatDamageModal'
import { damageSeverity } from '../desktop/combat/damage-severity'

describe('room automation event projection', () => {
  it('shows reaction controls without automated effect pills', () => {
    const automation = normalizeRoomAutomation({ enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true })
    const record: DiceRollRecord = { id: 'reaction', created_at: new Date().toISOString(), actor_player_id: 'a', actor_name: '甲', normalized_formula: '希望 d12 + 恐惧 d12', mode: 'dual', modifier_mode: 'normal', reaction: true, request: { mode: 'dual', reaction: true, modifier_mode: 'normal', repeat: 1, modifier: 0, dice: [] }, results: [{ total: 8, critical: false, outcome: 'fear', hope: 2, fear: 6, primary_rolls: [2, 6], terms: [] }] }
    const props = { dice: [record], ready: true, pending: false, activeTab: 'dual' as const, onActiveTabChange: () => undefined, onRoll: () => undefined, onClear: () => undefined, automation, reactionMode: true }
    const html = renderToStaticMarkup(createElement(DicePanel, props))
    expect(html).toContain('反应掷骰 · 已开启')
    expect(html).not.toContain('reaction-hint')
    expect(html).toContain('[反应]')
    expect(html).not.toContain('恐惧结果')
    expect(html).not.toContain('希望结果')
    expect(html).not.toContain('关键成功')
    const automated: DiceRollRecord = { ...record, id: 'automated', reaction: false, automation_effects: [{ type: 'fear', delta: 1, value: 2 }] }
    const automatedHtml = renderToStaticMarkup(createElement(DicePanel, { ...props, dice: [automated], reactionMode: false }))
    expect(automatedHtml).not.toContain('自动 +1 恐惧')
    expect(renderToStaticMarkup(createElement(RoomToolbar, { roomName: '房间', inviteCode: 'ABC123', status: 'ready', automation, onAutomation: () => undefined, onExport: () => undefined, onLeave: () => undefined }))).toContain('room-more__trigger')
    expect(renderToStaticMarkup(createElement(DicePanel, { ...props, automation: normalizeRoomAutomation(), reactionMode: false }))).not.toContain('反应掷骰 · 已开启')
  })
  it('renders the three preset positions and the section-wide switch', () => {
    const render = (automation: ReturnType<typeof normalizeRoomAutomation>) => renderToStaticMarkup(createElement(AutomationDialog, { automation, ready: true, onChange: () => undefined, onClose: () => undefined }))
    const manual = render(normalizeRoomAutomation())
    expect(DEFAULT_ROOM_AUTOMATION.mapVfxEnabled).toBe(false)
    expect(manual).toContain('aria-checked="false" aria-label="特效"')
    expect(manual).toContain('特效分三种，一种是在地图上手动放的，持续类的。一种是一次性的，在动作编辑器里有积木。一种是在目标身上持续的，在状态编辑器里有积木')
    expect(manual).toContain('独立开关：开启后状态会自动结算编辑好的自动化效应；关闭时状态仅作视觉标签与提醒文本。')
    expect(manual).toContain('所有规则自动化均默认关闭，可随时单独启停。')
    expect(manual).toContain('aria-label="自动化预设" aria-valuetext="完全手动"')
    expect(manual).toContain('aria-checked="false" aria-label="启用主界面与二元骰全部选项"')
    expect(manual).toContain('aria-checked="false" aria-label="玩家 Token 旁边展示状态" disabled=""')
    expect(manual).toContain('aria-checked="false" aria-label="敌人 Token 旁边展示状态" disabled=""')
    const paused = render(normalizeRoomAutomation({ enabled: false, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } }))
    expect(paused).not.toContain('automation-subpanel')
    const partial = render(normalizeRoomAutomation({ enabled: true, reactionRollToggle: true }))
    expect(partial).toContain('aria-label="自动化预设" aria-valuetext="自定义"')
    expect(partial).toContain('>自定义</span>')
    expect(partial).toMatch(/<button[^>]+type="button"[^>]*>完全手动<\/button>/)
    expect(partial).toMatch(/<button[^>]+type="button"[^>]*>全自动<\/button>/)
    const statusOnlyWithMasterOff = render(normalizeRoomAutomation({ enabled: false, statusAutomationEnabled: true }))
    expect(statusOnlyWithMasterOff).toContain('aria-label="自动化预设" aria-valuetext="自定义"')
    const statusOnlyWithMasterOn = render(normalizeRoomAutomation({ enabled: true, statusAutomationEnabled: true }))
    expect(statusOnlyWithMasterOn).toContain('aria-label="自动化预设" aria-valuetext="自定义"')
    const statusTurnedOffWithMasterOn = render(normalizeRoomAutomation({ enabled: true, statusAutomationEnabled: false }))
    expect(statusTurnedOffWithMasterOn).toContain('aria-label="自动化预设" aria-valuetext="完全手动"')
    const full = render(normalizeRoomAutomation({ enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true, mapCombatBinding: true, damagePromptOnHit: true, actionEditor: true, autoEnemyDamage: true, mapVfxEnabled: true, statusAutomationEnabled: true, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } }))
    expect(full).toContain('aria-label="自动化预设" aria-valuetext="全自动"')
    const missingStatusAuto = render(normalizeRoomAutomation({ enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true, mapCombatBinding: true, damagePromptOnHit: true, actionEditor: true, autoEnemyDamage: true, mapVfxEnabled: true, statusAutomationEnabled: false, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } }))
    expect(missingStatusAuto).toContain('aria-label="自动化预设" aria-valuetext="自定义"')
    const missingMapVfx = render(normalizeRoomAutomation({ enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true, mapCombatBinding: true, damagePromptOnHit: true, actionEditor: true, autoEnemyDamage: true, mapVfxEnabled: false, statusAutomationEnabled: true, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } }))
    expect(missingMapVfx).toContain('aria-label="自动化预设" aria-valuetext="自定义"')
    expect(full).toContain('aria-checked="true" aria-label="启用主界面与二元骰全部选项"')
    expect(full).toContain('aria-checked="true" aria-label="启用地图与战斗联动全部选项"')
    expect(full).toContain('03 / 行动编辑器')
    expect(full).toContain('aria-checked="true" aria-label="启用行动编辑器全部选项"')
    expect(full).toContain('aria-checked="true" aria-label="启用行动编辑器"')
    expect(full).toContain('向玩家展示')
    expect(full).toContain('希望位置')
    expect(full).toContain('aria-label="玩家 Token 状态栏预览"')
    expect(full).toContain('aria-label="敌人 Token 状态栏预览"')
    expect(full).toContain('automation-preview-box--enemy')
    expect(full).toContain('fill="var(--status-armor)"')
    expect(full).toContain('fill="var(--semantic-hope)"')
  })
  it('preserves mapEnabled and enemyEnabled when switching presets and enforces dependency chain', () => {
    const custom = normalizeRoomAutomation({ enabled: true, reactionRollToggle: true, statusAutomationEnabled: true, mapEnabled: false, enemyEnabled: false, enemyTokenStatus: { visibleToPlayers: true } })
    expect(DEFAULT_ROOM_AUTOMATION.mapEnabled).toBe(true)
    expect(DEFAULT_ROOM_AUTOMATION.enemyEnabled).toBe(true)
    expect(automationPresetPatch(1, custom)).toBeNull()
    expect(automationPresetPatch(1, normalizeRoomAutomation())).toEqual({ enabled: true })
    const manualPatch = automationPresetPatch(0, custom)
    expect(manualPatch).not.toHaveProperty('mapEnabled')
    expect(manualPatch).not.toHaveProperty('enemyEnabled')
    expect(manualPatch).toMatchObject({ enabled: false, reactionRollToggle: false, actionEditor: false, statusAutomationEnabled: false })
    const full = automationPresetPatch(2, custom)
    expect(full).toMatchObject({ enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true, mapCombatBinding: true, damagePromptOnHit: true, actionEditor: true, autoEnemyDamage: true, mapVfxEnabled: true, statusAutomationEnabled: true, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } })
    expect(full).not.toHaveProperty('mapEnabled')
    expect(full).not.toHaveProperty('enemyEnabled')
    expect(full?.enemyTokenStatus).not.toHaveProperty('visibleToPlayers')

    const nonBetaFull = automationPresetPatch(2, custom, false)
    expect(nonBetaFull).not.toHaveProperty('mapVfxEnabled')
    expect(nonBetaFull).not.toHaveProperty('statusAutomationEnabled')
    const nonBetaHtml = renderToStaticMarkup(createElement(AutomationDialog, {
      automation: normalizeRoomAutomation({ enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true, mapCombatBinding: true, damagePromptOnHit: true, actionEditor: true, autoEnemyDamage: true, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } }),
      betaEnabled: false, ready: true, onChange: () => undefined, onClose: () => undefined,
    }))
    expect(nonBetaHtml).not.toContain('aria-label="特效"')
    expect(nonBetaHtml).not.toContain('aria-label="状态自动化"')
    expect(nonBetaHtml).toContain('aria-label="自动化预设" aria-valuetext="全自动"')

    const render = (automation: ReturnType<typeof normalizeRoomAutomation>) => renderToStaticMarkup(createElement(AutomationDialog, { automation, ready: true, onChange: () => undefined, onClose: () => undefined }))
    const baseOff = render(normalizeRoomAutomation({ enabled: false, mapEnabled: true, enemyEnabled: true }))
    expect(baseOff).toContain('00 / 基础桌面模块')
    expect(baseOff).toContain('aria-checked="true" aria-label="启用地图"')
    expect(baseOff).toContain('aria-checked="true" aria-label="启用敌人"')
    expect(baseOff).not.toContain('aria-label="启用地图" disabled=""')
    expect(baseOff).not.toContain('aria-label="启用敌人" disabled=""')

    const mapDisabled = render(normalizeRoomAutomation({ enabled: true, mapEnabled: false, enemyEnabled: true, mapCombatBinding: true, damagePromptOnHit: true, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } }))
    expect(mapDisabled).toContain('aria-checked="false" aria-label="特效"')
    expect(mapDisabled).not.toContain('aria-label="特效" disabled=""')
    expect(mapDisabled).toContain('需先开启地图')
    expect(mapDisabled).toContain('aria-label="地图 Token 绑定与攻击" disabled=""')
    expect(mapDisabled).toContain('aria-label="命中受伤弹窗提醒" disabled=""')
    expect(mapDisabled).toContain('aria-label="玩家 Token 旁边展示状态" disabled=""')
    expect(mapDisabled).toContain('aria-label="敌人 Token 旁边展示状态" disabled=""')

    const enemyDisabled = render(normalizeRoomAutomation({ enabled: true, mapEnabled: true, enemyEnabled: false, mapCombatBinding: true, damagePromptOnHit: true, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } }))
    expect(enemyDisabled).toContain('需先开启敌人')
    expect(enemyDisabled).not.toContain('aria-label="地图 Token 绑定与攻击" disabled=""')
    expect(enemyDisabled).not.toContain('aria-label="玩家 Token 旁边展示状态" disabled=""')
    expect(enemyDisabled).toContain('aria-label="命中受伤弹窗提醒" disabled=""')
    expect(enemyDisabled).toContain('aria-label="敌人 Token 旁边展示状态" disabled=""')
  })
  it('keeps the map combat toast visible and above the dialog', () => {
    const combatCss = readFileSync(new URL('../desktop/combat/combat.css', import.meta.url), 'utf8')
    const mapCss = readFileSync(new URL('../desktop/map/map.css', import.meta.url), 'utf8')
    expect(combatCss).toContain('.combat-toast[popover]:not(:popover-open) { display: none; }')
    expect(mapCss).toMatch(/\.room-map-dialog > \.combat-toast, \.room-map-mini > \.combat-toast\s*\{[^}]*position: fixed;[^}]*top: 20px;[^}]*z-index: 1000;/)
  })
  it('uses major and severe sheet thresholds for damage suggestions', () => {
    expect(damageSeverity(4, '5', '10')).toEqual({ severity: 'minor', suggestedHp: 1 })
    expect(damageSeverity(5, '5', '10')).toEqual({ severity: 'major', suggestedHp: 2 })
    expect(damageSeverity(10, '5', '10')).toEqual({ severity: 'severe', suggestedHp: 3 })
    expect(damageSeverity(8, null, null)).toEqual({ severity: 'minor', suggestedHp: 1 })
  })
  it('clamps damage buttons to the remaining HP boxes', () => {
    const basePrompt: CombatDamagePrompt = { id: 'prompt', targetCharacterName: '阿岚', targetCharacterGeneration: 1, targetPlayerId: 'player-a', attackerName: '哥布林', hitTotal: 18, evasion: 12, critical: false, damageTotal: 10, damageDetail: '10', severity: 'severe', suggestedHp: 3, createdAt: new Date().toISOString() }
    const resources: CharacterResources = { hope: 1, hopeMax: 6, hp: [false, true, true, true], stress: [false], armor: [false] }
    const render = (prompt: CombatDamagePrompt, res: CharacterResources) => renderToStaticMarkup(createElement(CombatDamageModal, { prompt, resources: res, ready: true, mapOpen: false, onResolve: () => undefined }))
    const clamped = render(basePrompt, resources)
    expect(clamped).toContain('标 1 点生命（仅剩 1 格）')
    expect(clamped).toContain('<dialog')
    expect(clamped).not.toContain('popover=')
    expect(clamped).toContain('标记 1 护甲 · 标 1 点生命（仅剩 1 格）')
    const full = render(basePrompt, { ...resources, hp: [true, true, true, true] })
    expect(full).toContain('生命已满')
    const minor = render({ ...basePrompt, suggestedHp: 1 }, resources)
    expect(minor).toContain('标记 1 护甲 · 标 0 点生命')
    const bypass = render({ ...basePrompt, bypassArmor: true }, resources)
    expect(bypass).toContain('直接伤害（无视护甲）')
    expect(bypass).not.toContain('标记 1 护甲')
  })
  it('applies settings and atomic dice side effects together', () => {
    const initial = createRoomV2Fixture()
    const automation = normalizeRoomAutomation({ enabled: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true })
    const configured = applyRoomEvent(initial, { type: 'room.automationChanged', seq: 1, requestId: 'settings', automation })
    expect(configured.automation).toEqual(automation)
    const character = configured.characters[0]
    const resources = { ...character.resources, hope: character.resources.hope + 1 }
    const roll: DiceRollRecord = { id: 'roll', created_at: new Date().toISOString(), actor_player_id: 'a', actor_name: '甲', normalized_formula: '希望 d12 + 恐惧 d12', mode: 'dual', modifier_mode: 'normal', request: { mode: 'dual', modifier_mode: 'normal', repeat: 1, modifier: 0, dice: [] }, results: [] }
    const next = applyRoomEvent(configured, { type: 'dice.rolled', seq: 2, requestId: 'roll', roll, fear: { value: 2, max: 12 }, characterResources: { name: character.name, generation: character.generation, resources } })
    expect(next.dice).toEqual([roll])
    expect(next.fear.value).toBe(2)
    expect(next.characters[0].resources.hope).toBe(resources.hope)
  })
  it('updates bindings and resolved character resources from events', () => {
    const initial = createRoomV2Fixture()
    const character = initial.characters[0]
    const bound = applyRoomEvent(initial, { type: 'character.ownerChanged', requestId: 'bind', seq: 1, name: character.name, playerId: 'player-a', bindings: { [character.name]: 'player-a' } })
    expect(bound.characterBindings?.[character.name]).toBe('player-a')
    const resources = { ...character.resources, hp: character.resources.hp.map((mark, index) => index === 0 || mark) }
    const resolved = applyRoomEvent(bound, { type: 'combat.damageResolved', requestId: 'resolve', seq: 2, promptId: 'prompt', characterName: character.name, generation: character.generation, action: 'mark_hp', hpMarked: 1, armorMarked: 0, resources })
    expect(resolved.characters[0].resources.hp[0]).toBe(true)
    const deleted = applyRoomEvent(resolved, { type: 'character.deleted', requestId: 'delete', seq: 3, name: character.name, generation: character.generation })
    expect(deleted.characterBindings).toEqual({})
  })
  it('shows base module and action editor controls in all rooms', () => {
    const markup = renderToStaticMarkup(createElement(AutomationDialog, { automation: normalizeRoomAutomation(), ready: true, onChange: () => undefined, onClose: () => undefined }))
    expect(markup).toContain('00 / 基础桌面模块')
    expect(markup).toContain('03 / 行动编辑器')
    expect(markup).toContain('01 / 主界面与二元骰')
  })
})
