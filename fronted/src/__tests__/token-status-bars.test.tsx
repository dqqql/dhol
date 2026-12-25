import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { normalizeRoomAutomation, type MapToken } from '@dhgc/shared/desktop'
import { createRoomV2Fixture } from '../../../packages/shared/src/__tests__/fixtures/room-v2-fixture'
import TokenStatusBars, { tokenStatusBars } from '../desktop/map/TokenStatusBars'

const token: MapToken = { id: 't', image: 'dragon', name: 'Token', labelColor: '#111111', x: 1, y: 1 }
const room = createRoomV2Fixture()

describe('token status geometry', () => {
  it('uses current Hope and marked HP/Armor/Stress', () => {
    const character = { ...room.characters[0], resources: { hope: 2, hopeMax: 5, hp: [true, false, false], armor: [true, false, false], stress: [true, true, false] } }
    const settings = normalizeRoomAutomation({ enabled: true, playerTokenStatus: { enabled: true } })
    const bars = tokenStatusBars({ ...token, binding: { kind: 'character', characterName: character.name } }, settings, false, [character], [])
    expect(bars.map(bar => [bar.resource, bar.total, bar.filled])).toEqual([['hope', 5, 2], ['armor', 3, 1], ['stress', 3, 2], ['hp', 3, 1]])
    expect(bars.every(bar => bar.polygons.length === bar.total)).toBe(true)
  })
  it('stacks same-side bars without overlapping', () => {
    const character = { ...room.characters[0], resources: { hope: 1, hopeMax: 2, hp: [false], armor: [false], stress: [false] } }
    const settings = normalizeRoomAutomation({ enabled: true, playerTokenStatus: { enabled: true, hope: { side: 'top' }, armor: { side: 'top' }, stress: { side: 'top' }, hp: { side: 'top' } } })
    const bars = tokenStatusBars({ ...token, binding: { kind: 'character', characterName: character.name } }, settings, false, [character], [])
    const y = bars.map(bar => Number(bar.polygons[0].split(' ')[0].split(',')[1]))
    expect(y[0]).toBeCloseTo(0.5 - 0.44 - 0.225)
    expect(y[0] - y[1]).toBeCloseTo(0.17)
    expect(y[1] - y[2]).toBeCloseTo(0.17)
  })
  it('gates enemy bars for players and prefers live GM marks', () => {
    const enemyToken = { ...token, binding: { kind: 'enemy' as const, enemyId: 'e', enemyName: 'Enemy' }, enemyStatus: { hpMarked: 1, hpMax: 5, stressMarked: 1, stressMax: 3 } }
    const settings = normalizeRoomAutomation({ enabled: true, enemyTokenStatus: { enabled: true } })
    expect(tokenStatusBars(enemyToken, settings, false, [], [])).toEqual([])
    const visible = normalizeRoomAutomation({ ...settings, enemyTokenStatus: { ...settings.enemyTokenStatus, visibleToPlayers: true } })
    expect(tokenStatusBars(enemyToken, visible, false, [], []).map(bar => [bar.resource, bar.total, bar.filled])).toEqual([['hp', 5, 1], ['stress', 3, 1]])
    const live = { instanceId: 'e', hpMarked: 3, hpMax: 5, stressMarked: 2, stressMax: 3 }
    expect(tokenStatusBars(enemyToken, settings, true, [], [live as never]).map(bar => bar.filled)).toEqual([3, 2])
  })
  it('uses rendered icon geometry and keeps large bars positive', () => {
    const enemyToken = { ...token, binding: { kind: 'enemy' as const, enemyId: 'boss', enemyName: 'Boss' }, enemyStatus: { hpMarked: 1, hpMax: 99, stressMarked: 0, stressMax: 0 } }
    const settings = normalizeRoomAutomation({ enabled: true, enemyTokenStatus: { enabled: true } })
    const normal = tokenStatusBars(enemyToken, settings, true, [], [])[0]
    const clustered = tokenStatusBars(enemyToken, settings, true, [], [], { centerX: 0.55, centerY: 0.45, size: 0.65, labelY: 1 })[0]
    const points = (polygon: string) => polygon.split(' ').map(pair => pair.split(',').map(Number))
    expect(points(clustered.polygons[0])[0][0] - points(normal.polygons[0])[0][0]).toBeCloseTo(0.05)
    expect(points(clustered.polygons[0])[0][1] - points(normal.polygons[0])[0][1]).toBeCloseTo(0.24)
    for (const polygon of clustered.polygons) {
      const vertices = points(polygon)
      expect(vertices[1][0] - vertices[0][0]).toBeGreaterThan(0)
    }
  })
  it('renders the four resource colors and dark outlines', () => {
    const character = { ...room.characters[0], resources: { hope: 1, hopeMax: 2, hp: [false, true], armor: [false, true], stress: [true, false] } }
    const settings = normalizeRoomAutomation({ enabled: true, playerTokenStatus: { enabled: true } })
    const markup = renderToStaticMarkup(createElement(TokenStatusBars, { token: { ...token, binding: { kind: 'character', characterName: character.name } }, automation: settings, isGm: false, characters: [character], enemyHand: [] }))
    for (const color of ['--red', '--red-subtle', '--semantic-hope', '--hope-subtle', '--yellow', '--yellow-subtle', '--status-armor', '--status-armor-subtle']) expect(markup).toContain(`fill="var(${color})"`)
    expect(markup).toContain('stroke="var(--theme-line)"')
  })
  it('hides all bars when mapEnabled is false, and keeps player bars when only enemyEnabled is false', () => {
    const character = { ...room.characters[0] }
    const playerToken = { ...token, binding: { kind: 'character' as const, characterName: character.name } }
    const enemyToken = { ...token, binding: { kind: 'enemy' as const, enemyId: 'e', enemyName: 'Enemy' }, enemyStatus: { hpMarked: 1, hpMax: 5, stressMarked: 1, stressMax: 3 } }
    const noMap = normalizeRoomAutomation({ enabled: true, mapEnabled: false, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } })
    expect(tokenStatusBars(playerToken, noMap, true, [character], [])).toEqual([])
    expect(tokenStatusBars(enemyToken, noMap, true, [character], [])).toEqual([])
    const noEnemy = normalizeRoomAutomation({ enabled: true, mapEnabled: true, enemyEnabled: false, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } })
    expect(tokenStatusBars(playerToken, noEnemy, true, [character], []).length).toBeGreaterThan(0)
    expect(tokenStatusBars(enemyToken, noEnemy, true, [character], [])).toEqual([])
  })
})
