// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { VFX_CATALOG, VFX_CATEGORY_ZH } from '@dhgc/shared/desktop'
import VfxPickerDialog from '../desktop/vfx/VfxPickerDialog'

describe('VFX picker', () => {
  const mounts: Array<() => void> = []
  afterEach(() => { for (const unmount of mounts.splice(0)) unmount() })

  it('shows 14 categories and restricts ground placement to the catalog whitelist', async () => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    mounts.push(() => { act(() => root.unmount()); host.remove() })
    const onChoose = vi.fn()
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    try {
      await act(async () => { root.render(<VfxPickerDialog mode="ground" onChoose={onChoose} onClose={() => {}} />) })
      expect(host.querySelectorAll('[role="tab"]')).toHaveLength(Object.keys(VFX_CATEGORY_ZH).length + 1)
      expect(host.querySelectorAll('[role="option"]')).toHaveLength(VFX_CATALOG.filter(item => item.groundPlaceable).length)
      const choice = host.querySelector<HTMLButtonElement>('[role="option"]')!
      await act(async () => choice.click())
      await act(async () => host.querySelector<HTMLButtonElement>('.vfx-picker__choose')!.click())
      expect(VFX_CATALOG.find(item => item.id === onChoose.mock.calls[0][0].fxId)?.groundPlaceable).toBe(true)
    } finally { context.mockRestore() }
  })
})
