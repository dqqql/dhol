import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import type { AppRelease } from '@dhgc/shared/desktop'
import type { RoomV2Env } from '../room-v2'
import baseline from '../baseline-release.json'

const candidate: AppRelease = { id: 'candidate-one', origin: 'https://12345678.screenol.pages.dev', entry: '/assets/app.js', styles: [], assets: ['/assets/app.js', '/assets/lazy.js'], builtAt: '2030-01-01T00:00:00Z', featuresEnabled: true }

describe('immutable release archives and asset serving', () => {
  beforeEach(() => vi.resetModules())
  afterEach(() => vi.unstubAllGlobals())
  function setup(failLazy = false) {
    const objects = new Map<string, { bytes: ArrayBuffer | string; httpMetadata?: { contentType: string } }>()
    const bucket = { head: vi.fn(async (key: string) => objects.get(key) ?? null),
      put: vi.fn(async (key: string, bytes: ArrayBuffer | string, options?: { httpMetadata: { contentType: string } }) => { objects.set(key, { bytes, ...options }) }),
      get: vi.fn(async (key: string) => {
        const item = objects.get(key)
        return item ? { ...item, text: async () => typeof item.bytes === 'string' ? item.bytes : new TextDecoder().decode(item.bytes), body: item.bytes } : null
      }),
    }
    const hubFetch = vi.fn(async (request: Request | string) => {
      const url = typeof request === 'string' ? request : request.url
      if (url.includes('/releases/asset/')) return Response.json(candidate)
      if (url.includes('/releases/resolve')) return Response.json({ release: baseline, channel: 'stable' })
      return Response.json({ ok: true })
    })
    const env = { RELEASE_ROUTING_ENABLED: 'true', RELEASE_ASSETS: bucket, ADMIN_HUB: { getByName: () => ({ fetch: hubFetch }) } } as unknown as RoomV2Env
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/release.json') ? Response.json(candidate)
      : url.endsWith('/lazy.js') && failLazy ? new Response('failed', { status: 500 }) : new Response('export const image="/assets/icon.png";', { headers: { 'Content-Type': 'application/javascript' } })))
    return { env, bucket, objects, hubFetch }
  }
  it('archives all lazy assets before registration and does not publish an incomplete upload', async () => {
    const { syncAppRelease } = await import('../app-release-http')
    const { env, objects, hubFetch } = setup(true)
    await expect(syncAppRelease(env)).rejects.toThrow('Release asset unavailable')
    expect(objects.has(candidate.id + '/ready')).toBe(false)
    expect(hubFetch).not.toHaveBeenCalled()
  })
  it('registers an archive only after completion, serves only registered paths, and rebases old Vite preloads', async () => {
    const { syncAppRelease, routeAppRelease, rebaseReleaseAsset } = await import('../app-release-http')
    const { env, objects, hubFetch } = setup()
    await syncAppRelease(env)
    expect(objects.has(candidate.id + '/ready')).toBe(true)
    expect(hubFetch).toHaveBeenCalledOnce()
    const response = await routeAppRelease(new Request('https://site/api/v2/releases/candidate-one/assets/app.js'), env)
    expect(await response!.text()).toContain('/api/v2/releases/candidate-one/assets/icon.png')
    expect((await routeAppRelease(new Request('https://site/api/v2/releases/candidate-one/assets/missing.js'), env))?.status).toBe(404)
    expect(rebaseReleaseAsset('S=function(e){return`/`+e}', '/api/v2/releases/old-version')).toBe('S=function(e){return"/api/v2/releases/old-version/"+e}')
  })
  it('returns the existing release while a candidate manifest is still pending in the background', async () => {
    const { routeAppRelease } = await import('../app-release-http')
    const { env, objects } = setup()
    objects.set(baseline.id + '/ready', { bytes: '1' })
    let finish!: (response: Response) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { finish = resolve })))
    const tasks: Promise<unknown>[] = []
    const response = await routeAppRelease(new Request('https://site/api/v2/releases/resolve'), env, { waitUntil: p => tasks.push(p) })
    expect(response?.status).toBe(200)
    expect(await response!.json()).toMatchObject({ release: { id: baseline.id }, channel: 'stable' })
    expect(tasks).toHaveLength(1)
    finish(new Response('', { status: 404 }))
    await Promise.all(tasks)
  })
})
