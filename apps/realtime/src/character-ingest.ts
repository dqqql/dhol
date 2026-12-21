import { corsFor } from './http-cors'
import {
  CharacterValidationError,
  MAX_CHARACTER_REQUEST_BYTES,
  parseCharacterDelivery,
} from '@dhgc/shared/desktop'
import type { RoomV2Env } from './room-v2'

const limits = new Map<string, { count: number; until: number }>()

export function roomV2RateLimited(request: Request): boolean {
  const key = request.headers.get('CF-Connecting-IP') ?? 'local'
  const now = Date.now()
  const current = limits.get(key)
  if (!current || current.until < now) {
    limits.set(key, { count: 1, until: now + 60_000 })
    return false
  }
  current.count++
  return current.count > 20
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status })
}

export async function readBoundedRequestText(
  request: Request,
  maxBytes: number,
  onLimitExceeded: () => never,
): Promise<string> {
  const reader = request.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      onLimitExceeded()
    }
    chunks.push(value)
  }
  const combined = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(combined)
}

async function boundedText(request: Request): Promise<string> {
  return readBoundedRequestText(request, MAX_CHARACTER_REQUEST_BYTES, () => {
    throw new CharacterValidationError('PAYLOAD_TOO_LARGE', '请求超过 544 KiB')
  })
}

export async function routeCharacterIngest(request: Request, env: RoomV2Env): Promise<Response | null> {
  const match = new URL(request.url).pathname.match(/^\/api\/v2\/rooms\/([A-Z0-9]{6})\/characters$/i)
  if (!match) return null
  const origin = request.headers.get('Origin')
  const allowed = env.CHARACTER_INGEST_ORIGINS?.split(',').map(item => item.trim()).filter(Boolean)
  if (origin && allowed?.length && !allowed.includes('*') && !allowed.includes(origin)) return json({ code: 'ORIGIN_NOT_ALLOWED' }, 403)
  const cors = corsFor(origin, 'POST, OPTIONS', 'Content-Type, Idempotency-Key')
  if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }))
  if (request.method !== 'POST') return cors(json({ code: 'INVALID_CHARACTER' }, 405))
  if (roomV2RateLimited(request)) return cors(json({ code: 'RATE_LIMITED' }, 429))

  const requestId = request.headers.get('Idempotency-Key') ?? ''
  if (!/^[\w-]{1,128}$/.test(requestId)) {
    return cors(json({ code: 'INVALID_CHARACTER', message: 'Idempotency-Key 无效' }, 400))
  }
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > MAX_CHARACTER_REQUEST_BYTES) {
    return cors(json({ code: 'PAYLOAD_TOO_LARGE' }, 413))
  }

  let delivery: ReturnType<typeof parseCharacterDelivery>
  try {
    delivery = parseCharacterDelivery(await boundedText(request))
  } catch (error) {
    const code = error instanceof CharacterValidationError ? error.code : 'INVALID_CHARACTER'
    const status = code === 'PAYLOAD_TOO_LARGE' ? 413 : 400
    return cors(json({ code, message: error instanceof Error ? error.message : '无效角色' }, status))
  }

  try {
    const inviteCode = match[1].toUpperCase()
    const result = await env.ROOMS_V2.getByName(inviteCode).fetch(new Request('https://room-v2.internal/internal/v2/replace', {
      method: 'POST',
      body: JSON.stringify({ requestId, sheet: delivery.sheet }),
    }))
    return cors(result)
  } catch {
    return cors(json({ code: 'PERSISTENCE_FAILED' }, 503))
  }
}
