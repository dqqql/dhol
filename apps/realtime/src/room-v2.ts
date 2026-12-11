import { DurableObject } from 'cloudflare:workers'
import { MAP_MESSAGE_BYTES, MAP_OVERLAY_MESSAGE_BYTES, MAX_ACTION_PACK_BYTES, parseMutationCommand, parseSyncRequest, utf8Bytes, type CharacterSheetJson, type MutationError, type RoomEvent, type RoomSnapshot, type RoomSynced } from '@dhgc/shared/desktop'
import { CommandFailure, RoomV2Commands } from './room-v2-commands'
import { verifyRoomV2Session, type RoomV2Session } from './room-v2-session'
import { roomOwnerKeyHash } from './room-owner-key'
import { effectiveGmId, RoomV2Storage, type StoredMeta } from './room-v2-storage'
import type { AdminHubDurableObject } from './admin-hub'

export interface RoomV2Env {
  ROOMS_V2: DurableObjectNamespace<RoomV2DurableObject>
  ADMIN_HUB?: DurableObjectNamespace<AdminHubDurableObject>
  ADMIN_SECRET?: string
  SESSION_SECRET: string
  ALLOWED_ORIGIN?: string
  CHARACTER_INGEST_ORIGINS?: string
  ROOM_BENCHMARK_TIMING?: string
}

function json(body: unknown, status = 200): Response { return Response.json(body, { status }) }

export class RoomV2DurableObject extends DurableObject<RoomV2Env> {
  private readonly db: RoomV2Storage
  private readonly commands: RoomV2Commands

  constructor(ctx: DurableObjectState, env: RoomV2Env) {
    super(ctx, env)
    this.db = new RoomV2Storage(ctx.storage)
    this.commands = new RoomV2Commands(this.db, event => { this.broadcast(event); if (event.type === 'character.replaced' || event.type === 'character.deleted') this.reportAdminHub() }, {
      onlineMembers: () => this.onlineMembers(),
      onRollMetric: metric => console.log(JSON.stringify({ type: 'room_v2_roll_metric', ...metric })),
      onMapMetric: metric => console.log(JSON.stringify({ type: 'room_v2_map_metric', ...metric })),
    })
    if (typeof ctx.setWebSocketAutoResponse === 'function' && typeof WebSocketRequestResponsePair === 'function') {
      ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    }
    ctx.blockConcurrencyWhile(async () => { this.db.initialize() })
  }

  private reportAdminHub(memberDelta = 0, deleted = false, roomMeta?: StoredMeta, excludeOnline?: WebSocket): void {
    const binding = this.env.ADMIN_HUB
    if (!binding) return
    const task = Promise.resolve().then(async () => {
      const meta = roomMeta ?? this.db.meta()
      if (!meta) return
      const characterCount = deleted ? 0 : this.ctx.storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM panel_v2_characters').one().count
      const report = { inviteCode: meta.inviteCode, roomId: meta.roomId, name: meta.name, createdAt: meta.createdAt,
        memberCount: meta.players.length, memberDelta, onlineCount: deleted ? 0 : this.onlineMembers(excludeOnline).size, characterCount, deleted }
      await binding.get(binding.idFromName('global')).fetch(new Request('https://admin.internal/internal/admin-hub/report', { method: 'POST', body: JSON.stringify(report) }))
    }).catch(() => undefined)
    try { this.ctx.waitUntil(task) } catch { /* admin reporting cannot interrupt room operations */ }
  }

