import { describe, expect, it } from 'vitest'
import { MAX_ENEMY_REQUEST_BYTES } from '@dhgc/shared/desktop'
import { routeEnemyIngest } from '../enemy-ingest'

const endpoint = 'https://rooms.example/api/v2/rooms/ABC123/enemies'

function envWith(fetch: (request: Request) => Promise<Response>) {
  return {
    CHARACTER_INGEST_ORIGINS: 'https://dhsheet.top,https://daggerheart.cn',
    ROOMS_V2: {
      getByName: (name: string) => {
        expect(name).toBe('ABC123')
        return { fetch }
      },
    },
  } as never
}

function post(body: string, headers: Record<string, string> = {}): Request {
  return new Request(endpoint, {
    method: 'POST',
    headers: {
      Origin: 'https://daggerheart.cn',
      'Content-Type': 'application/json',
      'Idempotency-Key': 'enemy-delivery-1',
      ...headers,
    },
    body,
  })
}

const samplePbdhEnemy = {
  id: 'pbdh-goblin-1',
  名称: '哥布林突袭者',
  原文: 'Goblin Raider',
  位阶: '1',
  类型: '集群',
  简介: '成群结队的狡猾潜伏者。',
  动机与战术: '夹击脆弱目标并抢夺补给',
  难度: '11',
  重度伤害阈值: '5',
  严重伤害阈值: '10',
  生命点: '4',
  压力点: '2',
  攻击命中: '+2',
  攻击武器: '锯齿短剑',
  攻击范围: '近战',
  攻击伤害: '1d6+2',
  攻击属性: '物理',
  经历: '伏击 +2',
  特性: [
    {
      特性名称: '群体包围',
      特性类型: '被动',
      特性描述: '目标近战范围内每有另一名盟友，此次攻击伤害 +2。',
    },
  ],
}

describe('enemy ingestion endpoint', () => {
  it('parses PBDH AdversaryData JSON and forwards normalized payload with CORS headers', async () => {
    const forwarded: Request[] = []
    const result = await routeEnemyIngest(
      post(JSON.stringify(samplePbdhEnemy)),
      envWith(async request => {
        forwarded.push(request)
        return Response.json({ ok: true, id: 'e-1', name: '哥布林突袭者', updated: false, roomId: 'r-1', inviteCode: 'ABC123' })
      }),
    )

    expect(result?.status).toBe(200)
    expect(result?.headers.get('Access-Control-Allow-Origin')).toBe('https://daggerheart.cn')
    expect(await result?.json()).toEqual({ ok: true, id: 'e-1', name: '哥布林突袭者', updated: false, roomId: 'r-1', inviteCode: 'ABC123' })
    expect(forwarded).toHaveLength(1)
    expect(new URL(forwarded[0].url).pathname).toBe('/internal/v2/enemies/deliver')
    expect(await forwarded[0].json()).toMatchObject({
      requestId: 'enemy-delivery-1',
      enemy: {
        name: '哥布林突袭者',
        subtitle: 'Goblin Raider',
        tier: '1',
        enemyType: '集群',
        difficulty: 11,
        majorThreshold: 5,
        severeThreshold: 10,
        hpMax: 4,
        stressMax: 2,
        attackModifier: 2,
        attackWeapon: '锯齿短剑',
        attackRange: '近战',
        damageFormula: '1d6+2',
        attackDamageType: '物理',
        experiences: '伏击 +2',
        source: 'pbdh',
        sourceId: 'pbdh-goblin-1',
        features: [{ name: '群体包围', kind: '被动', description: '目标近战范围内每有另一名盟友，此次攻击伤害 +2。' }],
      },
    })
  })

  it('handles OPTIONS preflight and rejects disallowed origins', async () => {
    const rejected = await routeEnemyIngest(
      post(JSON.stringify(samplePbdhEnemy), { Origin: 'https://evil.example' }),
      envWith(async () => Response.json({ ok: true })),
    )
    expect(rejected?.status).toBe(403)
    expect(await rejected?.json()).toMatchObject({ code: 'ORIGIN_NOT_ALLOWED' })

    const preflight = await routeEnemyIngest(
      new Request(endpoint, { method: 'OPTIONS', headers: { Origin: 'https://daggerheart.cn' } }),
      envWith(async () => Response.json({ ok: true })),
    )
    expect(preflight?.status).toBe(204)
    expect(preflight?.headers.get('Access-Control-Allow-Origin')).toBe('https://daggerheart.cn')
    expect(preflight?.headers.get('Access-Control-Allow-Headers')).toContain('Idempotency-Key')
  })

  it('validates Idempotency-Key, JSON payload, and 544 KiB request limit', async () => {
    let calls = 0
    const env = envWith(async () => {
      calls++
      return Response.json({ ok: true })
    })

    const badKey = await routeEnemyIngest(post(JSON.stringify(samplePbdhEnemy), { 'Idempotency-Key': 'bad key' }), env)
    expect(badKey?.status).toBe(400)
    expect(await badKey?.json()).toMatchObject({ error: expect.any(String), code: 'INVALID_ENEMY' })

    const missingName = await routeEnemyIngest(post(JSON.stringify({ 名称: ' ' })), env)
    expect(missingName?.status).toBe(400)
    expect(await missingName?.json()).toMatchObject({ error: expect.any(String), code: 'INVALID_ENEMY' })

    const tooLarge = await routeEnemyIngest(post('x'.repeat(MAX_ENEMY_REQUEST_BYTES + 1)), env)
    expect(tooLarge?.status).toBe(413)
    expect(await tooLarge?.json()).toMatchObject({ error: expect.any(String), code: 'PAYLOAD_TOO_LARGE' })

    expect(calls).toBe(0)
  })
})
