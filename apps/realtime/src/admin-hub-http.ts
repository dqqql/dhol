import type { RoomV2Env } from './room-v2'

const json = (value: unknown, status = 200) => Response.json(value, { status })
const bytes = (value: string) => new TextEncoder().encode(value)
const encode = (value: Uint8Array) => btoa(String.fromCharCode(...value)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const decode = (value: string) => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4)), char => char.charCodeAt(0))
async function key(secret: string) { return crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']) }
async function token(secret: string): Promise<string> {
  const payload = encode(bytes(JSON.stringify({ role: 'admin', exp: Math.floor(Date.now() / 1000) + 12 * 3600 })))
  const signature = encode(new Uint8Array(await crypto.subtle.sign('HMAC', await key(secret), bytes(payload))))
  return `${payload}.${signature}`
}
async function verifyToken(secret: string, value: string): Promise<boolean> {
  try {
    const [payload, signature, extra] = value.split('.')
    if (!payload || !signature || extra || payload.length > 512) return false
    const valid = await crypto.subtle.verify('HMAC', await key(secret), decode(signature), bytes(payload))
    if (!valid) return false
    const claims = JSON.parse(new TextDecoder().decode(decode(payload))) as { role?: unknown; exp?: unknown }
    return claims.role === 'admin' && typeof claims.exp === 'number' && Number.isSafeInteger(claims.exp) && claims.exp > Date.now() / 1000
  } catch { return false }
}
async function passwordMatches(input: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', bytes(input)), crypto.subtle.digest('SHA-256', bytes(expected))])
  const left = new Uint8Array(a), right = new Uint8Array(b)
  let difference = 0
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i]
  return difference === 0
}
function cors(request: Request, env: RoomV2Env, response: Response): Response {
  const origin = request.headers.get('Origin')
  if (!origin || env.ALLOWED_ORIGIN && origin !== env.ALLOWED_ORIGIN) return response
  const headers = new Headers(response.headers)
  headers.set('Access-Control-Allow-Origin', origin)
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  headers.set('Vary', 'Origin')
  return new Response(response.body, { status: response.status, headers })
}

