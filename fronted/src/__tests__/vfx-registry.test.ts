import { afterEach, describe, expect, it, vi } from 'vitest'
import { VFX_BY_ID, VFX_CATALOG } from '@dhgc/shared/desktop'
import { createVfxEngine } from '../desktop/vfx/engine'
import { VFX_TRACKS } from '../desktop/vfx/registry'

const originalPath2D = globalThis.Path2D
const originalOffscreenCanvas = globalThis.OffscreenCanvas
const originalRaf = globalThis.requestAnimationFrame
const originalCancelRaf = globalThis.cancelAnimationFrame

afterEach(() => {
  globalThis.Path2D = originalPath2D
  globalThis.OffscreenCanvas = originalOffscreenCanvas
  globalThis.requestAnimationFrame = originalRaf
  globalThis.cancelAnimationFrame = originalCancelRaf
  vi.restoreAllMocks()
})

function fakeCanvas() {
  const callbacks = new Map<number, FrameRequestCallback>()
  let nextId = 1
  const cancel = vi.fn((id: number) => { callbacks.delete(id) })
  globalThis.requestAnimationFrame = vi.fn(callback => {
    const id = nextId++
    callbacks.set(id, callback)
    return id
  })
  globalThis.cancelAnimationFrame = cancel
  globalThis.Path2D = class {
    moveTo() {} lineTo() {} closePath() {} addPath() {} arc() {} rect() {}
  } as unknown as typeof Path2D
  globalThis.OffscreenCanvas = class {
    width: number
    height: number
    constructor(width: number, height: number) { this.width = width; this.height = height }
    getContext() { return new Proxy({}, { get: () => vi.fn() }) }
  } as unknown as typeof OffscreenCanvas
  const canvas = { width: 0, height: 0, style: { width: '', height: '' } }
  const ctx = new Proxy({ canvas, createPattern: () => '#111111', measureText: () => ({ width: 0 }) }, {
    get(target, property) { return Reflect.get(target, property) ?? vi.fn() },
    set(target, property, value) { return Reflect.set(target, property, value) },
  }) as unknown as CanvasRenderingContext2D
  const step = (now: number) => {
    const [id, callback] = callbacks.entries().next().value ?? []
    if (id === undefined || !callback) throw new Error('No scheduled frame')
    callbacks.delete(id)
    callback(now)
  }
  return { ctx, canvas, callbacks, cancel, step }
}

describe('VFX timeline registry and engine', () => {
  it('has a one-to-one track mapping for the 107 shared IDs', () => {
    const catalogIds = VFX_CATALOG.map(item => item.id).sort()
    const timelineIds = Object.keys(VFX_TRACKS).sort()
    expect(timelineIds).toEqual(catalogIds)
    expect(Object.values(VFX_TRACKS).every(tracks => tracks.length > 0)).toBe(true)
  })

  it('plays, stops idempotently, sleeps when empty and destroys pending frames', () => {
    const { ctx, canvas, callbacks, cancel, step } = fakeCanvas()
    const engine = createVfxEngine(ctx, (anchors, key) => anchors[key], 50, VFX_TRACKS)
    engine.resize(200, 100, 2)
    expect(canvas.width).toBe(400)
    expect(canvas.height).toBe(200)
    engine.setCellSize(25)
    expect(engine.playPreset('__missing__' as never, { self: { x: 10, y: 10 } })).toBeNull()
    const handle = engine.playPreset('ground', { self: { x: 10, y: 10 }, end: { x: 10, y: 10 } }, { color: '#Aa19fF', scale: 2 })
    expect(handle).not.toBeNull()
    expect(handle?.params.palette.main).toBe('#Aa19fF')
    expect(handle?.params.size).toBe(2)
    expect(handle?.params.radius).toBe(3)
    expect(callbacks.size).toBe(1)
    engine.stop(handle!)
    const exitAt = handle!.exitAt
    engine.stop(handle!)
    expect(handle!.exitAt).toBe(exitAt)
    const now = performance.now()
    for (let i = 1; i <= 6 && callbacks.size; i++) step(now + i * 50)
    expect(engine.active).toHaveLength(0)
    expect(callbacks.size).toBe(0)
    const unknownPrimitive = engine.playPreset({ ...VFX_BY_ID.hit, tracks: [['NotARealPrimitive', 0, 100, 'self']] }, { self: { x: 5, y: 5 } })
    expect(unknownPrimitive).not.toBeNull()
    expect(() => step(now + 400)).not.toThrow()
    engine.clear()
    expect(callbacks.size).toBe(0)
    const next = engine.playPreset('hit', { self: { x: 5, y: 5 }, end: { x: 5, y: 5 } })
    expect(next).not.toBeNull()
    engine.destroy()
    expect(callbacks.size).toBe(0)
    expect(cancel).toHaveBeenCalled()
    expect(engine.active).toHaveLength(0)
    expect(engine.playPreset('hit', { self: { x: 5, y: 5 } })).toBeNull()
  })
})
