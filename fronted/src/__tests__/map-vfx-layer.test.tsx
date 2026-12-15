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

  it('mounts and stops persistent status VFX for both self and line statuses', async () => {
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
      { id: 'duel_mark', name: '决斗印记', polarity: 'debuff', clearOn: 'manual', modifiers: [], triggers: [], vfx: { fxId: 'duel' } },
    ]
    const statuses: ActorStatus[] = [
      { id: 'st-1', actorKey: 'pc:阿岚', statusId: 'arcane_shield', label: '奥术护盾', polarity: 'buff', stacks: 1, visibility: 'public', expiresOn: 'manual' },
      { id: 'st-2', actorKey: 'enemy:e-1', statusId: 'duel_mark', label: '决斗印记', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual', sourceTokenId: 'tok-hero' },
      { id: 'st-3', actorKey: 'enemy:e-1', statusId: 'duel_mark', label: '决斗印记', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual' }, // missing sourceTokenId -> skipped
    ]
    try {
      await act(async () => {
        root.render(<MapVfxLayer map={map} sync={sync} view={{ x: 5, y: 10, zoom: 1 }} statuses={statuses} statusDefs={statusDefs} />)
      })
      expect(engine.playPreset).toHaveBeenCalledTimes(2)
      expect(engine.playPreset).toHaveBeenNthCalledWith(1, 'shield', expect.any(Object), { color: '#38bdf8', scale: 1.2, speed: 1.1 })
      expect(engine.playPreset).toHaveBeenNthCalledWith(2, 'duel', expect.any(Object), { color: undefined, scale: undefined, speed: undefined })
      const selfAnchors = engine.playPreset.mock.calls[0][1]
      const lineAnchors = engine.playPreset.mock.calls[1][1]
      // cell = 750 / 15 = 50; tok-hero at (6,11) size 1 -> center (6.5, 11.5) -> ((6.5-5)*50, (11.5-10)*50) = (75, 75)
      expect(resolve(selfAnchors, 'self')).toEqual({ x: 75, y: 75 })
      // tok-enemy at (8,11) size 1 -> center (8.5, 11.5) -> (175, 75)
      expect(resolve(lineAnchors, 'start')).toEqual({ x: 75, y: 75 })
      expect(resolve(lineAnchors, 'end')).toEqual({ x: 175, y: 75 })

      // Remove one status -> stop called once
      await act(async () => {
        root.render(<MapVfxLayer map={map} sync={sync} view={{ x: 5, y: 10, zoom: 1 }} statuses={[statuses[0]]} statusDefs={statusDefs} />)
      })
      expect(engine.stop).toHaveBeenCalledTimes(1)

      await act(async () => { root.unmount() })
    } finally { host.remove(); vi.unstubAllGlobals() }
  })
})