export async function routeAdminHub(request: Request, env: RoomV2Env): Promise<Response | null> {
  const url = new URL(request.url)
  const path = url.pathname
  const admin = path === '/api/v2/admin' || path.startsWith('/api/v2/admin/')
  const feedback = path === '/api/v2/feedback'
  if (!admin && !feedback) return null
  if (request.headers.get('Origin') && env.ALLOWED_ORIGIN && request.headers.get('Origin') !== env.ALLOWED_ORIGIN) return json({ code: 'ORIGIN_NOT_ALLOWED' }, 403)
  if (request.method === 'OPTIONS') return cors(request, env, new Response(null, { status: 204 }))
  if (!env.ADMIN_HUB) return cors(request, env, json({ code: 'ADMIN_HUB_UNAVAILABLE' }, 503))
  const hub = env.ADMIN_HUB.get(env.ADMIN_HUB.idFromName('global'))
  if (admin && path === '/api/v2/admin/login' && request.method === 'POST') {
    if (!env.ADMIN_SECRET) return cors(request, env, json({ code: 'ADMIN_NOT_CONFIGURED' }, 503))
    const body = await request.text()
    if (body.length > 4096) return cors(request, env, json({ code: 'VALIDATION_ERROR' }, 400))
    let password: unknown
    try { password = (JSON.parse(body) as Record<string, unknown>).password } catch { return cors(request, env, json({ code: 'VALIDATION_ERROR' }, 400)) }
    if (typeof password !== 'string' || !await passwordMatches(password, env.ADMIN_SECRET)) return cors(request, env, json({ code: 'INVALID_CREDENTIALS' }, 401))
    return cors(request, env, json({ token: await token(env.SESSION_SECRET), expiresIn: 12 * 3600 }))
  }
  if (admin) {
    if (!env.ADMIN_SECRET) return cors(request, env, json({ code: 'ADMIN_NOT_CONFIGURED' }, 503))
    const bearer = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1] ?? ''
    if (!await verifyToken(env.SESSION_SECRET, bearer)) return cors(request, env, json({ code: 'UNAUTHORIZED' }, 401))
  }
  if (feedback && request.method === 'GET') {
    const filters = new URLSearchParams()
    for (const name of ['status', 'category']) { const value = url.searchParams.get(name); if (value) filters.set(name, value) }
    return cors(request, env, await hub.fetch(new Request(`https://admin.internal/internal/admin-hub/feedback?${filters}`, { method: 'GET' })))
  }
  if (feedback && request.method === 'POST') {
    const body = await request.text()
    if (bytes(body).byteLength > 5000) return cors(request, env, json({ code: 'VALIDATION_ERROR' }, 413))
    let input: unknown
    try { input = JSON.parse(body) } catch { return cors(request, env, json({ code: 'VALIDATION_ERROR' }, 400)) }
    if (!input || typeof input !== 'object' || Array.isArray(input)) return cors(request, env, json({ code: 'VALIDATION_ERROR' }, 400))
    const fields = input as Record<string, unknown>
    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
    return cors(request, env, await hub.fetch(new Request('https://admin.internal/internal/admin-hub/feedback', { method: 'POST', body: JSON.stringify({ category: fields.category, title: fields.title, content: fields.content, authorName: fields.authorName, roomCode: fields.roomCode, ip }) })))
  }
  if (admin && path === '/api/v2/admin/overview' && request.method === 'GET') return cors(request, env, await hub.fetch('https://admin.internal/internal/admin-hub/overview'))
  if (admin && path === '/api/v2/admin/rooms' && request.method === 'GET') return cors(request, env, await hub.fetch(`https://admin.internal/internal/admin-hub/rooms${url.search}`))
  const roomMatch = path.match(/^\/api\/v2\/admin\/rooms\/([A-Z0-9]{6})$/i)
  if (admin && roomMatch && request.method === 'DELETE') {
    const inviteCode = roomMatch[1].toUpperCase()
    const roomsResponse = await hub.fetch('https://admin.internal/internal/admin-hub/rooms')
    const rooms = (await roomsResponse.json() as { rooms: Array<{ inviteCode: string; name: string; createdAt: string; memberCount: number; characterCount: number }> }).rooms
    const room = rooms.find(item => item.inviteCode === inviteCode)
    if (!room) return cors(request, env, json({ code: 'NOT_FOUND' }, 404))
    const result = await env.ROOMS_V2.getByName(inviteCode).fetch(new Request('https://room-v2.internal/internal/v2/admin-delete', { method: 'DELETE', headers: { 'X-Admin-Secret': env.ADMIN_SECRET ?? '' } }))
    if (!result.ok) return cors(request, env, result)
    await hub.fetch(new Request('https://admin.internal/internal/admin-hub/report', { method: 'POST', body: JSON.stringify({ inviteCode, roomId: (await result.json() as { roomId: string }).roomId, name: room.name, createdAt: room.createdAt, memberCount: room.memberCount, onlineCount: 0, characterCount: room.characterCount, deleted: true }) }))
    return cors(request, env, json({ ok: true }))
  }
  if (admin && path === '/api/v2/admin/feedback' && request.method === 'GET') return cors(request, env, await hub.fetch('https://admin.internal/internal/admin-hub/feedback?private=1'))
  const feedbackMatch = path.match(/^\/api\/v2\/admin\/feedback\/([\w-]+)(\/replies)?$/)
  if (admin && feedbackMatch && ['PATCH', 'POST', 'DELETE'].includes(request.method)) {
    const body = request.method === 'DELETE' ? undefined : await request.text()
    if (body && bytes(body).byteLength > 4000) return cors(request, env, json({ code: 'VALIDATION_ERROR' }, 413))
    return cors(request, env, await hub.fetch(new Request(`https://admin.internal/internal/admin-hub/feedback/${feedbackMatch[1]}${feedbackMatch[2] ?? ''}`, { method: request.method, body })))
  }
  return cors(request, env, json({ code: 'NOT_FOUND' }, 404))
}
