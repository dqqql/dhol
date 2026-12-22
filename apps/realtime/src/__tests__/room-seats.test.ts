import { afterEach, describe, expect, it, vi } from 'vitest'
import { RoomV2DurableObject } from '../room-v2'
import { signRoomV2Session, type RoomV2Session } from '../room-v2-session'
import type { RoomSeatId } from '@dhgc/shared/desktop'

class Socket {
  peer?: Socket
  attachment: RoomV2Session | null = null
  sent: Array<Record<string, unknown>> = []
  closed: { code: number; reason: string } | null = null
  accept() { /* test transport */ }
  serializeAttachment(value: RoomV2Session | null) { this.attachment = value }
  deserializeAttachment() { return this.attachment }
  send(value: string) { this.sent.push(JSON.parse(value)) }
  close(code: number, reason: string) { this.closed = { code, reason } }
}

function harness() {
  const sockets: Socket[] = []
  let meta = { roomId: 'room', inviteCode: 'ABC123', name: '冒险', players: [{ id: 'creator', nickname: '创房者' }], gmId: 'creator' }
  let bindings: Record<string, string> = {}
  let seq = 0
  const characters = [{ name: '阿风' }]
  const receipts = new Map<string, { payload_hash: string; seq: number }>()
  const db = {
    receipt: (actor: string, id: string) => receipts.get(`${actor}:${id}`),
    saveReceipt: (actor: string, id: string, hash: string, seq: number) => receipts.set(`${actor}:${id}`, { payload_hash: hash, seq }),
    meta: () => meta,
    metaRow: () => ({ seq }),
    sessionAccess: () => ({ roomId: meta.roomId, inviteCode: meta.inviteCode }),
    snapshot: () => ({ room: { ...meta, characters, characterBindings: bindings, seq, members: [] }, receipts: [] }),
    transaction: (fn: () => void) => fn(),
    updateMeta: (value: typeof meta) => { meta = value },
    saveCharacterBindings: (value: typeof bindings) => { bindings = value },
    advance: (value: number) => { seq = value },
  }
  const ctx = {
    storage: { sql: { exec: () => ({ toArray: () => [] }) } },
    getWebSockets: () => sockets,
    acceptWebSocket: (socket: Socket) => sockets.push(socket),
    blockConcurrencyWhile: (callback: () => Promise<void>) => callback(),
  }
  const room = new RoomV2DurableObject(ctx as never, { SESSION_SECRET: 'secret' } as never)
  Object.defineProperty(room, 'db', { value: db })
  const NativeResponse = globalThis.Response
  vi.stubGlobal('Response', class extends NativeResponse {
    constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: Socket }) {
      super(body, init?.status === 101 ? { status: 200 } : init)
      if (init?.status === 101) Object.defineProperties(this, { status: { value: 101 }, webSocket: { value: init.webSocket } })
    }
  })
  vi.stubGlobal('WebSocketPair', class {
    0 = new Socket()
    1 = new Socket()
    constructor() { this[0].peer = this[1] }
  })
  async function connect(seat: RoomSeatId | undefined, playerId = crypto.randomUUID(), legacy = false) {
    const token = await signRoomV2Session('secret', { roomId: 'room', inviteCode: 'ABC123', playerId, nickname: playerId, ...(!legacy ? { seatProtocol: 1 as const } : {}), ...(seat ? { seat } : {}) })
    const response = await room.fetch(new Request(`https://room/internal/v2/ws?token=${token}`, { headers: { Upgrade: 'websocket' } }))
    return { response, socket: (response as unknown as { webSocket: Socket }).webSocket.peer! }
  }
  return { room, db, connect, sockets, characters, state: () => ({ meta, bindings, seq }) }
}
afterEach(() => vi.unstubAllGlobals())

