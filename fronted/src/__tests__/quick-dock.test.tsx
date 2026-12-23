// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import QuickDock from '../desktop/components/QuickDock'
import UserGuideDialog from '../desktop/components/UserGuideDialog'

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  localStorage.clear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => { act(() => root.unmount()); container.remove(); localStorage.clear() })

function mountDock(isGm = false) {
  const onEnemy = vi.fn()
  const onMap = vi.fn()
  const onGuide = vi.fn()
  act(() => root.render(<QuickDock isGm={isGm} enemyEnabled mapEnabled onEnemy={onEnemy} onMap={onMap} onGuide={onGuide} />))
  const button = container.querySelector<HTMLButtonElement>('.quick-dock__button')!
  const pointer = (type: string, x: number, y: number) => {
    act(() => button.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: y })))
  }
  return { button, pointer, onEnemy, onMap, onGuide }
}

describe('QuickDock', () => {
  it('toggles on a short press and filters the enemy entry by GM identity', () => {
    const { pointer } = mountDock(false)
    pointer('pointerdown', 100, 100)
    pointer('pointerup', 100, 100)
    expect(container.querySelector('[role="menu"]')?.textContent).toContain('地图')
    expect(container.querySelector('[role="menu"]')?.textContent).toContain('使用指南')
    expect(container.querySelector('[role="menu"]')?.textContent).not.toContain('敌人')
    pointer('pointerdown', 100, 100)
    pointer('pointerup', 100, 100)
    expect(container.querySelector('[role="menu"]')).toBeNull()
    act(() => root.render(<QuickDock isGm enemyEnabled mapEnabled onEnemy={vi.fn()} onMap={vi.fn()} onGuide={vi.fn()} />))
    pointer('pointerdown', 100, 100)
    pointer('pointerup', 100, 100)
    expect(container.querySelector('[role="menu"]')?.textContent).toContain('敌人')
  })

  it('treats a drag as movement, clamps it, and remembers its position', () => {
    const { pointer } = mountDock()
    pointer('pointerdown', 100, 100)
    pointer('pointermove', 110, 110)
    pointer('pointerup', 110, 110)
    expect(container.querySelector('[role="menu"]')).toBeNull()
    expect(localStorage.getItem('dhgc:quick-dock-position:v1')).toContain('"x"')
    const left = Number.parseFloat(container.querySelector<HTMLElement>('.quick-dock')!.style.left)
    expect(left).toBeGreaterThanOrEqual(0)
    expect(left).toBeLessThanOrEqual(window.innerWidth - 52)
  })

  it('opens the guide with Markdown headings and section links', () => {
    const dock = mountDock()
    dock.pointer('pointerdown', 100, 100)
    dock.pointer('pointerup', 100, 100)
    act(() => container.querySelector<HTMLButtonElement>('[role="menuitem"]:last-child')!.click())
    expect(dock.onGuide).toHaveBeenCalledOnce()
    act(() => root.render(<UserGuideDialog onClose={vi.fn()} />))
    expect(container.querySelector('#user-guide-title')?.textContent).toBe('匕首港使用指南')
    expect(container.querySelector('.user-guide__body h2')?.textContent).toContain('快速开始')
    expect(container.querySelectorAll('.user-guide__toc a').length).toBeGreaterThan(5)
    expect(container.querySelector('.user-guide__body table')).not.toBeNull()
  })
})
