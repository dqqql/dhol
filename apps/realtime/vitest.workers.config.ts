import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'

export default defineWorkersConfig({
  test: {
    include: ['src/__tests__/room-v2-workerd.test.ts', 'src/__tests__/app-releases.workerd.test.ts'],
    testTimeout: 20_000,
    poolOptions: {
      workers: {
        singleWorker: true,
        isolatedStorage: false,
        wrangler: { configPath: './wrangler.toml' },
        miniflare: { bindings: { SESSION_SECRET: 'stage-eight-workerd-secret', ADMIN_SECRET: 'integration-admin-secret', ALLOWED_ORIGIN: 'https://screenol.pages.dev', RELEASE_ROUTING_ENABLED: 'false' } },
      },
    },
  },
})
