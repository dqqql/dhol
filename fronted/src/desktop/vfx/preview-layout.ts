import type { VfxCatalogEntry } from '@dhgc/shared/desktop'
import type { VfxAnchors } from './types'

export const PREVIEW_DEFAULT_WIDTH = 220
export const PREVIEW_DEFAULT_HEIGHT = 160

export function previewLayoutFor(item: VfxCatalogEntry, width: number, height: number): { cellSize: number; anchors: VfxAnchors } {
  const minDim = Math.min(width, height)
  const cx = width / 2
  const cy = height / 2
  if (item.spatial === 'line') {
    const start = { x: width * 0.22, y: height * 0.58 }
    const end = { x: width * 0.78, y: height * 0.42 }
    const cellSize = item.radiusCells > 0 ? (minDim * 0.36) / item.radiusCells : minDim / 5.8
    return {
      cellSize,
      anchors: {
        self: { x: cx, y: cy },
        start,
        end,
        A: { x: width * 0.42, y: height * 0.34 },
        B: { x: width * 0.68, y: height * 0.66 },
      },
    }
  }
  if (item.spatial === 'cone') {
    const start = { x: width * 0.2, y: cy }
    const end = { x: width * 0.8, y: cy }
    const cellSize = item.radiusCells > 0 ? Math.min(width * 0.54, minDim * 0.72) / item.radiusCells : minDim / 5.5
    return {
      cellSize,
      anchors: { self: start, start, end },
    }
  }
  const focusY = item.spatial === 'point' ? height * 0.54 : cy
  const center = { x: cx, y: focusY }
  const cellSize = item.radiusCells > 0 ? (minDim * 0.38) / item.radiusCells : minDim / 5.8
  return {
    cellSize,
    anchors: {
      self: center,
      start: { x: width * 0.16, y: focusY },
      end: center,
    },
  }
}
