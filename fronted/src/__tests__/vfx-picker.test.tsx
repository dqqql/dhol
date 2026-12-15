// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { VFX_BY_ID, VFX_CATALOG, VFX_CATEGORY_ZH } from '@dhgc/shared/desktop'
import VfxPickerDialog from '../desktop/vfx/VfxPickerDialog'
import { previewLayoutFor } from '../desktop/vfx/preview-layout'

describe('VFX picker', () => {
  const mounts: Array<() => void> = []
  afterEach(() => { for (const unmount of mounts.splice(0)) unmount() })

  it('hides category tabs and search in ground mode and lists only ground-placeable effects', async () => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    mounts.push(() => { act(() => root.unmount()); host.remove() })
    const onChoose = vi.fn()
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    try {
      await act(async () => { root.render(<VfxPickerDialog mode="ground" onChoose={onChoose} onClose={() => {}} />) })
      expect(host.querySelectorAll('[role="tab"]')).toHaveLength(0)
      expect(host.querySelector('input[aria-label="搜索特效"]')).toBeNull()
      const options = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="option"]'))
      expect(options).toHaveLength(VFX_CATALOG.filter(item => item.groundPlaceable).length)
      expect(options[0].textContent).toBe(VFX_CATALOG.find(item => item.groundPlaceable)!.nameZh)
      expect(options[0].querySelector('span')).toBeNull()
      expect(host.querySelector('[role="dialog"]')?.textContent).not.toMatch(/[A-Za-z]/)
      const choice = options[0]
      await act(async () => choice.click())
      await act(async () => host.querySelector<HTMLButtonElement>('.vfx-picker__choose')!.click())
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
      const hexInput = host.querySelector<HTMLInputElement>('input[aria-label="颜色色值"]')!
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      await act(async () => {
        setter.call(hexInput, '#FF0000')
        hexInput.dispatchEvent(new Event('input', { bubbles: true }))
      })
      const options = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="option"]'))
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

  it('keeps 14 category tabs and search in one-shot mode, renders pure Chinese, and supports hex color input', async () => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    mounts.push(() => { act(() => root.unmount()); host.remove() })
    const onChoose = vi.fn()
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    try {
      await act(async () => { root.render(<VfxPickerDialog mode="one_shot" onChoose={onChoose} onClose={() => {}} />) })
      expect(host.querySelectorAll('[role="tab"]')).toHaveLength(Object.keys(VFX_CATEGORY_ZH).length + 1)
      expect(host.querySelector<HTMLInputElement>('input[aria-label="搜索特效"]')?.placeholder).not.toMatch(/[A-Za-z]/)
      expect(host.querySelector('[role="dialog"]')?.textContent).not.toMatch(/[A-Za-z]/)
      const hexInput = host.querySelector<HTMLInputElement>('input[aria-label="颜色色值"]')!
      expect(hexInput).toBeTruthy()
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      await act(async () => {
        setter.call(hexInput, '#12AB34')
        hexInput.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(async () => host.querySelector<HTMLButtonElement>('.vfx-picker__choose')!.click())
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
})
