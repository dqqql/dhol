import { describe, expect, it } from 'vitest'
import type { MapToken } from '@dhgc/shared/desktop'
import { miniMapBounds } from '../desktop/map/map-geometry'

const token = (x: number, y: number, size: 1 | 2 | 3 = 1): MapToken => ({
  id: `${x},${y}`, x, y, size, name: '测试', image: 'bard', labelColor: '#263950',
})

describe('mini map automatic framing', () => {
  it('shows the entire map when there are no tokens', () => {
    expect(miniMapBounds([])).toEqual({ x: 0, y: 0, width: 40, height: 40 })
  })
  it('fits the occupied footprints and leaves room for clustered labels', () => {
    expect(miniMapBounds([token(2, 4), token(12, 8, 3)])).toEqual({ x: 1.25, y: 3.25, width: 14.5, height: 8.5 })
  })
  it('keeps edge tokens and labels visible without clipping', () => {
    const bounds = miniMapBounds([token(0, 0), token(37, 37, 3)])
    expect(bounds.x).toBeLessThan(0)
    expect(bounds.y).toBeLessThan(0)
    expect(bounds.x + bounds.width).toBeGreaterThan(40)
    expect(bounds.y + bounds.height).toBeGreaterThan(40)
  })
  it('reframes on movement and removal, including legacy size defaults', () => {
    const before = miniMapBounds([token(1, 1), token(30, 30)])
    const after = miniMapBounds([{ ...token(5, 5), size: undefined }])
    expect(after.width).toBeLessThan(before.width)
    expect(after).toEqual({ x: 4.25, y: 4.25, width: 2.5, height: 2.5 })
  })
})
