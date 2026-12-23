import { parseRoomSeatId, type RoomSeatId } from '@dhgc/shared/desktop'
import { corsFor } from './http-cors'
import { LEGACY_ACTION_VFX_IDS, LEGACY_STATUS_VFX_IDS, MAX_ROOM_ENEMIES, MAX_ROOM_MAPS, MAX_ROOM_TOKEN_ASSETS, normalizeRoomAutomation, normalizeRoomPermissions, parseRoomMap, parseRoomMapEntry, parseRoomTokenAsset, resourcesFromSheet, validateActionPackJson, validateActorStatus, validateCharacterDelivery, validateRoomEnemyTemplate, validateRoomStatusDefs, type CharacterResources, type CharacterSheetJson, type DiceRollRecord, type RoomAutomationSettings, type RoomEnemyTemplate, type RoomMap, type RoomMapEntry, type RoomPermissions, type RoomStatusDef, type RoomTokenAsset, type RoomV2Model } from '@dhgc/shared/desktop'
import { roomV2RateLimited } from './character-ingest'
import { signRoomV2Session } from './room-v2-session'
import { newRoomOwnerKey, roomOwnerKeyHash } from './room-owner-key'
import type { RoomV2Env } from './room-v2'
import type { StoredMeta } from './room-v2-storage'

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
// Kept in the v2 wire format for older clients; room lifetime is no longer enforced.
const NO_EXPIRY = '9999-12-31T23:59:59.999Z'
function code(): string {
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  return [...bytes].map(byte => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('')
}

function response(body: unknown, status = 200): Response { return Response.json(body, { status }) }
function stub(env: RoomV2Env, inviteCode: string): DurableObjectStub { return env.ROOMS_V2.getByName(inviteCode) }
function internal(path: string, init?: RequestInit): Request { return new Request(`https://room-v2.internal${path}`, init) }
function text(value: unknown, max: number): string { return typeof value === 'string' ? value.trim().slice(0, max) : '' }
async function sessionResponse(request: Request, env: RoomV2Env, room: RoomV2Model, player: { id: string; nickname: string }, ownerKey?: string, warnings?: string[], seat?: RoomSeatId, seatProtocol?: 1): Promise<Response> {
  const token = await signRoomV2Session(env.SESSION_SECRET, {
    roomId: room.roomId, inviteCode: room.inviteCode, playerId: player.id, nickname: player.nickname, ...(seat ? { seat } : {}), ...(seatProtocol ? { seatProtocol } : {}),
  })
  const url = new URL(request.url)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = `/api/v2/rooms/${room.inviteCode}/ws`
  url.search = new URLSearchParams({ token }).toString()
  return response({ session: { roomId: room.roomId, inviteCode: room.inviteCode, playerId: player.id, nickname: player.nickname, token, websocketUrl: url.toString(), ...(seat ? { seat } : {}) }, room, ...(ownerKey ? { ownerKey } : {}), ...(warnings?.length ? { warnings } : {}) })
}

class BackupNeedsConfirmationError extends Error {
  constructor(readonly issues: string[]) { super('BACKUP_NEEDS_CONFIRMATION') }
}

function stripLegacyActionVfxBlocks(blocks: unknown, actionLabel: string, warnings: string[]): unknown {
  if (!Array.isArray(blocks)) return blocks
  const out: unknown[] = []
  for (const item of blocks) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) { out.push(item); continue }
    const block = item as Record<string, unknown>
    if (block.kind === 'play_vfx' && typeof block.fxId === 'string' && LEGACY_ACTION_VFX_IDS.has(block.fxId)) {
      warnings.push(`${actionLabel}移除了已下线的旧版特效 ${block.fxId}`)
      continue
    }
    if (block.kind === 'if_else') {
      out.push({
        ...block,
        thenBlocks: stripLegacyActionVfxBlocks(block.thenBlocks, actionLabel, warnings),
        ...(block.elseBlocks !== undefined ? { elseBlocks: stripLegacyActionVfxBlocks(block.elseBlocks, actionLabel, warnings) } : {}),
      })
      continue
    }
    if (block.kind === 'prompt_choice' && Array.isArray(block.options)) {
      out.push({
        ...block,
        options: block.options.map(option => {
          if (!option || typeof option !== 'object' || Array.isArray(option)) return option
          const opt = option as Record<string, unknown>
          return { ...opt, blocks: stripLegacyActionVfxBlocks(opt.blocks, actionLabel, warnings) }
        }),
      })
      continue
    }
    out.push(block)
  }
  return out
}