describe('authoritative room seats', () => {
  it('preserves stable clients that do not opt into the seat protocol', async () => {
    const h = harness()
    const legacy = await h.connect(undefined, 'creator', true)
    expect(legacy.socket.closed).toBeNull()
    expect(h.state().meta.gmId).toBe('creator')
    await h.room.webSocketClose(legacy.socket as never, 1000, 'leave')
    expect(h.state().meta.gmId).toBe('creator')
  })
  it('keeps stable GM occupancy when a newer character client joins the same room', async () => {
    const h = harness()
    const legacyGm = await h.connect(undefined, 'creator', true)
    await h.connect('character:阿风', 'new-pl')
    expect(h.state().meta.gmId).toBe('creator')
    expect((await h.connect('gm')).socket.closed?.reason).toContain('SEAT_OCCUPIED')
    await h.room.webSocketMessage(legacyGm.socket as never, JSON.stringify({ type: 'room.setGm', targetPlayerId: 'new-pl', requestId: 'mixed-transfer', protocolVersion: 2 }))
    expect(h.state().meta.gmId).toBe('creator')
  })
  it('updates the seat list on delivery and evicts a deleted character', async () => {
    const h = harness()
    const pl = await h.connect('character:阿风', 'pl')
    h.characters.splice(0)
    const publish = h.room as unknown as { broadcast(event: unknown): void }
    publish.broadcast({ type: 'character.deleted', name: '阿风', seq: 2, requestId: 'delete' })
    expect(pl.socket.closed?.reason).toBe('SEAT_EVICTED')
    const result = await h.room.fetch(new Request('https://room/internal/v2/seats'))
    expect((await result.json() as { seats: unknown[] }).seats).toHaveLength(1)
  })
  it('exposes the public GM seat and delivered character seats before connection', async () => {
    const { room } = harness()
    const result = await room.fetch(new Request('https://room/internal/v2/seats'))
    expect(await result.json()).toMatchObject({ name: '冒险', inviteCode: 'ABC123', seats: [{ id: 'gm', occupant: null }, { id: 'character:阿风', occupant: null }] })
  })
  it('seats the creator as GM and binds the selected character automatically', async () => {
    const h = harness()
    expect((await h.connect('gm', 'creator')).socket.closed).toBeNull()
    await h.connect('character:阿风', 'pl')
    expect(h.state()).toMatchObject({ meta: { gmId: 'creator' }, bindings: { 阿风: 'pl' } })
  })
  it('admits only one concurrent claimant and rejects missing or invalid seats', async () => {
    const h = harness()
    const claimants = await Promise.all([h.connect('gm'), h.connect('gm')])
    expect(claimants.filter(item => !item.socket.closed)).toHaveLength(1)
    expect(claimants.find(item => item.socket.closed)?.socket.closed?.reason).toContain('SEAT_OCCUPIED')
    expect((await h.connect('character:不存在')).socket.closed?.reason).toContain('SEAT_NOT_FOUND')
    expect((await h.connect(undefined)).socket.closed?.reason).toContain('SEAT_INVALID')
  })
  it('allows only the GM to evict and immediately disconnects and releases the target', async () => {
    const h = harness()
    const gm = await h.connect('gm', 'gm')
    const pl = await h.connect('character:阿风', 'pl')
    const evict = JSON.stringify({ type: 'room.evictSeat', protocolVersion: 2, requestId: 'kick', seat: 'character:阿风' })
    await h.room.webSocketMessage(pl.socket as never, evict)
    expect(pl.socket.sent).toContainEqual(expect.objectContaining({ type: 'operation.error', code: 'FORBIDDEN' }))
    await h.room.webSocketMessage(gm.socket as never, evict)
    expect(pl.socket.sent).toContainEqual(expect.objectContaining({ type: 'seat.evicted' }))
    expect(pl.socket.closed).toEqual({ code: 4003, reason: 'SEAT_EVICTED' })
    expect(h.state().bindings).toEqual({})
    const replacement = await h.connect('character:阿风')
    expect(replacement.socket.closed).toBeNull()
    await h.room.webSocketMessage(gm.socket as never, evict)
    expect(replacement.socket.closed).toBeNull()
  })
  it('releases disconnected GM and character seats and rejects manual identity commands', async () => {
    const h = harness()
    const gm = await h.connect('gm', 'gm')
    const pl = await h.connect('character:阿风', 'pl')
    await h.room.webSocketMessage(gm.socket as never, JSON.stringify({ type: 'room.setGm', targetPlayerId: 'pl', requestId: 'legacy', protocolVersion: 2 }))
    expect(gm.socket.sent).toContainEqual(expect.objectContaining({ type: 'operation.error', code: 'FORBIDDEN' }))
    await h.room.webSocketClose(pl.socket as never, 1000, 'leave')
    await h.room.webSocketError(gm.socket as never)
    expect(h.state()).toMatchObject({ meta: { gmId: '' }, bindings: {} })
    expect((await h.connect('gm')).socket.closed).toBeNull()
    expect((await h.connect('character:阿风')).socket.closed).toBeNull()
  })
  it('sends room.snapshot to legacy stable sockets on rest events while nominating statusExecutor on modern sockets', async () => {
    const h = harness()
    const legacyPl = await h.connect(undefined, 'legacy-pl', true)
    const modernGm = await h.connect('gm', 'gm')
    legacyPl.socket.sent.length = 0
    modernGm.socket.sent.length = 0
    const publish = h.room as unknown as { broadcast(event: unknown, actorId?: string): void }
    publish.broadcast({ type: 'room.restChanged', activeRest: 'short', seq: 2, requestId: 'rest-1' }, 'gm')
    publish.broadcast({
      type: 'character.restActionResolved',
      name: '阿风',
      generation: 1,
      rest: 'short',
      action: 'heal_hp',
      resources: { hope: 2, hopeMax: 6, hp: [false], stress: [false], armor: [false] },
      seq: 3,
      requestId: 'rest-2',
    }, 'gm')
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(legacyPl.socket.sent.map(item => item.type)).toEqual(['room.snapshot', 'room.snapshot'])
    expect(modernGm.socket.sent).toEqual([
      expect.objectContaining({ type: 'room.restChanged', statusExecutor: 'all' }),
      expect.objectContaining({ type: 'character.restActionResolved', statusExecutor: 'all' }),
    ])
  })
  it('nominates modern PL as statusExecutor on rest events when GM is a legacy stable socket', async () => {
    const h = harness()
    const legacyGm = await h.connect(undefined, 'creator', true)
    const modernPl = await h.connect('character:阿风', 'modern-pl')
    legacyGm.socket.sent.length = 0
    modernPl.socket.sent.length = 0
    const publish = h.room as unknown as { broadcast(event: unknown, actorId?: string): void }
    publish.broadcast({
      type: 'character.restActionResolved',
      name: '阿风',
      generation: 1,
      rest: 'short',
      action: 'heal_hp',
      resources: { hope: 2, hopeMax: 6, hp: [false], stress: [false], armor: [false] },
      seq: 2,
      requestId: 'rest-mixed-1',
    }, 'modern-pl')
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(legacyGm.socket.sent.map(item => item.type)).toEqual(['room.snapshot'])
    expect(modernPl.socket.sent).toEqual([
      expect.objectContaining({ type: 'character.restActionResolved', statusExecutor: 'all' }),
    ])
  })
  it('nominates modern GM with statusExecutor=all on batched rest events even when initiator === gmId', async () => {
    const h = harness()
    const legacyPl = await h.connect(undefined, 'legacy-pl', true)
    const modernGm = await h.connect('gm', 'gm')
    legacyPl.socket.sent.length = 0
    modernGm.socket.sent.length = 0
    const publish = h.room as unknown as { broadcast(event: unknown, actorId?: string): void }
    publish.broadcast({
      type: 'room.batched',
      events: [{ type: 'room.restChanged', activeRest: 'short', seq: 2, requestId: 'b-rest' }],
      seq: 2,
      requestId: 'b-rest',
    }, 'gm')
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(legacyPl.socket.sent.map(item => item.type)).toEqual(['room.snapshot'])
    expect(modernGm.socket.sent).toEqual([
      expect.objectContaining({ type: 'room.batched', statusExecutor: 'all' }),
    ])
  })
})
