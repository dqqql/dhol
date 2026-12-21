import { corsFor } from './http-cors'
import { utf8Bytes } from '@dhgc/shared/desktop'
import { secretMatches, signSessionClaims, verifySessionClaims } from './room-v2-session'
import type { RoomV2Env } from './room-v2'
import { syncAppRelease } from './app-release-http'

const json = (value: unknown, status = 200) => Response.json(value, { status })
const ADMIN_SESSION_SECONDS = 12 * 3600

export async function routeAdminHub(request: Request, env: RoomV2Env): Promise<Response | null> {
  const url = new URL(request.url)
  const path = url.pathname
  const admin = path === '/api/v2/admin' || path.startsWith('/api/v2/admin/')
  const feedback = path === '/api/v2/feedback'
  if (!admin && !feedback) return null
  const origin = request.headers.get('Origin')
  if (origin && env.ALLOWED_ORIGIN && origin !== env.ALLOWED_ORIGIN) return json({ code: 'ORIGIN_NOT_ALLOWED' }, 403)
  const cors = corsFor(origin, 'GET, POST, PATCH, DELETE, OPTIONS', 'Content-Type, Authorization')
  if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }))
  if (!env.ADMIN_HUB) return cors(json({ code: 'ADMIN_HUB_UNAVAILABLE' }, 503))
  if (admin && !env.ADMIN_SECRET) return cors(json({ code: 'ADMIN_NOT_CONFIGURED' }, 503))
  if (env.ADMIN_SECRET && path === '/api/v2/admin/login' && request.method === 'POST') {
    const body = await request.text()
    if (body.length > 4096) return cors(json({ code: 'VALIDATION_ERROR' }, 400))
    let password: unknown
    try { password = (JSON.parse(body) as Record<string, unknown>).password } catch { return cors(json({ code: 'VALIDATION_ERROR' }, 400)) }
    if (typeof password !== 'string' || !await secretMatches(password, env.ADMIN_SECRET)) return cors(json({ code: 'INVALID_CREDENTIALS' }, 401))
    const token = await signSessionClaims(env.SESSION_SECRET, { role: 'admin', exp: Math.floor(Date.now() / 1000) + ADMIN_SESSION_SECONDS })
    return cors(json({ token, expiresIn: ADMIN_SESSION_SECONDS }))
  }
  if (admin) {
    const bearer = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1] ?? ''
    const claims = await verifySessionClaims<{ role: string; exp: number }>(env.SESSION_SECRET, bearer, 512)
    if (claims?.role !== 'admin' || !Number.isSafeInteger(claims.exp) || claims.exp <= Date.now() / 1000) return cors(json({ code: 'UNAUTHORIZED' }, 401))
  }
  const hub = env.ADMIN_HUB.getByName('global')
  if (feedback && request.method === 'GET') {
    const filters = new URLSearchParams()
    for (const name of ['status', 'category']) { const value = url.searchParams.get(name); if (value) filters.set(name, value) }
    return cors(await hub.fetch(`https://admin.internal/internal/admin-hub/feedback?${filters}`))
  }
  if (feedback && request.method === 'POST') {
    const body = await request.text()
    if (utf8Bytes(body) > 5000) return cors(json({ code: 'VALIDATION_ERROR' }, 413))
    let input: unknown
    try { input = JSON.parse(body) } catch { return cors(json({ code: 'VALIDATION_ERROR' }, 400)) }
    if (!input || typeof input !== 'object' || Array.isArray(input)) return cors(json({ code: 'VALIDATION_ERROR' }, 400))
    const fields = input as Record<string, unknown>
    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
    return cors(await hub.fetch(new Request('https://admin.internal/internal/admin-hub/feedback', { method: 'POST', body: JSON.stringify({ category: fields.category, title: fields.title, content: fields.content, authorName: fields.authorName, roomCode: fields.roomCode, ip }) })))
  }
  if (admin && path === '/api/v2/admin/overview' && request.method === 'GET') return cors(await hub.fetch('https://admin.internal/internal/admin-hub/overview'))
  if (admin && path === '/api/v2/admin/rooms' && request.method === 'GET') return cors(await hub.fetch(`https://admin.internal/internal/admin-hub/rooms${url.search}`))
  const roomMatch = path.match(/^\/api\/v2\/admin\/rooms\/([A-Z0-9]{6})$/i)
  if (admin && roomMatch && request.method === 'DELETE') {
    const inviteCode = roomMatch[1].toUpperCase()
    const result = await env.ROOMS_V2.getByName(inviteCode).fetch(new Request('https://room-v2.internal/internal/v2/admin-delete', { method: 'DELETE', headers: { 'X-Admin-Secret': env.ADMIN_SECRET ?? '' } }))
    return cors(result.status === 404 ? json({ code: 'NOT_FOUND' }, 404) : result)
  }
  if (admin && path === '/api/v2/admin/feedback' && request.method === 'GET') return cors(await hub.fetch('https://admin.internal/internal/admin-hub/feedback?private=1'))
  const feedbackMatch = path.match(/^\/api\/v2\/admin\/feedback\/([\w-]+)(\/replies|\/status)?$/)
  if (admin && feedbackMatch && ['PATCH', 'POST', 'DELETE'].includes(request.method)) {
    const body = request.method === 'DELETE' ? undefined : await request.text()
    if (body && utf8Bytes(body) > 4000) return cors(json({ code: 'VALIDATION_ERROR' }, 413))
    return cors(await hub.fetch(new Request(`https://admin.internal/internal/admin-hub/feedback/${feedbackMatch[1]}${feedbackMatch[2] ?? ''}`, { method: request.method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body })))
  }
  if (admin && path === '/api/v2/admin/beta-gate' && request.method === 'GET') {
    try { await syncAppRelease(env) } catch { /* existing release metadata remains usable */ }
    return cors(await hub.fetch('https://admin.internal/internal/admin-hub/beta-gate'))
  }
  if (admin && (path === '/api/v2/admin/beta-gate/mode' || path === '/api/v2/admin/beta-gate/rooms') && request.method === 'POST') {
    const body = await request.text()
    if (utf8Bytes(body) > 2000) return cors(json({ code: 'VALIDATION_ERROR' }, 413))
    return cors(await hub.fetch(new Request(`https://admin.internal/internal/admin-hub/beta-gate/${path.endsWith('/mode') ? 'mode' : 'rooms'}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })))
  }
  const betaRemoveMatch = path.match(/^\/api\/v2\/admin\/beta-gate\/rooms\/([A-Z0-9]{6})(\/remove)?$/i)
  if (admin && betaRemoveMatch && ((request.method === 'DELETE' && !betaRemoveMatch[2]) || (request.method === 'POST' && betaRemoveMatch[2] === '/remove'))) {
    const code = betaRemoveMatch[1].toUpperCase()
    return cors(await hub.fetch(new Request(`https://admin.internal/internal/admin-hub/beta-gate/rooms/${code}${betaRemoveMatch[2] ?? ''}`, { method: request.method })))
  }
  return cors(json({ code: 'NOT_FOUND' }, 404))
}
