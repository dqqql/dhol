// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ThemeControl from '../desktop/components/ThemeControl'
import {
  applyTheme,
  contrastRatio,
  computePillPositions,
  computePopoverPosition,
  customFields,
  DARK_PRESET_IDS,
  defaultColor,
  LIGHT_PRESET_IDS,
  presets,
  readTheme,
  saveTheme,
  THEME_STORAGE_KEY,
  THEME_ZONES,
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

  it('writes and clears CSS custom properties for every editable color slot including sidebarCard', () => {
    const custom = Object.fromEntries(
      customFields.map((field, index) => [field.key, `#${((0x112233 + index * 0x070503) & 0xffffff).toString(16).padStart(6, '0').toUpperCase()}`]),
    ) as Record<typeof customFields[number]['key'], string>

    applyTheme({ preset: 'parchment', custom })

    for (const field of customFields) {
      expect(
        document.documentElement.style.getPropertyValue(`--theme-${field.key}`),
        `--theme-${field.key}`,
      ).toBe(custom[field.key])
    }

    // Derived variables for key theme bindings
    expect(document.documentElement.style.getPropertyValue('--theme-page')).toBe(custom.pageBg)
    expect(document.documentElement.style.getPropertyValue('--bg')).toBe(custom.pageBg)
    expect(document.documentElement.style.getPropertyValue('--theme-panel')).toBe(custom.panelBg)
    expect(document.documentElement.style.getPropertyValue('--ink')).toBe(custom.text)
    expect(document.documentElement.style.getPropertyValue('--border')).toBe(custom.line)
    expect(document.documentElement.style.getPropertyValue('--blue')).toBe(custom.accent)
    expect(document.documentElement.style.getPropertyValue('--semantic-hope')).toBe(custom.hope)
    expect(document.documentElement.style.getPropertyValue('--semantic-fear')).toBe(custom.fear)
    expect(document.documentElement.style.getPropertyValue('--red')).toBe(custom.fear)
    expect(document.documentElement.style.getPropertyValue('--theme-topbarDivider')).toBe(custom.topbarBorder)
    expect(document.documentElement.style.getPropertyValue('--theme-sidebarCard')).toBe(custom.sidebarCard)
    expect(document.documentElement.style.getPropertyValue('--theme-sidebarBorder')).toBe(custom.sidebarBorder)
    expect(document.documentElement.style.getPropertyValue('--theme-sidebarText')).toBe(custom.sidebarText)
    expect(document.documentElement.style.getPropertyValue('--theme-mapBg')).toBe(custom.mapBg)
    expect(document.documentElement.style.getPropertyValue('--theme-buttonBg')).toBe(custom.buttonBg)

    // Resetting clears all custom properties
    applyTheme({ preset: 'parchment', custom: {} })
    for (const field of customFields) {
      expect(document.documentElement.style.getPropertyValue(`--theme-${field.key}`)).toBe('')
    }
    expect(document.documentElement.style.getPropertyValue('--theme-page')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--theme-panel')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--border')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--semantic-hope')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--semantic-fear')).toBe('')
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

  it('places horizontal-bar pills on opposite sides, compact pills outside targets, and avoids overlaps across 1280px–1920px', () => {
    const specById = Object.fromEntries(THEME_ZONES.map(spec => [spec.id, spec]))
    for (const width of [1280, 1440, 1920]) {
      const height = width === 1280 ? 800 : width === 1440 ? 900 : 1080
      const zones = [
        { spec: specById.topbar, rect: { left: 4, top: 4, width: width - 20, height: 60 } },
        { spec: specById.topbarText, rect: { left: 16, top: 4, width: 171, height: 58 } },
        { spec: specById.topbarBorder, rect: { left: width - 416, top: 4, width: 397, height: 58 } },
        { spec: specById.topbarStatus, rect: { left: Math.round(width / 2) - 30, top: 21, width: 61, height: 20 } },
        { spec: specById.accent, rect: { left: width - 395, top: 19, width: 60, height: 36 } },
        { spec: specById.panelBg, rect: { left: 23, top: 88, width: width - 60, height: 48 } },
        { spec: specById.text, rect: { left: 23, top: 94, width: 51, height: 36 } },
        { spec: specById.status, rect: { left: 23, top: 153, width: 380, height: 281 } },
        { spec: specById.primaryBtn, rect: { left: 194, top: 180, width: 90, height: 44 } },
        { spec: specById.fear, rect: { left: 44, top: 221, width: 93, height: 62 } },
        { spec: specById.characters, rect: { left: 23, top: 555, width: 333, height: 343 } },
        { spec: specById.sidebarText, rect: { left: 24, top: 556, width: 331, height: 71 } },
        { spec: specById.hope, rect: { left: 40, top: 642, width: 299, height: 35 } },
      ]
      const pillSizes = Object.fromEntries(zones.map(z => [z.spec.id, { width: 96, height: 22 }]))
      const barObstacle = { left: Math.round((width - 560) / 2), top: 10, width: 560, height: 46 }
      const pageObstacle = { left: 14, top: height - 46, width: 120, height: 32 }
      const offsets = computePillPositions(zones, pillSizes, [barObstacle, pageObstacle], { width, height })

      const boxes = zones.map(z => ({
        id: z.spec.id,
        left: z.rect.left + offsets[z.spec.id].left,
        top: z.rect.top + offsets[z.spec.id].top,
        width: 96,
        height: 22,
        zone: z.rect,
      }))

      // Zero overlaps between any two pills or obstacles
      const allBoxes = [...boxes, { id: '__bar__', ...barObstacle }, { id: '__page__', ...pageObstacle }]
      for (let i = 0; i < allBoxes.length; i++) {
        for (let j = i + 1; j < allBoxes.length; j++) {
          const a = allBoxes[i], b = allBoxes[j]
          const ix = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left))
          const iy = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top))
          expect(ix * iy, `${width}px overlap ${a.id} vs ${b.id}`).toBe(0)
        }
      }

      // Horizontal bar labels separated left vs right
      const panelPill = boxes.find(b => b.id === 'panelBg')!
      const textPill = boxes.find(b => b.id === 'text')!
      expect(panelPill.left - (textPill.left + textPill.width)).toBeGreaterThan(width / 2)

      const topbarPill = boxes.find(b => b.id === 'topbar')!
      const topbarTextPill = boxes.find(b => b.id === 'topbarText')!
      expect(topbarPill.left - (topbarTextPill.left + topbarTextPill.width)).toBeGreaterThan(width / 2)

      // Compact elements never covered inside by their pill
      for (const compactId of ['primaryBtn', 'fear', 'hope', 'topbarStatus', 'accent']) {
        const box = boxes.find(b => b.id === compactId)!
        const ix = Math.max(0, Math.min(box.left + box.width, box.zone.left + box.zone.width) - Math.max(box.left, box.zone.left))
        const iy = Math.max(0, Math.min(box.top + box.height, box.zone.top + box.zone.height) - Math.max(box.top, box.zone.top))
        expect(ix * iy, `${width}px compact cover ${compactId}`).toBe(0)
      }
    }
  })

  it('places landing page pills cleanly without covering headings, inputs, or overlapping across 1280px–1920px', () => {
    const specById = Object.fromEntries(THEME_ZONES.map(spec => [spec.id, spec]))
    for (const width of [1280, 1440, 1920]) {
      const height = width === 1280 ? 800 : width === 1440 ? 900 : 1080
      const containerLeft = Math.max(20, Math.round((width - 1248) / 2))
      const winLeft = containerLeft
      const winTop = 160
      const winWidth = Math.min(860, width - containerLeft * 2 - 388)
      const headRect = { left: winLeft + 2, top: winTop + 2, width: winWidth - 4, height: 46 }
      const h1Rect = { left: winLeft + 22, top: winTop + 14, width: 78, height: 22 }
      const bodyRect = { left: winLeft + 2, top: winTop + 50, width: winWidth - 4, height: 320 }
      const idBarRect = { left: winLeft + 26, top: winTop + 74, width: winWidth - 52, height: 81 }
      const nickInputRect = { left: idBarRect.left + 84, top: idBarRect.top + 18, width: idBarRect.width - 178, height: 45 }
      const themeBtnRect = { left: nickInputRect.left + nickInputRect.width + 12, top: nickInputRect.top, width: 62, height: 45 }
      const cardW = Math.floor((winWidth - 52 - 32) / 3)
      const cardTop = idBarRect.top + idBarRect.height + 20
      const cardH = 185
      const card1 = { left: winLeft + 26, top: cardTop, width: cardW, height: cardH }
      const card2 = { left: card1.left + cardW + 16, top: cardTop, width: cardW, height: cardH }
      const card3 = { left: card2.left + cardW + 16, top: cardTop, width: cardW, height: cardH }
      const inviteInput = { left: card2.left + 16, top: card2.top + 60, width: cardW - 32, height: 40 }
      const createBtn = { left: card1.left + 16, top: card1.top + cardH - 56, width: cardW - 32, height: 40 }
      const annRect = { left: winLeft + winWidth + 28, top: winTop, width: 360, height: 372 }
      const annHeadRect = { left: annRect.left + 2, top: annRect.top + 2, width: 356, height: 44 }

      const zones = [
        { spec: specById.topbar, rect: headRect, isLanding: true },
        { spec: specById.topbarText, rect: h1Rect, isLanding: true, pillAnchorRect: headRect },
        { spec: specById.topbarBorder, rect: headRect, isLanding: true },
        { spec: specById.panelBg, rect: annHeadRect, isLanding: true },
        { spec: specById.status, rect: idBarRect, isLanding: true },
        { spec: specById.accent, rect: themeBtnRect, isLanding: true },
        { spec: specById.characters, rect: card1, isLanding: true },
        { spec: specById.sidebarBorder, rect: card2, isLanding: true },
        { spec: specById.sidebarText, rect: card3, isLanding: true },
        { spec: specById.primaryBtn, rect: createBtn, isLanding: true },
        { spec: specById.text, rect: bodyRect, isLanding: true },
        { spec: specById.line, rect: { left: winLeft, top: winTop, width: winWidth, height: 372 }, isLanding: true },
        { spec: specById.dice, rect: annRect, isLanding: true },
      ]

      const pillSizes = Object.fromEntries(zones.map(z => [z.spec.id, { width: 96, height: 22 }]))
      const barObstacle = { left: Math.round((width - 560) / 2), top: 10, width: 560, height: 46 }
      const pageObstacle = { left: 14, top: height - 46, width: 120, height: 32 }
      const protectedBoxes = [
        { id: '__h1__', ...h1Rect },
        { id: '__nick__', ...nickInputRect },
        { id: '__themeBtn__', ...themeBtnRect },
        { id: '__invite__', ...inviteInput },
      ]
      const offsets = computePillPositions(
        zones,
        pillSizes,
        [barObstacle, pageObstacle, ...protectedBoxes],
        { width, height },
      )

      const boxes = zones.map(z => ({
        id: z.spec.id,
        left: z.rect.left + offsets[z.spec.id].left,
        top: z.rect.top + offsets[z.spec.id].top,
        width: 96,
        height: 22,
      }))

      const allBoxes = [...boxes, { id: '__bar__', ...barObstacle }, { id: '__page__', ...pageObstacle }, ...protectedBoxes]
      for (let i = 0; i < allBoxes.length; i++) {
        for (let j = i + 1; j < allBoxes.length; j++) {
          const a = allBoxes[i], b = allBoxes[j]
          const ix = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left))
          const iy = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top))
          expect(ix * iy, `${width}px landing overlap ${a.id} vs ${b.id}`).toBe(0)
        }
      }
    }
  })

  it('renders landing ThemeControl variant with Swiss button class without ghost overrides', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(createElement(ThemeControl, { variant: 'landing' }))
    })
    const btn = container.querySelector('button.theme-entry') as HTMLButtonElement
    expect(btn).not.toBeNull()
    expect(btn.classList.contains('landing-theme-btn')).toBe(true)
    expect(btn.classList.contains('button--ghost')).toBe(false)
    act(() => root.unmount())
  })

  it('uses landing-specific zone and popover labels on landing without changing room labels', () => {
    const landing = document.createElement('main')
    landing.className = 'desktop-landing'
    const grid = document.createElement('div')
    grid.className = 'landing-grid'
    const c1 = document.createElement('div')
    const c2 = document.createElement('div')
    const c3 = document.createElement('div')
    grid.append(c1, c2, c3)
    const idBar = document.createElement('section')
    idBar.className = 'landing-identity-bar'
    const ann = document.createElement('section')
    ann.className = 'landing-announcements'
    landing.append(idBar, grid, ann)
    document.body.appendChild(landing)

    const rectOf = (left: number, top: number, width: number, height: number) => () =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) })
    idBar.getBoundingClientRect = rectOf(40, 120, 700, 80)
    c1.getBoundingClientRect = rectOf(40, 220, 220, 180)
    c2.getBoundingClientRect = rectOf(280, 220, 220, 180)
    c3.getBoundingClientRect = rectOf(520, 220, 220, 180)
    ann.getBoundingClientRect = rectOf(780, 120, 320, 320)

    const container = document.createElement('div')
    landing.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(createElement(ThemeControl, { variant: 'landing' }))
    })

    openDialogAndEnterEdit(container)

    const statusPill = document.body.querySelector('[data-theme-zone="status"] .theme-edit-zone__pill')
    const charsPill = document.body.querySelector('[data-theme-zone="characters"] .theme-edit-zone__pill')
    const borderPill = document.body.querySelector('[data-theme-zone="sidebarBorder"] .theme-edit-zone__pill')
    const dicePill = document.body.querySelector('[data-theme-zone="dice"] .theme-edit-zone__pill')

    expect(statusPill?.textContent?.trim()).toBe('称呼栏底色')
    expect(charsPill?.textContent?.trim()).toBe('操作卡片底色')
    expect(borderPill?.textContent?.trim()).toBe('卡片分隔线')
    expect(dicePill?.textContent?.trim()).toBe('公告面板底色')

    // Click 操作卡片底色 -> popover title & picker label match landing terminology
    const charsZone = document.body.querySelector('[data-theme-zone="characters"]') as HTMLButtonElement
    act(() => charsZone.click())
    expect(document.body.querySelector('.theme-edit-popover__head strong')?.textContent).toBe('操作卡片底色')
    expect(document.body.querySelector('.theme-edit-popover__color-label span')?.textContent).toBe('操作卡片底色')
    expect(document.body.querySelector('.theme-edit-bar__hint')?.textContent).toBe('正在编辑：操作卡片底色')

    // Room labels remain unchanged in THEME_ZONES
    expect(THEME_ZONES.find(z => z.id === 'characters')?.label).toBe('角色卡底色')
    expect(THEME_ZONES.find(z => z.id === 'sidebarBorder')?.label).toBe('角色卡分隔线')
    expect(THEME_ZONES.find(z => z.id === 'dice')?.label).toBe('骰子面板底色')
    expect(THEME_ZONES.find(z => z.id === 'status')?.label).toBe('状态面板底色')

    act(() => root.unmount())
  })
})
