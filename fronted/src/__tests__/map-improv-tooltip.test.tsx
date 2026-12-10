// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeRoomAutomation, type ActionScript, type RoomMap } from '@dhgc/shared/desktop'
import { createRoomV2Fixture } from '../../../packages/shared/src/__tests__/fixtures/room-v2-fixture'
import MapPanel from '../desktop/map/MapPanel'
import type { RoomSync } from '../desktop/state/room-sync'

const EXPECTED_TOOLTIP = '此处的选项与行动编辑器里预设的动作独立，会叠加在原来的结算上，用来保留即兴判定的能力。'

describe('MapPanel improvised advantage tooltip', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    })
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open')
    })
    SVGElement.prototype.setPointerCapture = vi.fn()
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
      toJSON: () => ({}),
    })
    localStorage.clear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    act(() => root.unmount())
    container.remove()
    localStorage.clear()
  })

  it('renders the ! hint badge and exact tooltip immediately to the left of 常/优/劣 during action aiming', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const map: RoomMap = {
      tokens: [
        {
          id: 'tok-pc',
          image: 'ranger',
          name: character.name,
          labelColor: '#263950',
          x: 5,
          y: 5,
          binding: { kind: 'character', characterName: character.name },
        },
      ],
      strokes: [],
    }
    const action: ActionScript = {
      schemaVersion: 1,
      id: 'act-aim',
      name: '精准射击',
      scope: 'character',
      equipped: true,
      trigger: { kind: 'on_manual_cast' },
      body: [
        { kind: 'select_targets', id: 'sel', mode: 'single', faction: 'enemy', range: 'close' },
      ],
    }
    const sync = {
      options: { roomId: 'room-test' },
      mapFailures: () => new Map(),
      getState: () => ({ room: null, connection: 'connected', save: 'saved', reason: null }),
      submit: vi.fn(),
      clearMapFailure: vi.fn(),
    } as unknown as RoomSync
    const automation = normalizeRoomAutomation({
      enabled: true,
      mapEnabled: true,
      mapCombatBinding: true,
      actionEditor: true,
    })

    await act(async () => {
      root.render(
        <MapPanel
          map={map}
          sync={sync}
          pending={[]}
          connected
          onClose={vi.fn()}
          automation={automation}
          isGm
          enemyHand={[]}
          characters={room.characters}
          characterActions={{ [character.name]: [action] }}
          onMapAttack={vi.fn()}
          onExecuteAction={vi.fn()}
        />,
      )
    })

    const tokenNode = container.querySelector('[data-token-id="tok-pc"]') as Element
    expect(tokenNode).toBeTruthy()

    await act(async () => {
      tokenNode.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2, pointerId: 1, clientX: 120, clientY: 120 }))
      tokenNode.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 2, pointerId: 1, clientX: 120, clientY: 120 }))
    })

    const actionButton = Array.from(container.querySelectorAll('.room-map-context-menu button')).find(
      button => button.textContent?.includes('精准射击'),
    ) as HTMLButtonElement | undefined
    expect(actionButton).toBeTruthy()

    await act(async () => {
      actionButton!.click()
    })

    const aimBar = container.querySelector('.room-map-aim-bar[aria-label="行动目标选择"]')
    expect(aimBar).toBeTruthy()

    const wrap = aimBar!.querySelector('.room-map-improv-wrap')
    expect(wrap).toBeTruthy()

    const badge = wrap!.querySelector('button.room-map-improv-hint__badge') as HTMLButtonElement | null
    const tooltip = wrap!.querySelector('.room-map-improv-hint__tooltip[role="tooltip"]') as HTMLElement | null
    const improvGroup = wrap!.querySelector('.room-map-improv[role="group"][aria-label="即兴优劣势"]')

    expect(badge).toBeTruthy()
    expect(badge!.textContent).toBe('!')
    expect(badge!.getAttribute('aria-label')).toBe(EXPECTED_TOOLTIP)
    expect(badge!.getAttribute('title')).toBe(EXPECTED_TOOLTIP)
    expect(badge!.getAttribute('aria-describedby')).toBe(tooltip?.id)

    expect(tooltip).toBeTruthy()
    expect(tooltip!.textContent).toBe(EXPECTED_TOOLTIP)

    expect(improvGroup).toBeTruthy()
    expect(Array.from(improvGroup!.querySelectorAll('button')).map(btn => btn.textContent)).toEqual(['常', '优', '劣'])
    // Badge precedes the 常/优/劣 button group in DOM order.
    expect(Boolean(badge!.compareDocumentPosition(improvGroup!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
  })
})
