// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { applyTheme, contrastRatio, customFields, defaultColor, presets, readTheme, saveTheme, THEME_STORAGE_KEY } from '../desktop/theme'

afterEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.removeAttribute('style')
})

describe('local theme settings', () => {
  it('restores a chosen preset and module overrides, including after a new read', () => {
    saveTheme({ preset: 'obsidian', custom: { topbarBg: '#112233', mapGrid: '#445566' } })
    expect(readTheme()).toEqual({ preset: 'obsidian', custom: { topbarBg: '#112233', mapGrid: '#445566' } })
    expect(document.documentElement.dataset.theme).toBe('obsidian')
    expect(document.documentElement.style.getPropertyValue('--theme-topbarBg')).toBe('#112233')
    applyTheme({ preset: 'classic', custom: {} })
    expect(document.documentElement.style.getPropertyValue('--theme-topbarBg')).toBe('')
  })

  it('ignores corrupt storage and unrecognized CSS values', () => {
    localStorage.setItem(THEME_STORAGE_KEY, '{bad')
    expect(readTheme()).toEqual({ preset: 'classic', custom: {} })
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ preset: 'unknown', custom: { topbarBg: 'red; background: white', mapBg: '#112233' } }))
    expect(readTheme()).toEqual({ preset: 'classic', custom: { mapBg: '#112233' } })
  })

  it('has valid defaults and 4.5:1 semantic contrast across all preset surfaces', () => {
    for (const preset of Object.values(presets)) {
      for (const role of ['hope', 'fear', 'hp', 'stress', 'armor', 'ally', 'enemy'] as const) {
        for (const surface of ['bg', 'panel', 'card'] as const) expect(contrastRatio(preset[role], preset[surface])).toBeGreaterThanOrEqual(4.5)
      }
    }
    for (const field of customFields) expect(defaultColor('classic', field.key)).toMatch(/^#[0-9a-fA-F]{6}$/)
  })
})
