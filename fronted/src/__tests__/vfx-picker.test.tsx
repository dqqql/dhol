// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { VFX_BY_ID, VFX_CATALOG, VFX_CATEGORY_ZH, isOneShotVfxId, isStatusVfxId } from '@dhgc/shared/desktop'
import VfxPickerDialog from '../desktop/vfx/VfxPickerDialog'
import { previewLayoutFor } from '../desktop/vfx/preview-layout'

describe('VFX picker', () => {
  const mounts: Array<() => void> = []
  afterEach(() => { for (const unmount of mounts.splice(0)) unmount() })

  it('hides category tabs and search in ground mode and lists only ground-placeable effects in a top-layer dialog', async () => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    mounts.push(() => { act(() => root.unmount()); host.remove() })
    const onChoose = vi.fn()
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    try {
      await act(async () => { root.render(<VfxPickerDialog mode="ground" onChoose={onChoose} onClose={() => {}} />) })
      const dialog = document.body.querySelector<HTMLDialogElement>('dialog.vfx-picker-modal')!
      expect(dialog).toBeTruthy()
      expect(dialog.parentElement).toBe(document.body)
      expect(dialog.querySelectorAll('[role="tab"]')).toHaveLength(0)
      expect(dialog.querySelector('input[aria-label="搜索特效"]')).toBeNull()
      const options = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="option"]'))
      expect(options).toHaveLength(VFX_CATALOG.filter(item => item.groundPlaceable).length)
      expect(options[0].textContent).toBe(VFX_CATALOG.find(item => item.groundPlaceable)!.nameZh)
      expect(options[0].querySelector('span')).toBeNull()
      expect(dialog.textContent).not.toMatch(/[A-Za-z]/)
      const choice = options[0]
      await act(async () => choice.click())
      await act(async () => dialog.querySelector<HTMLButtonElement>('.vfx-picker__choose')!.click())
      expect(VFX_CATALOG.find(item => item.id === onChoose.mock.calls[0][0].fxId)?.groundPlaceable).toBe(true)
    } finally { context.mockRestore() }
  })

  it('resets color to the new effect default when switching and prevents hover color bleed', async () => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    mounts.push(() => { act(() => root.unmount()); host.remove() })
    const onChoose = vi.fn()
    const playPreset = vi.fn()
    const mockEngine = { playPreset, stop: vi.fn(), clear: vi.fn(), destroy: vi.fn(), resize: vi.fn(), setCellSize: vi.fn(), defaultsFor: vi.fn(), width: 220, height: 160, active: [], impact: true, slow: false }
    const vfxMod = await import('../desktop/vfx/index')
    const loader = vi.spyOn(vfxMod, 'loadVfxEngine').mockResolvedValue(() => mockEngine as never)
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D)
    try {
      await act(async () => { root.render(<VfxPickerDialog mode="ground" onChoose={onChoose} onClose={() => {}} />) })
      const dialog = document.body.querySelector<HTMLDialogElement>('dialog.vfx-picker-modal')!
      const hexInput = dialog.querySelector<HTMLInputElement>('input[aria-label="颜色色值"]')!
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      await act(async () => {
        setter.call(hexInput, '#FF0000')
        hexInput.dispatchEvent(new Event('input', { bubbles: true }))
      })
      const options = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="option"]'))
      const second = VFX_CATALOG.filter(item => item.groundPlaceable)[1]
      playPreset.mockClear()
      await act(async () => {
        options[1].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      })
      expect(playPreset).toHaveBeenLastCalledWith(second.id, expect.any(Object), expect.objectContaining({ color: second.color }))
      await act(async () => {
        options[1].click()
      })
      expect(hexInput.value).toBe(second.color)
    } finally {
      loader.mockRestore()
      context.mockRestore()
    }
  })

  it('keeps non-empty Chinese category tabs without search in one-shot mode and excludes persistent/ground effects', async () => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    mounts.push(() => { act(() => root.unmount()); host.remove() })
    const onChoose = vi.fn()
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    try {
      await act(async () => { root.render(<VfxPickerDialog mode="one_shot" onChoose={onChoose} onClose={() => {}} />) })
      const dialog = document.body.querySelector<HTMLDialogElement>('dialog.vfx-picker-modal')!
      const oneShots = VFX_CATALOG.filter(item => isOneShotVfxId(item.id))
      expect(oneShots).toHaveLength(68)
      const expectedCategories = Object.keys(VFX_CATEGORY_ZH).filter(cat => oneShots.some(item => item.category === cat))
      expect(dialog.querySelectorAll('[role="tab"]')).toHaveLength(expectedCategories.length + 1)
      expect(dialog.querySelector('input[aria-label="搜索特效"]')).toBeNull()
      expect(dialog.querySelectorAll('[role="option"]')).toHaveLength(oneShots.length)
      expect(dialog.textContent).not.toMatch(/[A-Za-z]/)
      const hexInput = dialog.querySelector<HTMLInputElement>('input[aria-label="颜色色值"]')!
      expect(hexInput).toBeTruthy()
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      await act(async () => {
        setter.call(hexInput, '#12AB34')
        hexInput.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(async () => dialog.querySelector<HTMLButtonElement>('.vfx-picker__choose')!.click())
      expect(onChoose.mock.calls[0][0].color).toBe('#12AB34')
    } finally { context.mockRestore() }
  })

  it('centers preview anchors and scales cellSize to fit the canvas without clipping', () => {
    const w = 220
    const h = 160
    const fog = previewLayoutFor(VFX_BY_ID.fog, w, h)
    expect(fog.anchors.end?.x).toBe(w / 2)
    expect(fog.cellSize * VFX_BY_ID.fog.radiusCells).toBeLessThan(h / 2)

    const wall = previewLayoutFor(VFX_BY_ID.icewall, w, h)
    expect((wall.anchors.start!.x + wall.anchors.end!.x) / 2).toBeCloseTo(w / 2)
    expect((wall.anchors.start!.y + wall.anchors.end!.y) / 2).toBeCloseTo(h / 2)

    const cone = previewLayoutFor(VFX_BY_ID.cone, w, h)
    expect(cone.anchors.start!.x).toBeLessThan(w / 2)
    expect(cone.anchors.end!.x).toBeGreaterThan(w / 2)
    expect(cone.cellSize * VFX_BY_ID.cone.radiusCells).toBeLessThan(w * 0.75)
  })

  it('loops one-shot previews after completion, passes speed, and cleans up replay timer on unmount', async () => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    mounts.push(() => { act(() => root.unmount()); host.remove() })
    const onChoose = vi.fn()
    const playPreset = vi.fn()
    const destroy = vi.fn()
    const mockEngine: {
      playPreset: typeof playPreset
      stop: ReturnType<typeof vi.fn>
      clear: ReturnType<typeof vi.fn>
      destroy: typeof destroy
      resize: ReturnType<typeof vi.fn>
      setCellSize: ReturnType<typeof vi.fn>
      defaultsFor: ReturnType<typeof vi.fn>
      onFrame?: (frame: { count: number; offset: number }) => void
      width: number
      height: number
      active: never[]
      impact: boolean
      slow: boolean
    } = { playPreset, stop: vi.fn(), clear: vi.fn(), destroy, resize: vi.fn(), setCellSize: vi.fn(), defaultsFor: vi.fn(), width: 220, height: 160, active: [], impact: true, slow: false }
    const vfxMod = await import('../desktop/vfx/index')
    const loader = vi.spyOn(vfxMod, 'loadVfxEngine').mockResolvedValue(() => mockEngine as never)
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D)
    try {
      await act(async () => { root.render(<VfxPickerDialog mode="one_shot" value={{ fxId: 'fireball', speed: 1.5 }} onChoose={onChoose} onClose={() => {}} />) })
      expect(playPreset).toHaveBeenCalledTimes(1)
      expect(playPreset).toHaveBeenLastCalledWith('fireball', expect.any(Object), expect.objectContaining({ speed: 1.5 }))
      mockEngine.onFrame?.({ count: 0, offset: 0 })
      await act(async () => { vi.advanceTimersByTime(400) })
      expect(playPreset).toHaveBeenCalledTimes(2)
      mockEngine.onFrame?.({ count: 0, offset: 0 })
      await act(async () => { root.unmount() })
      await act(async () => { vi.advanceTimersByTime(1000) })
      expect(playPreset).toHaveBeenCalledTimes(2)
      expect(destroy).toHaveBeenCalled()
    } finally {
      loader.mockRestore()
      context.mockRestore()
      vi.useRealTimers()
    }
  })

  it('lists pure 20 persistent self status effects without category tabs in status mode', async () => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    mounts.push(() => { act(() => root.unmount()); host.remove() })
    const onChoose = vi.fn()
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    try {
      await act(async () => { root.render(<VfxPickerDialog mode="status" onChoose={onChoose} onClose={() => {}} />) })
      const dialog = document.body.querySelector<HTMLDialogElement>('dialog.vfx-picker-modal')!
      expect(dialog.querySelectorAll('[role="tab"]')).toHaveLength(0)
      expect(dialog.querySelector('input[aria-label="搜索特效"]')).toBeNull()
      const expected = VFX_CATALOG.filter(item => isStatusVfxId(item.id))
      expect(expected).toHaveLength(20)
      const options = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="option"]'))
      expect(options).toHaveLength(20)
      expect(dialog.textContent).not.toContain('法术特效')
      const shieldIdx = expected.findIndex(item => item.id === 'shield')
      await act(async () => options[shieldIdx].click())
      await act(async () => dialog.querySelector<HTMLButtonElement>('.vfx-picker__choose')!.click())
      expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ fxId: 'shield' }))
    } finally { context.mockRestore() }
  })
})
