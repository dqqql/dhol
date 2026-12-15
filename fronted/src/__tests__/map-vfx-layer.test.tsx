// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ActorStatus, RoomMap, RoomStatusDef, VfxPlayMessage } from '@dhgc/shared/desktop'
import MapVfxLayer from '../desktop/map/MapVfxLayer'
import type { RoomSync } from '../desktop/state/room-sync'
import type { VfxAnchorResolver, VfxAnchors } from '../desktop/vfx/types'

const engine = vi.hoisted(() => ({ playPreset: vi.fn((...args: [unknown, VfxAnchors, unknown]) => { void args; return { id: 'handle' } }), stop: vi.fn(), destroy: vi.fn(), resize: vi.fn(), setCellSize: vi.fn() }))
let resolve!: VfxAnchorResolver
vi.mock('../desktop/vfx', () => ({ loadVfxEngine: async () => (_ctx: CanvasRenderingContext2D, callback: VfxAnchorResolver) => { resolve = callback; return engine } }))

describe('map VFX canvas', () => {
  afterEach(() => vi.restoreAllMocks())

  it('projects map cells to the SVG view and diffs persistent handles', async () => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const observer = vi.fn()
    vi.stubGlobal('ResizeObserver', class { observe = observer; disconnect = vi.fn() })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 750, height: 500 } as DOMRect)
    const listeners = new Set<(message: VfxPlayMessage) => void>()
    const sync = { subscribeVfx(listener: (message: VfxPlayMessage) => void) { listeners.add(listener); return () => { listeners.delete(listener) } } } as unknown as RoomSync
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const ground = { id: 'ground-1', fxId: 'fog' as const, geometry: { kind: 'point' as const, point: [6, 11] as [number, number] }, createdBy: 'player' }
    const map: RoomMap = { tokens: [], strokes: [], groundVfx: [ground] }
    try {
      await act(async () => { root.render(<MapVfxLayer map={map} sync={sync} view={{ x: 5, y: 10, zoom: 1 }} />) })
      expect(engine.playPreset).toHaveBeenCalledWith('fog', expect.any(Object), expect.any(Object))
      const anchors = engine.playPreset.mock.calls[0][1]
      expect(resolve(anchors, 'self')).toEqual({ x: 50, y: 50 })
      await act(async () => { root.render(<MapVfxLayer map={{ ...map, groundVfx: [] }} sync={sync} view={{ x: 5, y: 10, zoom: 1 }} />) })
      expect(engine.stop).toHaveBeenCalledOnce()
      await act(async () => { root.unmount() })
      expect(engine.destroy).toHaveBeenCalledOnce()
      expect(listeners.size).toBe(0)
    } finally { host.remove(); vi.unstubAllGlobals() }
  })

  it('mounts/stops self status VFX and auto-stops transient persistent line VFX after display duration', async () => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers()
    engine.playPreset.mockClear()
    engine.stop.mockClear()
    engine.destroy.mockClear()
    vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); disconnect = vi.fn() })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 750, height: 500 } as DOMRect)
    const listeners = new Set<(message: VfxPlayMessage) => void>()
    const sync = { subscribeVfx(listener: (message: VfxPlayMessage) => void) { listeners.add(listener); return () => { listeners.delete(listener) } } } as unknown as RoomSync
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const map: RoomMap = {
      tokens: [
        { id: 'tok-hero', name: '阿岚', x: 6, y: 11, image: '', labelColor: '#2563eb', binding: { kind: 'character', characterName: '阿岚' } },
        { id: 'tok-enemy', name: '哥布林', x: 8, y: 11, image: '', labelColor: '#dc2626', binding: { kind: 'enemy', enemyId: 'e-1', enemyName: '哥布林' } },
      ],
      strokes: [],
      groundVfx: [],
    }
    const statusDefs: RoomStatusDef[] = [
      { id: 'arcane_shield', name: '奥术护盾', polarity: 'buff', clearOn: 'manual', modifiers: [], triggers: [], vfx: { fxId: 'shield', color: '#38bdf8', scale: 1.2, speed: 1.1 } },
    ]
    const statuses: ActorStatus[] = [
      { id: 'st-1', actorKey: 'pc:阿岚', statusId: 'arcane_shield', label: '奥术护盾', polarity: 'buff', stacks: 1, visibility: 'public', expiresOn: 'manual' },
    ]
    try {
      await act(async () => {
        root.render(<MapVfxLayer map={map} sync={sync} view={{ x: 5, y: 10, zoom: 1 }} statuses={statuses} statusDefs={statusDefs} />)
      })
      expect(engine.playPreset).toHaveBeenCalledTimes(1)
      expect(engine.playPreset).toHaveBeenNthCalledWith(1, 'shield', expect.any(Object), { color: '#38bdf8', scale: 1.2, speed: 1.1 })
      const selfAnchors = engine.playPreset.mock.calls[0][1]
      expect(resolve(selfAnchors, 'self')).toEqual({ x: 75, y: 75 })

      // Re-rendering with fresh map/statuses/statusDefs object references must NOT stop or restart the persistent status VFX
      await act(async () => {
        root.render(
          <MapVfxLayer
            map={{ ...map, tokens: map.tokens.map(token => ({ ...token })) }}
            sync={sync}
            view={{ x: 5, y: 10, zoom: 1 }}
            statuses={statuses.map(status => ({ ...status }))}
            statusDefs={statusDefs.map(def => ({ ...def }))}
          />,
        )
      })
      expect(engine.playPreset).toHaveBeenCalledTimes(1)
      expect(engine.stop).toHaveBeenCalledTimes(0)

      // Transient vfx.play for persistent line VFX ('duel', speed 2) auto-stops after 1400/2 = 700ms
      await act(async () => {
        for (const listener of listeners) {
          listener({
            protocolVersion: 2,
            type: 'vfx.play',
            playId: 'play-duel-1',
            fxId: 'duel',
            createdBy: 'player-1',
            anchors: {
              start: { kind: 'token', tokenId: 'tok-hero' },
              end: { kind: 'token', tokenId: 'tok-enemy' },
            },
            speed: 2,
          })
        }
      })
      expect(engine.playPreset).toHaveBeenCalledTimes(2)
      const lineAnchors = engine.playPreset.mock.calls[1][1]
      expect(resolve(lineAnchors, 'start')).toEqual({ x: 75, y: 75 })
      expect(resolve(lineAnchors, 'end')).toEqual({ x: 175, y: 75 })
      expect(engine.stop).toHaveBeenCalledTimes(0)

      await act(async () => { vi.advanceTimersByTime(700) })
      expect(engine.stop).toHaveBeenCalledTimes(1)

      // Remove status -> stop called once more
      await act(async () => {
        root.render(<MapVfxLayer map={map} sync={sync} view={{ x: 5, y: 10, zoom: 1 }} statuses={[]} statusDefs={statusDefs} />)
      })
      expect(engine.stop).toHaveBeenCalledTimes(2)

      await act(async () => { root.unmount() })
    } finally {
      host.remove()
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it('tracks persistent token_line groundVfx live across token moves and stops when an endpoint token is deleted', async () => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    engine.playPreset.mockClear()
    engine.stop.mockClear()
    engine.destroy.mockClear()
    vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); disconnect = vi.fn() })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 750, height: 500 } as DOMRect)
    const sync = { subscribeVfx() { return () => {} } } as unknown as RoomSync
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const tokA = { id: 'tok-a', name: '阿岚', x: 6, y: 11, image: '', labelColor: '#2563eb' }
    const tokB = { id: 'tok-b', name: '哥布林', x: 8, y: 11, image: '', labelColor: '#dc2626' }
    const tether = { id: 'tl-1', fxId: 'tether' as const, geometry: { kind: 'token_line' as const, fromTokenId: 'tok-a', toTokenId: 'tok-b' }, createdBy: 'gm' }
    try {
      await act(async () => {
        root.render(<MapVfxLayer map={{ tokens: [tokA, tokB], strokes: [], groundVfx: [tether] }} sync={sync} view={{ x: 5, y: 10, zoom: 1 }} />)
      })
      expect(engine.playPreset).toHaveBeenCalledTimes(1)
      const anchors = engine.playPreset.mock.calls[0][1]
      expect(resolve(anchors, 'start')).toEqual({ x: 75, y: 75 })
      expect(resolve(anchors, 'end')).toEqual({ x: 175, y: 75 })

      // Delete tok-b -> token_line stops automatically
      await act(async () => {
        root.render(<MapVfxLayer map={{ tokens: [tokA], strokes: [], groundVfx: [tether] }} sync={sync} view={{ x: 5, y: 10, zoom: 1 }} />)
      })
      expect(engine.stop).toHaveBeenCalledTimes(1)
      await act(async () => { root.unmount() })
    } finally {
      host.remove()
      vi.unstubAllGlobals()
    }
  })
})
