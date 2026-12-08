import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { normalizeRoomAutomation, type DiceRollRecord } from '@dhgc/shared/desktop'
import { createRoomV2Fixture } from '../../../packages/shared/src/__tests__/fixtures/room-v2-fixture'
import { applyRoomEvent } from '../desktop/state/room-store'
import DicePanel from '../desktop/components/DicePanel'
import RoomToolbar from '../desktop/components/RoomToolbar'

describe('room automation event projection', () => {
  it('shows reaction controls and committed effects only when configured', () => {
    const automation = normalizeRoomAutomation({ enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true })
    const record: DiceRollRecord = { id: 'reaction', created_at: new Date().toISOString(), actor_player_id: 'a', actor_name: '甲', normalized_formula: '希望 d12 + 恐惧 d12', mode: 'dual', modifier_mode: 'normal', reaction: true, request: { mode: 'dual', reaction: true, modifier_mode: 'normal', repeat: 1, modifier: 0, dice: [] }, results: [{ total: 8, critical: false, outcome: 'fear', hope: 2, fear: 6, primary_rolls: [2, 6], terms: [] }] }
    const props = { dice: [record], ready: true, pending: false, activeTab: 'dual' as const, onActiveTabChange: () => undefined, onRoll: () => undefined, onClear: () => undefined, automation, reactionMode: true }
    const html = renderToStaticMarkup(createElement(DicePanel, props))
    expect(html).toContain('反应掷骰 · 已开启')
    expect(html).toContain('不产生希望/恐惧点')
    expect(html).toContain('[反应]')
    expect(renderToStaticMarkup(createElement(RoomToolbar, { roomName: '房间', inviteCode: 'ABC123', status: 'ready', automation, onExport: () => undefined, onLeave: () => undefined }))).toContain('automation-entry__count">2</span>')
    expect(renderToStaticMarkup(createElement(DicePanel, { ...props, automation: normalizeRoomAutomation(), reactionMode: false }))).not.toContain('反应掷骰 · 已开启')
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
})