function sanitizeLegacyStatusDefs(raw: unknown, warnings: string[]): unknown {
  if (!Array.isArray(raw)) return raw
  return raw.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    const def = item as Record<string, unknown>
    const vfx = def.vfx && typeof def.vfx === 'object' && !Array.isArray(def.vfx) ? def.vfx as Record<string, unknown> : null
    if (vfx && typeof vfx.fxId === 'string' && LEGACY_STATUS_VFX_IDS.has(vfx.fxId)) {
      const name = typeof def.name === 'string' && def.name.trim() ? def.name.trim() : String(def.id ?? '未命名状态')
      warnings.push(`状态「${name}」移除了已下线的旧版连线特效 ${vfx.fxId}`)
      const rest = { ...def }
      delete rest.vfx
      return rest
    }
    return item
  })
}

function sanitizeLegacyActions(charName: string, raw: unknown, warnings: string[]): unknown {
  if (!Array.isArray(raw)) return raw
  return raw.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    const action = item as Record<string, unknown>
    const actionName = typeof action.name === 'string' && action.name.trim() ? action.name.trim() : String(action.id ?? '未命名动作')
    return { ...action, body: stripLegacyActionVfxBlocks(action.body, `角色【${charName}】动作「${actionName}」`, warnings) }
  })
}

async function create(request: Request, env: RoomV2Env): Promise<Response> {
  if (roomV2RateLimited(request)) return response({ code: 'RATE_LIMITED' }, 429)
  let input: Record<string, unknown>
  try { input = await request.json() as Record<string, unknown> } catch { return response({ code: 'VALIDATION_ERROR' }, 400) }
  const name = text(input.room_name ?? input.name, 60) || 'Untitled Room'
  const nickname = text(input.nickname, 24)
  if (!nickname || input.room_type !== undefined) return response({ code: 'VALIDATION_ERROR' }, 400)
  for (let attempt = 0; attempt < 8; attempt++) {
    const inviteCode = code()
    const player = { id: crypto.randomUUID(), nickname }
    const ownerKey = newRoomOwnerKey()
    const meta: StoredMeta = {
      roomId: crypto.randomUUID(), name, inviteCode, createdAt: new Date().toISOString(),
      expiresAt: NO_EXPIRY, players: [player], protocolVersion: 2,
      ownerKeyHash: await roomOwnerKeyHash(ownerKey),
    }
    const result = await stub(env, inviteCode).fetch(internal('/internal/v2/create', { method: 'POST', body: JSON.stringify(meta) }))
    if (result.status === 409) continue
    if (!result.ok) return result
    const payload = await result.json() as { room: RoomV2Model; player: { id: string; nickname: string } }
    return sessionResponse(request, env, payload.room, payload.player, ownerKey, undefined, input.seatProtocol === 1 ? 'gm' : undefined, input.seatProtocol === 1 ? 1 : undefined)
  }
  return response({ code: 'INVITE_COLLISION' }, 503)
}

