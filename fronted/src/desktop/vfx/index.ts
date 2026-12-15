export type { VfxAnchorResolver, VfxAnchors, VfxEngine, VfxHandle, VfxPlayOptions, VfxPoint, VfxPreset, VfxRegistry, VfxTrack } from './types'

// The engine and timelines stay outside the desktop entry chunk.
export async function loadVfxEngine() {
  const [{ createVfxEngine }, { VFX_TRACKS }] = await Promise.all([import('./engine'), import('./registry')])
  return (ctx: CanvasRenderingContext2D, resolveAnchor: import('./types').VfxAnchorResolver, initialCellSize: number) => createVfxEngine(ctx, resolveAnchor, initialCellSize, VFX_TRACKS)
}