  private onlineMembers(exclude?: WebSocket): Map<string, string> {
    const online = new Map<string, string>()
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === exclude) continue
      const session = socket.deserializeAttachment() as RoomV2Session | null
      if (session?.playerId) online.set(session.playerId, session.nickname)
    }
    return online
  }

  private members(exclude?: WebSocket): NonNullable<ReturnType<RoomV2Storage['snapshot']>>['room']['members'] {
    const meta = this.db.meta()
    if (!meta) return []
    const online = this.onlineMembers(exclude)
    const gmId = effectiveGmId(meta)
    const creator = meta.players[0]
    const members = creator ? [{ id: creator.id, nickname: online.get(creator.id) ?? creator.nickname, online: online.has(creator.id) }] : []
    members.push(...[...online].filter(([id]) => id !== creator?.id).map(([id, nickname]) => ({ id, nickname, online: true })))
    if (gmId && !online.has(gmId) && gmId !== creator?.id) members.push({ id: gmId, nickname: meta.gmNickname ?? 'GM', online: false })
    return members
  }

  private snapshot(actor: string, pendingRequestIds: string[], includeMap = true): ReturnType<RoomV2Storage['snapshot']> {
    const data = this.db.snapshot(actor, pendingRequestIds, undefined, includeMap)
    if (data) data.room.members = this.members()
    return data
  }

  private async session(request: Request): Promise<RoomV2Session | null> {
    const url = new URL(request.url)
    const authorization = request.headers.get('authorization')
    const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
    const token = bearer ?? url.searchParams.get('token') ?? ''
    const session = await verifyRoomV2Session(this.env.SESSION_SECRET, token)
    if (!session) return null
    const access = this.db.sessionAccess(session.playerId)
    if (!access || session.roomId !== access.roomId || session.inviteCode !== access.inviteCode) return null
    return session
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/internal/v2/create' && request.method === 'POST') {
      const meta = await request.json() as StoredMeta
      if (!this.db.create(meta)) return json({ code: 'INVITE_COLLISION' }, 409)
      this.reportAdminHub()
      return json({ room: this.snapshot('', [])!.room, player: meta.players[0] })
    }
    if (url.pathname === '/internal/v2/restore' && request.method === 'POST') {
      const input = await request.json() as { meta: StoredMeta; state: Parameters<RoomV2Storage['restore']>[1] }
      if (!this.db.restore(input.meta, input.state)) return json({ code: 'INVITE_COLLISION' }, 409)
      this.reportAdminHub()
      return json({ room: this.snapshot('', [])!.room, player: input.meta.players[0] })
    }
    if (url.pathname === '/internal/v2/join' && request.method === 'POST') {
      const input = await request.json() as { playerId: string; nickname: string; ownerKey?: string }
      const meta = this.db.meta()
      if (!meta) return json({ code: 'ROOM_NOT_FOUND' }, 404)
      // Keep only the creator in persisted room metadata. Previous joins remain valid
      // through their signed sessions, while repeat joins no longer grow the room record.
      const isOwner = Boolean(meta.ownerKeyHash && input.ownerKey && /^[a-f0-9]{64}$/.test(input.ownerKey) &&
        await roomOwnerKeyHash(input.ownerKey) === meta.ownerKeyHash && meta.players[0])
      const player = isOwner ? { id: meta.players[0].id, nickname: input.nickname } : { id: input.playerId, nickname: input.nickname }
      if (meta.players.length > 1 || (isOwner && meta.players[0].nickname !== input.nickname)) {
        this.db.updateMeta({ ...meta, players: [isOwner ? player : meta.players[0]], ...(isOwner && (!meta.gmId || meta.gmId === meta.players[0].id) ? { gmNickname: input.nickname } : {}) })
      }
      this.reportAdminHub(isOwner ? 0 : 1)
      return json({ room: this.snapshot('', [])!.room, player })
    }
    if (url.pathname === '/internal/v2/admin-delete' && request.method === 'DELETE') {
      if (!this.env.ADMIN_SECRET || request.headers.get('X-Admin-Secret') !== this.env.ADMIN_SECRET) return json({ code: 'UNAUTHORIZED' }, 401)
      const meta = this.db.meta()
      if (!meta) return json({ code: 'ROOM_NOT_FOUND' }, 404)
      try { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll() } catch { return json({ code: 'PERSISTENCE_FAILED' }, 503) }
      this.db.resetAfterDelete()
      for (const socket of this.ctx.getWebSockets()) socket.close(1008, 'Room deleted')
      this.reportAdminHub(0, true, meta)
      return json({ ok: true, roomId: meta.roomId })
    }
    if (url.pathname === '/internal/v2/replace' && request.method === 'POST') {
      const meta = this.db.meta()
      if (!meta) return json({ code: 'ROOM_NOT_FOUND' }, 404)
      const input = await request.json() as { requestId: string; sheet: CharacterSheetJson }
      try {
        const result = await this.commands.replace('delivery', input.requestId, input.sheet)
        return json({ ok: true, action: result.action, name: input.sheet.name.trim(), generation: result.ack.seq, seq: result.ack.seq })
      } catch (error) {
        if (error instanceof CommandFailure && error.code === 'ROOM_EXPIRED') return json({ code: 'ROOM_EXPIRED' }, 410)
        if (error instanceof CommandFailure && error.code === 'REQUEST_ID_REUSED') return json({ code: 'INVALID_CHARACTER' }, 409)
        return json({ code: 'PERSISTENCE_FAILED' }, 503)
      }
    }
    const session = await this.session(request)
    if (!session) return json({ code: 'UNAUTHORIZED' }, 401)
    if (url.pathname === '/internal/v2/delete' && request.method === 'DELETE') {
      const meta = this.db.meta()
      if (!meta) return json({ code: 'ROOM_NOT_FOUND' }, 404)
      let ownerKeyAuthorized = false
      if (meta.ownerKeyHash) {
        const ownerKey = request.headers.get('X-Room-Owner-Key') ?? ''
        ownerKeyAuthorized = Boolean(/^[a-f0-9]{64}$/.test(ownerKey) && meta.players[0]?.nickname === session.nickname && await roomOwnerKeyHash(ownerKey) === meta.ownerKeyHash)
      }
      if (session.playerId !== effectiveGmId(meta) && !ownerKeyAuthorized) return json({ code: 'ROOM_DELETE_FORBIDDEN' }, 403)
      try {
        await this.ctx.storage.deleteAlarm()
        await this.ctx.storage.deleteAll()
      } catch {
        return json({ code: 'PERSISTENCE_FAILED' }, 503)
      }
      this.db.resetAfterDelete()
      for (const socket of this.ctx.getWebSockets()) socket.close(1008, 'Room deleted')
      this.reportAdminHub(0, true, meta)
      return json({ ok: true })
    }
    if (url.pathname === '/internal/v2/ws' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair()
      const [client, server] = Object.values(pair) as [WebSocket, WebSocket]
      server.serializeAttachment(session)
      this.ctx.acceptWebSocket(server, [`player:${session.playerId}`])
      this.reportAdminHub()
      this.broadcastPresence(server)
      return new Response(null, { status: 101, webSocket: client })
    }
    if (url.pathname === '/internal/v2/snapshot' && request.method === 'GET') return json(this.snapshot(session.playerId, []))
    if (url.pathname === '/internal/v2/export' && request.method === 'GET') return json(this.db.export(session.playerId))
    const characterMatch = url.pathname.match(/^\/internal\/v2\/characters\/([^/]+)$/)
    if (characterMatch && request.method === 'GET') {
      let name: string
      try { name = decodeURIComponent(characterMatch[1]) } catch { return json({ code: 'INVALID_CHARACTER' }, 400) }
      const item = this.db.sheet(name)
      if (!item) return json({ code: 'CHARACTER_NOT_FOUND' }, 404)
      const generation = Number(url.searchParams.get('generation'))
      if (generation !== item.generation) return json({ code: 'CHARACTER_REPLACED', generation: item.generation }, 409)
      return json(item)
    }
    return json({ code: 'NOT_FOUND' }, 404)
  }

  private send(socket: WebSocket, value: unknown): void { socket.send(JSON.stringify(value)) }

  private sendSnapshot(socket: WebSocket, session: RoomV2Session, pendingRequestIds: string[]): void {
    const data = this.snapshot(session.playerId, pendingRequestIds)
    if (!data) return
    const message: RoomSnapshot = { type: 'room.snapshot', protocolVersion: 2, ...data }
    this.send(socket, message)
  }

  private broadcast(event: RoomEvent): void {
    const filterEvent = (item: RoomEvent, gm: boolean): RoomEvent => {
      if (gm) return item
      if (item.type === 'status.changed') return { ...item, statuses: item.statuses.filter(status => status.visibility !== 'gm_only') }
      if (item.type === 'dice.rolled' || item.type === 'character.resourcesChanged') return { ...item, ...(item.statuses ? { statuses: item.statuses.filter(status => status.visibility !== 'gm_only') } : {}) }
      if (item.type === 'room.batched') return { ...item, events: item.events.map(inner => filterEvent(inner, gm)) }
      return item
    }
    const mapEvent = event.type.startsWith('map.')
    let legacyMessage: string | undefined
    for (const socket of this.ctx.getWebSockets()) {
      try {
        if (mapEvent && !(socket.deserializeAttachment() as (RoomV2Session & { mapEvents?: true }) | null)?.mapEvents) {
          // Older tabs can advance their sequence with a snapshot instead of an unknown event.
          legacyMessage ??= JSON.stringify({ type: 'room.snapshot', protocolVersion: 2, ...this.snapshot('', [], false) })
          socket.send(legacyMessage)
        } else {
          const session = socket.deserializeAttachment() as RoomV2Session | null
          const meta = this.db.meta()
          socket.send(JSON.stringify(filterEvent(event, Boolean(meta && session?.playerId === effectiveGmId(meta)))))
        }
      } catch { /* closed socket */ }
    }
    if (event.type === 'room.gmChanged' || event.type === 'room.batched' && event.events.some(inner => inner.type === 'room.gmChanged')) this.broadcastPresence()
  }

  private broadcastPresence(excludeRecipient?: WebSocket, excludeOnline?: WebSocket): void {
    if (!this.db.meta()) return
    const message = JSON.stringify({
      type: 'room.presence', protocolVersion: 2,
      members: this.members(excludeOnline),
    })
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === excludeRecipient) continue
      try { socket.send(message) } catch { /* closed socket */ }
    }
  }

  async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void> {
    if (data === 'ping') { socket.send('pong'); return }
    const receivedAtMs = performance.now()
    const session = socket.deserializeAttachment() as (RoomV2Session & { mapEvents?: true }) | null
    if (!session || session.exp <= Date.now() / 1000) { socket.close(1008, 'Session expired'); return }
    const access = this.db.sessionAccess(session.playerId)
    if (!access || session.roomId !== access.roomId || session.inviteCode !== access.inviteCode) { socket.close(1008, 'Session expired'); return }
    const messageLength = typeof data === 'string' ? utf8Bytes(data) : data.byteLength
    if (messageLength > MAP_OVERLAY_MESSAGE_BYTES) {
      this.send(socket, { type: 'operation.error', requestId: '', code: 'INVALID_COMMAND', message: '消息超过大小限制' })
      return
    }
    let input: unknown
    try { input = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)) }
    catch { this.send(socket, { type: 'operation.error', requestId: '', code: 'INVALID_COMMAND', message: '无效 JSON' }); return }
    const type = typeof input === 'object' && input !== null && 'type' in input ? input.type : undefined
    const isOverlay = type === 'map.overlay.set'
    const maxMessageBytes = isOverlay
      ? MAP_OVERLAY_MESSAGE_BYTES
      : type === 'character.saveActions'
        ? Math.max(64 * 1024, MAX_ACTION_PACK_BYTES + 4 * 1024)
        : 64 * 1024
    if (messageLength > maxMessageBytes) {
      this.send(socket, { type: 'operation.error', requestId: '', code: 'INVALID_COMMAND', message: '消息超过大小限制' })
      return
    }
    if (type === 'room.sync') {
      try {
        const sync = parseSyncRequest(input)
        if (sync.mapEvents && !session.mapEvents) socket.serializeAttachment({ ...session, mapEvents: true })
        const metaRow = this.db.metaRow()
        if (metaRow && sync.mapEvents === true && sync.afterSeq > 0 && metaRow.seq === sync.afterSeq) {
          const ackedRequestIds = this.db.receipts(session.playerId, sync.pendingRequestIds)
            .filter(receipt => receipt.seq <= metaRow.seq)
            .map(receipt => receipt.requestId)
          const synced: RoomSynced = { type: 'room.synced', protocolVersion: 2, seq: metaRow.seq, ackedRequestIds }
          this.send(socket, synced)
        } else {
          this.sendSnapshot(socket, session, sync.pendingRequestIds)
        }
      }
      catch { this.send(socket, { type: 'operation.error', requestId: '', code: 'INVALID_COMMAND', message: '同步请求无效' }) }
      return
    }
    const requestId = typeof input === 'object' && input !== null && 'requestId' in input && typeof input.requestId === 'string' && /^[\w-]{1,128}$/.test(input.requestId) ? input.requestId : ''
    try {
      const isMap = typeof type === 'string' && type.startsWith('map.')
      const requestBytes = isMap ? (typeof data === 'string' ? utf8Bytes(data) : data.byteLength) : undefined
      if (requestBytes !== undefined && requestBytes > (isOverlay ? MAP_OVERLAY_MESSAGE_BYTES : MAP_MESSAGE_BYTES)) {
        throw new CommandFailure('INVALID_COMMAND', '地图消息超过大小限制')
      }
      const command = parseMutationCommand(input)
      let queueMs: number | undefined
      const onMetric = this.env.ROOM_BENCHMARK_TIMING === 'true' ? (metric: { queueMs: number }) => { queueMs = metric.queueMs } : undefined
      const result = await this.commands.mutate(session.playerId, session.nickname, command, { receivedAtMs, requestBytes, onMetric })
      this.send(socket, queueMs === undefined ? result.ack : { ...result.ack, queueMs })
    } catch (error) {
      const code: MutationError['code'] = error instanceof CommandFailure ? error.code : 'INVALID_COMMAND'
      this.send(socket, { type: 'operation.error', requestId, code, message: error instanceof Error ? error.message : '命令无效' })
    }
  }

  async webSocketClose(socket: WebSocket, code: number, reason: string): Promise<void> {
    try { socket.close(code, reason) } catch { /* already closed */ }
    this.broadcastPresence(socket, socket)
    this.reportAdminHub(0, false, undefined, socket)
  }
  async webSocketError(socket: WebSocket): Promise<void> {
    try { socket.close(1011, 'Socket error') } catch { /* already closed */ }
    this.broadcastPresence(socket, socket)
    this.reportAdminHub(0, false, undefined, socket)
  }

  async alarm(): Promise<void> {
    // Existing rooms may still have an alarm from the old three-day policy.
    await this.ctx.storage.deleteAlarm()
  }
}
