// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { applyTheme, contrastRatio, customFields, defaultColor, presets, readTheme, saveTheme, THEME_STORAGE_KEY, type PresetId } from '../desktop/theme'

afterEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.removeAttribute('style')
})

const HEX_RE = /^#[0-9a-fA-F]{6}$/
const COLOR_KEYS = ['bg', 'panel', 'card', 'line', 'text', 'muted', 'accent', 'hope', 'fear', 'hp', 'stress', 'armor', 'ally', 'enemy'] as const

describe('local theme settings', () => {
  it('provides 8 complete presets with valid hex colors and metadata', () => {
    const ids = Object.keys(presets) as PresetId[]
    expect(ids).toHaveLength(8)
    for (const id of ids) {
      const preset = presets[id]
      expect(preset.name.length).toBeGreaterThan(0)
      expect(preset.desc.length).toBeGreaterThan(0)
      expect(['light', 'dark']).toContain(preset.mode)
      for (const key of COLOR_KEYS) {
        expect(preset[key], `${id}.${key}`).toMatch(HEX_RE)
      }
      for (const field of customFields) {
        expect(defaultColor(id, field.key), `${id}.defaultColor(${field.key})`).toMatch(HEX_RE)
      }
    }
  })

  it('restores a chosen preset and module overrides, clears inline bootstrap colors, and resets cleanly', () => {
    document.documentElement.style.backgroundColor = '#121316'
    document.documentElement.style.color = '#E8E6E1'

    saveTheme({ preset: 'tokyonight', custom: { topbarBg: '#112233', mapGrid: '#445566', accent: '#7AA2F7' } })
    expect(readTheme()).toEqual({ preset: 'tokyonight', custom: { topbarBg: '#112233', mapGrid: '#445566', accent: '#7AA2F7' } })
    expect(document.documentElement.dataset.theme).toBe('tokyonight')
    expect(document.documentElement.style.backgroundColor).toBe('')
    expect(document.documentElement.style.color).toBe('')
    expect(document.documentElement.style.getPropertyValue('--theme-topbarBg')).toBe('#112233')
    expect(document.documentElement.style.getPropertyValue('--blue')).toBe('#7AA2F7')

    saveTheme({ preset: 'classic', custom: {} })
    expect(readTheme()).toEqual({ preset: 'classic', custom: {} })
    expect(document.documentElement.dataset.theme).toBe('classic')
    expect(document.documentElement.style.getPropertyValue('--theme-topbarBg')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--blue')).toBe('')
  })

  it('ignores corrupt storage and unrecognized CSS values', () => {
    localStorage.setItem(THEME_STORAGE_KEY, '{bad')
    expect(readTheme()).toEqual({ preset: 'classic', custom: {} })
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ preset: 'unknown', custom: { topbarBg: 'red; background: white', mapBg: '#112233' } }))
    expect(readTheme()).toEqual({ preset: 'classic', custom: { mapBg: '#112233' } })
  })

  it('meets WCAG AA 4.5:1 contrast for body text, muted text, and semantic roles across all 8 preset surfaces', () => {
    for (const [id, preset] of Object.entries(presets)) {
      for (const role of ['text', 'muted', 'hope', 'fear', 'hp', 'stress', 'armor', 'ally', 'enemy'] as const) {
        for (const surface of ['bg', 'panel', 'card'] as const) {
          expect(contrastRatio(preset[role], preset[surface]), `${id}: ${role} on ${surface}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  })

  it('supports switching through all 8 presets without error', () => {
    for (const id of Object.keys(presets) as PresetId[]) {
      applyTheme({ preset: id, custom: {} })
      expect(document.documentElement.dataset.theme).toBe(id)
    }
  })
})
