import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { DEFAULT_ROOM_AUTOMATION, MAP_DATA_BYTES, MAP_STROKE_POINTS, PLAYER_ACTION_PRESETS, parseMutationCommand, summaryFromSheet, utf8Bytes, type CharacterSheetJson, type CombatDamagePrompt, type MapStroke, type RoomEvent, type RoomServerMessage, type RoomSnapshot } from '@dhgc/shared/desktop'
import daggerheart from '../../../../packages/shared/src/__tests__/fixtures/daggerheart-sheet.json'
import { signRoomV2Session } from '../room-v2-session'
import { roomOwnerKeyHash } from '../room-owner-key'
import { routeRoomV2 } from '../room-v2-http'
import { routeEnemyIngest } from '../enemy-ingest'
import { routeAdminHub } from '../admin-hub-http'
import { RoomV2Commands } from '../room-v2-commands'
import { RoomV2Storage, type StoredMeta } from '../room-v2-storage'
import type { RoomV2DurableObject } from '../room-v2'

function meta(inviteCode: string): StoredMeta {
  return {
    roomId: `room-${inviteCode}`,
    name: 'workerd integration',
    inviteCode,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    players: [{ id: 'player-a', nickname: '甲' }, { id: 'player-b', nickname: '乙' }],
    protocolVersion: 2,
  }
}

it('seat protocol admits one occupant, binds characters, evicts sockets and releases disconnects in workerd', async () => {
  const { stub, room } = await createRoom('SEAT99')
  const delivered = await stub.fetch(new Request('https://room/internal/v2/replace', { method: 'POST', body: JSON.stringify({ requestId: 'seat-delivery', sheet: { ...daggerheart, name: '席位角色' } }) }))
  expect(delivered.ok).toBe(true)
  await delivered.arrayBuffer()
  const seats = async () => (await (await stub.fetch('https://room/internal/v2/seats')).json()) as { seats: Array<{ id: string; occupant: { playerId: string } | null }> }
  async function connect(seat: 'gm' | `character:${string}`, playerId: string) {
    const token = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId, nickname: playerId, seat, seatProtocol: 1 })
    const response = await stub.fetch(new Request(`https://room/internal/v2/ws?token=${token}`, { headers: { Upgrade: 'websocket' } }))
    const socket = response.webSocket!
    socket.accept()
    return socket
  }
  expect((await seats()).seats.map(item => item.id)).toEqual(['gm', 'character:席位角色'])
  const gm = await connect('gm', 'seat-gm')
  const pl = await connect('character:席位角色', 'seat-pl')
  expect((await seats()).seats.map(item => item.occupant?.playerId)).toEqual(['seat-gm', 'seat-pl'])
  const rejected = await connect('gm', 'seat-racer')
  const rejection = await new Promise<CloseEvent>(resolve => rejected.addEventListener('close', resolve, { once: true }))
  expect(rejection.code).toBe(4004)
  expect(rejection.reason).toContain('SEAT_OCCUPIED')
  const snapshot = nextMessage(gm, 'room.snapshot')
  gm.send(JSON.stringify({ type: 'room.sync', protocolVersion: 2, afterSeq: 0, pendingRequestIds: [] }))
  expect((await snapshot).room.characterBindings).toEqual({ 席位角色: 'seat-pl' })
  const evicted = new Promise<CloseEvent>(resolve => pl.addEventListener('close', resolve, { once: true }))
  gm.send(JSON.stringify({ type: 'room.evictSeat', protocolVersion: 2, requestId: 'seat-kick', seat: 'character:席位角色' }))
  expect((await evicted).reason).toBe('SEAT_EVICTED')
  expect((await seats()).seats[1].occupant).toBeNull()
  const replacement = await connect('character:席位角色', 'seat-replacement')
  const released = nextPresence(gm)
  replacement.close(1000, 'leave')
  await released
  expect((await seats()).seats[1].occupant).toBeNull()
  gm.close(1000, 'leave')
})

async function createRoom(inviteCode: string) {
  const stub = env.ROOMS_V2.getByName(inviteCode)
  const room = meta(inviteCode)
  const response = await stub.fetch(new Request('https://room-v2.internal/internal/v2/create', { method: 'POST', body: JSON.stringify(room) }))
  expect(response.status).toBe(200)
  await response.arrayBuffer()
  return { stub, room }
}

async function socketFor(stub: DurableObjectStub<RoomV2DurableObject>, room: StoredMeta, player: StoredMeta['players'][number], authorization?: string): Promise<WebSocket> {
  const token = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: player.id, nickname: player.nickname })
  const headers = new Headers({ Upgrade: 'websocket' })
  if (authorization) headers.set('Authorization', authorization)
  const response = await stub.fetch(new Request(`https://room-v2.internal/internal/v2/ws?token=${token}`, { headers }))
  expect(response.status).toBe(101)
  const socket = response.webSocket
  expect(socket).not.toBeNull()
  socket!.accept()
  return socket!
}

function nextRoll(socket: WebSocket): Promise<Extract<RoomEvent, { type: 'dice.rolled' }>> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('timed out waiting for dice.rolled')), 5_000)
    socket.addEventListener('message', message => {
      const value = JSON.parse(String(message.data)) as RoomEvent
      if (value.type === 'dice.rolled') { clearTimeout(timeout); resolve(value) }
    })
  })
}

function nextPresence(socket: WebSocket): Promise<{ members: Array<{ id: string; online: boolean }> }> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { socket.removeEventListener('message', onMessage); reject(new Error('timed out waiting for room.presence')) }, 5_000)
    const onMessage = (message: MessageEvent) => {
      const value = JSON.parse(String(message.data)) as { type: string; members: Array<{ id: string; online: boolean }> }
      if (value.type !== 'room.presence') return
      clearTimeout(timeout)
      socket.removeEventListener('message', onMessage)
      resolve(value)
    }
    socket.addEventListener('message', onMessage)
  })
}

function nextMessage<T extends RoomServerMessage['type']>(socket: WebSocket, type: T, requestId?: string): Promise<Extract<RoomServerMessage, { type: T }>> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.removeEventListener('message', listener)
      reject(new Error(`Timed out waiting for ${type}`))
    }, 3000)
    const listener = (message: MessageEvent) => {
      const parsed = JSON.parse(String(message.data)) as Extract<RoomServerMessage, { type: T }>
      if (parsed.type !== type || (requestId && (!('requestId' in parsed) || parsed.requestId !== requestId))) return
      clearTimeout(timeout)
      socket.removeEventListener('message', listener)
      resolve(parsed)
    }
    socket.addEventListener('message', listener)
  })
}

