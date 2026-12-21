import { DurableObject } from 'cloudflare:workers'
import { MAP_MESSAGE_BYTES, MAP_OVERLAY_MESSAGE_BYTES, MAX_ACTION_PACK_BYTES, normalizeRoomAutomation, parseMutationCommand, parseSyncRequest, parseVfxPlayRequest, utf8Bytes, type CharacterSheetJson, type MutationError, type NormalizedEnemyDelivery, type RoomEvent, type RoomSnapshot, type RoomSynced, type VfxPlayMessage } from '@dhgc/shared/desktop'
import { CommandFailure, RoomV2Commands } from './room-v2-commands'
import { secretMatches, verifyRoomV2Session, type RoomV2Session } from './room-v2-session'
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
  RELEASE_ASSETS?: R2Bucket
  RELEASE_ROUTING_ENABLED?: string
}

function json(body: unknown, status = 200): Response { return Response.json(body, { status }) }

function isGmOnlyEvent(event: RoomEvent): boolean {
  return event.type === 'enemy.upserted' || event.type === 'enemy.deleted'
}

function eventForPlayers(event: RoomEvent): RoomEvent {
  if (event.type === 'room.batched') {
    const filtered = event.events.filter(inner => !isGmOnlyEvent(inner)).map(eventForPlayers)
    return filtered.length !== event.events.length || filtered.some((item, index) => item !== event.events[index])
      ? { ...event, events: filtered }
      : event
  }
  if (event.type === 'room.gmChanged' && event.enemies !== undefined) {
    const rest = { ...event }
    delete rest.enemies
    if ('statuses' in rest && rest.statuses?.some(status => status.visibility === 'gm_only')) {
      return { ...rest, statuses: rest.statuses.filter(status => status.visibility !== 'gm_only') }
    }
    return rest
  }
  if ('statuses' in event &&
    event.statuses?.some(status => status.visibility === 'gm_only')) {
    return { ...event, statuses: event.statuses.filter(status => status.visibility !== 'gm_only') }
  }
  return event
}

export class RoomV2DurableObject extends DurableObject<RoomV2Env> {
  private lastVfxSweep = 0
  private readonly vfxRate = new Map<string, { windowStart: number; count: number }>()
  private readonly db: RoomV2Storage
  private readonly commands: RoomV2Commands
  private adminReport?: { state: string; pending: Promise<void> }
  private betaCache?: { code: string; enabled: boolean; checkedAt: number }
  private betaEnabled = false

  constructor(ctx: DurableObjectState, env: RoomV2Env) {
    super(ctx, env)
    this.db = new RoomV2Storage(ctx.storage)
    this.commands = new RoomV2Commands(this.db, (event, actorId) => {
      this.broadcast(event, actorId)
      if (event.type === 'character.deleted' ||
        event.type === 'room.batched' && event.events.some(item => item.type === 'character.deleted')) this.reportAdminHub()
    }, {
      onlineMembers: () => this.onlineMembers(),
      betaFeaturesEnabled: () => this.betaEnabled,
      onRollMetric: metric => console.log(JSON.stringify({ type: 'room_v2_roll_metric', ...metric })),
      onMapMetric: metric => console.log(JSON.stringify({ type: 'room_v2_map_metric', ...metric })),
    })
    if (typeof ctx.setWebSocketAutoResponse === 'function' && typeof WebSocketRequestResponsePair === 'function') {
      ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    }
    ctx.blockConcurrencyWhile(async () => { this.db.initialize() })
  }