async function join(request: Request, env: RoomV2Env): Promise<Response> {
  if (roomV2RateLimited(request)) return response({ code: 'RATE_LIMITED' }, 429)
  let input: Record<string, unknown>
  try { input = await request.json() as Record<string, unknown> } catch { return response({ code: 'VALIDATION_ERROR' }, 400) }
  const inviteCode = text(input.invite_code ?? input.inviteCode, 6).toUpperCase()
  const nickname = text(input.nickname, 24)
  if (!/^[A-Z0-9]{6}$/.test(inviteCode) || !nickname) return response({ code: 'VALIDATION_ERROR' }, 400)
  let seat: RoomSeatId | undefined
  try { if (input.seat !== undefined) seat = parseRoomSeatId(input.seat) } catch { return response({ code: 'INVALID_SEAT', message: '请选择有效席位' }, 400) }
  const ownerKey = request.headers.get('X-Room-Owner-Key') ?? ''
  const result = await stub(env, inviteCode).fetch(internal('/internal/v2/join', { method: 'POST', body: JSON.stringify({ playerId: crypto.randomUUID(), nickname, ...(input.seatProtocol === 1 || seat ? { seatProtocol: 1 } : {}), ...(seat ? { seat } : {}), ...(/^[a-f0-9]{64}$/.test(ownerKey) ? { ownerKey } : {}) }) }))
  if (!result.ok) return result
  const payload = await result.json() as { room: RoomV2Model; player: { id: string; nickname: string } }
  return sessionResponse(request, env, payload.room, payload.player, undefined, undefined, seat, input.seatProtocol === 1 || seat ? 1 : undefined)
}

