// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ThemeControl from '../desktop/components/ThemeControl'
import {
  applyTheme,
  contrastRatio,
  computePopoverPosition,
  customFields,
  DARK_PRESET_IDS,
  defaultColor,
  LIGHT_PRESET_IDS,
  presets,
  readTheme,
  saveTheme,
  THEME_STORAGE_KEY,
  type PresetId,
} from '../desktop/theme'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

afterEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.removeAttribute('style')
})

const HEX_RE = /^#[0-9a-fA-F]{6}$/
const COLOR_KEYS = ['bg', 'panel', 'card', 'line', 'text', 'muted', 'accent', 'hope', 'fear', 'hp', 'stress', 'armor', 'ally', 'enemy'] as const

describe('local theme settings', () => {
  it('provides 3 light + 3 dark (6 total) complete presets with valid hex colors and metadata', () => {
    const ids = Object.keys(presets) as PresetId[]
    expect(ids).toHaveLength(6)
    expect(LIGHT_PRESET_IDS).toEqual(['classic', 'parchment', 'harbor'])
    expect(DARK_PRESET_IDS).toEqual(['obsidian', 'deepsea', 'tavern'])

    const lightIds = ids.filter(id => presets[id].mode === 'light')
    const darkIds = ids.filter(id => presets[id].mode === 'dark')
    expect(lightIds).toHaveLength(3)
    expect(darkIds).toHaveLength(3)

    for (const id of ids) {
      const preset = presets[id]
      expect(preset.name.length).toBeGreaterThan(0)
      expect(preset.tag.length).toBeGreaterThan(0)
      expect(preset.desc.length).toBeGreaterThan(0)
      for (const key of COLOR_KEYS) {
        expect(preset[key], `${id}.${key}`).toMatch(HEX_RE)
      }
      for (const field of customFields) {
        expect(defaultColor(id, field.key), `${id}.defaultColor(${field.key})`).toMatch(HEX_RE)
      }
    }
  })

  it('restores a chosen preset and module overrides, clears inline bootstrap colors, and resets cleanly', () => {
    document.documentElement.style.backgroundColor = '#111214'
    document.documentElement.style.color = '#F2F2EE'

    saveTheme({ preset: 'deepsea', custom: { topbarBg: '#112233', mapGrid: '#445566', accent: '#56CCF8', pageBg: '#0A1020' } })
    expect(readTheme()).toEqual({ preset: 'deepsea', custom: { topbarBg: '#112233', mapGrid: '#445566', accent: '#56CCF8', pageBg: '#0A1020' } })
    expect(document.documentElement.dataset.theme).toBe('deepsea')
    expect(document.documentElement.style.backgroundColor).toBe('')
    expect(document.documentElement.style.color).toBe('')
    expect(document.documentElement.style.getPropertyValue('--theme-topbarBg')).toBe('#112233')
    expect(document.documentElement.style.getPropertyValue('--theme-page')).toBe('#0A1020')
    expect(document.documentElement.style.getPropertyValue('--bg')).toBe('#0A1020')
    expect(document.documentElement.style.getPropertyValue('--blue')).toBe('#56CCF8')

    saveTheme({ preset: 'classic', custom: {} })
    expect(readTheme()).toEqual({ preset: 'classic', custom: {} })
    expect(document.documentElement.dataset.theme).toBe('classic')
    expect(document.documentElement.style.getPropertyValue('--theme-topbarBg')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--theme-page')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--bg')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--blue')).toBe('')
  })

  it('gracefully falls back to classic for removed legacy preset IDs and ignores corrupt values', () => {
    for (const legacyId of ['tactical', 'everforest', 'tokyonight', 'gruvbox', 'rosepine', 'unknown']) {
      localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ preset: legacyId, custom: { topbarBg: '#112233' } }))
      expect(readTheme()).toEqual({ preset: 'classic', custom: { topbarBg: '#112233' } })
    }

    localStorage.setItem(THEME_STORAGE_KEY, '{bad')
    expect(readTheme()).toEqual({ preset: 'classic', custom: {} })

    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ preset: 'harbor', custom: { topbarBg: 'red; background: white', mapBg: '#112233' } }))
    expect(readTheme()).toEqual({ preset: 'harbor', custom: { mapBg: '#112233' } })
  })

  it('meets WCAG AA 4.5:1 contrast for body text, muted text, accent, and semantic roles across all 6 preset surfaces', () => {
    for (const [id, preset] of Object.entries(presets)) {
      for (const role of ['text', 'muted', 'accent', 'hope', 'fear', 'hp', 'stress', 'armor', 'ally', 'enemy'] as const) {
        for (const surface of ['bg', 'panel', 'card'] as const) {
          expect(contrastRatio(preset[role], preset[surface]), `${id}: ${role} on ${surface}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  })

  it('supports switching through all 6 presets without error', () => {
    for (const id of Object.keys(presets) as PresetId[]) {
      applyTheme({ preset: id, custom: {} })
      expect(document.documentElement.dataset.theme).toBe(id)
    }
  })
})

describe('WYSIWYG visual theme editor', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  function mountRoomWithThemeControl() {
    const container = document.createElement('div')
    document.body.appendChild(container)

    const toolbar = document.createElement('header')
    toolbar.className = 'room-toolbar'
    toolbar.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 56, right: 1000, bottom: 56, x: 0, y: 0, toJSON: () => ({}) })
    document.body.appendChild(toolbar)
    for (const [className, left, top, width, height] of [
      ['section-head', 20, 90, 700, 40],
      ['character-card', 20, 180, 220, 350],
      ['character-card__resources', 20, 250, 220, 70],
      ['duality-card--hope', 300, 550, 90, 90],
      ['duality-card--fear', 400, 550, 90, 90],
    ] as const) {
      const node = document.createElement('div')
      node.className = className
      node.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) })
      document.body.appendChild(node)
    }

    const root = createRoot(container)
    act(() => {
      root.render(createElement(ThemeControl))
    })
    return {
      container,
      unmount: () => act(() => root.unmount()),
    }
  }

  function openDialogAndEnterEdit(container: HTMLElement) {
    const entryBtn = container.querySelector('.theme-entry') as HTMLButtonElement
    act(() => entryBtn.click())
    expect(container.querySelectorAll('.theme-card')).toHaveLength(6)
    expect(container.querySelector('.theme-card__tag, .theme-preset-desc, .theme-dialog__head small')).toBeNull()
    const editBtn = container.querySelector('.theme-dialog__edit-btn') as HTMLButtonElement
    expect(editBtn).not.toBeNull()
    act(() => editBtn.click())
    expect(container.querySelector('.theme-dialog.is-entering-edit')).not.toBeNull()
    expect(document.body.querySelector('.theme-edit-layer')).toBeNull()
    act(() => vi.advanceTimersByTime(180))
  }

  it('previews color edits in real time and rolls back completely on 不保存退出', () => {
    saveTheme({ preset: 'harbor', custom: { topbarBg: '#D0E8E2' } })
    const { container, unmount } = mountRoomWithThemeControl()

    openDialogAndEnterEdit(container)

    // Dialog should close and edit overlay should mount in body
    expect(container.querySelector('.theme-dialog')).toBeNull()
    expect(document.body.querySelector('.theme-edit-bar')).not.toBeNull()

    // Click highlighted topbar zone
    const topbarZone = document.body.querySelector('[data-theme-zone="topbar"]') as HTMLButtonElement
    expect(topbarZone).not.toBeNull()
    act(() => topbarZone.click())
    expect(document.body.querySelector('.theme-edit-layer.has-selection')).not.toBeNull()
    expect(document.body.querySelector('[data-theme-zone="characters"]')).not.toBeNull()
    expect(document.body.querySelector('[data-theme-zone="panelBg"]')).not.toBeNull()
    expect(document.body.querySelector('[data-theme-zone="hope"]')).not.toBeNull()

    // Change color via HEX input -> immediate live preview, NOT persisted yet
    const hexInput = document.body.querySelector('.theme-edit-popover__hex') as HTMLInputElement
    expect(hexInput).not.toBeNull()
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(hexInput, '#223344')
      hexInput.dispatchEvent(new Event('input', { bubbles: true }))
    })

    expect(document.documentElement.style.getPropertyValue('--theme-topbarBg')).toBe('#223344')
    expect(readTheme()).toEqual({ preset: 'harbor', custom: { topbarBg: '#D0E8E2' } })

    // Click 不保存退出 -> full rollback to snapshot
    const cancelBtn = Array.from(document.body.querySelectorAll('.theme-edit-bar__btn')).find(
      btn => btn.textContent?.trim() === '不保存退出',
    ) as HTMLButtonElement
    act(() => cancelBtn.click())
    expect(document.body.querySelector('.theme-edit-layer.is-exiting .theme-edit-popover')).not.toBeNull()
    act(() => vi.advanceTimersByTime(220))
    expect(document.body.querySelector('.theme-edit-bar')).toBeNull()
    expect(document.documentElement.style.getPropertyValue('--theme-topbarBg')).toBe('#D0E8E2')
    expect(readTheme()).toEqual({ preset: 'harbor', custom: { topbarBg: '#D0E8E2' } })

    unmount()
  })

  it('persists custom colors on 保存并退出 and supports Esc to close popover then cancel', () => {
    saveTheme({ preset: 'tavern', custom: {} })
    const { container, unmount } = mountRoomWithThemeControl()

    // First test Esc behavior: closes popover first, second Esc cancels edit mode
    openDialogAndEnterEdit(container)
    const pagePill = document.body.querySelector('[data-theme-zone="page"]') as HTMLButtonElement
    act(() => pagePill.click())
    expect(document.body.querySelector('.theme-edit-popover')).not.toBeNull()

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(document.body.querySelector('.theme-edit-popover')).toBeNull()
    expect(document.body.querySelector('.theme-edit-bar')).not.toBeNull()

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(document.body.querySelector('.theme-edit-layer.is-exiting')).not.toBeNull()
    act(() => vi.advanceTimersByTime(220))
    expect(document.body.querySelector('.theme-edit-bar')).toBeNull()

    // Now re-enter, pick a color, and save
    openDialogAndEnterEdit(container)
    const pagePill2 = document.body.querySelector('[data-theme-zone="page"]') as HTMLButtonElement
    act(() => pagePill2.click())
    const hexInput = document.body.querySelector('.theme-edit-popover__hex') as HTMLInputElement
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(hexInput, '#26141D')
      hexInput.dispatchEvent(new Event('input', { bubbles: true }))
    })

    const saveBtn = Array.from(document.body.querySelectorAll('.theme-edit-bar__btn')).find(
      btn => btn.textContent?.trim() === '保存并退出',
    ) as HTMLButtonElement
    act(() => saveBtn.click())
    expect(document.body.querySelector('.theme-edit-layer.is-exiting')).not.toBeNull()
    act(() => vi.advanceTimersByTime(220))
    expect(document.body.querySelector('.theme-edit-bar')).toBeNull()
    expect(readTheme()).toEqual({ preset: 'tavern', custom: { pageBg: '#26141D' } })
    expect(document.documentElement.style.getPropertyValue('--theme-page')).toBe('#26141D')

    unmount()
  })

  it('places the picker outside a target on each available side and below the control bar', () => {
    const viewport = { width: 900, height: 700 }
    const popover = { width: 300, height: 220 }
    const cases = [
      [{ left: 100, top: 200, width: 100, height: 100 }, 'right'],
      [{ left: 700, top: 200, width: 100, height: 100 }, 'left'],
      [{ left: 320, top: 100, width: 260, height: 100 }, 'bottom'],
      [{ left: 320, top: 490, width: 260, height: 100 }, 'top'],
    ] as const
    for (const [target, side] of cases) {
      const point = computePopoverPosition(target, viewport, popover, 75)
      const outside = side === 'right' ? point.left >= target.left + target.width + 12
        : side === 'left' ? point.left + popover.width <= target.left - 12
          : side === 'bottom' ? point.top >= target.top + target.height + 12
            : point.top + popover.height <= target.top - 12
      expect(outside, side).toBe(true)
      expect(point.top).toBeGreaterThanOrEqual(87)
      expect(point.left).toBeGreaterThanOrEqual(12)
      expect(point.left + popover.width).toBeLessThanOrEqual(888)
      expect(point.top + popover.height).toBeLessThanOrEqual(688)
    }
    const page = computePopoverPosition({ left: 0, top: 0, width: 900, height: 700 }, viewport, popover, 75)
    expect(page).toEqual({ left: 588, top: 468 })
  })
})