describe('Room V2 workerd integration', () => {
  it('lets PL start an anonymous poll and resolves it after every online member votes', async () => {
    const { stub, room } = await createRoom('WPOL01')
    const gm = await socketFor(stub, room, room.players[0])
    const pl = await socketFor(stub, room, room.players[1])
    try {
      const started = nextMessage(gm, 'room.pollStarted')
      pl.send(JSON.stringify({ type: 'room.pollStart', protocolVersion: 2, requestId: 'poll-start', title: '去哪？', options: ['森林', '港口'], anonymous: true, durationSeconds: 30 }))
      const poll = (await started).poll
      expect(poll.eligibleCount).toBe(2)
      expect(poll.options[0].voters).toBeUndefined()
      const concurrent = nextMessage(pl, 'operation.error', 'poll-second')
      pl.send(JSON.stringify({ type: 'room.pollStart', protocolVersion: 2, requestId: 'poll-second', title: '重复', options: ['一', '二'], anonymous: false, durationSeconds: 10 }))
      expect((await concurrent).message).toContain('已有投票')
      const updated = nextMessage(gm, 'room.pollUpdated')
      pl.send(JSON.stringify({ type: 'room.pollVote', protocolVersion: 2, requestId: 'poll-vote-pl', pollId: poll.id, optionId: poll.options[0].id }))
      expect((await updated).poll).toMatchObject({ votedCount: 1, votedPlayerIds: [] })
      const duplicate = nextMessage(pl, 'operation.error', 'poll-duplicate')
      pl.send(JSON.stringify({ type: 'room.pollVote', protocolVersion: 2, requestId: 'poll-duplicate', pollId: poll.id, optionId: poll.options[1].id }))
      expect((await duplicate).message).toContain('已投过票')
      const resolved = nextMessage(pl, 'room.pollResolved')
      gm.send(JSON.stringify({ type: 'room.pollVote', protocolVersion: 2, requestId: 'poll-vote-gm', pollId: poll.id, optionId: poll.options[1].id }))
      const result = await resolved
      expect(result.log?.notice?.kind).toBe('room.pollResolved')
      expect(JSON.stringify(result)).not.toContain('voters')
      expect(result.log?.notice?.result).toContain('2/2')
      const token = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: room.players[0].id, nickname: room.players[0].nickname })
      const response = await stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${token}` } }))
      const snapshot = await response.json() as { room: { activePoll: unknown; roomLog: Array<{ notice?: { kind: string } }> } }
      expect(snapshot.room.activePoll).toBeNull()
      expect(snapshot.room.roomLog.at(-1)?.notice?.kind).toBe('room.pollResolved')
    } finally { gm.close(); pl.close() }
  })
  it('lets GM start a poll and resolves an expired poll from the alarm', async () => {
    const { stub, room } = await createRoom('WPOL02')
    const gm = await socketFor(stub, room, room.players[0])
    try {
      const started = nextMessage(gm, 'room.pollStarted')
      gm.send(JSON.stringify({ type: 'room.pollStart', protocolVersion: 2, requestId: 'poll-gm-start', title: '路线', options: ['东', '西'], anonymous: false, durationSeconds: 10 }))
      await started
      const resolved = nextMessage(gm, 'room.pollResolved')
      await runInDurableObject(stub, async (instance, state) => {
        const active = (await state.storage.get('room-v2-active-poll')) as { poll: { expiresAt: number }; votes: Record<string, string> }
        active.poll.expiresAt = Date.now() - 1
        await state.storage.put('room-v2-active-poll', active)
        ;(instance as unknown as { activePoll: typeof active }).activePoll = active
        await instance.alarm()
      })
      expect((await resolved).log?.notice?.result).toContain('0/1')
    } finally { gm.close() }
  })
  it('shows voter names in public polls and restricts early close to creator or GM', async () => {
    const { stub, room } = await createRoom('WPOL03')
    const gm = await socketFor(stub, room, room.players[0])
    const pl = await socketFor(stub, room, room.players[1])
    try {
      const started = nextMessage(pl, 'room.pollStarted')
      gm.send(JSON.stringify({ type: 'room.pollStart', protocolVersion: 2, requestId: 'poll-pub-start', title: '休整', options: ['短休', '长休'], anonymous: false, durationSeconds: 20 }))
      const startEvent = await started
      expect(startEvent.requestId).toBe('poll-pub-start')
      const poll = startEvent.poll
      const forbidden = nextMessage(pl, 'operation.error', 'poll-close-pl')
      pl.send(JSON.stringify({ type: 'room.pollClose', protocolVersion: 2, requestId: 'poll-close-pl', pollId: poll.id }))
      expect((await forbidden).code).toBe('FORBIDDEN')
      const updated = nextMessage(gm, 'room.pollUpdated')
      pl.send(JSON.stringify({ type: 'room.pollVote', protocolVersion: 2, requestId: 'poll-pub-vote', pollId: poll.id, optionId: poll.options[0].id }))
      expect((await updated).poll.options[0].voters).toEqual([room.players[1].nickname])
      const resolved = nextMessage(pl, 'room.pollResolved')
      gm.send(JSON.stringify({ type: 'room.pollClose', protocolVersion: 2, requestId: 'poll-close-gm', pollId: poll.id }))
      const result = await resolved
      expect(result.requestId).toBe('poll-close-gm')
      expect(result.log?.notice?.steps?.[0].value).toContain(room.players[1].nickname)
    } finally { gm.close(); pl.close() }
  })
  it('gates transient and ground VFX, broadcasts without a sequence, and restores ground backup', async () => {
    const hub = env.ADMIN_HUB!.getByName('global')
    await hub.fetch(new Request('https://admin.internal/internal/admin-hub/beta-gate/rooms', { method: 'POST', body: JSON.stringify({ inviteCode: 'WRKVFX', note: 'vfx-test' }) }))
    const { stub, room } = await createRoom('WRKVFX')
    const gm = await socketFor(stub, room, room.players[0])
    const player = await socketFor(stub, room, room.players[1])
    try {
      const transient = { type: 'vfx.play', protocolVersion: 2, playId: 'spell-1', fxId: 'fireball', anchors: { end: { kind: 'point', point: [4, 5] } } }
      const denied = nextMessage(player, 'vfx.error')
      player.send(JSON.stringify(transient))
      await expect(denied).resolves.toMatchObject({ type: 'vfx.error', playId: 'spell-1', message: '地图特效未开启' })
      const enableAck = nextMessage(gm, 'operation.ack', 'enable-vfx')
      gm.send(JSON.stringify({ type: 'room.updateAutomation', protocolVersion: 2, requestId: 'enable-vfx', patch: { mapVfxEnabled: true } }))
      expect(await enableAck).toMatchObject({ type: 'operation.ack' })
      const before = await runInDurableObject(stub, async (_, state) => new RoomV2Storage(state.storage).metaRow()?.seq)
      const played = nextMessage(gm, 'vfx.play')
      player.send(JSON.stringify(transient))
      await expect(played).resolves.toMatchObject({ ...transient, createdBy: 'player-b' })
      const after = await runInDurableObject(stub, async (_, state) => new RoomV2Storage(state.storage).metaRow()?.seq)
      expect(after).toBe(before)
      const rateError = nextMessage(player, 'vfx.error')
      for (let index = 0; index < 16; index++) player.send(JSON.stringify({ ...transient, playId: `burst-${index}` }))
      await expect(rateError).resolves.toMatchObject({ type: 'vfx.error', playId: 'burst-15', message: '特效播放过于频繁' })
      const vfx = { id: 'ground-1', fxId: 'fog', geometry: { kind: 'point', point: [8, 9] }, color: '#ff4400', scale: 1.25 }
      const createAck = nextMessage(player, 'operation.ack', 'ground-create')
      player.send(JSON.stringify({ type: 'map.vfx.create', protocolVersion: 2, requestId: 'ground-create', vfx }))
      await createAck
      const authorization = `Bearer ${await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: room.players[0].id, nickname: room.players[0].nickname })}`
      const backup = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/export', { headers: { Authorization: authorization } }))).json() as { room: { map: { groundVfx: unknown[] } } }
      expect(JSON.stringify(backup)).not.toContain('spell-1')
      expect(backup.room.map.groundVfx).toMatchObject([{ ...vfx, createdBy: 'player-b' }])
      const restored = await routeRoomV2(new Request('https://worker.test/api/v2/rooms/restore', { method: 'POST', body: JSON.stringify({ nickname: '恢复', backup }) }), env)
      expect(restored?.status).toBe(200)
      expect(await restored?.json()).toMatchObject({ room: { map: { groundVfx: [{ ...vfx, createdBy: 'player-b' }] } } })
    } finally { gm.close(); player.close() }
  })

  it('persists admin beta gate whitelist/mode and enforces room betaFeaturesEnabled end-to-end', async () => {
    const hub = env.ADMIN_HUB!.getByName('global')
    // Reset to whitelist mode
    await hub.fetch(new Request('https://admin.internal/internal/admin-hub/beta-gate/mode', { method: 'POST', body: JSON.stringify({ mode: 'whitelist' }) }))
    await hub.fetch(new Request('https://admin.internal/internal/admin-hub/beta-gate/rooms/BETA01/remove', { method: 'POST' }))
    const { stub, room } = await createRoom('BETA01')
    const gm = await socketFor(stub, room, room.players[0])
    try {
      // Initial sync: non-beta room gets betaFeaturesEnabled: false
      const snap1 = nextMessage(gm, 'room.snapshot')
      gm.send(JSON.stringify({ type: 'room.sync', protocolVersion: 2, afterSeq: 0, pendingRequestIds: [] }))
      await expect(snap1).resolves.toMatchObject({ room: { betaFeaturesEnabled: false } })

      // Non-beta room rejects statusDef.save with FORBIDDEN
      const forbidden = nextMessage(gm, 'operation.error', 'save-blocked')
      gm.send(JSON.stringify({
        type: 'statusDef.save', protocolVersion: 2, requestId: 'save-blocked',
        def: { id: 'beta_test', name: '内测状态', polarity: 'buff', clearOn: 'manual', modifiers: [], triggers: [] },
      }))
      await expect(forbidden).resolves.toMatchObject({ code: 'FORBIDDEN' })

      // Grant beta via AdminHub -> fresh snapshot returns betaFeaturesEnabled: true and allows statusDef.save
      await hub.fetch(new Request('https://admin.internal/internal/admin-hub/beta-gate/rooms', { method: 'POST', body: JSON.stringify({ inviteCode: 'beta01', note: '内测团' }) }))
      const snap2 = nextMessage(gm, 'room.snapshot')
      gm.send(JSON.stringify({ type: 'room.sync', protocolVersion: 2, afterSeq: 0, pendingRequestIds: [] }))
      await expect(snap2).resolves.toMatchObject({ room: { betaFeaturesEnabled: true } })

      const ack = nextMessage(gm, 'operation.ack', 'save-allowed')
      gm.send(JSON.stringify({
        type: 'statusDef.save', protocolVersion: 2, requestId: 'save-allowed',
        def: { id: 'beta_test', name: '内测状态', polarity: 'buff', clearOn: 'manual', modifiers: [], triggers: [] },
      }))
      await expect(ack).resolves.toMatchObject({ type: 'operation.ack' })

      // Switch to mode 'all' -> any room gets enabled: true, then back to whitelist
      await hub.fetch(new Request('https://admin.internal/internal/admin-hub/beta-gate/mode', { method: 'POST', body: JSON.stringify({ mode: 'all' }) }))
      const checkAll = await (await hub.fetch('https://admin.internal/internal/admin-hub/beta-gate/check?code=ANY999')).json() as { enabled: boolean }
      expect(checkAll.enabled).toBe(true)
      await hub.fetch(new Request('https://admin.internal/internal/admin-hub/beta-gate/mode', { method: 'POST', body: JSON.stringify({ mode: 'whitelist' }) }))
    } finally { gm.close() }
  })
  it('serves global feedback with rate limits and admin-only room management', async () => {
    const call = (path: string, init?: RequestInit) => routeAdminHub(new Request(`https://test.example/api/v2${path}`, init), env)
    const preflight = await call('/admin/feedback/test', { method: 'OPTIONS', headers: { Origin: 'https://screenol.pages.dev' } })
    expect(preflight?.status).toBe(204)
    expect(preflight?.headers.get('Access-Control-Allow-Methods')).toContain('PATCH')
    const unconfigured = await routeAdminHub(new Request('https://test.example/api/v2/admin/login', { method: 'POST', body: JSON.stringify({ password: 'any' }) }), { ROOMS_V2: env.ROOMS_V2, ADMIN_HUB: env.ADMIN_HUB, SESSION_SECRET: env.SESSION_SECRET, ADMIN_SECRET: undefined })
    expect(unconfigured?.status).toBe(503)
    expect(await unconfigured?.json()).toMatchObject({ code: 'ADMIN_NOT_CONFIGURED' })
    expect((await call('/admin/overview'))?.status).toBe(401)
    expect((await call('/admin/login', { method: 'POST', body: JSON.stringify({ password: 'wrong' }) }))?.status).toBe(401)
    const login = await call('/admin/login', { method: 'POST', body: JSON.stringify({ password: env.ADMIN_SECRET }) })
    expect(login?.status).toBe(200)
    const adminToken = (await login!.json() as { token: string }).token
    const auth = { Authorization: `Bearer ${adminToken}` }
    const created = await createRoom('ADM001')
    expect(created.room.inviteCode).toBe('ADM001')
    const initial = await call('/admin/rooms', { headers: auth })
    expect((await initial!.json() as { rooms: Array<{ inviteCode: string }> }).rooms.some(room => room.inviteCode === 'ADM001')).toBe(true)
    const joined = await created.stub.fetch(new Request('https://room-v2.internal/internal/v2/join', { method: 'POST', body: JSON.stringify({ playerId: 'extra-member', nickname: '新成员' }) }))
    expect(joined.status).toBe(200)
    const sheet = { ruleSetId: 'daggerheart' as const, name: 'Admin Hero', hope: 2, hp: [true, false], stress: [false], armorBoxes: [false], cards: [] }
    const replaced = await created.stub.fetch(new Request('https://room-v2.internal/internal/v2/replace', { method: 'POST', body: JSON.stringify({ requestId: 'admin-hero', sheet }) }))
    expect(replaced.status).toBe(200)
    const afterLifecycle = await call('/admin/rooms', { headers: auth })
    expect((await afterLifecycle!.json() as { rooms: Array<{ inviteCode: string; memberCount: number; characterCount: number }> }).rooms.find(room => room.inviteCode === 'ADM001')).toMatchObject({ memberCount: 3, characterCount: 1 })
    const onlineSocket = await socketFor(created.stub, created.room, created.room.players[0])
    const onlineRooms = await call('/admin/rooms', { headers: auth })
    expect((await onlineRooms!.json() as { rooms: Array<{ inviteCode: string; onlineCount: number }> }).rooms.find(room => room.inviteCode === 'ADM001')?.onlineCount).toBe(1)
    onlineSocket.close()
    const feedbackBody = { category: 'bug', title: '地图按钮失效', content: '点击按钮没有响应', authorName: '测试玩家', roomCode: 'ADM001', status: 'done', replies: [{ content: '伪造回复' }] }
    const post = () => call('/feedback', { method: 'POST', headers: { 'CF-Connecting-IP': '198.51.100.22' }, body: JSON.stringify(feedbackBody) })
    const first = await post()
    expect(first?.status).toBe(201)
    const id = (await first!.json() as { id: string }).id
    const publicList = await call('/feedback')
    const publicItem = (await publicList!.json() as { items: Array<{ id: string; status: string; replies: unknown[]; roomCode?: string }> }).items.find(item => item.id === id)
    expect(publicItem).toMatchObject({ status: 'pending', replies: [] })
    expect(publicItem).not.toHaveProperty('roomCode')
    const forgedPrivate = await call('/feedback?private=1')
    expect((await forgedPrivate!.json() as { items: Array<{ id: string; roomCode?: string }> }).items.find(item => item.id === id)).not.toHaveProperty('roomCode')
    expect((await call(`/admin/feedback/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'done' }) }))?.status).toBe(401)
    expect((await call(`/admin/feedback/${id}`, { method: 'PATCH', headers: auth, body: JSON.stringify({ status: 'done' }) }))?.status).toBe(200)
    expect((await call(`/admin/feedback/${id}/status`, { method: 'POST', headers: auth, body: JSON.stringify({ status: 'in_progress' }) }))?.status).toBe(200)
    expect((await call(`/admin/feedback/${id}/replies`, { method: 'POST', headers: auth, body: JSON.stringify({ content: '已收到，正在排查。' }) }))?.status).toBe(201)
    const updated = await call('/feedback?status=in_progress&category=bug')
    expect((await updated!.json() as { items: Array<{ id: string; replies: Array<{ content: string }> }> }).items.find(item => item.id === id)?.replies[0].content).toBe('已收到，正在排查。')
    for (let i = 0; i < 4; i++) expect((await post())?.status).toBe(201)
    expect((await post())?.status).toBe(429)
    const overview = await call('/admin/overview', { headers: auth })
    expect(await overview!.json()).toMatchObject({ totalFeedback: 5, inProgressFeedback: 1 })
    expect((await call('/admin/rooms/ADM001', { method: 'DELETE', headers: auth }))?.status).toBe(200)
    const rooms = await call('/admin/rooms', { headers: auth })
    expect((await rooms!.json() as { rooms: Array<{ inviteCode: string; deletedAt: string | null }> }).rooms.find(room => room.inviteCode === 'ADM001')?.deletedAt).toBeTruthy()
    expect((await call(`/admin/feedback/${id}`, { method: 'DELETE', headers: auth }))?.status).toBe(200)
  })
  it('restores the creator identity only for a verified owner key and restores GM commands', async () => {
    const created = await routeRoomV2(new Request('https://rooms.example/api/v2/rooms', {
      method: 'POST', body: JSON.stringify({ nickname: '甲', room_name: '重返房间' }),
    }), env)
    expect(created?.status).toBe(200)
    const original = await created!.json() as { ownerKey: string; session: { playerId: string; inviteCode: string }; room: { roomId: string } }
    const join = async (ownerKey?: string) => {
      const response = await routeRoomV2(new Request('https://rooms.example/api/v2/rooms/join', {
        method: 'POST', headers: ownerKey ? { 'X-Room-Owner-Key': ownerKey } : {},
        body: JSON.stringify({ inviteCode: original.session.inviteCode, nickname: '改名后的甲' }),
      }), env)
      expect(response?.status).toBe(200)
      return response!.json() as Promise<{ session: { playerId: string; nickname: string }; room: { members: Array<{ id: string }> } }>
    }
    const unverified = await join()
    const wrong = await join('b'.repeat(64))
    expect(unverified.session.playerId).not.toBe(original.session.playerId)
    expect(wrong.session.playerId).not.toBe(original.session.playerId)
    const verified = await join(original.ownerKey)
    expect(verified.session.playerId).toBe(original.session.playerId)
    expect(verified.room.members[0].id).toBe(original.session.playerId)

    const stub = env.ROOMS_V2.getByName(original.session.inviteCode)
    await runInDurableObject(stub, async (_, state) => {
      const db = new RoomV2Storage(state.storage)
      expect(db.meta()?.players[0].nickname).toBe('改名后的甲')
      const sheet = { ruleSetId: 'daggerheart' as const, name: '阿岚', hope: 2, hp: [false], stress: [false], armorBoxes: [false], cards: [] }
      const resources = { hope: 2, hopeMax: 3, hp: [false], stress: [false], armor: [false] }
      db.saveCharacter(sheet.name, 1, 0, sheet, summaryFromSheet(sheet, resources, 1, 0), resources)
      const commands = new RoomV2Commands(db, () => undefined)
      const target = 'target-player'
      await commands.mutate(target, '乙', { type: 'character.bindOwner', protocolVersion: 2, requestId: 'claim-rejoin', name: sheet.name, generation: 1, playerId: target })
      await commands.mutate(verified.session.playerId, verified.session.nickname, { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'enable-rejoin', patch: { enabled: true, damagePromptOnHit: true } })
      const prompt = { id: 'rejoin-prompt', targetCharacterName: sheet.name, targetCharacterGeneration: 1, targetPlayerId: target, attackerName: '哥布林', hitTotal: 18, evasion: 12, critical: false, damageTotal: 9, damageDetail: '9', severity: 'major' as const, suggestedHp: 2 as const }
      await expect(commands.mutate(unverified.session.playerId, unverified.session.nickname, { type: 'character.bindOwner', protocolVersion: 2, requestId: 'denied-unbind', name: sheet.name, generation: 1, playerId: null })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
      await expect(commands.mutate(unverified.session.playerId, unverified.session.nickname, { type: 'combat.sendDamagePrompt', protocolVersion: 2, requestId: 'denied-prompt', prompt })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
      await commands.mutate(verified.session.playerId, verified.session.nickname, { type: 'combat.sendDamagePrompt', protocolVersion: 2, requestId: 'allowed-prompt', prompt })
      expect(db.damagePrompt(prompt.id)).not.toBeNull()
      await commands.mutate(verified.session.playerId, verified.session.nickname, { type: 'character.bindOwner', protocolVersion: 2, requestId: 'allowed-unbind', name: sheet.name, generation: 1, playerId: null })
      expect(db.snapshot(verified.session.playerId, [])?.room.characterBindings).toEqual({})
    })
  })
  it('migrates legacy metadata and persists default-off automation with atomic settings changes', async () => {
    const { stub } = await createRoom('WRKAUT')
    await runInDurableObject(stub, async (_, state) => {
      const sql = state.storage.sql
      const previous = sql.exec<{ room_json: string; seq: number; fear: number; xcard_json: string | null }>('SELECT room_json, seq, fear, xcard_json FROM panel_v2_meta WHERE id = 1').one()
      sql.exec('DROP TABLE panel_v2_meta')
      sql.exec('CREATE TABLE panel_v2_meta (id INTEGER PRIMARY KEY CHECK (id = 1), room_json TEXT NOT NULL, seq INTEGER NOT NULL, fear INTEGER NOT NULL, xcard_json TEXT)')
      sql.exec('INSERT INTO panel_v2_meta (id, room_json, seq, fear, xcard_json) VALUES (1, ?, ?, ?, ?)', previous.room_json, previous.seq, previous.fear, previous.xcard_json)
      const db = new RoomV2Storage(state.storage)
      db.initialize()
      expect(db.snapshot('player-a', [])?.room.automation).toEqual(DEFAULT_ROOM_AUTOMATION)
      expect(db.snapshot('player-a', [])?.room.characterBindings).toEqual({})
      const commands = new RoomV2Commands(db, () => undefined)
      const result = await commands.mutate('player-a', '甲', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'settings', patch: { enabled: true, autoFearOnFearRoll: true } })
      expect(result.event).toMatchObject({ type: 'room.automationChanged', automation: { enabled: true, autoFearOnFearRoll: true } })
      expect(db.snapshot('player-a', [])?.room.automation).toMatchObject({ enabled: true, autoFearOnFearRoll: true })
      expect(db.receipt('player-a', 'settings')).not.toBeNull()
    })
  })
  it('persists owner bindings and rolls back damage marks with an uncommitted receipt', async () => {
    const { stub } = await createRoom('WRKPH2')
    await runInDurableObject(stub, async (_, state) => {
      const db = new RoomV2Storage(state.storage)
      const sheet = { ruleSetId: 'daggerheart' as const, name: '阿岚', hope: 2, hp: [false, false, false], stress: [false], armorBoxes: [false], cards: [] }
      const resources = { hope: 2, hopeMax: 3, hp: [false, false, false], stress: [false], armor: [false] }
      db.saveCharacter(sheet.name, 1, 0, sheet, summaryFromSheet(sheet, resources, 1, 0), resources)
      const commands = new RoomV2Commands(db, () => undefined)
      await commands.mutate('player-b', '乙', { type: 'character.bindOwner', protocolVersion: 2, requestId: 'claim', name: sheet.name, generation: 1, playerId: 'player-b' })
      expect(new RoomV2Storage(state.storage).snapshot('player-b', [])?.room.characterBindings).toEqual({ [sheet.name]: 'player-b' })
      await commands.mutate('player-a', '甲', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'enable', patch: { enabled: true, damagePromptOnHit: true } })
      const prompt = { id: 'prompt-1', targetCharacterName: sheet.name, targetCharacterGeneration: 1, targetPlayerId: 'player-b', attackerName: '哥布林', hitTotal: 18, evasion: 12, critical: false, damageTotal: 9, damageDetail: '1d8+1=9', severity: 'major' as const, suggestedHp: 2 as const }
      await commands.mutate('player-a', '甲', { type: 'combat.sendDamagePrompt', protocolVersion: 2, requestId: 'send', prompt })
      state.storage.sql.exec("CREATE TRIGGER fail_damage_receipt BEFORE INSERT ON panel_v2_receipts WHEN NEW.request_id = 'resolve-fail' BEGIN SELECT RAISE(ABORT, 'simulated failure'); END")
      const resolve = (requestId: string) => ({ type: 'combat.resolveDamagePrompt' as const, protocolVersion: 2 as const, requestId, promptId: prompt.id, characterName: sheet.name, generation: 1, action: 'armor_and_hp' as const, hpMarks: 1, armorMarks: 1 })
      await expect(commands.mutate('player-b', '乙', resolve('resolve-fail'))).rejects.toMatchObject({ code: 'PERSISTENCE_FAILED' })
      expect(db.snapshot('player-b', [])?.room.characters[0].resources.hp.slice(0, 3)).toEqual([false, false, false])
      expect(db.snapshot('player-b', [])?.room.characters[0].resources.armor).toEqual([false])
      expect(db.damagePrompt(prompt.id)?.resolved).toBe(false)
      await commands.mutate('player-b', '乙', resolve('resolve-ok'))
      expect(new RoomV2Storage(state.storage).snapshot('player-b', [])?.room.characters[0].resources.hp.slice(0, 3)).toEqual([true, false, false])
      expect(new RoomV2Storage(state.storage).snapshot('player-b', [])?.room.characters[0].resources.armor).toEqual([true])
      expect(db.damagePrompt(prompt.id)).toBeNull()
      await commands.mutate('player-a', '甲', { type: 'character.delete', protocolVersion: 2, requestId: 'delete', name: sheet.name, generation: 1 })
      expect(db.snapshot('player-b', [])?.room.characterBindings).toEqual({})
    })
  })
  it('prunes resolved and expired damage prompts', async () => {
    const { stub } = await createRoom('WRKPRUNE')
    await runInDurableObject(stub, async (_, state) => {
      const db = new RoomV2Storage(state.storage)
      const prompt = (id: string): CombatDamagePrompt => ({ id, targetCharacterName: '阿岚', targetCharacterGeneration: 1, targetPlayerId: 'player-b', attackerName: '哥布林', hitTotal: 18, evasion: 12, critical: false, damageTotal: 9, damageDetail: '9', severity: 'major', suggestedHp: 2, createdAt: new Date().toISOString() })
      db.saveDamagePrompt(prompt('fresh'))
      db.saveDamagePrompt(prompt('resolved'))
      db.resolveDamagePrompt('resolved')
      expect(db.damagePrompt('fresh')).not.toBeNull()
      expect(db.damagePrompt('resolved')).toBeNull()
      state.storage.sql.exec('UPDATE panel_v2_damage_prompts SET created_at_ms = 0 WHERE id = ?', 'fresh')
      db.saveDamagePrompt(prompt('trigger'))
      expect(db.damagePrompt('fresh')).toBeNull()
      expect(db.damagePrompt('trigger')).not.toBeNull()
    })
  })
  it('clears stale character bindings when restoring a backup', async () => {
    const { stub } = await createRoom('WRKRSTB')
    await runInDurableObject(stub, async (_, state) => {
      const db = new RoomV2Storage(state.storage)
      const commands = new RoomV2Commands(db, () => undefined)
      await commands.replace('delivery', 'deliver-restore', daggerheart as CharacterSheetJson)
      const character = db.snapshot('player-a', [])!.room.characters[0]
      await commands.mutate('player-a', '甲', { type: 'character.bindOwner', protocolVersion: 2, requestId: 'claim', name: character.name, generation: character.generation, playerId: 'player-a' })
      const backup = db.export() as { room: Record<string, unknown>; characters: unknown[] }
      expect(backup.room.characterBindings).toEqual({ [character.name]: 'player-a' })
      const restored = await routeRoomV2(new Request('https://worker.test/api/v2/rooms/restore', { method: 'POST', body: JSON.stringify({ nickname: '恢复', backup }) }), env)
      expect(restored?.status).toBe(200)
      const payload = await restored?.json() as { room: { characterBindings: Record<string, string> } }
      expect(payload.room.characterBindings).toEqual({})
    })
  })
  it('commits automatic Fear and Hope with rolls in SQLite and skips reaction retries', async () => {
    const { stub } = await createRoom('WRKAU2')
    await runInDurableObject(stub, async (_, state) => {
      const db = new RoomV2Storage(state.storage)
      const sheet = { ruleSetId: 'daggerheart' as const, name: '阿岚', hope: 2, hp: [false], stress: [false], armorBoxes: [false], cards: [] }
      const resources = { hope: 2, hopeMax: 3, hp: [false], stress: [false], armor: [false] }
      db.saveCharacter(sheet.name, 1, 0, sheet, summaryFromSheet(sheet, resources, 1, 0), resources)
      const values = [11, 0, 0, 11, 0, 11]
      let index = 0
      const commands = new RoomV2Commands(db, () => undefined, { randomInt: () => values[index++ % values.length] })
      await commands.mutate('player-a', '甲', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'enable', patch: { enabled: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true } })
      const roll = (requestId: string, reaction = false) => ({ type: 'dice.roll' as const, protocolVersion: 2 as const, requestId, payload: { mode: 'dual' as const, modifier_mode: 'normal' as const, repeat: 1, modifier: 0, dice: [], source_character_name: sheet.name, ...(reaction ? { reaction: true } : {}) } })
      await commands.mutate('player-a', '甲', roll('hope'))
      await commands.mutate('player-a', '甲', roll('hope'))
      await commands.mutate('player-a', '甲', roll('fear'))
      await commands.mutate('player-a', '甲', roll('reaction', true))
      const snapshot = new RoomV2Storage(state.storage).snapshot('player-a', [])!.room
      expect(snapshot.characters[0].resources.hope).toBe(3)
      expect(snapshot.fear.value).toBe(1)
      expect(snapshot.dice).toHaveLength(3)
      expect(snapshot.dice[0].automation_effects).toEqual([{ type: 'hope', characterName: sheet.name, delta: 1, value: 3 }])
      expect(snapshot.dice[1].automation_effects).toEqual([{ type: 'fear', delta: 1, value: 1 }])
      expect(snapshot.dice[2].reaction).toBe(true)
      expect(snapshot.dice[2].automation_effects).toBeUndefined()
    })
  })
  it('shares durable action logs between members and restores the focused JSON backup', async () => {
    const { stub, room } = await createRoom('WRKLOG')
    const a = await socketFor(stub, room, room.players[0])
    const b = await socketFor(stub, room, room.players[1])
    const send = async (socket: WebSocket, requestId: string, operation: object) => {
      const ack = nextMessage(socket, 'operation.ack', requestId)
      socket.send(JSON.stringify({ protocolVersion: 2, requestId, ...operation }))
      return ack
    }
    const snapshot = async (socket: WebSocket) => {
      const received = nextMessage(socket, 'room.snapshot')
      socket.send(JSON.stringify({ type: 'room.sync', protocolVersion: 2, afterSeq: 0, pendingRequestIds: [] }))
      return (await received).room
    }
    try {
      await runInDurableObject(stub, async (_, state) => {
        const commands = new RoomV2Commands(new RoomV2Storage(state.storage), () => undefined)
        await commands.replace('delivery', 'deliver-log', daggerheart as CharacterSheetJson)
      })
      const initial = await snapshot(a)
      const character = initial.characters[0]
      const observed = nextMessage(b, 'character.resourcesChanged', 'log-resource')
      await send(a, 'log-resource', { type: 'character.setMark', name: character.name, generation: character.generation, resource: 'hp', index: 0, marked: true })
      expect((await observed).log).toMatchObject({ actorId: 'player-a', actorName: '甲', text: expect.stringContaining('标记生命') })
      await Promise.all([
        send(a, 'log-fear', { type: 'room.adjustFear', delta: 1 }),
        send(b, 'log-clock', { type: 'clock.create', id: 'reinforcements', name: '援军', max: 6, value: 2 }),
      ])
      const custom = { type: 'room.appendLog', text: '巨龙攻击：未命中', tag: '战斗' }
      const combatEvent = nextMessage(a, 'room.logAppended', 'log-combat')
      await send(b, 'log-combat', custom)
      expect((await combatEvent).entry).toMatchObject({ actorId: 'player-b', actorName: '乙', text: custom.text })
      await send(b, 'log-combat', custom)
      const left = await snapshot(a)
      const right = await snapshot(b)
      expect(left.roomLog).toEqual(right.roomLog)
      expect(left.roomLog).toHaveLength(5)
      await runInDurableObject(stub, async (_, state) => {
        const db = new RoomV2Storage(state.storage)
        expect(db.roomLog()).toEqual(left.roomLog)
        state.storage.sql.exec("CREATE TRIGGER fail_log_receipt BEFORE INSERT ON panel_v2_receipts WHEN NEW.request_id = 'log-rollback' BEGIN SELECT RAISE(ABORT, 'simulated failure'); END")
      })
      const failure = nextMessage(a, 'operation.error', 'log-rollback')
      a.send(JSON.stringify({ type: 'room.adjustFear', protocolVersion: 2, requestId: 'log-rollback', delta: 1 }))
      expect(await failure).toMatchObject({ code: 'PERSISTENCE_FAILED' })
      expect((await snapshot(a)).roomLog).toEqual(left.roomLog)
      expect((await snapshot(a)).fear.value).toBe(1)

      const authorization = `Bearer ${await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'player-a', nickname: '甲' })}`
      const backup = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/export', { headers: { Authorization: authorization } }))).json() as { room: Record<string, unknown>; characters: unknown[] }
      expect(Object.keys(backup.room).sort()).toEqual(['automation', 'characterActions', 'characterBindings', 'characters', 'clocks', 'dice', 'fear', 'map', 'name', 'sceneActive', 'spotlightTokenId', 'statusDefs', 'statuses', 'xCard'])
      expect(backup.characters).toHaveLength(1)
      const restored = await routeRoomV2(new Request('https://worker.test/api/v2/rooms/restore', { method: 'POST', body: JSON.stringify({ nickname: '恢复', backup }) }), env)
      expect(restored?.status).toBe(200)
      expect(await restored?.json()).toMatchObject({ room: {
        characters: [{ name: character.name, resources: { hp: [true, ...character.resources.hp.slice(1)] } }],
        fear: { value: 1 }, clocks: [{ id: 'reinforcements', name: '援军', max: 6, value: 2 }], dice: [], roomLog: [], xCard: { active: false },
      } })
      const cleared = nextMessage(a, 'room.logCleared', 'log-clear')
      await send(b, 'log-clear', { type: 'room.clearLog' })
      await cleared
      expect((await snapshot(a)).roomLog).toEqual([])
      expect((await snapshot(b)).roomLog).toEqual([])
    } finally { a.close(); b.close() }
  })
  it('commits map edits once, rolls back failed receipts, and accepts legacy map backups', async () => {
    const { stub, room } = await createRoom('WRK014')
    const a = await socketFor(stub, room, room.players[0])
    const b = await socketFor(stub, room, room.players[1])
    try {
      const sync = { type: 'room.sync', protocolVersion: 2, mapEvents: true, afterSeq: 0, pendingRequestIds: [] }
      for (const socket of [a, b]) {
        const snapshot = nextMessage(socket, 'room.snapshot')
        socket.send(JSON.stringify(sync))
        expect((await snapshot).room.map).toEqual({ tokens: [], strokes: [], groundVfx: [] })
      }
      const send = (socket: WebSocket, requestId: string, operation: object) => {
        const ack = nextMessage(socket, 'operation.ack', requestId)
        socket.send(JSON.stringify({ protocolVersion: 2, requestId, ...operation }))
        return ack
      }
      const token = { id: 'same-cell', image: 'hero', name: '队长', labelColor: '#263950', x: 4, y: 6 }
      const createdEvent = nextMessage(b, 'map.token.changed', 'token-add')
      await send(a, 'token-add', { type: 'map.token.create', token })
      expect(await createdEvent).toMatchObject({ token })
      await Promise.all([
        send(a, 'token-move', { type: 'map.token.update', id: token.id, patch: { x: 12, y: 8 } }),
        send(b, 'token-name', { type: 'map.token.update', id: token.id, patch: { name: '领队', labelColor: '#833614' } }),
      ])
      const resized = nextMessage(b, 'map.token.changed', 'token-size')
      const resizeCommand = { type: 'map.token.update', id: token.id, patch: { size: 3 } }
      const resizeAck = await send(a, 'token-size', resizeCommand)
      expect(await resized).toMatchObject({ token: { id: token.id, size: 3 } })
      expect(await send(a, 'token-size', resizeCommand)).toEqual(resizeAck)
      const atEdge = nextMessage(b, 'map.token.changed', 'token-edge')
      await send(a, 'token-edge', { type: 'map.token.update', id: token.id, patch: { x: 39, y: 39 } })
      expect(await atEdge).toMatchObject({ token: { size: 3, x: 37, y: 37 } })
      await send(a, 'token-back', { type: 'map.token.update', id: token.id, patch: { x: 12, y: 8 } })
      const enemyStatus = { hpMarked: 2, hpMax: 5, stressMarked: 1, stressMax: 3 }
      await send(a, 'token-status', { type: 'map.token.update', id: token.id, patch: { enemyStatus } })
      const stroke: MapStroke = { id: 'first-stroke', color: '#263950', width: 0.16, points: [[2, 3], [4, 5], [2, 7]] }
      const added = nextMessage(b, 'map.stroke.added', 'stroke-add')
      const first = await send(a, 'stroke-add', { type: 'map.stroke.add', stroke })
      expect(await added).toMatchObject({ stroke })
      expect(await send(a, 'stroke-add', { type: 'map.stroke.add', stroke })).toEqual(first)
      const recovered = nextMessage(a, 'room.snapshot')
      a.send(JSON.stringify({ ...sync, pendingRequestIds: ['stroke-add'] }))
      expect(await recovered).toMatchObject({ receipts: [first], room: { map: { tokens: [{ ...token, name: '领队', x: 12, y: 8, labelColor: '#833614', size: 3, enemyStatus }], strokes: [stroke] } } })

      const authorization = `Bearer ${await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: room.players[0].id, nickname: room.players[0].nickname })}`
      const exported = await stub.fetch(new Request('https://room-v2.internal/internal/v2/export', { headers: { Authorization: authorization } }))
      const backup = await exported.json() as { room: RoomSnapshot['room'] }
      const restore = (backup: unknown) => routeRoomV2(new Request('https://worker.test/api/v2/rooms/restore', {
        method: 'POST', body: JSON.stringify({ nickname: '恢复', backup }),
      }), env)
      const restored = await restore(backup)
      expect(restored?.status).toBe(200)
      expect(await restored?.json()).toMatchObject({ room: { map: { tokens: [{ ...token, name: '领队', x: 12, y: 8, labelColor: '#833614', size: 3, enemyStatus }], strokes: [stroke] } } })
      expect(backup.room).toHaveProperty('map')
      const legacyMap = { tokens: [{ ...token, name: '领队', x: 12, y: 8, labelColor: '#833614', size: 3 }], strokes: [stroke] }
      expect(await (await restore({ ...backup, room: { ...backup.room, map: legacyMap } }))?.json()).toMatchObject({ room: { map: legacyMap } })
      const oldRoom = { ...backup.room }
      delete oldRoom.map
      expect(await (await restore({ ...backup, room: oldRoom }))?.json()).toMatchObject({ room: { map: { tokens: [], strokes: [] } } })

      await runInDurableObject(stub, async (_, state) => {
        state.storage.sql.exec("CREATE TRIGGER fail_map_receipt BEFORE INSERT ON panel_v2_receipts WHEN NEW.request_id = 'map-rollback' BEGIN SELECT RAISE(ABORT, 'simulated failure'); END")
      })
      const failure = nextMessage(a, 'operation.error', 'map-rollback')
      a.send(JSON.stringify({ type: 'map.stroke.add', protocolVersion: 2, requestId: 'map-rollback', stroke: { ...stroke, id: 'not-committed' } }))
      expect(await failure).toMatchObject({ code: 'PERSISTENCE_FAILED' })
      await runInDurableObject(stub, async (_, state) => {
        const db = new RoomV2Storage(state.storage)
        expect(db.mapHasStroke('not-committed')).toBe(false)
        expect(db.metaRow()?.seq).toBe((await recovered).room.seq)
        expect(db.receipt(room.players[0].id, 'map-rollback')).toBeNull()
      })
      const invalid = nextMessage(a, 'operation.error', 'too-many-points')
      a.send(JSON.stringify({ type: 'map.stroke.add', protocolVersion: 2, requestId: 'too-many-points', stroke: { ...stroke, points: Array(MAP_STROKE_POINTS + 1).fill([1, 1]) } }))
      expect(await invalid).toMatchObject({ code: 'INVALID_COMMAND' })
      const removed = await send(b, 'stroke-delete', { type: 'map.stroke.delete', id: stroke.id })
      expect(await send(a, 'stroke-delete-again', { type: 'map.stroke.delete', id: stroke.id })).toMatchObject({ seq: removed.seq })
      await send(b, 'token-delete', { type: 'map.token.delete', id: token.id })
      await send(a, 'late-move', { type: 'map.token.update', id: token.id, patch: { x: 2, y: 4 } })
      const final = nextMessage(b, 'room.snapshot')
      b.send(JSON.stringify(sync))
      expect((await final).room.map).toEqual({ tokens: [], strokes: [], groundVfx: [] })
    } finally {
      a.close()
      b.close()
    }
  })

  it('enforces the combined map byte limit at commit and allows edits again after erasure', async () => {
    const { stub, room } = await createRoom('WRK015')
    const template: MapStroke = {
      id: 'capacity', color: '#233954', width: 0.16,
      points: Array.from({ length: MAP_STROKE_POINTS }, (_, index) => [+(index * 0.071).toFixed(2), +(12 + index % 59 * 0.247).toFixed(2)]),
    }
    await runInDurableObject(stub, async (_, state) => {
      const db = new RoomV2Storage(state.storage)
      let bytes = 0
      for (let index = 0; ; index++) {
        const stroke = { ...template, id: `filled-${index}` }
        const size = utf8Bytes(JSON.stringify(stroke))
        if (bytes + size > MAP_DATA_BYTES) break
        expect(db.transaction(() => db.saveMapItem('stroke', stroke))).toBe(true)
        bytes += size
      }
      expect(bytes).toBeGreaterThan(MAP_DATA_BYTES * 0.98)
    })
    const socket = await socketFor(stub, room, room.players[0])
    try {
      const add = { protocolVersion: 2, type: 'map.stroke.add', requestId: 'capacity', stroke: template }
      const rejected = nextMessage(socket, 'operation.error', add.requestId)
      socket.send(JSON.stringify(add))
      expect(await rejected).toMatchObject({ code: 'INVALID_COMMAND', message: expect.stringContaining('容量上限') })
      const removed = nextMessage(socket, 'operation.ack', 'free-space')
      socket.send(JSON.stringify({ protocolVersion: 2, type: 'map.stroke.delete', requestId: 'free-space', id: 'filled-0' }))
      expect((await removed).seq).toBe(1)
      const added = nextMessage(socket, 'operation.ack', add.requestId)
      socket.send(JSON.stringify(add))
      expect((await added).seq).toBe(2)
    } finally {
      socket.close()
    }
  })

  it('migrates existing receipt tables without losing their retry records', async () => {
    const { stub } = await createRoom('WRK013')
    await runInDurableObject(stub, async (_, state) => {
      state.storage.sql.exec('DROP TABLE panel_v2_receipts')
      state.storage.sql.exec('CREATE TABLE panel_v2_receipts (actor TEXT NOT NULL, request_id TEXT NOT NULL, payload_hash TEXT NOT NULL, seq INTEGER NOT NULL, result_json TEXT NOT NULL, PRIMARY KEY (actor, request_id))')
      state.storage.sql.exec('INSERT INTO panel_v2_receipts (actor, request_id, payload_hash, seq, result_json) VALUES (?, ?, ?, ?, ?)', 'player-a', 'legacy-request', 'hash', 1, '{}')
      const db = new RoomV2Storage(state.storage)
      db.initialize()
      expect(db.receipt('player-a', 'legacy-request')).not.toBeNull()
      expect(state.storage.sql.exec<{ created_at_ms: number }>('SELECT created_at_ms FROM panel_v2_receipts WHERE request_id = ?', 'legacy-request').one().created_at_ms).toBe(0)
    })
  })

  it('prunes expired receipts while retaining recent and newly migrated receipts', async () => {
    const { stub } = await createRoom('WRK012')
    await runInDurableObject(stub, async (_, state) => {
      const db = new RoomV2Storage(state.storage)
      const now = Date.now()
      const day = 24 * 60 * 60 * 1000
      const add = (id: string, createdAtMs: number) => state.storage.sql.exec(
        'INSERT INTO panel_v2_receipts (actor, request_id, payload_hash, seq, result_json, created_at_ms) VALUES (?, ?, ?, 1, ?, ?)',
        'player-a', id, 'hash', '{}', createdAtMs,
      )
      add('expired', now - 32 * day)
      add('recent', now - day)
      add('legacy', 0)
      db.saveReceipt('player-a', 'trigger', 'hash', 2, {})
      expect(db.receipt('player-a', 'expired')).toBeNull()
      expect(db.receipt('player-a', 'legacy')).not.toBeNull()
      expect(db.receipt('player-a', 'recent')).not.toBeNull()
      state.storage.sql.exec('UPDATE panel_v2_receipt_gc SET legacy_epoch_ms = ?, last_pruned_at_ms = 0 WHERE id = 1', now - 32 * day)
      db.saveReceipt('player-a', 'next-trigger', 'hash', 3, {})
      expect(db.receipt('player-a', 'legacy')).toBeNull()
      expect(db.receipt('player-a', 'recent')).not.toBeNull()
    })
  })

  it('does not persist repeat joins and keeps signed sessions usable', async () => {
    const { stub, room } = await createRoom('WRK010')
    let lastPlayer: StoredMeta['players'][number] | undefined
    for (let index = 0; index < 16; index++) {
      const response = await stub.fetch(new Request('https://room-v2.internal/internal/v2/join', {
        method: 'POST', body: JSON.stringify({ playerId: `returning-${index}`, nickname: '重复加入的玩家' }),
      }))
      expect(response.status).toBe(200)
      lastPlayer = (await response.json() as { player: StoredMeta['players'][number] }).player
    }
    await runInDurableObject(stub, async (_, state) => {
      expect(new RoomV2Storage(state.storage).meta()?.players).toEqual([room.players[0]])
    })
    const socket = await socketFor(stub, room, lastPlayer!)
    const token = await signRoomV2Session(env.SESSION_SECRET, {
      roomId: room.roomId, inviteCode: room.inviteCode, playerId: lastPlayer!.id, nickname: lastPlayer!.nickname,
    })
    const snapshot = await stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${token}` } }))
    expect(snapshot.status).toBe(200)
    expect((await snapshot.json() as { room: { members: Array<{ id: string }> } }).room.members.map(member => member.id)).toEqual(['player-a', lastPlayer!.id])
    socket.close()
  })

  it('allows more than eight players online at once', async () => {
    const { stub, room } = await createRoom('WRK011')
    const sockets: WebSocket[] = []
    for (let index = 0; index < 10; index++) {
      const player = { id: `online-${index}`, nickname: `玩家${index}` }
      const joined = await stub.fetch(new Request('https://room-v2.internal/internal/v2/join', {
        method: 'POST', body: JSON.stringify({ playerId: player.id, nickname: player.nickname }),
      }))
      expect(joined.status).toBe(200)
      await joined.arrayBuffer()
      sockets.push(await socketFor(stub, room, player))
    }
    const token = await signRoomV2Session(env.SESSION_SECRET, {
      roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'online-0', nickname: '玩家0',
    })
    const snapshot = await stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${token}` } }))
    expect((await snapshot.json() as { room: { members: Array<{ online: boolean }> } }).room.members.filter(member => member.online)).toHaveLength(10)
    for (const socket of sockets) socket.close()
  })

  it('keeps a legacy room after its old expiry alarm and still allows joining', async () => {
    const { stub, room } = await createRoom('WRK009')
    await runInDurableObject(stub, async (instance, state) => {
      const legacy = { ...room, expiresAt: '2020-01-01T00:00:00.000Z' }
      state.storage.sql.exec('UPDATE panel_v2_meta SET room_json = ? WHERE id = 1', JSON.stringify(legacy))
      await state.storage.setAlarm(Date.now() + 60_000)
      await instance.alarm()
      expect(await state.storage.getAlarm()).toBeNull()
      expect(new RoomV2Storage(state.storage).meta()?.roomId).toBe(room.roomId)
    })
    const joined = await stub.fetch(new Request('https://room-v2.internal/internal/v2/join', {
      method: 'POST', body: JSON.stringify({ playerId: 'late-player', nickname: '迟到玩家' }),
    }))
    expect(joined.status).toBe(200)
  })

  it('broadcasts a countdown to another member and includes it in later snapshots', async () => {
    const { stub, room } = await createRoom('WRK007')
    const first = await socketFor(stub, room, room.players[0])
    const second = await socketFor(stub, room, room.players[1])
    const changed = new Promise<RoomEvent>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('timed out waiting for clock.changed')), 5_000)
      second.addEventListener('message', message => {
        const event = JSON.parse(String(message.data)) as RoomEvent
        if (event.type === 'clock.changed') { clearTimeout(timeout); resolve(event) }
      })
    })
    first.send(JSON.stringify({ type: 'clock.create', protocolVersion: 2, requestId: 'create-clock', id: 'clock-1', name: '援军抵达', max: 6 }))
    await expect(changed).resolves.toMatchObject({ type: 'clock.changed', clock: { id: 'clock-1', name: '援军抵达', value: 0, max: 6 } })
    await runInDurableObject(stub, async (_instance, state) => {
      const storage = new RoomV2Storage(state.storage)
      expect(storage.snapshot('player-b', [])?.room.clocks).toEqual([{ id: 'clock-1', name: '援军抵达', value: 0, max: 6 }])
    })
    first.close(); second.close()
  })
  it('updates online members when tabs connect and close, counting two tabs for one player once', async () => {
    const { stub, room } = await createRoom('WRK006')
    const first = await socketFor(stub, room, room.players[0])

    const joined = nextPresence(first)
    const second = await socketFor(stub, room, room.players[1])
    expect((await joined).members).toMatchObject([
      { id: 'player-a', online: true }, { id: 'player-b', online: true },
    ])

    const anotherTab = nextPresence(first)
    const third = await socketFor(stub, room, room.players[1])
    expect((await anotherTab).members.filter(member => member.online)).toHaveLength(2)

    const oneTabClosed = nextPresence(first)
    second.close()
    expect((await oneTabClosed).members.find(member => member.id === 'player-b')?.online).toBe(true)

    const lastTabClosed = nextPresence(first)
    third.close()
    expect((await lastTabClosed).members.find(member => member.id === 'player-b')).toBeUndefined()
    first.close()
  })

  it('uses the query session token when a same-origin preview forwards Basic Auth', async () => {
    const { stub, room } = await createRoom('WRK000')
    const socket = await socketFor(stub, room, room.players[0], 'Basic dGVzdGVyOnByZXZpZXc=')
    const snapshot = new Promise<{ type: string; room: { roomId: string } }>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('timed out waiting for room.snapshot')), 5_000)
      socket.addEventListener('message', message => {
        clearTimeout(timeout)
        resolve(JSON.parse(String(message.data)) as { type: string; room: { roomId: string } })
      })
    })
    socket.send(JSON.stringify({ type: 'room.sync', protocolVersion: 2, afterSeq: 0, pendingRequestIds: [] }))
    await expect(snapshot).resolves.toMatchObject({ type: 'room.snapshot', room: { roomId: room.roomId } })
    socket.close()
  })

  it('uses real SQLite membership and broadcasts one persisted roll to two WebSockets', async () => {
    const { stub, room } = await createRoom('WRK001')
    const first = await socketFor(stub, room, room.players[0])
    const second = await socketFor(stub, room, room.players[1])
    const firstRoll = nextRoll(first)
    const secondRoll = nextRoll(second)
    first.send(JSON.stringify({
      type: 'dice.roll', protocolVersion: 2, requestId: 'workerd-roll',
      payload: { mode: 'standard', modifier_mode: 'normal', repeat: 1, modifier: 0, dice: [{ sides: 20, count: 1 }] },
    }))
    const [initiator, observer] = await Promise.all([firstRoll, secondRoll])
    expect(initiator.requestId).toBe('workerd-roll')
    expect(observer.roll.id).toBe(initiator.roll.id)
    expect(observer.roll).toEqual(initiator.roll)

    await runInDurableObject(stub, async (_instance, state) => {
      const storage = new RoomV2Storage(state.storage)
      expect(storage.sessionAccess('player-a')).toMatchObject({ roomId: room.roomId, inviteCode: room.inviteCode, member: true })
      expect(storage.sessionAccess('missing')).toMatchObject({ member: false })
      expect(state.storage.sql.exec<{ seq: number }>('SELECT seq FROM panel_v2_meta WHERE id = 1').one().seq).toBe(1)
      expect(state.storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM panel_v2_receipts WHERE actor = ? AND request_id = ?', 'player-a', 'workerd-roll').one().count).toBe(1)
      const record = state.storage.sql.exec<{ record_json: string }>('SELECT record_json FROM panel_v2_dice WHERE seq = 1').one()
      expect(JSON.parse(record.record_json)).toEqual(initiator.roll)
    })
    first.close(); second.close()
  })

  it('rolls back intermediate SQLite writes when a transaction throws', async () => {
    const { stub } = await createRoom('WRK002')
    await runInDurableObject(stub, async (_instance, state) => {
      expect(() => state.storage.transactionSync(() => {
        state.storage.sql.exec("UPDATE panel_v2_meta SET seq = 99 WHERE id = 1")
        state.storage.sql.exec("INSERT INTO panel_v2_dice (seq, id, record_json) VALUES (99, 'partial', '{}')")
        throw new Error('injected transaction failure')
      })).toThrow('injected transaction failure')
      expect(state.storage.sql.exec<{ seq: number }>('SELECT seq FROM panel_v2_meta WHERE id = 1').one().seq).toBe(0)
      expect(state.storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM panel_v2_dice').one().count).toBe(0)
    })
  })

  it('trims existing padded resource arrays to the builder’s displayed maxima in snapshots', async () => {
    const { stub } = await createRoom('WRK003')
    await runInDurableObject(stub, async (_instance, state) => {
      const storage = new RoomV2Storage(state.storage)
      const sheet = { ruleSetId: 'daggerheart' as const, name: '阿德兰', hope: 3, hpMax: 18, stressMax: 18,
        hp: Array(18).fill(false) as boolean[], stress: Array(18).fill(false) as boolean[], armorBoxes: Array(12).fill(false) as boolean[],
        cards: [{ id: 'Human-HighStamina' }],
        desktopView: { version: 1 as const, evasion: '9', armorValue: '2', minorThreshold: '17', majorThreshold: '26',
          attributes: { agility: '+2', strength: '+3', finesse: '0', instinct: '+1', presence: '0', knowledge: '-1' },
          hpMax: 7, stressMax: 7, armorMax: 12, primaryWeaponAttribute: '', primaryWeaponRange: '', secondaryWeaponAttribute: '', secondaryWeaponRange: '' },
      }
      const resources = { hope: 3, hopeMax: 6, hp: [...sheet.hp], stress: [...sheet.stress], armor: [...sheet.armorBoxes] }
      resources.hp[0] = true
      resources.stress[0] = true
      storage.saveCharacter(sheet.name, 1, 0, sheet, summaryFromSheet(sheet, resources, 1, 0), resources)
      const character = storage.snapshot('player-a', [])!.room.characters[0]
      expect(character.resources.hp).toHaveLength(7)
      expect(character.resources.stress).toHaveLength(7)
      expect(character.resources.hp[0]).toBe(true)
      expect(character.resources.stress[0]).toBe(true)
      expect(character.minorThreshold).toBe('17')
    })
  })

  it('persists a clicked gold chest through a new storage read', async () => {
    const { stub } = await createRoom('WRK004')
    await runInDurableObject(stub, async (_instance, state) => {
      const storage = new RoomV2Storage(state.storage)
      const sheet = { ruleSetId: 'daggerheart' as const, name: '阿岚', hope: 2,
        hp: Array(6).fill(false) as boolean[], stress: Array(6).fill(false) as boolean[],
        armorBoxes: [false], gold: Array(20).fill(false) as boolean[], cards: [],
      }
      const resources = { hope: 2, hopeMax: 6, hp: sheet.hp, stress: sheet.stress, armor: sheet.armorBoxes, gold: Array(21).fill(false) as boolean[] }
      storage.saveCharacter(sheet.name, 1, 0, sheet, summaryFromSheet(sheet, resources, 1, 0), resources)
      const commands = new RoomV2Commands(storage, () => undefined)
      await commands.mutate('player-a', '甲', { type: 'character.setMark', protocolVersion: 2, requestId: 'gold-chest', name: sheet.name, generation: 1, resource: 'gold', index: 20, marked: true })
      const restored = new RoomV2Storage(state.storage)
      expect(restored.sheet(sheet.name)?.resources.gold?.[20]).toBe(true)
      expect((restored.sheet(sheet.name)?.sheet.gold as boolean[])[20]).toBe(true)
      expect(restored.snapshot('player-a', [])?.room.characters[0].resources.gold?.[20]).toBe(true)
    })
  })

  it('allows only the creator to permanently delete all room storage', async () => {
    const { stub, room } = await createRoom('WRK005')
    const tokenFor = (player: StoredMeta['players'][number]) => signRoomV2Session(env.SESSION_SECRET, {
      roomId: room.roomId, inviteCode: room.inviteCode, playerId: player.id, nickname: player.nickname,
    })
    const remove = async (player: StoredMeta['players'][number]) => stub.fetch(new Request('https://room-v2.internal/internal/v2/delete', {
      method: 'DELETE', headers: { Authorization: `Bearer ${await tokenFor(player)}` },
    }))

    expect((await remove(room.players[1])).status).toBe(403)
    expect((await remove(room.players[0])).status).toBe(200)

    const join = await stub.fetch(new Request('https://room-v2.internal/internal/v2/join', {
      method: 'POST', body: JSON.stringify({ playerId: 'late-player', nickname: '迟到者' }),
    }))
    expect(join.status).toBe(404)
  })

  it('allows the GM to delete without a key and preserves owner-key compatibility', async () => {
    const room = { ...meta('WRK008'), ownerKeyHash: await roomOwnerKeyHash('a'.repeat(64)) }
    const stub = env.ROOMS_V2.getByName(room.inviteCode)
    const created = await stub.fetch(new Request('https://room-v2.internal/internal/v2/create', { method: 'POST', body: JSON.stringify(room) }))
    expect(created.status).toBe(200)
    await created.arrayBuffer()
    const tokenFor = (playerId: string, nickname: string) => signRoomV2Session(env.SESSION_SECRET, {
      roomId: room.roomId, inviteCode: room.inviteCode, playerId, nickname,
    })
    const remove = async (playerId: string, nickname: string, key?: string) => stub.fetch(new Request('https://room-v2.internal/internal/v2/delete', {
      method: 'DELETE', headers: { Authorization: `Bearer ${await tokenFor(playerId, nickname)}`, ...(key ? { 'X-Room-Owner-Key': key } : {}) },
    }))
    expect((await remove('player-b', '乙')).status).toBe(403)
    expect((await remove('player-b', '乙', 'a'.repeat(64))).status).toBe(403)
    const joined = await stub.fetch(new Request('https://room-v2.internal/internal/v2/join', {
      method: 'POST', body: JSON.stringify({ playerId: 'player-c', nickname: '甲' }),
    }))
    expect(joined.status).toBe(200)
    await joined.arrayBuffer()
    expect((await remove('player-c', '甲', 'b'.repeat(64))).status).toBe(403)
    expect((await remove('player-c', '甲', 'a'.repeat(64))).status).toBe(200)
  })

  it('transfers live GM powers and permits a claim after the GM disconnects', async () => {
    const { stub, room } = await createRoom('WRKGM1')
    await runInDurableObject(stub, async (_, state) => {
      const db = new RoomV2Storage(state.storage)
      const sheet = { ruleSetId: 'daggerheart' as const, name: '阿岚', hope: 2, hp: [false], stress: [false], armorBoxes: [false], cards: [] }
      const resources = { hope: 2, hopeMax: 3, hp: [false], stress: [false], armor: [false] }
      db.saveCharacter(sheet.name, 1, 0, sheet, summaryFromSheet(sheet, resources, 1, 0), resources)
      expect(db.snapshot('player-a', [])?.room.gmId).toBe('player-a')
    })
    const creator = await socketFor(stub, room, room.players[0])
    const player = await socketFor(stub, room, room.players[1])
    const send = async (socket: WebSocket, requestId: string, command: Record<string, unknown>) => {
      const ack = nextMessage(socket, 'operation.ack', requestId)
      socket.send(JSON.stringify({ ...command, protocolVersion: 2, requestId }))
      return ack
    }
    await send(player, 'bind-gm', { type: 'character.bindOwner', name: '阿岚', generation: 1, playerId: 'player-b' })
    await send(creator, 'transfer-gm', { type: 'room.setGm', targetPlayerId: 'player-b' })
    await runInDurableObject(stub, async (_, state) => { expect(new RoomV2Storage(state.storage).meta()?.gmId).toBe('player-b') })
    const denied = nextMessage(creator, 'operation.error', 'old-settings')
    creator.send(JSON.stringify({ type: 'room.updateAutomation', protocolVersion: 2, requestId: 'old-settings', patch: { enabled: true } }))
    await expect(denied).resolves.toMatchObject({ code: 'INVALID_COMMAND' })
    await send(player, 'new-settings', { type: 'room.updateAutomation', patch: { enabled: true, damagePromptOnHit: true } })
    const prompt = { id: 'workerd-gm-prompt', targetCharacterName: '阿岚', targetCharacterGeneration: 1, targetPlayerId: 'player-b', attackerName: '哥布林', hitTotal: 18, evasion: 12, critical: false, damageTotal: 9, damageDetail: '9', severity: 'major', suggestedHp: 2 }
    const oldPrompt = nextMessage(creator, 'operation.error', 'old-prompt')
    creator.send(JSON.stringify({ type: 'combat.sendDamagePrompt', protocolVersion: 2, requestId: 'old-prompt', prompt }))
    await expect(oldPrompt).resolves.toMatchObject({ code: 'INVALID_COMMAND' })
    await send(player, 'new-prompt', { type: 'combat.sendDamagePrompt', prompt })
    const token = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'player-b', nickname: '乙' })
    const removed = await stub.fetch(new Request('https://room-v2.internal/internal/v2/delete', { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }))
    expect(removed.status).toBe(200)
    creator.close(); player.close()

    const offline = await createRoom('WRKGM2')
    const claimant = await socketFor(offline.stub, offline.room, offline.room.players[1])
    const offlineToken = await signRoomV2Session(env.SESSION_SECRET, { roomId: offline.room.roomId, inviteCode: offline.room.inviteCode, playerId: 'player-b', nickname: '乙' })
    const snapshot = async () => (await offline.stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${offlineToken}` } }))).json() as Promise<{ room: { gmId: string; members: Array<{ id: string; online: boolean }> } }>
    expect((await snapshot()).room).toMatchObject({ gmId: 'player-a', members: [{ id: 'player-a', online: false }, { id: 'player-b', online: true }] })
    const claimAck = nextMessage(claimant, 'operation.ack', 'offline-claim')
    claimant.send(JSON.stringify({ type: 'room.setGm', protocolVersion: 2, requestId: 'offline-claim', targetPlayerId: 'player-b' }))
    await claimAck
    await runInDurableObject(offline.stub, async (_, state) => { expect(new RoomV2Storage(state.storage).meta()?.gmId).toBe('player-b') })
    claimant.close()
  })

  it('returns an owner key only on creation and forwards it for public deletion', async () => {
    const created = await routeRoomV2(new Request('https://rooms.example/api/v2/rooms', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: '甲', room_name: '密钥测试' }),
    }), env)
    expect(created?.status).toBe(200)
    const payload = await created!.json() as { ownerKey: string; session: { inviteCode: string; token: string }; room: unknown }
    expect(payload.ownerKey).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(payload.room)).not.toContain('ownerKey')
    const joined = await routeRoomV2(new Request('https://rooms.example/api/v2/rooms/join', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: '甲', invite_code: payload.session.inviteCode }),
    }), env)
    const joinPayload = await joined!.json() as { ownerKey?: string; session: { token: string } }
    expect(joinPayload.ownerKey).toBeUndefined()
    const url = `https://rooms.example/api/v2/rooms/${payload.session.inviteCode}`
    const denied = await routeRoomV2(new Request(url, { method: 'DELETE', headers: { Authorization: `Bearer ${joinPayload.session.token}` } }), env)
    expect(denied?.status).toBe(403)
    const removed = await routeRoomV2(new Request(url, {
      method: 'DELETE', headers: { Authorization: `Bearer ${joinPayload.session.token}`, 'X-Room-Owner-Key': payload.ownerKey },
    }), env)
    expect(removed?.status).toBe(200)
  })
  it('persists action packs and filtered statuses, rolls batches back, and resolves interactions once', async () => {
    const { stub, room } = await createRoom('BDG666')
    await runInDurableObject(stub, async (_, state) => {
      const db = new RoomV2Storage(state.storage)
      const sheet = { ruleSetId: 'daggerheart' as const, name: 'Hero', hope: 2, hp: [true, false], stress: [false], armorBoxes: [false], cards: [] }
      const resources = {hope:2,hopeMax:6,hp:[true,false],stress:[false],armor:[false]}
      db.saveCharacter('Hero',1,0,sheet,summaryFromSheet(sheet,resources,1,0),resources)
      db.saveCharacterBindings({ Hero: 'player-b' })
      const commands = new RoomV2Commands(db, () => undefined)
      await commands.mutate('player-a','甲',parseMutationCommand({type:'room.updateAutomation',protocolVersion:2,requestId:'enable-actions',patch:{enabled:true,actionEditor:true,statusAutomationEnabled:true}}))
      await commands.mutate('player-b','乙',parseMutationCommand({type:'character.saveActions',protocolVersion:2,requestId:'save-actions',name:'Hero',generation:1,actions:PLAYER_ACTION_PRESETS}))
      expect(db.snapshot('player-b',[])?.room.characterActions?.Hero).toHaveLength(12)
      const status={id:'secret',actorKey:'pc:Hero',statusId:'hidden',label:'隐匿',polarity:'buff',stacks:1,visibility:'gm_only',expiresOn:'on_hp_cleared'}
      await commands.mutate('player-a','甲',parseMutationCommand({type:'status.apply',protocolVersion:2,requestId:'apply',status}))
      expect(db.snapshot('player-b',[])?.room.statuses).toEqual([])
      expect(db.snapshot('player-a',[])?.room.statuses).toHaveLength(1)
      const batch=parseMutationCommand({type:'room.batch',protocolVersion:2,requestId:'batch',commands:[{type:'character.setMark',name:'Hero',generation:1,resource:'hp',index:0,marked:false},{type:'room.adjustFear',delta:1}]})
      const result=await commands.mutate('player-a','甲',batch)
      expect(result.event).toMatchObject({type:'room.batched',events:[{type:'character.resourcesChanged',statuses:[]},{type:'room.fearChanged'}]})
      expect(db.expireStatuses('pc:Hero', 'on_hp_cleared')).toBeUndefined()
      expect(db.snapshot('player-a',[])?.room.statuses).toEqual([])
      expect(db.snapshot('player-a',[])?.room.fear.value).toBe(1)
      await commands.mutate('player-a','甲',parseMutationCommand({type:'room.batch',protocolVersion:2,requestId:'batch-log',commands:[{type:'room.appendLog',text:'寒霜蔓延'}]}))
      expect(db.snapshot('player-a',[])?.room.roomLog?.at(-1)?.text).toBe('寒霜蔓延')
      state.storage.sql.exec("CREATE TRIGGER fail_action_batch BEFORE INSERT ON panel_v2_receipts WHEN NEW.request_id = 'batch-fail' BEGIN SELECT RAISE(ABORT, 'failed'); END")
      const failed=parseMutationCommand({type:'room.batch',protocolVersion:2,requestId:'batch-fail',commands:[{type:'room.adjustFear',delta:1}]})
      await expect(commands.mutate('player-a','甲',failed)).rejects.toMatchObject({code:'PERSISTENCE_FAILED'})
      expect(db.snapshot('player-a',[])?.room.fear.value).toBe(1)
      const interaction={id:'reaction',kind:'reaction_roll',targetPlayerId:'player-b',targetCharacterName:'Hero',trait:'agility',difficulty:12,actionName:'Attack',attackerName:'Enemy',runId:'run'}
      await commands.mutate('player-a','甲',parseMutationCommand({type:'action.sendInteraction',protocolVersion:2,requestId:'send-reaction',interaction}))
      await commands.mutate('player-b','乙',parseMutationCommand({type:'action.resolveInteraction',protocolVersion:2,requestId:'resolve-reaction',interactionId:'reaction',outcome:'success',rollTotal:15}))
      await expect(commands.mutate('player-b','乙',parseMutationCommand({type:'action.resolveInteraction',protocolVersion:2,requestId:'resolve-again',interactionId:'reaction',outcome:'fail'}))).rejects.toMatchObject({code:'INVALID_COMMAND'})
      await commands.mutate('player-a','甲',parseMutationCommand({type:'character.delete',protocolVersion:2,requestId:'delete-hero',name:'Hero',generation:1}))
      expect(db.snapshot('player-a',[])?.room.characterActions).toEqual({})
    })
    const gmToken = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'player-a', nickname: '甲' })
    expect((await stub.fetch(new Request('https://room-v2.internal/internal/v2/delete', { method: 'DELETE', headers: { Authorization: `Bearer ${gmToken}` } }))).status).toBe(200)
  })
  it('allows module switches and action writes in ordinary rooms', async () => {
    const { stub } = await createRoom('WRKBET')
    await runInDurableObject(stub, async (_, state) => {
      const db = new RoomV2Storage(state.storage)
      const commands = new RoomV2Commands(db, () => undefined)
      const change = await commands.mutate('player-a', '甲', parseMutationCommand({ type: 'room.updateAutomation', protocolVersion: 2, requestId: 'gate', patch: { enabled: true, actionEditor: true, mapEnabled: false, enemyEnabled: false } }))
      expect(change.event).toMatchObject({ type: 'room.automationChanged', automation: { actionEditor: true, mapEnabled: false, enemyEnabled: false } })
      expect(db.snapshot('player-a', [])?.room.automation).toMatchObject({ actionEditor: true, mapEnabled: false, enemyEnabled: false })
      await commands.mutate('player-a', '甲', parseMutationCommand({ type: 'status.apply', protocolVersion: 2, requestId: 'open-apply', status: { id: 'st-open', actorKey: 'enemy:e1', statusId: 'burning', label: '燃烧', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual' } }))
      expect(db.snapshot('player-a', [])?.room.statuses?.map(s => s.id)).toEqual(['st-open'])
      await commands.mutate('player-a', '甲', parseMutationCommand({ type: 'status.remove', protocolVersion: 2, requestId: 'open-remove', actorKey: 'enemy:e1', statusId: 'burning' }))
      expect(db.snapshot('player-a', [])?.room.statuses).toEqual([])
    })
  })

  it('responds to ping with pong, uses compact room.synced fast path, filters gm_only on non-GM export, and round-trips map/dice/xCard backup', async () => {
    const { stub, room } = await createRoom('BDG666')
    const gmSocket = await socketFor(stub, room, room.players[0])

    // 1. Plain text ping -> pong heartbeat
    const pong = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for pong')), 3000)
      const onMsg = (event: MessageEvent) => {
        if (event.data === 'pong') {
          clearTimeout(timer)
          gmSocket.removeEventListener('message', onMsg)
          resolve(event.data)
        }
      }
      gmSocket.addEventListener('message', onMsg)
    })
    gmSocket.send('ping')
    await expect(pong).resolves.toBe('pong')

    // 2. Commit mutations (fear, map token, dice roll, xcard, gm_only + public statuses)
    const send = async (requestId: string, command: Record<string, unknown>) => {
      const ack = nextMessage(gmSocket, 'operation.ack', requestId)
      gmSocket.send(JSON.stringify({ ...command, protocolVersion: 2, requestId }))
      return ack as Promise<{ seq: number }>
    }
    await send('m-auto', { type: 'room.updateAutomation', patch: { enabled: true, actionEditor: true, autoEnemyDamage: true } })
    await send('m-token', { type: 'map.token.create', token: { id: 'tok-1', image: 'warrior', name: '勇者', labelColor: '#004BD6', x: 3, y: 4 } })
    await send('m-stroke', { type: 'map.stroke.add', stroke: { id: 'str-1', color: '#111111', width: 0.16, points: [[1, 1], [2, 2]] } })
    await send('m-dice', { type: 'dice.roll', payload: { mode: 'standard', modifier_mode: 'normal', repeat: 1, modifier: 2, dice: [{ sides: 20, count: 1 }] } })
    await send('m-xcard', { type: 'xcard.set', active: true })
    await send('m-pub-status', { type: 'status.apply', status: { id: 'st-pub', actorKey: 'enemy:e1', statusId: 'vulnerable', label: '脆弱', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual' } })
    const lastAck = await send('m-gm-status', { type: 'status.apply', status: { id: 'st-gm', actorKey: 'enemy:e1', statusId: 'hidden', label: '隐匿', polarity: 'neutral', stacks: 1, visibility: 'gm_only', expiresOn: 'manual' } })

    // 3. room.sync with matching afterSeq returns compact room.synced with ackedRequestIds
    const syncedPromise = nextMessage(gmSocket, 'room.synced')
    gmSocket.send(JSON.stringify({ type: 'room.sync', protocolVersion: 2, afterSeq: lastAck.seq, pendingRequestIds: ['m-gm-status', 'unknown-id'], mapEvents: true }))
    await expect(syncedPromise).resolves.toEqual({
      type: 'room.synced',
      protocolVersion: 2,
      seq: lastAck.seq,
      ackedRequestIds: ['m-gm-status'],
    })

    // 4. room.sync with stale afterSeq falls back to full room.snapshot
    const snapPromise = nextMessage(gmSocket, 'room.snapshot')
    gmSocket.send(JSON.stringify({ type: 'room.sync', protocolVersion: 2, afterSeq: lastAck.seq - 1, pendingRequestIds: [], mapEvents: true }))
    const snap = await snapPromise as { room: { seq: number; automation: { autoEnemyDamage: boolean } } }
    expect(snap.room.seq).toBe(lastAck.seq)
    expect(snap.room.automation.autoEnemyDamage).toBe(true)

    // 5. P0-01: Non-GM export filters gm_only statuses; GM export preserves them; P1-10: map/dice/xCard preserved
    const gmToken = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'player-a', nickname: '甲' })
    const playerToken = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'player-b', nickname: '乙' })
    const playerExport = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/export', { headers: { Authorization: `Bearer ${playerToken}` } }))).json() as { room: { statuses: Array<{ id: string }>; map: { tokens: unknown[]; strokes: unknown[] }; dice: unknown[]; xCard: { active: boolean } } }
    expect(playerExport.room.statuses.map(s => s.id)).toEqual(['st-pub'])
    expect(playerExport.room.map.tokens).toHaveLength(1)
    expect(playerExport.room.map.strokes).toHaveLength(1)
    expect(playerExport.room.dice).toHaveLength(1)
    expect(playerExport.room.xCard.active).toBe(true)

    const gmExport = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/export', { headers: { Authorization: `Bearer ${gmToken}` } }))).json() as { room: { statuses: Array<{ id: string }> } }
    expect(gmExport.room.statuses.map(s => s.id)).toEqual(['st-pub', 'st-gm'])

    // 6. Export -> Restore round-trip retains map, dice, and xCard
    const restoredResponse = await routeRoomV2(new Request('https://rooms.example/api/v2/rooms/restore', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': 'roundtrip-test' },
      body: JSON.stringify({ nickname: '甲', backup: gmExport }),
    }), env)
    expect(restoredResponse?.status).toBe(200)
    const restoredPayload = await restoredResponse!.json() as { room: { map: { tokens: Array<{ id: string }>; strokes: Array<{ id: string }> }; dice: unknown[]; xCard: { active: boolean } } }
    expect(restoredPayload.room.map.tokens.map(t => t.id)).toEqual(['tok-1'])
    expect(restoredPayload.room.map.strokes.map(s => s.id)).toEqual(['str-1'])
    expect(restoredPayload.room.dice).toHaveLength(1)
    expect(restoredPayload.room.xCard.active).toBe(true)

    gmSocket.close()
  })

  it('supports room statusDefs CRUD, scene/spotlight transitions, gm_only filtering, statusAutomationEnabled decoupling, and backup round-trip', async () => {
    const hub = env.ADMIN_HUB!.getByName('global')
    await hub.fetch(new Request('https://admin.internal/internal/admin-hub/beta-gate/rooms', { method: 'POST', body: JSON.stringify({ inviteCode: 'STS123', note: 'status-test' }) }))
    const { stub, room } = await createRoom('STS123')
    const gmSocket = await socketFor(stub, room, room.players[0])
    const playerSocket = await socketFor(stub, room, { id: 'player-b', nickname: '乙' })
    const sendAs = async (socket: WebSocket, requestId: string, command: Record<string, unknown>) => {
      const ack = nextMessage(socket, 'operation.ack', requestId)
      socket.send(JSON.stringify({ ...command, protocolVersion: 2, requestId }))
      return ack as Promise<{ seq: number }>
    }

    const def = {
      id: 'burning_custom',
      name: '灼烧',
      polarity: 'debuff',
      reminderText: '每次聚焦结束流失生命',
      clearOn: 'spotlight_end',
      clearCount: 2,
      modifiers: [{ id: 'm1', kind: 'evasion', value: -1 }, { id: 'm2', kind: 'preventArmorMark' }],
      triggers: [{ id: 't1', when: 'spotlight_end', blocks: [{ kind: 'modify_resource', id: 'b1', target: 'self', resource: 'hp', mode: 'mark', amount: 1 }] }],
    }
    await runInDurableObject(stub, async (_, state) => {
      const db = new RoomV2Storage(state.storage)
      const sheet = { ruleSetId: 'daggerheart' as const, name: 'Hero', hope: 2, hp: [false, false], stress: [false], armorBoxes: [false], cards: [] }
      const resources = { hope: 2, hopeMax: 6, hp: [false, false], stress: [false], armor: [false] }
      db.saveCharacter('Hero', 1, 0, sheet, summaryFromSheet(sheet, resources, 1, 0), resources)
    })
    await sendAs(gmSocket, 'sd-save', { type: 'statusDef.save', def })
    await sendAs(gmSocket, 'tok-a', { type: 'map.token.create', token: { id: 'tok-a', image: 'warrior', name: '勇者', labelColor: '#004BD6', x: 2, y: 2, binding: { kind: 'character', characterName: 'Hero' } } })
    await sendAs(gmSocket, 'tok-b', { type: 'map.token.create', token: { id: 'tok-b', image: 'golem', name: '魔像', labelColor: '#E6332A', x: 5, y: 2, binding: { kind: 'enemy', enemyId: 'e1', enemyName: '魔像' } } })

    // Apply public spotlight_end status (count 2) on tok-a + gm_only scene_end status on tok-b
    await sendAs(gmSocket, 'st-1', {
      type: 'status.apply',
      status: { id: 'st-burn', actorKey: 'pc:Hero', statusId: 'burning_custom', label: '灼烧', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual', clearOn: 'spotlight_end', remainingCount: 2 },
    })
    await sendAs(gmSocket, 'st-2', {
      type: 'status.apply',
      status: { id: 'st-secret', actorKey: 'enemy:e1', statusId: 'hidden', label: '暗影', polarity: 'neutral', stacks: 1, visibility: 'gm_only', expiresOn: 'end_of_scene', clearOn: 'scene_end', remainingCount: 1 },
    })

    // Non-GM cannot toggle scene
    const nonGmErr = nextMessage(playerSocket, 'operation.error', 'scene-denied')
    playerSocket.send(JSON.stringify({ type: 'room.setScene', active: true, protocolVersion: 2, requestId: 'scene-denied' }))
    await expect(nonGmErr).resolves.toMatchObject({ code: 'INVALID_COMMAND' })

    // statusAutomationEnabled is OFF by default: spotlight switch does NOT decrement remainingCount
    await sendAs(gmSocket, 'spot-1', { type: 'map.setSpotlight', tokenId: 'tok-a' })
    await sendAs(gmSocket, 'spot-2', { type: 'map.setSpotlight', tokenId: 'tok-b' })
    const gmToken = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'player-a', nickname: '甲' })
    const snapOff = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${gmToken}` } }))).json() as { room: { statuses: Array<{ id: string; remainingCount?: number }>; statusDefs: Array<{ id: string }>; spotlightTokenId: string | null } }
    expect(snapOff.room.statusDefs.map(d => d.id)).toEqual(['burning_custom'])
    expect(snapOff.room.spotlightTokenId).toBe('tok-b')
    expect(snapOff.room.statuses.find(s => s.id === 'st-burn')?.remainingCount).toBe(2)

    // Turn ON statusAutomationEnabled independently of automation.enabled
    await sendAs(gmSocket, 'enable-status-auto', { type: 'room.updateAutomation', patch: { statusAutomationEnabled: true } })
    await sendAs(gmSocket, 'spot-back-a', { type: 'map.setSpotlight', tokenId: 'tok-a' })
    // Switch spotlight away from tok-a -> spotlight_end decrements st-burn from 2 to 1, and player socket must NOT see st-secret
    const playerSpotEvent = nextMessage(playerSocket, 'map.spotlightChanged', 'spot-away-a')
    await sendAs(gmSocket, 'spot-away-a', { type: 'map.setSpotlight', tokenId: 'tok-b' })
    const spotPayload = await playerSpotEvent as { spotlightTokenId: string | null; statuses?: Array<{ id: string; remainingCount?: number }> }
    expect(spotPayload.spotlightTokenId).toBe('tok-b')
    expect(spotPayload.statuses?.map(s => s.id)).toEqual(['st-burn'])
    expect(spotPayload.statuses?.[0]?.remainingCount).toBe(1)

    // Deleting focused token automatically clears spotlightTokenId
    await sendAs(gmSocket, 'del-tok-b', { type: 'map.token.delete', id: 'tok-b' })
    const snapAfterDelete = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${gmToken}` } }))).json() as { room: { spotlightTokenId: string | null } }
    expect(snapAfterDelete.room.spotlightTokenId).toBeNull()

    // Scene start & end: scene_end clears st-secret
    await sendAs(gmSocket, 'scene-on', { type: 'room.setScene', active: true })
    const gmExport = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/export', { headers: { Authorization: `Bearer ${gmToken}` } }))).json() as { room: { statusDefs: Array<{ id: string }>; sceneActive: boolean } }
    expect(gmExport.room.statusDefs.map(d => d.id)).toEqual(['burning_custom'])
    expect(gmExport.room.sceneActive).toBe(true)

    // Backup restore round-trip preserves statusDefs & sceneActive
    const restoredResponse = await routeRoomV2(new Request('https://rooms.example/api/v2/rooms/restore', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': 'status-roundtrip' },
      body: JSON.stringify({ nickname: '甲', backup: gmExport }),
    }), env)
    expect(restoredResponse?.status).toBe(200)
    const restoredPayload = await restoredResponse!.json() as { room: { statusDefs: Array<{ id: string }>; sceneActive: boolean } }
    expect(restoredPayload.room.statusDefs.map(d => d.id)).toEqual(['burning_custom'])
    expect(restoredPayload.room.sceneActive).toBe(true)

    await sendAs(gmSocket, 'scene-off', { type: 'room.setScene', active: false })
    const snapAfterSceneEnd = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${gmToken}` } }))).json() as { room: { statuses: Array<{ id: string }>; sceneActive: boolean } }
    expect(snapAfterSceneEnd.room.sceneActive).toBe(false)
    expect(snapAfterSceneEnd.room.statuses.map(s => s.id)).toEqual(['st-burn'])

    // Delete statusDef
    await sendAs(gmSocket, 'sd-del', { type: 'statusDef.delete', id: 'burning_custom' })
    const snapAfterDelDef = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${gmToken}` } }))).json() as { room: { statusDefs: unknown[] } }
    expect(snapAfterDelDef.room.statusDefs).toEqual([])

    gmSocket.close()
    playerSocket.close()
  })

  it('keeps status.tickClear no-op when unmatched, enforces preventArmorMark on character.setMark, and restores legacy backups without status fields', async () => {
    const hub = env.ADMIN_HUB!.getByName('global')
    await hub.fetch(new Request('https://admin.internal/internal/admin-hub/beta-gate/rooms', { method: 'POST', body: JSON.stringify({ inviteCode: 'STS456', note: 'status-test' }) }))
    const { stub, room } = await createRoom('STS456')
    const gmSocket = await socketFor(stub, room, room.players[0])
    const gmToken = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'player-a', nickname: '甲' })
    const sendAs = async (socket: WebSocket, requestId: string, command: Record<string, unknown>) => {
      const ack = nextMessage(socket, 'operation.ack', requestId)
      socket.send(JSON.stringify({ ...command, protocolVersion: 2, requestId }))
      return ack as Promise<{ seq: number }>
    }

    await runInDurableObject(stub, async (_, state) => {
      const db = new RoomV2Storage(state.storage)
      const sheet = { ruleSetId: 'daggerheart' as const, name: 'Hero', hope: 2, hp: [false, false], stress: [false], armorBoxes: [false, false], cards: [] }
      const resources = { hope: 2, hopeMax: 6, hp: [false, false], stress: [false], armor: [false, false] }
      db.saveCharacter('Hero', 1, 0, sheet, summaryFromSheet(sheet, resources, 1, 0), resources)
    })

    const noArmorDef = {
      id: 'shattered',
      name: '破甲',
      polarity: 'debuff',
      clearOn: 'manual',
      modifiers: [{ id: 'm1', kind: 'preventArmorMark' }],
      triggers: [],
    }
    await sendAs(gmSocket, 'save-shattered', { type: 'statusDef.save', def: noArmorDef })
    await sendAs(gmSocket, 'apply-shattered', {
      type: 'status.apply',
      status: { id: 'st-shattered', actorKey: 'pc:Hero', statusId: 'shattered', label: '破甲', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual', clearOn: 'manual' },
    })

    // statusAutomationEnabled is OFF: marking armor slot succeeds
    const ackBefore = await sendAs(gmSocket, 'armor-mark-off', { type: 'character.setMark', name: 'Hero', generation: 1, resource: 'armor', index: 0, marked: true })

    // Turn ON statusAutomationEnabled
    const ackAuto = await sendAs(gmSocket, 'enable-auto', { type: 'room.updateAutomation', patch: { statusAutomationEnabled: true } })

    // status.tickClear with no matching on_roll statuses must be a no-op (seq does NOT advance)
    const ackNoop = await sendAs(gmSocket, 'tick-noop', { type: 'status.tickClear', actorKey: 'pc:Hero', clearOn: 'on_roll' })
    expect(ackNoop.seq).toBe(ackAuto.seq)

    // Marking armor slot 1 is now rejected server-side while preventArmorMark is active
    const armorDenied = nextMessage(gmSocket, 'operation.error', 'armor-mark-on')
    gmSocket.send(JSON.stringify({ type: 'character.setMark', name: 'Hero', generation: 1, resource: 'armor', index: 1, marked: true, protocolVersion: 2, requestId: 'armor-mark-on' }))
    await expect(armorDenied).resolves.toMatchObject({ code: 'INVALID_COMMAND' })

    // Clearing an already-marked armor slot (marked: false) is still allowed
    const ackClear = await sendAs(gmSocket, 'armor-clear-on', { type: 'character.setMark', name: 'Hero', generation: 1, resource: 'armor', index: 0, marked: false })
    expect(ackClear.seq).toBeGreaterThan(ackBefore.seq)

    // Legacy backup without statusDefs, sceneActive, spotlightTokenId restores cleanly
    const gmExport = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/export', { headers: { Authorization: `Bearer ${gmToken}` } }))).json() as { schemaVersion: number; room: Record<string, unknown>; characters: unknown[] }
    const legacyRoom = { ...gmExport.room }
    delete legacyRoom.statusDefs
    delete legacyRoom.sceneActive
    delete legacyRoom.spotlightTokenId
    const restoredResponse = await routeRoomV2(new Request('https://rooms.example/api/v2/rooms/restore', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': 'legacy-backup-restore' },
      body: JSON.stringify({ nickname: '甲', backup: { ...gmExport, room: legacyRoom } }),
    }), env)
    expect(restoredResponse?.status).toBe(200)
    const restoredPayload = await restoredResponse!.json() as { room: { statusDefs: unknown[]; sceneActive: boolean; spotlightTokenId: string | null } }
    expect(restoredPayload.room.statusDefs).toEqual([])
    expect(restoredPayload.room.sceneActive).toBe(false)
    expect(restoredPayload.room.spotlightTokenId).toBeNull()

    gmSocket.close()
  })

  it('persists room enemies via HTTP delivery and WS commands with strict gm_only isolation across snapshots, broadcasts, export, and GM transfer', async () => {
    const { stub, room } = await createRoom('ENM777')
    const gmSocket = await socketFor(stub, room, room.players[0])
    const playerSocket = await socketFor(stub, room, { id: 'player-b', nickname: '乙' })

    const playerMessages: string[] = []
    playerSocket.addEventListener('message', event => {
      if (typeof event.data === 'string') playerMessages.push(event.data)
    })

    const gmDeliveredPromise = nextMessage(gmSocket, 'enemy.upserted')
    const deliverRes = await routeEnemyIngest(new Request('https://rooms.example/api/v2/rooms/ENM777/enemies', {
      method: 'POST',
      headers: {
        Origin: 'https://daggerheart.cn',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'enm-deliver-1',
      },
      body: JSON.stringify({
        id: 'pbdh-wolf-1',
        名称: '暗影座狼',
        位阶: '1',
        类型: '斗士',
        难度: '13',
        重度伤害阈值: '7',
        严重伤害阈值: '14',
        生命点: '6',
        压力点: '3',
        攻击命中: '+2',
        攻击伤害: '1d8+2',
        特性: [{ 特性名称: '暗影扑击', 特性类型: '动作', 特性描述: '目标需标记 1 点压力。' }],
      }),
    }), env)
    expect(deliverRes?.status).toBe(200)
    const deliverJson = await deliverRes!.json() as { ok: boolean; id: string; name: string; updated: boolean; roomId: string; inviteCode: string }
    expect(deliverJson).toEqual({
      ok: true,
      id: expect.any(String),
      name: '暗影座狼',
      updated: false,
      roomId: room.roomId,
      inviteCode: 'ENM777',
    })

    const gmDelivered = await gmDeliveredPromise as { enemy: { id: string; name: string } }
    expect(gmDelivered.enemy.id).toBe(deliverJson.id)
    expect(gmDelivered.enemy.name).toBe('暗影座狼')

    // Hot update via same sourceId
    const gmUpdatedPromise = nextMessage(gmSocket, 'enemy.upserted')
    const hotRes = await routeEnemyIngest(new Request('https://rooms.example/api/v2/rooms/ENM777/enemies', {
      method: 'POST',
      headers: {
        Origin: 'https://daggerheart.cn',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'enm-deliver-2',
      },
      body: JSON.stringify({
        id: 'pbdh-wolf-1',
        名称: '暗影座狼（精英）',
        难度: '14',
        攻击命中: '+3',
      }),
    }), env)
    expect(hotRes?.status).toBe(200)
    const hotJson = await hotRes!.json() as { ok: boolean; id: string; name: string; updated: boolean }
    expect(hotJson).toMatchObject({ ok: true, id: deliverJson.id, name: '暗影座狼（精英）', updated: true })
    await gmUpdatedPromise

    // Trigger a public fear mutation so we also flush player WS messages and confirm zero enemy leakage
    const playerFearPromise = nextMessage(playerSocket, 'room.fearChanged')
    const gmFearAck = nextMessage(gmSocket, 'operation.ack', 'fear-flush')
    gmSocket.send(JSON.stringify({ type: 'room.adjustFear', delta: 1, protocolVersion: 2, requestId: 'fear-flush' }))
    await gmFearAck
    await playerFearPromise

    expect(playerMessages.some(raw => raw.includes('暗影座狼') || raw.includes('enemy.upserted'))).toBe(false)

    // Snapshot & export isolation: GM gets enemies; non-GM player gets NO enemies
    const gmToken = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'player-a', nickname: '甲' })
    const playerToken = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'player-b', nickname: '乙' })

    const gmSnap = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${gmToken}` } }))).json() as { room: { enemies?: Array<{ id: string; name: string }> } }
    expect(gmSnap.room.enemies?.map(e => e.name)).toEqual(['暗影座狼（精英）'])

    const playerSnap = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${playerToken}` } }))).json() as { room: { enemies?: unknown } }
    expect(playerSnap.room.enemies).toBeUndefined()

    const playerExport = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/export', { headers: { Authorization: `Bearer ${playerToken}` } }))).json() as { room: { enemies?: unknown } }
    expect(playerExport.room.enemies).toBeUndefined()

    const gmExport = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/export', { headers: { Authorization: `Bearer ${gmToken}` } }))).json() as { room: { enemies?: Array<{ id: string; name: string }> } }
    expect(gmExport.room.enemies?.map(e => e.name)).toEqual(['暗影座狼（精英）'])

    // Backup restore preserves enemies for the restoring GM
    const restoredResponse = await routeRoomV2(new Request('https://rooms.example/api/v2/rooms/restore', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': 'enemy-backup-restore' },
      body: JSON.stringify({ nickname: '甲', backup: gmExport }),
    }), env)
    expect(restoredResponse?.status).toBe(200)
    const restoredPayload = await restoredResponse!.json() as { room: { enemies?: Array<{ name: string }> } }
    expect(restoredPayload.room.enemies?.map(e => e.name)).toEqual(['暗影座狼（精英）'])

    // Non-GM cannot execute enemy.upsert or enemy.delete
    const nonGmErr = nextMessage(playerSocket, 'operation.error', 'pl-enemy-deny')
    playerSocket.send(JSON.stringify({ type: 'enemy.delete', id: deliverJson.id, protocolVersion: 2, requestId: 'pl-enemy-deny' }))
    await expect(nonGmErr).resolves.toMatchObject({ code: 'FORBIDDEN' })

    // GM transfer sends enemies to new GM and omits them from old GM
    const newGmTransfer = nextMessage(playerSocket, 'room.gmChanged')
    const oldGmTransfer = nextMessage(gmSocket, 'room.gmChanged')
    gmSocket.send(JSON.stringify({ type: 'room.setGm', targetPlayerId: 'player-b', protocolVersion: 2, requestId: 'gm-xfer-enm' }))
    expect((await newGmTransfer as { enemies?: Array<{ name: string }> }).enemies?.map(e => e.name)).toEqual(['暗影座狼（精英）'])
    expect((await oldGmTransfer as { enemies?: unknown }).enemies).toBeUndefined()

    gmSocket.close()
    playerSocket.close()
  })

  it('inlines on-board enemy/npc token asset images for PL while hiding unplaced gm_only assets and inactive map contents', async () => {
    const { stub, room } = await createRoom('MAP789')
    const gmSocket = await socketFor(stub, room, room.players[0])
    const playerSocket = await socketFor(stub, room, room.players[1])
    const sendAs = async (socket: WebSocket, requestId: string, command: Record<string, unknown>) => {
      const ack = nextMessage(socket, 'operation.ack', requestId)
      socket.send(JSON.stringify({ ...command, protocolVersion: 2, requestId }))
      return ack
    }

    const enemyImg = 'avatar-circle:data:image/webp;base64,UklGRg=='
    const secretOverlay = 'data:image/webp;base64,UklGRg=='

    // GM uploads an enemy asset and places one token on map 1
    await sendAs(gmSocket, 'asset-e1', {
      type: 'map.tokenAsset.create',
      asset: { id: 'e-asset-1', name: '暗影龙', category: 'enemy', image: enemyImg },
    })
    await sendAs(gmSocket, 'asset-e2', {
      type: 'map.tokenAsset.create',
      asset: { id: 'e-asset-2', name: '隐藏Boss', category: 'enemy', image: enemyImg },
    })
    await sendAs(gmSocket, 'tok-on-map1', {
      type: 'map.token.create',
      token: { id: 'tok-dragon', image: 'dragon', assetId: 'e-asset-1', name: '暗影龙', labelColor: '#263950', x: 8, y: 8 },
    })

    // GM creates a secret second map, switches to it, puts an overlay + token, then switches back to default
    await sendAs(gmSocket, 'create-m2', { type: 'map.create', id: 'secret-map', name: '隐藏地牢' })
    await sendAs(gmSocket, 'switch-m2', { type: 'map.switch', id: 'secret-map' })
    await sendAs(gmSocket, 'overlay-m2', { type: 'map.overlay.set', image: secretOverlay })
    await sendAs(gmSocket, 'tok-m2', {
      type: 'map.token.create',
      token: { id: 'tok-secret', image: 'golem', name: '隐藏守卫', labelColor: '#263950', x: 3, y: 3 },
    })
    await sendAs(gmSocket, 'switch-back', { type: 'map.switch', id: 'default' })

    const gmToken = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'player-a', nickname: '甲' })
    const playerToken = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'player-b', nickname: '乙' })

    const gmSnap = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${gmToken}` } }))).json() as {
      room: {
        tokenLibrary?: Array<{ id: string; category: string }>
        maps?: Array<{ id: string; name: string; overlay?: string | null; tokens: Array<{ id: string }> }>
      }
    }
    expect(gmSnap.room.tokenLibrary?.map(a => a.id)).toEqual(['e-asset-1', 'e-asset-2'])
    expect(gmSnap.room.maps?.find(m => m.id === 'secret-map')?.overlay).toBe(secretOverlay)
    expect(gmSnap.room.maps?.find(m => m.id === 'secret-map')?.tokens).toHaveLength(1)

    const plSnap = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${playerToken}` } }))).json() as {
      room: {
        tokenLibrary?: Array<{ id: string; category: string }>
        map?: { tokens: Array<{ id: string; image: string; assetId?: string }> }
        maps?: Array<{ id: string; name: string; overlay?: string | null; tokens: Array<{ id: string }> }>
      }
    }
    // 1. PL never sees enemy/npc library assets
    expect(plSnap.room.tokenLibrary).toEqual([])
    // 2. PL DOES see the inlined real image for the on-board enemy token (and assetId is stripped)
    expect(plSnap.room.map?.tokens).toHaveLength(1)
    expect(plSnap.room.map?.tokens[0].image).toBe(enemyImg)
    expect(plSnap.room.map?.tokens[0].assetId).toBeUndefined()
    // 3. PL gets metadata-only entry for inactive secret-map (no overlay, no tokens)
    const plSecretMap = plSnap.room.maps?.find(m => m.id === 'secret-map')
    expect(plSecretMap).toMatchObject({ id: 'secret-map', name: '隐藏地牢', tokens: [], strokes: [] })
    expect(plSecretMap?.overlay).toBeUndefined()

    gmSocket.close()
    playerSocket.close()
  })

  it('persists full poll results (counts, percentages, public voters, no anonymous voters) to roomLog across refresh', async () => {
    const { stub, room } = await createRoom('POL123')
    const gmSocket = await socketFor(stub, room, room.players[0])
    const plSocket = await socketFor(stub, room, room.players[1])
    const gmToken = await signRoomV2Session(env.SESSION_SECRET, { roomId: room.roomId, inviteCode: room.inviteCode, playerId: 'player-a', nickname: '甲' })
    const sendAs = async (socket: WebSocket, requestId: string, command: Record<string, unknown>) => {
      const ack = nextMessage(socket, 'operation.ack', requestId)
      socket.send(JSON.stringify({ ...command, protocolVersion: 2, requestId }))
      return ack
    }

    // 1. Public poll: both vote -> resolves automatically with counts, percentages, and voter names
    const startedP1 = nextMessage(gmSocket, 'room.pollStarted')
    await sendAs(gmSocket, 'poll-start-1', {
      type: 'room.pollStart',
      title: '去哪里？',
      options: ['森林', '港口'],
      anonymous: false,
      durationSeconds: 30,
    })
    const poll1 = (await startedP1 as { poll: { id: string; options: Array<{ id: string }> } }).poll
    const resolvedP1 = nextMessage(gmSocket, 'room.pollResolved')
    await sendAs(gmSocket, 'poll-vote-1a', { type: 'room.pollVote', pollId: poll1.id, optionId: poll1.options[0].id })
    await sendAs(plSocket, 'poll-vote-1b', { type: 'room.pollVote', pollId: poll1.id, optionId: poll1.options[1].id })
    const resolvedEvent1 = await resolvedP1 as { log: { text: string; tag?: string; notice?: { steps?: Array<{ label?: string; value: string }> } } }
    expect(resolvedEvent1.log.tag).toBe('投票')
    expect(resolvedEvent1.log.text).toContain('森林 1 票 (50%) · 甲')
    expect(resolvedEvent1.log.text).toContain('港口 1 票 (50%) · 乙')
    expect(resolvedEvent1.log.notice?.steps).toEqual([
      { label: '森林', value: '1 票 (50%) · 甲' },
      { label: '港口', value: '1 票 (50%) · 乙' },
    ])

    // 2. Anonymous poll closed early: strictly omits voter names
    const startedP2 = nextMessage(gmSocket, 'room.pollStarted')
    await sendAs(gmSocket, 'poll-start-2', {
      type: 'room.pollStart',
      title: '是否休整？',
      options: ['短休', '继续'],
      anonymous: true,
      durationSeconds: 30,
    })
    const poll2 = (await startedP2 as { poll: { id: string; options: Array<{ id: string }> } }).poll
    const resolvedP2 = nextMessage(gmSocket, 'room.pollResolved')
    await sendAs(gmSocket, 'poll-vote-2a', { type: 'room.pollVote', pollId: poll2.id, optionId: poll2.options[0].id })
    await sendAs(gmSocket, 'poll-close-2', { type: 'room.pollClose', pollId: poll2.id })
    const resolvedEvent2 = await resolvedP2 as { log: { text: string; notice?: { steps?: Array<{ label?: string; value: string }> } } }
    expect(resolvedEvent2.log.text).toContain('短休 1 票 (100%)')
    expect(resolvedEvent2.log.text).not.toContain('甲')
    expect(resolvedEvent2.log.notice?.steps).toEqual([
      { label: '短休', value: '1 票 (100%)' },
      { label: '继续', value: '0 票 (0%)' },
    ])

    // 3. Snapshot after refresh still contains both poll logs
    const snap = await (await stub.fetch(new Request('https://room-v2.internal/internal/v2/snapshot', { headers: { Authorization: `Bearer ${gmToken}` } }))).json() as {
      room: { roomLog?: Array<{ text: string }> }
    }
    expect(snap.room.roomLog?.some(entry => entry.text.includes('去哪里？') && entry.text.includes('森林 1 票 (50%) · 甲'))).toBe(true)
    expect(snap.room.roomLog?.some(entry => entry.text.includes('是否休整？') && entry.text.includes('短休 1 票 (100%)'))).toBe(true)

    gmSocket.close()
    plSocket.close()
  })
})