function restoreState(value: unknown, options?: { skipInvalid?: boolean }): { name: string; fear: number; automation: RoomAutomationSettings; permissions: RoomPermissions; characterBindings: Record<string, string>; statuses: NonNullable<RoomV2Model['statuses']>; statusDefs: RoomStatusDef[]; enemies: RoomEnemyTemplate[]; sceneActive: boolean; spotlightTokenId: string | null; characterActions: NonNullable<RoomV2Model['characterActions']>; xCard: RoomV2Model['xCard']; dice: DiceRollRecord[]; clocks: RoomV2Model['clocks']; map: RoomMap; maps?: RoomMapEntry[]; activeMapId?: string; tokenLibrary?: RoomTokenAsset[]; characters: Array<{ sheet: CharacterSheetJson; resources: CharacterResources; position: number }>; warnings: string[] } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_BACKUP')
  const backup = value as { schemaVersion?: unknown; room?: unknown; characters?: unknown }
  if (backup.schemaVersion !== 2 || !backup.room || typeof backup.room !== 'object' || !Array.isArray(backup.characters)) throw new Error('INVALID_BACKUP')
  const room = backup.room as Partial<RoomV2Model>
  if (!Array.isArray(room.characters) || !room.fear || !Number.isFinite(room.fear.value) || (room.dice !== undefined && !Array.isArray(room.dice)) || (room.xCard !== undefined && (!room.xCard || typeof room.xCard.active !== 'boolean')) || backup.characters.length > 100) throw new Error('INVALID_BACKUP')
  const summaries = new Map(room.characters.map(summary => [summary.name, summary]))
  const characters = backup.characters.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('INVALID_BACKUP')
    const item = entry as { name?: unknown; sheet?: unknown }
    const sheetWithView = item.sheet && typeof item.sheet === 'object' && 'desktopView' in item.sheet && item.sheet.desktopView !== undefined
    const delivery = validateCharacterDelivery({ schemaVersion: sheetWithView ? 2 : 1, sheet: item.sheet })
    const summary = summaries.get(delivery.sheet.name.trim())
    if (!summary || !summary.resources || !Array.isArray(summary.resources.hp) || !Array.isArray(summary.resources.stress) || !Array.isArray(summary.resources.armor)) throw new Error('INVALID_BACKUP')
    const resources = summary.resources
    if (resources.hp.some(mark => typeof mark !== 'boolean') || resources.stress.some(mark => typeof mark !== 'boolean') || resources.armor.some(mark => typeof mark !== 'boolean') || !Number.isInteger(resources.hope) || !Number.isInteger(resources.hopeMax) || resources.hope < 0 || resources.hope > resources.hopeMax) throw new Error('INVALID_BACKUP')
    if (resources.indicators !== undefined && (!Array.isArray(resources.indicators) || resources.indicators.length > 6 || new Set(resources.indicators.map(item => item?.id)).size !== resources.indicators.length || resources.indicators.some(item => !item || typeof item.id !== 'string' || !/^[\w-]{1,128}$/.test(item.id) || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 32 || !Number.isSafeInteger(item.value) || item.value < 1 || item.value > 999))) throw new Error('INVALID_BACKUP')
    const initial = resourcesFromSheet(delivery.sheet)
    if (resources.hp.length !== initial.hp.length && resources.hp.length !== (delivery.sheet.hp as boolean[]).length) throw new Error('INVALID_BACKUP')
    if (resources.stress.length !== initial.stress.length && resources.stress.length !== (delivery.sheet.stress as boolean[]).length) throw new Error('INVALID_BACKUP')
    if (resources.armor.length !== initial.armor.length && resources.armor.length !== (delivery.sheet.armorBoxes as boolean[]).length) throw new Error('INVALID_BACKUP')
    return { sheet: delivery.sheet, resources, position: Number.isSafeInteger(summary.position) ? summary.position : index }
  })
  const dice = room.dice ?? []
  if (dice.some(roll => !roll || typeof roll !== 'object' || typeof roll.id !== 'string' || typeof roll.actor_name !== 'string' || typeof roll.normalized_formula !== 'string' || !Array.isArray(roll.results))) throw new Error('INVALID_BACKUP')
  const clocks = room.clocks ?? []
  if (!Array.isArray(clocks) || clocks.length > 20 || new Set(clocks.map(clock => clock?.id)).size !== clocks.length || clocks.some(clock => !clock || typeof clock.id !== 'string' || !/^[\w-]{1,128}$/.test(clock.id) || typeof clock.name !== 'string' || !clock.name.trim() || clock.name.length > 60 || !Number.isSafeInteger(clock.max) || clock.max < 2 || clock.max > 12 || !Number.isSafeInteger(clock.value) || clock.value < 0 || clock.value > clock.max)) throw new Error('INVALID_BACKUP')
  if (room.statuses !== undefined && !Array.isArray(room.statuses)) throw new Error('INVALID_BACKUP')
  const warnings: string[] = []
  const rawStatuses = (room.statuses ?? []).map(validateActorStatus)
  if (rawStatuses.length > 200 || new Set(rawStatuses.map(status => status.id)).size !== rawStatuses.length) throw new Error('INVALID_BACKUP')
  const issues: string[] = []
  const actorCounts = new Map<string, number>()
  const statuses: ReturnType<typeof validateActorStatus>[] = []
  for (const status of rawStatuses) {
    if (status.actorKey.startsWith('pc:') && !characters.some(character => character.sheet.name === status.actorKey.slice(3))) {
      issues.push(`孤儿状态「${status.label}」（目标角色【${status.actorKey.slice(3)}】已不存在）`)
      continue
    }
    const count = actorCounts.get(status.actorKey) ?? 0
    if (count >= 24) {
      issues.push(`超出上限的状态「${status.label}」（${status.actorKey} 超过 24 条）`)
      continue
    }
    actorCounts.set(status.actorKey, count + 1)
    statuses.push(status)
  }
  if (issues.length > 0) {
    if (!options?.skipInvalid) throw new BackupNeedsConfirmationError(issues)
    warnings.push(...issues.map(issue => `已跳过${issue}`))
  }
  const statusDefs = room.statusDefs === undefined ? [] : validateRoomStatusDefs(sanitizeLegacyStatusDefs(room.statusDefs, warnings))
  if (room.enemies !== undefined && (!Array.isArray(room.enemies) || room.enemies.length > MAX_ROOM_ENEMIES)) throw new Error('INVALID_BACKUP')
  const enemies = (room.enemies ?? []).map(validateRoomEnemyTemplate)
  if (new Set(enemies.map(item => item.id)).size !== enemies.length) throw new Error('INVALID_BACKUP')
  const parsedMap = parseRoomMap(room.map)
  const tokenIds = new Set(parsedMap.tokens.map(token => token.id))
  const map = parsedMap.groundVfx?.some(item => item.geometry.kind === 'token_line' && (!tokenIds.has(item.geometry.fromTokenId) || !tokenIds.has(item.geometry.toTokenId)))
    ? { ...parsedMap, groundVfx: parsedMap.groundVfx.filter(item => item.geometry.kind !== 'token_line' || (tokenIds.has(item.geometry.fromTokenId) && tokenIds.has(item.geometry.toTokenId))) }
    : parsedMap
  let maps: RoomMapEntry[] | undefined
  let activeMapId: string | undefined
  if (room.maps !== undefined) {
    if (!Array.isArray(room.maps) || room.maps.length === 0 || room.maps.length > MAX_ROOM_MAPS) throw new Error('INVALID_BACKUP')
    maps = room.maps.map(parseRoomMapEntry)
    if (new Set(maps.map(item => item.id)).size !== maps.length) throw new Error('INVALID_BACKUP')
    activeMapId = typeof room.activeMapId === 'string' && maps.some(item => item.id === room.activeMapId) ? room.activeMapId : maps[0].id
  }
  let tokenLibrary: RoomTokenAsset[] | undefined
  if (room.tokenLibrary !== undefined) {
    if (!Array.isArray(room.tokenLibrary) || room.tokenLibrary.length > MAX_ROOM_TOKEN_ASSETS) throw new Error('INVALID_BACKUP')
    tokenLibrary = room.tokenLibrary.map(parseRoomTokenAsset)
    if (new Set(tokenLibrary.map(item => item.id)).size !== tokenLibrary.length) throw new Error('INVALID_BACKUP')
  }
  const sceneActive = typeof room.sceneActive === 'boolean' ? room.sceneActive : false
  const spotlightTokenId = typeof room.spotlightTokenId === 'string' && map.tokens.some(token => token.id === room.spotlightTokenId) ? room.spotlightTokenId : null
  const characterActions = Object.fromEntries(Object.entries(room.characterActions ?? {}).filter(([name]) => characters.some(item => item.sheet.name === name)).map(([name, actions]) => [name, validateActionPackJson(sanitizeLegacyActions(name, actions, warnings))]))
  return { name: text(room.name, 60) || 'Restored Room', fear: Math.max(0, Math.min(12, Math.floor(room.fear.value))), automation: normalizeRoomAutomation(room.automation), permissions: normalizeRoomPermissions(room.permissions), characterBindings: {}, statuses, statusDefs, enemies, sceneActive, spotlightTokenId, characterActions, xCard: { active: room.xCard?.active ?? false, updatedAt: typeof room.xCard?.updatedAt === 'string' ? room.xCard.updatedAt : null }, dice: dice.slice(-50), clocks, map, ...(maps ? { maps, activeMapId } : {}), ...(tokenLibrary ? { tokenLibrary } : {}), characters, warnings }
}