  private reportAdminHub(memberDelta = 0, deleted = false, roomMeta?: StoredMeta, excludeOnline?: WebSocket): Promise<void> | undefined {
    const binding = this.env.ADMIN_HUB
    if (!binding) return
    const task = Promise.resolve().then(() => {
      const meta = roomMeta ?? this.db.meta()
      if (!meta) return
      const characterCount = deleted ? 0 : this.ctx.storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM panel_v2_characters').one().count
      const report = { inviteCode: meta.inviteCode, roomId: meta.roomId, name: meta.name, createdAt: meta.createdAt,
        memberCount: meta.players.length, onlineCount: deleted ? 0 : this.onlineMembers(excludeOnline).size, characterCount, deleted }
      const state = JSON.stringify(report)
      if (!memberDelta && this.adminReport?.state === state) return this.adminReport.pending
      const pending = (this.adminReport?.pending ?? Promise.resolve()).then(async () => {
        const result = await binding.getByName('global').fetch(new Request('https://admin.internal/internal/admin-hub/report', {
          method: 'POST', body: memberDelta ? JSON.stringify({ ...report, memberDelta }) : state,
        }))
        if (!result.ok) throw new Error('Admin room report rejected')
      }).catch(() => { if (this.adminReport?.pending === pending) this.adminReport = undefined })
      this.adminReport = { state, pending }
      return pending
    }).catch(() => undefined)
    try { this.ctx.waitUntil(task) } catch { /* admin reporting cannot interrupt room operations */ }
    return task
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

  private members(exclude?: WebSocket): NonNullable<ReturnType<RoomV2Storage['snapshot']>>['room']['members'] | null {
    const meta = this.db.meta()
    if (!meta) return null
    const online = this.onlineMembers(exclude)
    const gmId = effectiveGmId(meta)
    const creator = meta.players[0]
    const members = creator ? [{ id: creator.id, nickname: online.get(creator.id) ?? creator.nickname, online: online.has(creator.id) }] : []
    members.push(...[...online].filter(([id]) => id !== creator?.id).map(([id, nickname]) => ({ id, nickname, online: true })))
    if (gmId && !online.has(gmId) && gmId !== creator?.id) members.push({ id: gmId, nickname: meta.gmNickname ?? 'GM', online: false })
    return members
  }

  private snapshot(actor: string, pendingRequestIds: string[]): ReturnType<RoomV2Storage['snapshot']> {
    const data = this.db.snapshot(actor, pendingRequestIds)
    if (data) data.room.members = this.members() ?? []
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

  private async deleteRoom(meta: StoredMeta, waitForReport = false): Promise<Response> {
    try {
      await this.ctx.storage.deleteAlarm()
      await this.ctx.storage.deleteAll()
    } catch { return json({ code: 'PERSISTENCE_FAILED' }, 503) }
    this.db.resetAfterDelete()
    for (const socket of this.ctx.getWebSockets()) socket.close(1008, 'Room deleted')
    const report = this.reportAdminHub(0, true, meta)
    if (waitForReport) await report
    return json({ ok: true })
  }

  private async resolveBetaEnabled(inviteCode: string, fresh = false): Promise<boolean> {
    if (!this.env?.ADMIN_HUB) {
      this.betaEnabled = true
      return true
    }
    const code = inviteCode.trim().toUpperCase()
    const now = Date.now()
    if (!fresh && this.betaCache && this.betaCache.code === code && now - this.betaCache.checkedAt < 3000) {
      this.betaEnabled = this.betaCache.enabled
      return this.betaCache.enabled
    }
    try {
      const res = await this.env.ADMIN_HUB.getByName('global').fetch(`https://admin.internal/internal/admin-hub/beta-gate/check?code=${encodeURIComponent(code)}`)
      const data = res.ok ? await res.json() as { enabled?: boolean } : null
      const enabled = Boolean(data?.enabled)
      this.betaCache = { code, enabled, checkedAt: now }
      this.betaEnabled = enabled
      return enabled
    } catch {
      return this.betaEnabled
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/internal/v2/create' && request.method === 'POST') {
      const meta = await request.json() as StoredMeta
      if (!this.db.create(meta)) return json({ code: 'INVITE_COLLISION' }, 409)
      this.reportAdminHub()
      const betaFeaturesEnabled = await this.resolveBetaEnabled(meta.inviteCode, true)
      return json({ room: { ...this.snapshot('', [])!.room, betaFeaturesEnabled }, player: meta.players[0] })
    }
    if (url.pathname === '/internal/v2/restore' && request.method === 'POST') {
      const input = await request.json() as { meta: StoredMeta; state: Parameters<RoomV2Storage['restore']>[1] }
      if (!this.db.restore(input.meta, input.state)) return json({ code: 'INVITE_COLLISION' }, 409)
      this.reportAdminHub()
      const betaFeaturesEnabled = await this.resolveBetaEnabled(input.meta.inviteCode, true)
      return json({ room: { ...this.snapshot(input.meta.players[0]?.id ?? '', [])!.room, betaFeaturesEnabled }, player: input.meta.players[0] })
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
      const betaFeaturesEnabled = await this.resolveBetaEnabled(meta.inviteCode, true)
      return json({ room: { ...this.snapshot(isOwner ? player.id : '', [])!.room, betaFeaturesEnabled }, player })
    }
    if (url.pathname === '/internal/v2/admin-delete' && request.method === 'DELETE') {
      if (!this.env.ADMIN_SECRET || !await secretMatches(request.headers.get('X-Admin-Secret') ?? '', this.env.ADMIN_SECRET)) return json({ code: 'UNAUTHORIZED' }, 401)
      const meta = this.db.meta()
      return meta ? this.deleteRoom(meta, true) : json({ code: 'ROOM_NOT_FOUND' }, 404)
    }
    if (url.pathname === '/internal/v2/replace' && request.method === 'POST') {
      const meta = this.db.meta()
      if (!meta) return json({ code: 'ROOM_NOT_FOUND' }, 404)
      const input = await request.json() as { requestId: string; sheet: CharacterSheetJson }
      try {
        const result = await this.commands.replace('delivery', input.requestId, input.sheet)
        if (result.action === 'created' && !result.duplicate) this.reportAdminHub()
        return json({ ok: true, action: result.action, name: input.sheet.name.trim(), generation: result.ack.seq, seq: result.ack.seq })
      } catch (error) {
        if (error instanceof CommandFailure && error.code === 'ROOM_EXPIRED') return json({ code: 'ROOM_EXPIRED' }, 410)
        if (error instanceof CommandFailure && error.code === 'REQUEST_ID_REUSED') return json({ code: 'INVALID_CHARACTER' }, 409)
        return json({ code: 'PERSISTENCE_FAILED' }, 503)
      }
    }
    if (url.pathname === '/internal/v2/enemies/deliver' && request.method === 'POST') {
      const meta = this.db.meta()
      if (!meta) return json({ error: '房间不存在', code: 'ROOM_NOT_FOUND' }, 404)
      const input = await request.json() as { requestId: string; enemy: NormalizedEnemyDelivery }
      try {
        const result = await this.commands.deliverEnemy('delivery', input.requestId, input.enemy)
        return json({
          ok: true,
          id: result.enemy.id,
          name: result.enemy.name,
          updated: result.updated,
          roomId: meta.roomId,
          inviteCode: meta.inviteCode,
        })
      } catch (error) {
        if (error instanceof CommandFailure && error.code === 'ROOM_EXPIRED') return json({ error: error.message, code: 'ROOM_EXPIRED' }, 410)
        if (error instanceof CommandFailure && error.code === 'REQUEST_ID_REUSED') return json({ error: error.message, code: 'REQUEST_ID_REUSED' }, 409)
        if (error instanceof CommandFailure && error.code === 'INVALID_COMMAND') return json({ error: error.message, code: 'INVALID_ENEMY' }, 400)
        return json({ error: '保存敌人失败，请重试', code: 'PERSISTENCE_FAILED' }, 503)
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
      return this.deleteRoom(meta)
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
    if (url.pathname === '/internal/v2/snapshot' && request.method === 'GET') {
      const data = this.snapshot(session.playerId, [])
      if (!data) return json(null)
      const betaFeaturesEnabled = await this.resolveBetaEnabled(session.inviteCode, true)
      return json({ ...data, room: { ...data.room, betaFeaturesEnabled } })
    }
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

  private async sendSnapshot(socket: WebSocket, session: RoomV2Session, pendingRequestIds: string[]): Promise<void> {
    const data = this.snapshot(session.playerId, pendingRequestIds)
    if (!data) return
    const betaFeaturesEnabled = await this.resolveBetaEnabled(session.inviteCode, true)
    const message: RoomSnapshot = { type: 'room.snapshot', protocolVersion: 2, ...data, room: { ...data.room, betaFeaturesEnabled } }
    this.send(socket, message)
  }

  private broadcast(event: RoomEvent, actorId?: string): void {
    const sockets = this.ctx.getWebSockets()
    const gmOnlyBroadcast = isGmOnlyEvent(event) || (event.type === 'room.batched' && event.events.length > 0 && event.events.every(isGmOnlyEvent))
    const publicEvent = sockets.length && !gmOnlyBroadcast ? eventForPlayers(event) : event
    // Delegate committed manual operations once, even when the GM has multiple tabs.
    // Action batches and rolls already execute visible effects in their initiating runner.
    const manual = event.type === 'character.resourcesChanged' || event.type === 'combat.damageResolved' ||
      event.type === 'map.spotlightChanged' || event.type === 'map.token.deleted' ||
      event.type === 'map.token.changed' || event.type === 'room.sceneChanged' || event.type === 'status.changed'
    const action = event.type === 'room.batched' || event.type === 'dice.rolled' && event.statusActor
    const meta = gmOnlyBroadcast || publicEvent !== event || manual || action ? this.db.meta() : null
    const gmId = meta && effectiveGmId(meta)
    const initiator = actorId ?? event.log?.actorId
    const socketFor = (id?: string | null) => id && sockets.find(socket => {
      const session = socket.deserializeAttachment() as RoomV2Session | null
      return session?.playerId === id && session.exp > Date.now() / 1000
    })
    const executor = manual ? socketFor(gmId) || socketFor(initiator)
      : action && initiator !== gmId ? socketFor(gmId) : null
    let gmJson: string | undefined
    let playerJson: string | undefined
    for (const socket of sockets) {
      try {
        const session = gmId ? socket.deserializeAttachment() as RoomV2Session | null : null
        if (gmOnlyBroadcast && session?.playerId !== gmId) continue
        if (socket === executor) {
          const view = session?.playerId === gmId ? event : publicEvent
          socket.send(JSON.stringify({ ...view, statusExecutor: manual ? 'all' : 'hidden' }))
        } else if (publicEvent === event || session?.playerId === gmId) socket.send(gmJson ??= JSON.stringify(event))
        else socket.send(playerJson ??= JSON.stringify(publicEvent))
      } catch { /* closed socket */ }
    }
    if (event.type === 'room.gmChanged' || event.type === 'room.batched' && event.events.some(inner => inner.type === 'room.gmChanged')) this.broadcastPresence()
  }

  private broadcastPresence(excludeRecipient?: WebSocket, excludeOnline?: WebSocket): void {
    const members = this.members(excludeOnline)
    if (!members) return
    const message = JSON.stringify({ type: 'room.presence', protocolVersion: 2, members })
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === excludeRecipient) continue
      try { socket.send(message) } catch { /* closed socket */ }
    }
  }

  async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void> {
    if (data === 'ping') { socket.send('pong'); return }
    const receivedAtMs = performance.now()
    const session = socket.deserializeAttachment() as RoomV2Session | null
    if (!session || session.exp <= Date.now() / 1000) { socket.close(1008, 'Session expired'); return }
    const access = this.db.sessionAccess(session.playerId)
    if (!access || session.roomId !== access.roomId || session.inviteCode !== access.inviteCode) { socket.close(1008, 'Session expired'); return }
    const messageLength = typeof data === 'string' ? utf8Bytes(data) : data.byteLength
    let input: unknown
    try {
      if (messageLength <= MAP_OVERLAY_MESSAGE_BYTES) input = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
    }
    catch { this.send(socket, { type: 'operation.error', requestId: '', code: 'INVALID_COMMAND', message: '无效 JSON' }); return }
    const type = typeof input === 'object' && input !== null && 'type' in input ? input.type : undefined
    const requestId = typeof input === 'object' && input !== null && 'requestId' in input && typeof input.requestId === 'string' && /^[\w-]{1,128}$/.test(input.requestId) ? input.requestId : ''
    const isMap = typeof type === 'string' && type.startsWith('map.')
    const maxMessageBytes = type === 'map.overlay.set'
      ? MAP_OVERLAY_MESSAGE_BYTES
      : isMap ? MAP_MESSAGE_BYTES : type === 'character.saveActions'
        ? Math.max(64 * 1024, MAX_ACTION_PACK_BYTES + 4 * 1024)
        : 64 * 1024
    if (messageLength > maxMessageBytes) {
      const mapLimit = isMap && messageLength <= 64 * 1024
      this.send(socket, { type: 'operation.error', requestId: mapLimit ? requestId : '', code: 'INVALID_COMMAND', message: mapLimit ? '地图消息超过大小限制' : '消息超过大小限制' })
      return
    }
    if (type === 'room.sync') {
      try {
        const sync = parseSyncRequest(input)
        const metaRow = this.db.metaRow()
        if (metaRow && sync.afterSeq > 0 && metaRow.seq === sync.afterSeq) {
          const ackedRequestIds = this.db.receipts(session.playerId, sync.pendingRequestIds)
            .filter(receipt => receipt.seq <= metaRow.seq)
            .map(receipt => receipt.requestId)
          const synced: RoomSynced = { type: 'room.synced', protocolVersion: 2, seq: metaRow.seq, ackedRequestIds }
          this.send(socket, synced)
        } else {
          await this.sendSnapshot(socket, session, sync.pendingRequestIds)
        }
      }
      catch { this.send(socket, { type: 'operation.error', requestId: '', code: 'INVALID_COMMAND', message: '同步请求无效' }) }
      return
    }
    if (type === 'vfx.play') {
      try {
        if (messageLength > 2048) throw new Error('特效消息超过大小限制')
        if (!await this.resolveBetaEnabled(session.inviteCode)) throw new Error('当前房间未开启内测资格，无法播放地图特效')
        const row = this.db.metaRow()
        if (!row || !normalizeRoomAutomation(row.automation_json ? JSON.parse(row.automation_json) : null).mapVfxEnabled) throw new Error('地图特效未开启')
        const now = Date.now()
        if (now - this.lastVfxSweep >= 1000) {
          this.lastVfxSweep = now
          for (const [id, window] of this.vfxRate) if (now - window.windowStart >= 1000) this.vfxRate.delete(id)
        }
        const rate = this.vfxRate.get(session.playerId)
        if (rate && now - rate.windowStart < 1000) {
          if (rate.count >= 16) throw new Error('特效播放过于频繁')
          rate.count++
        } else this.vfxRate.set(session.playerId, { windowStart: now, count: 1 })
        const message: VfxPlayMessage = { ...parseVfxPlayRequest(input), createdBy: session.playerId }
        const json = JSON.stringify(message)
        for (const recipient of this.ctx.getWebSockets()) try { recipient.send(json) } catch { /* closed socket */ }
      } catch (error) {
        const playId = typeof input === 'object' && input !== null && 'playId' in input && typeof input.playId === 'string' && /^[\w-]{1,128}$/.test(input.playId) ? input.playId : ''
        this.send(socket, { type: 'vfx.error', playId, message: error instanceof Error ? error.message : '特效消息无效' })
      }
      return
    }
    try {
      const command = parseMutationCommand(input)
      if (command.type === 'statusDef.save' || command.type === 'statusDef.delete' || command.type === 'room.setScene' || command.type === 'map.setSpotlight' || command.type === 'room.updateAutomation' || command.type === 'map.vfx.create' || command.type === 'map.vfx.delete') {
        await this.resolveBetaEnabled(session.inviteCode)
      }
      const result = await this.commands.mutate(session.playerId, session.nickname, command, { receivedAtMs, requestBytes: isMap ? messageLength : undefined })
      this.send(socket, result.ack)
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
