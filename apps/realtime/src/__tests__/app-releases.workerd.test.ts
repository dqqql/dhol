import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { AppRelease } from '@dhgc/shared/desktop'
import { AppReleaseStore } from '../app-release-store'
import { AdminHubDurableObject } from '../admin-hub'

const next = (id: string, day: number): AppRelease => ({ id, origin: 'https://12345678.screenol.pages.dev',
  entry: '/assets/app.js', styles: [], assets: ['/assets/app.js'], builtAt: `2030-01-${String(day).padStart(2, '0')}T00:00:00Z`, featuresEnabled: true })

describe('release channels on real Durable Object SQLite', () => {
  it.each(['all', 'whitelist'] as const)('migrates existing %s mode without downgrading feature access', async mode => {
    await runInDurableObject(env.ROOMS_V2.getByName(`REL${mode === 'all' ? 'ALL' : 'WHT'}`), async (_, state) => {
      const store = new AppReleaseStore(state.storage.sql)
      store.initialize(mode)
      expect(store.channels().stable.featuresEnabled).toBe(mode === 'all')
      expect(store.channels().hasPending).toBe(mode !== 'all')
      store.initialize(mode === 'all' ? 'whitelist' : 'all')
      expect(store.channels().stable.featuresEnabled).toBe(mode === 'all')
    })
  })
  it('keeps one beta across multiple pushes, promotes atomically, and preserves stable on the next push', async () => {
    await runInDurableObject(env.ROOMS_V2.getByName('RELSEQ'), async (_, state) => {
      const store = new AppReleaseStore(state.storage.sql)
      store.initialize('all')
      const stable = store.channels().stable.id
      store.register(next('release-one', 1)); store.register(next('release-two', 2))
      expect(store.channels()).toMatchObject({ stable: { id: stable }, beta: { id: 'release-two' }, hasPending: true })
      expect(store.promote('release-one')).toBe(false)
      expect(store.promote('release-two')).toBe(true)
      expect(store.channels()).toMatchObject({ stable: { id: 'release-two' }, beta: { id: 'release-two' }, hasPending: false })
      store.register(next('release-three', 3))
      store.register(next('delayed-old-build', 1))
      expect(store.channels()).toMatchObject({ stable: { id: 'release-two' }, beta: { id: 'release-three' }, hasPending: true })
      store.register({ ...next('release-three', 3), entry: '/assets/mutated.js' })
      expect(store.channels().beta.entry).toBe('/assets/app.js')
    })
  })
  it('preserves the room whitelist through promotion and chooses beta only for listed rooms', async () => {
    await runInDurableObject(env.ADMIN_HUB.getByName('release-isolated-test'), async (_, state) => {
      const hub = new AdminHubDurableObject(state, { ...env, RELEASE_ROUTING_ENABLED: 'true' })
      const request = (path: string, body?: unknown) => hub.fetch(new Request('https://admin.internal/internal/admin-hub/' + path,
        body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) }))
      await request('beta-gate/rooms', { inviteCode: 'BETA01', note: '保留白名单' })
      await request('releases/register', next('candidate-one', 1))
      expect(await (await request('releases/resolve?room=BETA01')).json()).toMatchObject({ release: { id: 'candidate-one' }, channel: 'beta' })
      expect(await (await request('releases/resolve?room=NORM01')).json()).toMatchObject({ channel: 'stable' })
      expect((await request('beta-gate/mode', { mode: 'all', releaseId: 'stale-release' })).status).toBe(409)
      expect((await request('beta-gate/mode', { mode: 'all', releaseId: 'candidate-one' })).status).toBe(200)
      expect(await (await request('beta-gate')).json()).toMatchObject({ mode: 'all', rooms: [{ inviteCode: 'BETA01', note: '保留白名单' }], releases: { hasPending: false } })
      expect(await (await request('beta-gate/check?code=NORM01')).json()).toMatchObject({ enabled: true })
      await request('releases/register', next('candidate-two', 2))
      expect(await (await request('releases/resolve?room=NORM01')).json()).toMatchObject({ release: { id: 'candidate-one' }, channel: 'stable' })
      expect(await (await request('releases/resolve?room=BETA01')).json()).toMatchObject({ release: { id: 'candidate-two' }, channel: 'beta' })
      expect(await (await request('beta-gate/check?code=NORM01')).json()).toMatchObject({ enabled: true })
    })
  })
})