async function restore(request: Request, env: RoomV2Env): Promise<Response> {
  if (roomV2RateLimited(request)) return response({ code: 'RATE_LIMITED' }, 429)
  const body = await request.text()
  if (new TextEncoder().encode(body).byteLength > 8 * 1024 * 1024) return response({ code: 'INVALID_BACKUP' }, 413)
  let input: { nickname?: unknown; backup?: unknown; skipInvalid?: unknown; seatProtocol?: unknown }; let state: ReturnType<typeof restoreState>
  try {
    input = JSON.parse(body) as typeof input
    state = restoreState(input.backup, { skipInvalid: input.skipInvalid === true })
  } catch (error) {
    if (error instanceof BackupNeedsConfirmationError) return response({ code: 'BACKUP_NEEDS_CONFIRMATION', issues: error.issues }, 422)
    return response({ code: 'INVALID_BACKUP' }, 400)
  }
  const nickname = text(input.nickname, 24)
  if (!nickname) return response({ code: 'VALIDATION_ERROR' }, 400)
  const { warnings, ...persistedState } = state
  for (let attempt = 0; attempt < 8; attempt++) {
    const inviteCode = code(); const player = { id: crypto.randomUUID(), nickname }; const ownerKey = newRoomOwnerKey()
    const meta: StoredMeta = { roomId: crypto.randomUUID(), name: persistedState.name, inviteCode, createdAt: new Date().toISOString(), expiresAt: NO_EXPIRY, players: [player], protocolVersion: 2, ownerKeyHash: await roomOwnerKeyHash(ownerKey) }
    const result = await stub(env, inviteCode).fetch(internal('/internal/v2/restore', { method: 'POST', body: JSON.stringify({ meta, state: persistedState }) }))
    if (result.status === 409) continue
    if (!result.ok) return result
    const payload = await result.json() as { room: RoomV2Model; player: { id: string; nickname: string } }
    return sessionResponse(request, env, payload.room, payload.player, ownerKey, warnings, input.seatProtocol === 1 ? 'gm' : undefined, input.seatProtocol === 1 ? 1 : undefined)
  }
  return response({ code: 'INVITE_COLLISION' }, 503)
}

