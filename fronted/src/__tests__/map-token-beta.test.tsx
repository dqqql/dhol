// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeRoomAutomation, type MapToken } from '@dhgc/shared/desktop'
import { createRoomV2Fixture } from '../../../packages/shared/src/__tests__/fixtures/room-v2-fixture'
import MapPanel from '../desktop/map/MapPanel'
import type { RoomSync } from '../desktop/state/room-sync'

const character = { ...createRoomV2Fixture().characters[0], resources: { hope: 2, hopeMax: 6, hp: [true, false], stress: [false, false], armor: [false] } }
const token: MapToken = { id: 't', image: 'dragon', name: '测试 Token', labelColor: '#111111', x: 1, y: 1, binding: { kind: 'character', characterName: character.name } }

describe('temporary beta token controls', () => {
  let container: HTMLDivElement
  let root: Root
  const submit = vi.fn(() => 'request')
  beforeEach(() => {
    vi.useFakeTimers()
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    HTMLDialogElement.prototype.showModal = vi.fn()
    HTMLDialogElement.prototype.close = vi.fn()
    SVGElement.prototype.setPointerCapture = vi.fn()
    vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); disconnect = vi.fn() })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 750, bottom: 500, width: 750, height: 500, toJSON: () => ({}) })
    submit.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    localStorage.clear()
  })
  function render({ isGm = true, betaEnabled = true, myBoundCharacterName = '', mapToken = token }: { isGm?: boolean; betaEnabled?: boolean; myBoundCharacterName?: string; mapToken?: MapToken } = {}) {
    const sync = { options: { roomId: 'beta-token' }, mapFailures: () => new Map(), getState: () => ({ room: null }), submit, subscribeVfx: () => () => {} } as unknown as RoomSync
    act(() => root.render(<MapPanel map={{ tokens: [mapToken], strokes: [] }} sync={sync} pending={[]} connected onClose={vi.fn()}
      automation={normalizeRoomAutomation({ enabled: true, mapCombatBinding: true, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } })}
      isGm={isGm} betaEnabled={betaEnabled} myBoundCharacterName={myBoundCharacterName} enemyHand={[]} characters={[character]} onMapAttack={vi.fn()} />))
  }
  function pointer(type: string, x = 100) {
    const target = type === 'pointerdown' ? container.querySelector('[data-token-id="t"]')! : container.querySelector('.room-map-board')!
    act(() => {
      const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 100 })
      Object.defineProperty(event, 'pointerId', { value: 1 })
      target.dispatchEvent(event)
    })
  }
  function click(label: string) {
    const button = Array.from(container.querySelectorAll('button')).find(item => item.textContent === label || item.getAttribute('aria-label') === label)
    expect(button, label).toBeTruthy()
    act(() => button!.click())
  }
  const editor = () => container.querySelector('[aria-label="Token 数值调整"]')
  function hold() { pointer('pointerdown'); act(() => vi.advanceTimersByTime(500)); pointer('pointerup') }

  it('opens after 500ms without moving the token and sends resource changes with the displayed semantics', () => {
    render()
    pointer('pointerdown')
    act(() => vi.advanceTimersByTime(499))
    expect(editor()).toBeNull()
    act(() => vi.advanceTimersByTime(1))
    pointer('pointerup')
    expect(editor()).toBeTruthy()
    expect(submit).not.toHaveBeenCalled()
    click('增加生命')
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'character.setMark', name: character.name, resource: 'hp', index: 0, marked: false }))
    click('增加压力')
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({ resource: 'stress', index: 0, marked: true }))
    click('减少护甲')
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({ resource: 'armor', index: 0, marked: true }))
    click('增加希望')
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'character.adjustHope', delta: 1 }))
  })
  it('cancels the hold when dragging or releasing early', () => {
    render()
    pointer('pointerdown'); pointer('pointermove', 140)
    act(() => vi.advanceTimersByTime(600))
    expect(editor()).toBeNull()
    pointer('pointerup', 140)
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ type: 'map.token.update', patch: expect.objectContaining({ x: expect.any(Number) }) }))
    pointer('pointerdown'); pointer('pointerup')
    act(() => vi.advanceTimersByTime(600))
    expect(editor()).toBeNull()
  })
  it.each([
    { isGm: true, betaEnabled: false },
    { isGm: false, myBoundCharacterName: '' },
    { isGm: false, myBoundCharacterName: 'another character' },
  ])('does not enable resource controls for %j', options => {
    render(options); hold(); expect(editor()).toBeNull()
  })
  it('allows a player to edit their bound character', () => {
    render({ isGm: false, myBoundCharacterName: character.name }); hold(); expect(editor()).toBeTruthy()
  })
  it('lets an unbound GM select a player card through the two-level binding menu', () => {
    render({ mapToken: { ...token, binding: null } })
    pointer('pointerdown'); pointer('pointerup')
    click('绑定')
    expect(container.querySelector('[aria-label="绑定角色卡"]')?.textContent).toBe('玩家 ›敌人 ›')
    click('敌人 ›')
    expect(container.textContent).toContain('暂无可绑定的敌人')
    click('‹ 返回'); click('玩家 ›'); click(character.name)
    expect(submit).toHaveBeenLastCalledWith({ type: 'map.token.update', id: 't', patch: { binding: { kind: 'character', characterName: character.name }, enemyStatus: null } })
  })
  it('updates enemy remaining HP through the existing token status sync', () => {
    render({ mapToken: { ...token, binding: { kind: 'enemy', enemyId: 'enemy', enemyName: 'Enemy' }, enemyStatus: { hpMax: 3, hpMarked: 1, stressMax: 2, stressMarked: 0 } } })
    hold(); click('减少生命')
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'map.token.update', patch: { enemyStatus: expect.objectContaining({ hpMarked: 2 }) } }))
  })
})
