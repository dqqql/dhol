import { describe, expect, it } from 'vitest'
import { VFX_BY_ID, VFX_CATALOG, VFX_CATEGORY_ZH, clampVfxScale, clampVfxSpeed, isActionVfxId, isGroundPlaceableVfxId, isOneShotVfxId, isStatusVfxId, isValidHexColor, isValidVfxId } from '../vfx-catalog'

describe('VFX catalog', () => {
  it('freezes 105 unique presets across 14 categories with the production shape counts', () => {
    expect(VFX_CATALOG).toHaveLength(105)
    expect(new Set(VFX_CATALOG.map(item => item.id)).size).toBe(105)
    expect(Object.keys(VFX_CATEGORY_ZH)).toHaveLength(14)
    expect(Object.keys(VFX_BY_ID)).toHaveLength(105)
    expect(VFX_CATALOG.reduce<Record<string, number>>((counts, item) => {
      counts[item.spatial] = (counts[item.spatial] ?? 0) + 1
      return counts
    }, {})).toEqual({ point: 44, line: 27, cone: 4, self: 30 })
    expect(VFX_CATALOG.filter(item => item.persistent)).toHaveLength(40)
  })

  it('only exposes 14 point effects and three reviewed scene lines on the ground', () => {
    const placeable = VFX_CATALOG.filter(item => item.groundPlaceable)
    expect(placeable).toHaveLength(17)
    expect(placeable.filter(item => item.spatial === 'point')).toHaveLength(14)
    expect(placeable.filter(item => item.spatial === 'line').map(item => item.id).sort()).toEqual(['icewall', 'portal', 'wall'])
    expect(placeable.every(item => item.persistent && item.spatial !== 'self')).toBe(true)
    expect(isGroundPlaceableVfxId('ground')).toBe(true)
    expect(isGroundPlaceableVfxId('duel')).toBe(false)
    expect(isGroundPlaceableVfxId('shield')).toBe(false)
  })

  it('validates stable IDs, colors and scale bounds', () => {
    expect(isValidVfxId('fireball')).toBe(true)
    expect(isValidVfxId('__missing__')).toBe(false)
    expect(isOneShotVfxId('fireball')).toBe(true)
    expect(isActionVfxId('duel')).toBe(true)
    expect(isActionVfxId('ray')).toBe(true)
    expect(isActionVfxId('tether')).toBe(true)
    expect(isOneShotVfxId('ground')).toBe(false)
    expect(isOneShotVfxId('shield')).toBe(false)
    expect(VFX_CATALOG.filter(item => isActionVfxId(item.id))).toHaveLength(68)
    expect(VFX_CATALOG.filter(item => isStatusVfxId(item.id))).toHaveLength(20)
    expect(isValidHexColor('#Aa19fF')).toBe(true)
    expect(isValidHexColor('#abc')).toBe(false)
    expect(isValidHexColor('red')).toBe(false)
    expect(clampVfxScale(0)).toBe(0.25)
    expect(clampVfxScale(9)).toBe(3)
    expect(clampVfxScale(Number.NaN)).toBe(1)
    expect(clampVfxSpeed(0)).toBe(0.25)
    expect(clampVfxSpeed(9)).toBe(3)
    expect(clampVfxSpeed(Number.NaN)).toBe(1)
  })
})
