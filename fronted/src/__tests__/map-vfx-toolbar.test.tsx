// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeRoomAutomation, type RoomMap } from '@dhgc/shared/desktop'
import MapPanel from '../desktop/map/MapPanel'
import type { RoomSync } from '../desktop/state/room-sync'

describe('MapPanel VFX dropdown and erase mode', () => {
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

  it('collapses VFX controls into a single dropdown and deletes ground VFX directly in erase mode', async () => {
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
    expect(toolbar.textContent).not.toContain('即兴放特效')
    expect(toolbar.textContent).not.toContain('放置地面特效')
    expect(toolbar.textContent).not.toContain('清除地面特效')
    expect(toolbar.textContent).not.toContain('特效显示')

    const trigger = container.querySelector<HTMLButtonElement>('.room-map-vfx-trigger')!
    expect(trigger).toBeTruthy()
    expect(trigger.textContent).toContain('特效')

    await act(async () => trigger.click())
    const menuItems = Array.from(container.querySelectorAll<HTMLButtonElement>('#room-map-vfx-menu [role="menuitem"]'))
    expect(menuItems.map(item => item.textContent)).toEqual(['放置', '清除'])
    expect(container.querySelector('#room-map-vfx-menu')?.textContent).toContain('显示地图特效')
    expect(container.querySelector('.room-map-vfx-menu-note')?.textContent).toBe('仅本地生效')

    await act(async () => menuItems[1].click())
    const board = container.querySelector<SVGSVGElement>('.room-map-board')!
    expect(board.getAttribute('data-tool')).toBe('vfx_erase')
    expect(trigger.classList.contains('is-active')).toBe(true)

    // Default view is x=5, y=10, zoom=1, VIEW_WIDTH=15, VIEW_HEIGHT=10.
    // Point (10, 15) maps to clientX = (10-5)/15 * 750 = 250, clientY = (15-10)/10 * 500 = 250.
    await act(async () => {
      board.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: 250, clientY: 250 }))
    })
    expect(container.querySelector('[data-ground-vfx-id="gvfx-1"]')?.getAttribute('data-vfx-hovered')).toBe('true')

    await act(async () => {
      board.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: 250, clientY: 250 }))
    })
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(submit).toHaveBeenCalledWith({ type: 'map.vfx.delete', id: 'gvfx-1' })
    expect(board.getAttribute('data-tool')).toBe('vfx_erase')

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(board.getAttribute('data-tool')).toBe('select')
    expect(onClose).not.toHaveBeenCalled()
  })
})
