// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { normalizeRoomAutomation, type MapToken } from '@dhgc/shared/desktop'
import { createRoomV2Fixture } from '../../../packages/shared/src/__tests__/fixtures/room-v2-fixture'
import MapPanel from '../desktop/map/MapPanel'
import type { RoomSync } from '../desktop/state/room-sync'

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>
const room = createRoomV2Fixture()
const character = room.characters[0]
const pc: MapToken = { id: 'pc', name: character.name, image: 'ranger', labelColor: '#234', x: 5, y: 5, binding: { kind: 'character', characterName: character.name } }
const enemy: MapToken = { id: 'enemy', name: '敌人', image: 'ranger', labelColor: '#234', x: 7, y: 5, binding: { kind: 'enemy', enemyId: 'e1', enemyName: '敌人' }, enemyStatus: { hpMarked: 0, hpMax: 4, stressMarked: 0, stressMax: 2, difficulty: 10, majorThreshold: 5, severeThreshold: 10, attackModifier: 0 } }
const npc: MapToken = { id: 'npc', name: 'NPC', image: 'ranger', labelColor: '#234', x: 9, y: 5 }
const sync = { options: { roomId: 'quick-resource-test' }, mapFailures: () => new Map(), getState: () => ({ save: 'saved', reason: null }), submit: vi.fn(() => true), clearMapFailure: vi.fn(), ui: { setNotice: vi.fn() } } as unknown as RoomSync

beforeEach(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.setAttribute('open', '') })
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.removeAttribute('open') })
  SVGElement.prototype.setPointerCapture = vi.fn()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, toJSON: () => ({}) })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks() })

function render(isGm: boolean, tokens: MapToken[], targetCharacter = character, onMark = vi.fn()) {
  act(() => root.render(<MapPanel key={isGm ? 'gm' : 'pl'} map={{ tokens, strokes: [] }} sync={sync} pending={[]} connected onClose={() => undefined} automation={normalizeRoomAutomation({ enabled: true, mapEnabled: true })} isGm={isGm} myBoundCharacterName={targetCharacter.name} canOperateUnbound={false} enemyHand={[]} characters={[targetCharacter]} onMapAttack={async () => undefined} onHope={vi.fn()} onMark={onMark} />))
}
async function press(id: string, move = false) {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  const node = host.querySelector(`[data-token-id="${id}"]`)!
  await act(async () => {
    node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: 100, clientY: 100 }))
    if (move) node.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, pointerId: 1, clientX: 106, clientY: 100 }))
    await new Promise(resolve => setTimeout(resolve, 350))
    node.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: move ? 106 : 100, clientY: 100 }))
  })
}

it('opens all four PC resources, closes outside, and ignores dragging and NPC tokens', async () => {
  render(false, [pc, npc])
  expect(host.textContent).toContain('长按调整资源')
  await press('pc')
  expect(host.querySelectorAll('.room-map-resource__row')).toHaveLength(4)
  act(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
  expect(host.querySelector('.room-map-resource')).toBeNull()
  await press('pc', true)
  expect(host.querySelector('.room-map-resource')).toBeNull()
  await press('npc')
  expect(host.querySelector('.room-map-resource')).toBeNull()
})

it('renders and toggles non-contiguous PC resource marks by slot index', async () => {
  const onMark = vi.fn()
  const sparse = {
    ...character,
    resources: {
      ...character.resources,
      hp: [false, false, true, false],
      stress: [false, true, false],
      armor: [false, false, true],
    },
  }
  render(false, [pc], sparse, onMark)
  await press('pc')
  const hp1 = host.querySelector<HTMLButtonElement>('button[aria-label="生命 1"]')!
  const hp3 = host.querySelector<HTMLButtonElement>('button[aria-label="生命 3"]')!
  expect(hp1.classList.contains('is-marked')).toBe(false)
  expect(hp1.getAttribute('aria-pressed')).toBe('false')
  expect(hp3.classList.contains('is-marked')).toBe(true)
  expect(hp3.getAttribute('aria-pressed')).toBe('true')
  act(() => { hp1.click(); hp3.click() })
  expect(onMark).toHaveBeenNthCalledWith(1, sparse, 'hp', 0, true)
  expect(onMark).toHaveBeenNthCalledWith(2, sparse, 'hp', 2, false)
})

it('shows two enemy resources to GM as marked counts, toggles enemy marks, and hides popover for PL', async () => {
  const markedEnemy: MapToken = {
    ...enemy,
    enemyStatus: { ...enemy.enemyStatus!, hpMarked: 1, hpMax: 4, stressMarked: 1, stressMax: 2 },
  }
  const submitSpy = vi.mocked(sync.submit)
  submitSpy.mockClear()
  render(true, [markedEnemy])
  await press('enemy')
  const rows = host.querySelectorAll('.room-map-resource__row')
  expect(rows).toHaveLength(2)
  expect(rows[0].querySelector('small')?.textContent).toBe('1/4')
  expect(rows[1].querySelector('small')?.textContent).toBe('1/2')
  const hp1 = host.querySelector<HTMLButtonElement>('button[aria-label="生命 1"]')!
  const hp3 = host.querySelector<HTMLButtonElement>('button[aria-label="生命 3"]')!
  expect(hp1.classList.contains('is-marked')).toBe(true)
  expect(hp3.classList.contains('is-marked')).toBe(false)
  act(() => { hp3.click() })
  expect(submitSpy).toHaveBeenCalledWith(expect.objectContaining({
    type: 'map.token.update',
    id: 'enemy',
    patch: expect.objectContaining({
      enemyStatus: expect.objectContaining({ hpMarked: 3, hpMax: 4, stressMarked: 1, stressMax: 2 }),
    }),
  }))
  render(false, [markedEnemy])
  await press('enemy')
  expect(host.querySelector('.room-map-resource')).toBeNull()
})
