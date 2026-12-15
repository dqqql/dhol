import { afterEach, describe, expect, it, vi } from 'vitest'
import { VFX_BY_ID, VFX_CATALOG, isGroundPlaceableVfxId, isStatusVfxId } from '@dhgc/shared/desktop'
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
  it('has a one-to-one track mapping for the 105 shared IDs', () => {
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

  it('keeps all 20 persistent status VFX and 17 ground VFX looping across multiple cycles until stop()', () => {
    const persistentEntries = VFX_CATALOG.filter(item => isStatusVfxId(item.id) || isGroundPlaceableVfxId(item.id))
    expect(persistentEntries).toHaveLength(37)
    const noop = () => {}
    for (const entry of persistentEntries) {
      const { canvas, callbacks, step } = fakeCanvas()
      let drawCount = 0
      let frameSignature = 0
      const mix = (n: number) => {
        if (Number.isFinite(n)) frameSignature = ((frameSignature * 31) + Math.round(n * 100)) | 0
      }
      const countDraw = () => { drawCount++ }
      const trackedCtx = new Proxy({ canvas, createPattern: () => '#111111', measureText: () => ({ width: 0 }) }, {
        get(target, property) {
          if (property === 'fill' || property === 'stroke' || property === 'fillRect' || property === 'strokeRect') {
            return countDraw
          }
          if (property === 'translate' || property === 'scale' || property === 'lineTo' || property === 'moveTo') {
            return (a: number, b: number) => { mix(a); mix(b) }
          }
          if (property === 'rotate') {
            return (a: number) => { mix(a) }
          }
          return Reflect.get(target, property) ?? noop
        },
        set(target, property, value) { return Reflect.set(target, property, value) },
      }) as unknown as CanvasRenderingContext2D
      const engine = createVfxEngine(trackedCtx, (anchors, key) => anchors[key], 50, VFX_TRACKS)
      engine.resize(300, 300, 1)
      const anchors = { self: { x: 150, y: 150 }, start: { x: 100, y: 150 }, end: { x: 200, y: 150 } }
      const handle = engine.playPreset(entry.id, anchors)
      expect(handle, `${entry.id} handle`).not.toBeNull()
      expect(handle!.preset.persistent, `${entry.id} persistent`).toBe(true)

      const maxTrackEnd = Math.max(...handle!.preset.tracks.map(([, start, dur]) => start + (dur ?? 0)), 1000)
      const targetDuration = maxTrackEnd * 3 + 500
      let now = performance.now()
      const steps = Math.ceil(targetDuration / 50)
      for (let i = 1; i <= steps; i++) {
        now += 50
        step(now)
      }
      expect(engine.active, `${entry.id} active after 3x duration`).toHaveLength(1)
      expect(callbacks.size, `${entry.id} rAF still scheduled`).toBe(1)

      drawCount = 0
      const sigs = new Set<number>()
      for (let sample = 0; sample < 6; sample++) {
        for (let k = 0; k < 8; k++) {
          now += 50
          frameSignature = 0
          step(now)
        }
        sigs.add(frameSignature)
      }
      expect(drawCount, `${entry.id} still drawing after 3x duration`).toBeGreaterThan(0)
      if (isStatusVfxId(entry.id)) {
        expect(sigs.size, `${entry.id} (${entry.nameZh}) must keep animating across frames`).toBeGreaterThan(1)
      }

      engine.stop(handle!)
      for (let i = 1; i <= 6 && callbacks.size; i++) {
        now += 50
        step(now)
      }
      expect(engine.active, `${entry.id} cleaned up after stop()`).toHaveLength(0)
      expect(callbacks.size, `${entry.id} rAF stopped after exit`).toBe(0)
      engine.destroy()
    }
  })
})
