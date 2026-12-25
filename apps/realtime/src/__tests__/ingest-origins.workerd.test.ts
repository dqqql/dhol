import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { routeCharacterIngest } from '../character-ingest'
import { routeEnemyIngest } from '../enemy-ingest'

const pbdhProductionOrigins = [
  'https://daggerheart.cn',
  'https://www.daggerheart.cn',
  'https://pbdh.top',
  'https://www.pbdh.top',
]

describe('production ingest origins', () => {
  it.each(pbdhProductionOrigins)('allows %s for character and enemy delivery preflight', async (origin) => {
    expect(env.CHARACTER_INGEST_ORIGINS.split(',').map(item => item.trim())).toContain(origin)
    for (const [path, route] of [['characters', routeCharacterIngest], ['enemies', routeEnemyIngest]] as const) {
      const response = await route(new Request(`https://rooms.example/api/v2/rooms/ABC123/${path}`, {
        method: 'OPTIONS',
        headers: { Origin: origin },
      }), env)
      expect(response?.status).toBe(204)
      expect(response?.headers.get('Access-Control-Allow-Origin')).toBe(origin)
    }
  })
})
