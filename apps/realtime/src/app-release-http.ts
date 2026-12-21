import { validAppRelease, type AppRelease } from '@dhgc/shared/desktop'
import type { RoomV2Env } from './room-v2'
import baseline from './baseline-release.json'

let syncing: Promise<void> | undefined
let checkedAt = 0
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

async function archive(env: RoomV2Env, release: AppRelease) {
  const bucket = env.RELEASE_ASSETS!
  const prefix = release.artifactId ?? release.id
  if (await bucket.head(`${prefix}/ready`)) return
  // Archive every lazy chunk before making a release selectable. Pages may prune old deployments.
  for (let i = 0; i < release.assets.length; i += 4) {
    await Promise.all(release.assets.slice(i, i + 4).map(async path => {
      if (await bucket.head(prefix + path)) return
      const result = await fetch(release.origin + path, { redirect: 'manual', signal: AbortSignal.timeout(15_000) })
      const type = result.headers.get('Content-Type') ?? 'application/octet-stream'
      if (!result.ok || type.includes('text/html')) throw new Error(`Release asset unavailable: ${path} (${result.status}, ${type})`)
      const bytes = await result.arrayBuffer()
      if (bytes.byteLength > 10 * 1024 * 1024) throw new Error('Release asset too large')
      await bucket.put(prefix + path, bytes, { httpMetadata: { contentType: type } })
    }))
  }
  await bucket.put(`${prefix}/ready`, '1')
}

export async function syncAppRelease(env: RoomV2Env) {
  if (!env.RELEASE_ASSETS || !env.ADMIN_HUB || env.RELEASE_ROUTING_ENABLED !== 'true') return
  if (syncing) return syncing
  if (Date.now() - checkedAt < 10_000) return
  syncing = (async () => {
    await archive(env, baseline as AppRelease)
    const response = await fetch('https://screenol.pages.dev/release.json', { redirect: 'manual', headers: { 'Cache-Control': 'no-cache' }, cf: { cacheTtl: 0 }, signal: AbortSignal.timeout(10_000) })
    if (response.status === 404 || response.headers.get('Content-Type')?.includes('text/html')) return // before the first loader build
    if (!response.ok) throw new Error('Release manifest unavailable')
    const text = await response.text()
    if (text.length > 24_000) throw new Error('Release manifest too large')
    const release: unknown = JSON.parse(text)
    if (!validAppRelease(release) || release.artifactId || !release.featuresEnabled) throw new Error('Invalid release manifest')
    await archive(env, release)
    const registered = await env.ADMIN_HUB!.getByName('global').fetch(new Request('https://admin.internal/internal/admin-hub/releases/register', { method: 'POST', body: JSON.stringify(release) }))
    if (!registered.ok) throw new Error('Release registration failed')
  })().finally(() => { checkedAt = Date.now(); syncing = undefined })
  return syncing
}

export async function routeAppRelease(request: Request, env: RoomV2Env, context?: Pick<ExecutionContext, 'waitUntil'>): Promise<Response | null> {
  const url = new URL(request.url)
  if (!url.pathname.startsWith('/api/v2/releases/')) return null
  if (request.method !== 'GET') return json({ code: 'METHOD_NOT_ALLOWED' }, 405)
  if (!env.ADMIN_HUB || !env.RELEASE_ASSETS || env.RELEASE_ROUTING_ENABLED !== 'true') return json({ code: 'RELEASES_NOT_CONFIGURED' }, 503)
  const hub = env.ADMIN_HUB.getByName('global')
  if (url.pathname === '/api/v2/releases/health') {
    const baselineReady = Boolean(await env.RELEASE_ASSETS.head(`${baseline.id}/ready`))
    return json({ baselineReady, ...(!baselineReady ? { archivedAssets: (await Promise.all(baseline.assets.map(path => env.RELEASE_ASSETS!.head(baseline.id + path)))).filter(Boolean).length, expectedAssets: baseline.assets.length } : {}) })
  }
  if (url.pathname === '/api/v2/releases/resolve') {
    // Candidate discovery/upload never blocks an already published frontend.
    context?.waitUntil(syncAppRelease(env).catch(error => { console.error('Release sync failed', String(error)) }))
    const query = new URLSearchParams()
    const room = url.searchParams.get('room')?.trim().toUpperCase()
    if (room && /^[A-Z0-9]{6}$/.test(room)) query.set('room', room)
    if (url.searchParams.get('admin') === '1') query.set('admin', '1')
    const response = await hub.fetch(`https://admin.internal/internal/admin-hub/releases/resolve?${query}`)
    return new Response(response.body, { status: response.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
  }
  const match = /^\/api\/v2\/releases\/([a-zA-Z0-9_-]{7,80})(\/assets\/[a-zA-Z0-9_./-]+)$/.exec(url.pathname)
  if (!match) return json({ code: 'NOT_FOUND' }, 404)
  const descriptor = await hub.fetch(`https://admin.internal/internal/admin-hub/releases/asset/${match[1]}`)
  if (!descriptor.ok) return json({ code: 'NOT_FOUND' }, 404)
  const release = await descriptor.json() as AppRelease
  if (!release.assets.includes(match[2])) return json({ code: 'NOT_FOUND' }, 404)
  const object = await env.RELEASE_ASSETS.get((release.artifactId ?? release.id) + match[2])
  if (!object) return json({ code: 'RELEASE_ASSET_UNAVAILABLE' }, 503)
  const headers = new Headers({ 'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' })
  const prefix = `/api/v2/releases/${release.id}`
  // Vite dynamic imports are relative; only its root-absolute asset URLs need rebasing.
  const body = /\.(?:js|css)$/.test(match[2]) ? rebaseReleaseAsset(await object.text(), prefix) : object.body
  return new Response(body, { headers })
}

export function rebaseReleaseAsset(source: string, prefix: string): string {
  return source.replaceAll('/assets/', `${prefix}/assets/`)
    // The pre-migration Vite preload helper joins a root slash to "assets/…".
    // New builds use base:'./'; keep this narrow compatibility rewrite for the frozen baseline.
    .replace(/function\(([\w$]+)\)\{return(["'`])\/\2\+\1\}/g, (_, arg: string) => `function(${arg}){return${JSON.stringify(prefix + '/')}+${arg}}`)
}