export async function routeRoomV2(request: Request, env: RoomV2Env): Promise<Response | null> {
  const url = new URL(request.url)
  if (!url.pathname.startsWith('/api/v2/rooms')) return null
  const origin = request.headers.get('Origin')
  if (origin && env.ALLOWED_ORIGIN && origin !== env.ALLOWED_ORIGIN) return response({ code: 'ORIGIN_NOT_ALLOWED' }, 403)
  const cors = corsFor(origin, 'GET, POST, DELETE, OPTIONS', 'Content-Type, Authorization, Idempotency-Key, X-Room-Owner-Key')
  if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }))
  if (request.method !== 'GET' && request.method !== 'POST' && request.method !== 'DELETE') return cors(response({ code: 'METHOD_NOT_ALLOWED' }, 405))
  let result: Response
  if (url.pathname === '/api/v2/rooms' && request.method === 'POST') result = await create(request, env)
  else if (url.pathname === '/api/v2/rooms/join' && request.method === 'POST') result = await join(request, env)
  else if (url.pathname === '/api/v2/rooms/restore' && request.method === 'POST') result = await restore(request, env)
  else {
    const match = url.pathname.match(/^\/api\/v2\/rooms\/([A-Z0-9]{6})(\/.*)?$/i)
    if (!match) return cors(response({ code: 'NOT_FOUND' }, 404))
    const inviteCode = match[1].toUpperCase()
    const tail = match[2] ?? ''
    const token = url.searchParams.get('token')
    const headers = new Headers({ Authorization: token ? `Bearer ${token}` : request.headers.get('authorization') ?? '' })
    if (tail === '' && request.method === 'DELETE') headers.set('X-Room-Owner-Key', request.headers.get('X-Room-Owner-Key') ?? '')
    if (tail === '/ws' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      return stub(env, inviteCode).fetch(internal(`/internal/v2/ws?${url.searchParams.toString()}`, { headers: request.headers }))
    }
    if (tail === '' && request.method === 'DELETE') result = await stub(env, inviteCode).fetch(internal('/internal/v2/delete', { method: 'DELETE', headers }))
    else if (tail === '/seats' && request.method === 'GET') result = await stub(env, inviteCode).fetch(internal('/internal/v2/seats'))
    else if (tail === '/snapshot' && request.method === 'GET') result = await stub(env, inviteCode).fetch(internal('/internal/v2/snapshot', { headers }))
    else if (tail === '/export' && request.method === 'GET') result = await stub(env, inviteCode).fetch(internal('/internal/v2/export', { headers }))
    else if (tail.startsWith('/characters/') && request.method === 'GET') result = await stub(env, inviteCode).fetch(internal(`/internal/v2${tail}?${url.searchParams.toString()}`, { headers }))
    else result = response({ code: 'NOT_FOUND' }, 404)
  }
  return cors(result)
}
