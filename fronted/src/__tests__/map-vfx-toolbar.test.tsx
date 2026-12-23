// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeRoomAutomation, type RoomMap } from '@dhgc/shared/desktop'
import MapPanel from '../desktop/map/MapPanel'
import type { RoomSync } from '../desktop/state/room-sync'

describe('MapPanel numbered tools, 1-4 shortcuts, and unified eraser', () => {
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
    vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); disconnect = vi.fn() })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 750,
      bottom: 500,
      width: 750,
      height: 500,
      toJSON: () => ({}),
    })
    localStorage.clear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    act(() => root.unmount())
    container.remove()
    localStorage.clear()
  })

  it('renders 1-4 numbered tools without local VFX toggle, erases ground VFX in 3 擦除, and supports 1-4 shortcuts', async () => {
    const submit = vi.fn()
    const onClose = vi.fn()
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const map: RoomMap = {
      tokens: [],
      strokes: [],
      groundVfx: [
        { id: 'gvfx-1', fxId: 'fog', geometry: { kind: 'point', point: [10, 15] }, createdBy: 'gm' },
      ],
    }
    const sync = {
      options: { roomId: 'room-vfx-test' },
      mapFailures: () => new Map(),
      getState: () => ({ room: null, connection: 'connected', save: 'saved', reason: null }),
      submit,
      clearMapFailure: vi.fn(),
      subscribeVfx: () => () => {},
    } as unknown as RoomSync
    const automation = normalizeRoomAutomation({
      enabled: true,
      mapEnabled: true,
      mapVfxEnabled: true,
    })

    await act(async () => {
      root.render(
        <MapPanel
          map={map}
          sync={sync}
          pending={[]}
          connected
          onClose={onClose}
          automation={automation}
          isGm
          enemyHand={[]}
          characters={[]}
          onMapAttack={vi.fn()}
        />,
      )
    })

    const toolbar = container.querySelector('.room-map-tools')!
    expect(toolbar.textContent).not.toContain('显示地图特效')
    expect(toolbar.textContent).not.toContain('特效显示')
    expect(container.querySelector('.room-map-vfx-canvas')).toBeTruthy()

    const primaryTools = Array.from(container.querySelectorAll<HTMLButtonElement>('.room-map-tool-group > .room-map-btn'))
    expect(primaryTools.map(button => button.textContent)).toEqual(['1选择', '2画笔', '3擦除', '4放置特效'])

    const board = container.querySelector<SVGSVGElement>('.room-map-board')!
    expect(board.getAttribute('data-tool')).toBe('select')

    // Keyboard shortcuts 2 -> pen, 3 -> eraser, 1 -> select
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true })) })
    expect(board.getAttribute('data-tool')).toBe('pen')

    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true })) })
    expect(board.getAttribute('data-tool')).toBe('eraser')

    // Hover and click ground VFX in 3 擦除 mode directly deletes it without confirm
    await act(async () => {
      board.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: 250, clientY: 250 }))
    })
    expect(container.querySelector('[data-ground-vfx-id="gvfx-1"]')?.getAttribute('data-vfx-hovered')).toBe('true')

    await act(async () => {
      board.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: 250, clientY: 250 }))
    })
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(submit).toHaveBeenCalledWith({ type: 'map.vfx.delete', id: 'gvfx-1' })
    expect(board.getAttribute('data-tool')).toBe('eraser')

    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true })) })
    expect(board.getAttribute('data-tool')).toBe('select')

    // Shortcut should NOT fire while focus is inside an input element
    const input = document.createElement('input')
    container.appendChild(input)
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }))
    })
    expect(board.getAttribute('data-tool')).toBe('select')

    // Pressing 4 without prior selection opens the ground VFX picker directly
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '4', bubbles: true }))
      await import('../desktop/vfx/VfxPickerDialog')
      await new Promise(resolve => setTimeout(resolve, 20))
    })
    expect(document.body.querySelector('dialog[aria-label="选择地面特效"]')).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('renders GM scene toggle inside map header window actions and hides it for non-GM players', async () => {
    const onToggleScene = vi.fn()
    const sync = {
      options: { roomId: 'test-room' },
      getState: () => ({ save: 'saved', reason: null }),
      submit: vi.fn(),
      playVfx: vi.fn(),
      subscribeVfx: vi.fn(() => () => undefined),
      mapFailures: vi.fn(() => new Map()),
      clearMapFailure: vi.fn(),
      ui: { setNotice: vi.fn() },
    } as unknown as RoomSync
    const map: RoomMap = { tokens: [], strokes: [], groundVfx: [] }

    await act(async () => {
      root.render(
        <MapPanel
          map={map}
          sync={sync}
          pending={[]}
          connected
          onClose={vi.fn()}
          automation={normalizeRoomAutomation({ mapEnabled: true })}
          isGm={true}
          sceneActive={false}
          onToggleScene={onToggleScene}
          enemyHand={[]}
          characters={[]}
          onMapAttack={vi.fn()}
        />,
      )
    })

    const openMapsBtn = container.querySelector('.room-map-switcher-trigger') as HTMLButtonElement | null
    expect(openMapsBtn).toBeTruthy()
    await act(async () => { openMapsBtn?.click() })
    const sidebar = container.querySelector('.room-map-sidebar')
    const sceneBtn = Array.from(sidebar?.querySelectorAll('button') ?? []).find(btn => btn.textContent?.includes('开始场景'))
    expect(sceneBtn).toBeTruthy()
    await act(async () => { sceneBtn?.click() })
    expect(onToggleScene).toHaveBeenCalledTimes(1)

    // Non-GM does not see scene toggle
    await act(async () => {
      root.render(
        <MapPanel
          map={map}
          sync={sync}
          pending={[]}
          connected
          onClose={vi.fn()}
          automation={normalizeRoomAutomation({ mapEnabled: true })}
          isGm={false}
          sceneActive={true}
          onToggleScene={onToggleScene}
          enemyHand={[]}
          characters={[]}
          onMapAttack={vi.fn()}
        />,
      )
    })
    expect(container.textContent).not.toContain('结束场景')
    expect(container.textContent).not.toContain('开始场景')
  })

  it('hovers and erases a persistent token_line VFX in 3 擦除 mode', async () => {
    const submit = vi.fn()
    // Default map view is x=5..20, y=10..20 on a 750x500 board (50px per cell)
    const map: RoomMap = {
      tokens: [
        { id: 'tok-a', name: '阿岚', x: 8, y: 14, image: 'druid', labelColor: '#2563eb' },
        { id: 'tok-b', name: '哥布林', x: 12, y: 14, image: 'ghost', labelColor: '#dc2626' },
      ],
      strokes: [],
      groundVfx: [
        { id: 'tl-tether', fxId: 'tether', geometry: { kind: 'token_line', fromTokenId: 'tok-a', toTokenId: 'tok-b' }, createdBy: 'gm' },
      ],
    }
    const sync = {
      options: { roomId: 'room-token-line-test' },
      mapFailures: () => new Map(),
      getState: () => ({ room: null, connection: 'connected', save: 'saved', reason: null }),
      submit,
      clearMapFailure: vi.fn(),
      subscribeVfx: () => () => {},
    } as unknown as RoomSync
    await act(async () => {
      root.render(
        <MapPanel
          map={map}
          sync={sync}
          pending={[]}
          connected
          onClose={vi.fn()}
          automation={normalizeRoomAutomation({ enabled: true, mapEnabled: true, mapVfxEnabled: true })}
          isGm
          enemyHand={[]}
          characters={[]}
          onMapAttack={vi.fn()}
        />,
      )
    })
    const board = container.querySelector<SVGSVGElement>('.room-map-board')!
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true })) })
    expect(board.getAttribute('data-tool')).toBe('eraser')

    // Centers of tok-a (8.5, 14.5) and tok-b (12.5, 14.5) -> midpoint is (10.5, 14.5) -> client (275, 225)
    await act(async () => {
      board.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: 275, clientY: 225 }))
    })
    expect(container.querySelector('[data-ground-vfx-id="tl-tether"]')?.getAttribute('data-vfx-hovered')).toBe('true')

    await act(async () => {
      board.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: 275, clientY: 225 }))
    })
    expect(submit).toHaveBeenCalledWith({ type: 'map.vfx.delete', id: 'tl-tether' })
  })
})
