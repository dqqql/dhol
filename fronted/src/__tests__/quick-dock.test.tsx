// @vitest-environment jsdom
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import QuickDock from '../desktop/components/QuickDock'
import { radialPositions } from '../desktop/components/quick-dock-geometry'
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

function mountDock(isGm = false, enemyEnabled = true, mapEnabled = true) {
  const onEnemy = vi.fn()
  const onMap = vi.fn()
  const onGuide = vi.fn()
  act(() => root.render(<QuickDock isGm={isGm} enemyEnabled={enemyEnabled} mapEnabled={mapEnabled} onEnemy={onEnemy} onMap={onMap} onGuide={onGuide} />))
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
    expect(container.querySelector('[role="menu"]')?.getAttribute('aria-hidden')).toBe('false')
    expect(container.querySelector('[role="menu"]')?.textContent).toContain('地图')
    expect(container.querySelector('[role="menu"]')?.textContent).toContain('指南')
    expect(container.querySelector('[role="menu"]')?.textContent).not.toContain('敌人')
    pointer('pointerdown', 100, 100)
    pointer('pointerup', 100, 100)
    expect(container.querySelector('[role="menu"]')?.getAttribute('aria-hidden')).toBe('true')
    act(() => root.render(<QuickDock isGm enemyEnabled mapEnabled onEnemy={vi.fn()} onMap={vi.fn()} onGuide={vi.fn()} />))
    pointer('pointerdown', 100, 100)
    pointer('pointerup', 100, 100)
    expect(container.querySelector('[role="menu"]')?.textContent).toContain('敌人')
  })

  it('hides gated entries when their module is off and keeps the guide available', () => {
    const { pointer } = mountDock(true, false, false)
    pointer('pointerdown', 100, 100)
    pointer('pointerup', 100, 100)
    expect([...container.querySelectorAll('[role="menuitem"]')].map(item => item.textContent)).toEqual(['指南'])
  })

  it('divides a full circle by 360/N and uses equal inward angles at a corner', () => {
    const center = radialPositions({ x: 374, y: 274 }, 5, { width: 800, height: 600 })
    const angles = center.map(point => Math.atan2(point.y, point.x) * 180 / Math.PI)
    for (let index = 1; index < angles.length; index++) expect((angles[index] - angles[index - 1] + 360) % 360).toBeCloseTo(72, 5)
    const corner = radialPositions({ x: 0, y: 0 }, 5, { width: 320, height: 320 })
    const increments = corner.slice(1).map((point, index) => Math.atan2(point.y, point.x) - Math.atan2(corner[index].y, corner[index].x))
    for (const increment of increments.slice(1)) expect(increment).toBeCloseTo(increments[0], 5)
    for (const point of corner) {
      expect(point.x + 26).toBeGreaterThanOrEqual(33)
      expect(point.y + 26).toBeGreaterThanOrEqual(33)
      expect(point.x + 26).toBeLessThanOrEqual(287)
      expect(point.y + 26).toBeLessThanOrEqual(287)
    }
  })

  it('treats a drag as movement, clamps it, and remembers its position', () => {
    const { pointer } = mountDock()
    pointer('pointerdown', 100, 100)
    pointer('pointermove', 110, 110)
    pointer('pointerup', 110, 110)
    expect(container.querySelector('[role="menu"]')?.getAttribute('aria-hidden')).toBe('true')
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
    const guideCss = readFileSync('src/desktop/components/user-guide.css', 'utf8')
    expect(guideCss).toMatch(/\.user-guide-dialog\s*\{[^}]*inset:\s*0;[^}]*margin:\s*auto;/)
  })
})
