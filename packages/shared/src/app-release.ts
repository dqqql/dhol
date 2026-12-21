export interface AppRelease {
  id: string
  artifactId?: string
  origin: string
  entry: string
  styles: string[]
  assets: string[]
  builtAt: string
  featuresEnabled: boolean
}
export interface ReleaseChannels { stable: AppRelease; beta: AppRelease; hasPending: boolean }
export interface ReleaseSelection { release: AppRelease; channel: 'stable' | 'beta'; hasPending: boolean }

export function releaseAssetPath(value: unknown): value is string {
  return typeof value === 'string' && /^\/assets\/[a-zA-Z0-9_./-]+$/.test(value) && !value.includes('..') && !value.includes('//')
}
export function validAppRelease(value: unknown): value is AppRelease {
  if (!value || typeof value !== 'object') return false
  const r = value as AppRelease
  return typeof r.id === 'string' && /^[a-zA-Z0-9_-]{7,80}$/.test(r.id)
    && (r.artifactId === undefined || typeof r.artifactId === 'string' && /^[a-zA-Z0-9_-]{7,80}$/.test(r.artifactId))
    && /^https:\/\/[a-f0-9]{8}\.screenol\.pages\.dev$/.test(r.origin)
    && releaseAssetPath(r.entry) && r.entry.endsWith('.js')
    && Array.isArray(r.assets) && r.assets.length > 0 && r.assets.length <= 100 && r.assets.every(releaseAssetPath)
    && new Set(r.assets).size === r.assets.length && r.assets.includes(r.entry)
    && Array.isArray(r.styles) && r.styles.every(p => releaseAssetPath(p) && p.endsWith('.css') && r.assets.includes(p))
    && typeof r.builtAt === 'string' && Number.isFinite(Date.parse(r.builtAt)) && typeof r.featuresEnabled === 'boolean'
}
