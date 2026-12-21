import {
  EnemyValidationError,
  MAX_ENEMY_REQUEST_BYTES,
  parseEnemyDelivery,
} from '@dhgc/shared/desktop'
import { readBoundedRequestText, roomV2RateLimited } from './character-ingest'
import { corsFor } from './http-cors'
import type { RoomV2Env } from './room-v2'

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status })
}

export async function routeEnemyIngest(request: Request, env: RoomV2Env): Promise<Response | null> {
  const match = new URL(request.url).pathname.match(/^\/api\/v2\/rooms\/([A-Z0-9]{6})\/enemies$/i)
  if (!match) return null
  const origin = request.headers.get('Origin')
  const allowed = env.CHARACTER_INGEST_ORIGINS?.split(',').map(item => item.trim()).filter(Boolean)
  if (origin && allowed?.length && !allowed.includes('*') && !allowed.includes(origin)) {
    return json({ error: '来源域名不被允许', code: 'ORIGIN_NOT_ALLOWED' }, 403)
  }
  const cors = corsFor(origin, 'POST, OPTIONS', 'Content-Type, Idempotency-Key')
  if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }))
  if (request.method !== 'POST') return cors(json({ error: '仅支持 POST 请求', code: 'METHOD_NOT_ALLOWED' }, 405))
  if (roomV2RateLimited(request)) return cors(json({ error: '请求过于频繁，请稍后重试', code: 'RATE_LIMITED' }, 429))

  const requestId = request.headers.get('Idempotency-Key') ?? ''
  if (!/^[\w-]{1,128}$/.test(requestId)) {
    return cors(json({ error: 'Idempotency-Key 无效', code: 'INVALID_ENEMY' }, 400))
  }
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > MAX_ENEMY_REQUEST_BYTES) {
    return cors(json({ error: '请求超过 544 KiB', code: 'PAYLOAD_TOO_LARGE' }, 413))
  }

  let enemy: ReturnType<typeof parseEnemyDelivery>
  try {
    const body = await readBoundedRequestText(request, MAX_ENEMY_REQUEST_BYTES, () => {
      throw new EnemyValidationError('PAYLOAD_TOO_LARGE', '请求超过 544 KiB')
    })
    enemy = parseEnemyDelivery(body)
  } catch (error) {
    const code = error instanceof EnemyValidationError ? error.code : 'INVALID_ENEMY'
    const status = code === 'PAYLOAD_TOO_LARGE' ? 413 : 400
    return cors(json({ error: error instanceof Error ? error.message : '无效敌人数据', code }, status))
  }

  try {
    const inviteCode = match[1].toUpperCase()
    const result = await env.ROOMS_V2.getByName(inviteCode).fetch(new Request('https://room-v2.internal/internal/v2/enemies/deliver', {
      method: 'POST',
      body: JSON.stringify({ requestId, enemy }),
    }))
    return cors(result)
  } catch {
    return cors(json({ error: '保存敌人失败，请重试', code: 'PERSISTENCE_FAILED' }, 503))
  }
}
