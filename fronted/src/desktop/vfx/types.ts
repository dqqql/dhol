import type { VfxCatalogEntry, VfxId } from '@dhgc/shared/desktop'

export type VfxTrack = readonly [name: string, startMs: number, durationMs?: number, anchorKey?: string | boolean, options?: Record<string, unknown>]
export type VfxRegistry = Readonly<Record<VfxId, readonly VfxTrack[]>>
export type VfxPoint = { x: number; y: number }
export type VfxAnchors = Record<string, VfxPoint | undefined>
export type VfxAnchorResolver = (anchors: VfxAnchors, key: string) => VfxPoint | undefined
export type VfxPreset = VfxCatalogEntry & { tracks: readonly VfxTrack[]; defaults?: { color: string; size: number; speed: number; radiusCells: number } }
export type VfxPlayOptions = { color?: string; scale?: number; speed?: number }
export type VfxPalette = { main: string; dark: string; light: string }
export type VfxParameters = { palette: VfxPalette; size: number; speed: number; radius: number }
export type VfxHandle = { preset: VfxPreset; anchors: VfxAnchors; params: VfxParameters; time: number; exitAt?: number }
export interface VfxEngine {
  readonly active: VfxHandle[]
  width: number; height: number; impact: boolean; slow: boolean
  onFrame?: (frame: { count: number; fps?: number; offset: number }) => void
  onImpact?: (offset: number) => void
  onInvertFlash?: () => void
  backdrop?: () => void
  defaultsFor(preset: VfxPreset): VfxParameters
  playPreset(idOrPreset: VfxId | VfxPreset, anchors: VfxAnchors, options?: VfxPlayOptions): VfxHandle | null
  stop(handle: VfxHandle): void
  setCellSize(size: number): void
  resize(cssWidth: number, cssHeight: number, dpr?: number): void
  clear(): void
  destroy(): void
}
