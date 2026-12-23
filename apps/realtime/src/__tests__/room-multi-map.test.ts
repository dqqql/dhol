import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_ROOM_MAPS, type ActorStatus, type MapToken, type RoomEvent, type RoomMapEntry, type RoomSeatId, type RoomTokenAsset } from '@dhgc/shared/desktop'
import { CommandFailure, RoomV2Commands } from '../room-v2-commands'
import { RoomV2DurableObject } from '../room-v2'
import { signRoomV2Session, type RoomV2Session } from '../room-v2-session'

function createInMemoryMultiMapStorage() {
  let metaRow = {
    room_json: JSON.stringify({
      roomId: 'room-1',
      name: '测试房间',
      inviteCode: 'MAP123',
      createdAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '9999-12-31T23:59:59.999Z',
      players: [
        { id: 'gm-1', nickname: '主持人' },
        { id: 'pl-1', nickname: '玩家甲' },
      ],
      protocolVersion: 2,
      gmId: 'gm-1',
    }),
    seq: 0,
    fear: 2,
    xcard_json: null as string | null,
    automation_json: JSON.stringify({ mapEnabled: true, statusAutomationEnabled: true }),
    permissions_json: null as string | null,
    character_bindings_json: JSON.stringify({ 阿岚: 'pl-1' }),
    scene_active: 0,
    active_rest: null as string | null,
    spotlight_token_id: null as string | null,
    active_map_id: 'default',
  }

  let mapsList: RoomMapEntry[] = [
    { id: 'default', name: '默认地图', tokens: [], strokes: [], groundVfx: [], spotlightTokenId: null },
  ]
  let assetsList: RoomTokenAsset[] = []
  let statusesList: ActorStatus[] = []
  const receipts = new Map<string, { payload_hash: string; seq: number; result_json: string }>()

  const activeEntry = () => mapsList.find(item => item.id === metaRow.active_map_id) ?? mapsList[0]

  const storage = {
    receipt: (actor: string, requestId: string) => receipts.get(`${actor}:${requestId}`) ?? null,
    saveReceipt: (actor: string, requestId: string, payload_hash: string, seq: number, result: unknown) => {
      receipts.set(`${actor}:${requestId}`, { payload_hash, seq, result_json: JSON.stringify(result) })
    },
    metaRow: () => metaRow,
    characterHeader: () => null,
    resources: () => null,
    nextPosition: () => 0,
    transaction: <T>(fn: () => T) => fn(),
    advance: (seq: number, fear?: number) => {
      metaRow = { ...metaRow, seq, ...(fear !== undefined ? { fear } : {}) }
    },
    saveResources: () => undefined,
    saveCharacter: () => undefined,
    deleteCharacter: () => undefined,
    saveDice: () => undefined,
    clearDice: () => undefined,
    clocks: () => [],
    clock: () => null,
    saveClock: () => undefined,
    deleteClock: () => undefined,
    saveRoomLog: () => undefined,
    clearRoomLog: () => undefined,
    setSceneActive: (active: boolean) => { metaRow = { ...metaRow, scene_active: active ? 1 : 0 } },
    statuses: () => statusesList,
    tickStatuses: (clearOn: string | readonly string[]) => {
      const targets = Array.isArray(clearOn) ? clearOn : [clearOn]
      const before = statusesList.length
      statusesList = statusesList.filter(s => !targets.includes(s.clearOn ?? 'manual'))
      return statusesList.length !== before ? [...statusesList] : undefined
    },
    activeMapId: () => metaRow.active_map_id,
    maps: () => mapsList.map(item => ({ ...item, tokens: [...item.tokens] })),
    createMap: (id: string, name: string) => {
      const entry: RoomMapEntry = { id, name, tokens: [], strokes: [], groundVfx: [], spotlightTokenId: null }
      mapsList = [...mapsList, entry]
      return entry
    },
    renameMap: (id: string, name: string) => {
      mapsList = mapsList.map(item => (item.id === id ? { ...item, name } : item))
      return true
    },
    switchMap: (id: string) => {
      const target = mapsList.find(item => item.id === id)
      if (!target) return null
      metaRow = { ...metaRow, active_map_id: id, spotlight_token_id: target.spotlightTokenId ?? null }
      return { map: { tokens: target.tokens, strokes: target.strokes, groundVfx: target.groundVfx }, spotlightTokenId: target.spotlightTokenId ?? null }
    },
    deleteMap: (id: string) => {
      mapsList = mapsList.filter(item => item.id !== id)
      if (metaRow.active_map_id === id) {
        metaRow = { ...metaRow, active_map_id: mapsList[0].id, spotlight_token_id: mapsList[0].spotlightTokenId ?? null }
      }
      const next = activeEntry()
      return { activeMapId: next.id, map: { tokens: next.tokens, strokes: next.strokes, groundVfx: next.groundVfx }, spotlightTokenId: next.spotlightTokenId ?? null }
    },
    mapToken: (id: string) => activeEntry().tokens.find(t => t.id === id) ?? null,
    mapHasStroke: () => false,
    mapHasVfx: () => false,
    saveMapItem: (kind: 'token' | 'stroke' | 'vfx', item: MapToken | unknown) => {
      if (kind === 'token') {
        const token = item as MapToken
        const entry = activeEntry()
        const exists = entry.tokens.some(t => t.id === token.id)
        entry.tokens = exists ? entry.tokens.map(t => (t.id === token.id ? token : t)) : [...entry.tokens, token]
      }
      return true
    },
    deleteMapItem: () => undefined,
    setMapOverlay: () => undefined,
    tokenAssets: () => [...assetsList],
    tokenAsset: (id: string) => assetsList.find(a => a.id === id) ?? null,
    saveTokenAsset: (asset: RoomTokenAsset) => {
      assetsList = [...assetsList.filter(a => a.id !== asset.id), asset]
    },
    deleteTokenAsset: (id: string) => {
      const asset = assetsList.find(a => a.id === id)
      if (!asset) return null
      assetsList = assetsList.filter(a => a.id !== id)
      const backfilledTokens: Array<{ mapId: string; token: MapToken }> = []
      mapsList = mapsList.map(entry => ({
        ...entry,
        tokens: entry.tokens.map(token => {
          if (token.assetId !== id) return token
          const updated: MapToken = { ...token, image: asset.image }
          delete updated.assetId
          backfilledTokens.push({ mapId: entry.id, token: updated })
          return updated
        }),
      }))
      return { asset, backfilledTokens }
    },
    setStatuses: (next: ActorStatus[]) => { statusesList = next },
  }

  return storage
}

describe('multi-map and token library commands', () => {
  it('enforces max 5 maps, supports rename/switch/delete, and auto-ends active scene on map switch/delete', async () => {
    const db = createInMemoryMultiMapStorage()
    const events: RoomEvent[] = []
    const commands = new RoomV2Commands(db as never, event => events.push(event), {
      betaFeaturesEnabled: () => true,
    })

    // Non-GM cannot create map
    await expect(
      commands.mutate('pl-1', '玩家甲', { type: 'map.create', id: 'm2', name: '酒馆', requestId: 'r-forbid', protocolVersion: 2 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // Create 4 more maps (total = 5)
    for (let i = 2; i <= MAX_ROOM_MAPS; i++) {
      await commands.mutate('gm-1', '主持人', { type: 'map.create', id: `m${i}`, name: `地图 ${i}`, requestId: `r-c${i}`, protocolVersion: 2 })
    }
    expect(db.maps()).toHaveLength(5)

    // 6th map is rejected
    await expect(
      commands.mutate('gm-1', '主持人', { type: 'map.create', id: 'm6', name: '地图 6', requestId: 'r-c6', protocolVersion: 2 }),
    ).rejects.toThrow(CommandFailure)

    // Rename map
    await commands.mutate('gm-1', '主持人', { type: 'map.rename', id: 'm2', name: '地下城', requestId: 'r-ren', protocolVersion: 2 })
    expect(db.maps().find(m => m.id === 'm2')?.name).toBe('地下城')

    // Start scene and attach a scene_end status
    db.setSceneActive(true)
    db.setStatuses([{
      id: 'st-1',
      statusId: 'restrained',
      actorKey: 'pc:阿岚',
      label: '受限',
      polarity: 'debuff',
      stacks: 1,
      expiresOn: 'manual',
      clearOn: 'scene_end',
      visibility: 'public',
      createdAt: '2026-01-01T00:00:00.000Z',
    }])

    // Switching map while sceneActive=true atomically ends scene and ticks scene_end statuses
    const switched = await commands.mutate('gm-1', '主持人', { type: 'map.switch', id: 'm2', requestId: 'r-sw', protocolVersion: 2 })
    expect(switched.event).toMatchObject({
      type: 'map.switched',
      activeMapId: 'm2',
      sceneActive: false,
      sceneEnded: true,
      statuses: [],
    })
    expect(db.metaRow().scene_active).toBe(0)
    expect(db.activeMapId()).toBe('m2')

    // Deleting active map while sceneActive=true also ends scene and falls back to first remaining map
    db.setSceneActive(true)
    const deleted = await commands.mutate('gm-1', '主持人', { type: 'map.delete', id: 'm2', requestId: 'r-del', protocolVersion: 2 })
    expect(deleted.event).toMatchObject({
      type: 'map.deleted',
      id: 'm2',
      activeMapId: 'default',
      sceneActive: false,
      sceneEnded: true,
    })
  })

  it('enforces token library gm_only write rules and backfills token image on asset delete', async () => {
    const db = createInMemoryMultiMapStorage()
    const commands = new RoomV2Commands(db as never, () => undefined)
    const img = 'avatar-circle:data:image/webp;base64,UklGRg=='

    // PL can upload player asset
    await commands.mutate('pl-1', '玩家甲', {
      type: 'map.tokenAsset.create',
      asset: { id: 'p-1', name: '阿岚头像', category: 'player', image: img },
      requestId: 'a-p1',
      protocolVersion: 2,
    })
    expect(db.tokenAssets()).toHaveLength(1)

    // PL cannot upload enemy or npc asset
    await expect(
      commands.mutate('pl-1', '玩家甲', {
        type: 'map.tokenAsset.create',
        asset: { id: 'e-1', name: '哥布林', category: 'enemy', image: img },
        requestId: 'a-e-pl',
        protocolVersion: 2,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // GM can upload enemy asset and place a token referencing it
    await commands.mutate('gm-1', '主持人', {
      type: 'map.tokenAsset.create',
      asset: { id: 'e-1', name: '哥布林', category: 'enemy', image: img },
      requestId: 'a-e-gm',
      protocolVersion: 2,
    })
    await commands.mutate('gm-1', '主持人', {
      type: 'map.token.create',
      token: { id: 'tok-1', image: 'dragon', assetId: 'e-1', name: '哥布林', labelColor: '#263950', x: 10, y: 10 },
      requestId: 't-1',
      protocolVersion: 2,
    })

    // PL cannot delete enemy asset
    await expect(
      commands.mutate('pl-1', '玩家甲', { type: 'map.tokenAsset.delete', id: 'e-1', requestId: 'del-pl', protocolVersion: 2 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // GM deletes enemy asset -> placed token gets backfilled with image and assetId removed
    const del = await commands.mutate('gm-1', '主持人', { type: 'map.tokenAsset.delete', id: 'e-1', requestId: 'del-gm', protocolVersion: 2 })
    expect(del.event).toMatchObject({
      type: 'map.tokenAsset.deleted',
      id: 'e-1',
      category: 'enemy',
    })
    const token = db.mapToken('tok-1')
    expect(token?.assetId).toBeUndefined()
    expect(token?.image).toBe(img)
  })

  it('enforces server-side PL authorization on token binding and enemyStatus while preserving autoEnemyDamage', async () => {
    const db = createInMemoryMultiMapStorage()
    const commands = new RoomV2Commands(db as never, () => undefined)

    // PL cannot create a token bound to an enemy or another player or with enemyStatus
    await expect(commands.mutate('pl-1', '玩家甲', {
      type: 'map.token.create',
      token: { id: 'bad-en', image: 'dragon', name: '伪装', labelColor: '#263950', x: 5, y: 5, binding: { kind: 'enemy', enemyId: 'e1', enemyName: '哥布林' } },
      requestId: 'pl-bad-en',
      protocolVersion: 2,
    })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    await expect(commands.mutate('pl-1', '玩家甲', {
      type: 'map.token.create',
      token: { id: 'bad-other', image: 'warrior', name: '盗绑', labelColor: '#263950', x: 5, y: 5, binding: { kind: 'character', characterName: '其他角色' } },
      requestId: 'pl-bad-other',
      protocolVersion: 2,
    })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    await expect(commands.mutate('pl-1', '玩家甲', {
      type: 'map.token.create',
      token: { id: 'bad-st', image: 'warrior', name: '伪造状态', labelColor: '#263950', x: 5, y: 5, enemyStatus: { hpMarked: 0, hpMax: 5, stressMarked: 0, stressMax: 3 } },
      requestId: 'pl-bad-st',
      protocolVersion: 2,
    })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // PL CAN create a token bound to their own bound character (阿岚)
    await commands.mutate('pl-1', '玩家甲', {
      type: 'map.token.create',
      token: { id: 'pl-own', image: 'warrior', name: '阿岚', labelColor: '#263950', x: 6, y: 6, binding: { kind: 'character', characterName: '阿岚' } },
      requestId: 'pl-ok-own',
      protocolVersion: 2,
    })
    expect(db.mapToken('pl-own')?.binding).toEqual({ kind: 'character', characterName: '阿岚' })

    // GM places an enemy token
    await commands.mutate('gm-1', '主持人', {
      type: 'map.token.create',
      token: {
        id: 'en-tok',
        image: 'dragon',
        name: '哥布林',
        labelColor: '#263950',
        x: 8,
        y: 8,
        binding: { kind: 'enemy', enemyId: 'e1', enemyName: '哥布林' },
        enemyStatus: { hpMarked: 0, hpMax: 6, stressMarked: 0, stressMax: 3, difficulty: 12 },
      },
      requestId: 'gm-en-tok',
      protocolVersion: 2,
    })

    // PL cannot change binding or tamper hpMax on enemy token
    await expect(commands.mutate('pl-1', '玩家甲', {
      type: 'map.token.update',
      id: 'en-tok',
      patch: { binding: null },
      requestId: 'pl-unbind',
      protocolVersion: 2,
    })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    await expect(commands.mutate('pl-1', '玩家甲', {
      type: 'map.token.update',
      id: 'en-tok',
      patch: { enemyStatus: { hpMarked: 0, hpMax: 99, stressMarked: 0, stressMax: 3, difficulty: 12 } },
      requestId: 'pl-tamper-max',
      protocolVersion: 2,
    })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // PL CAN update hpMarked on enemy token when statusAutomationEnabled / autoEnemyDamage is enabled (legitimate combat track update)
    await commands.mutate('pl-1', '玩家甲', {
      type: 'map.token.update',
      id: 'en-tok',
      patch: { enemyStatus: { hpMarked: 2, hpMax: 6, stressMarked: 0, stressMax: 3, difficulty: 12 } },
      requestId: 'pl-dmg-ok',
      protocolVersion: 2,
    })
    expect(db.mapToken('en-tok')?.enemyStatus?.hpMarked).toBe(2)
  })
})

class MockSocket {
  peer?: MockSocket
  attachment: RoomV2Session | null = null
  sent: Array<Record<string, unknown>> = []
  accept() { /* test transport */ }
  serializeAttachment(value: RoomV2Session | null) { this.attachment = value }
  deserializeAttachment() { return this.attachment }
  send(value: string) { this.sent.push(JSON.parse(value)) }
  close() { /* test transport */ }
}

describe('RoomV2DurableObject broadcast isolation and stable fallback', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('filters enemy/npc tokenAsset events from PL, nominates modern statusExecutor on sceneEnded map switch, and sends snapshot to legacy stable sockets', async () => {
    const sockets: MockSocket[] = []
    let meta = { roomId: 'room', inviteCode: 'ABC123', name: '冒险', players: [{ id: 'gm', nickname: 'GM' }, { id: 'pl', nickname: 'PL' }, { id: 'legacy', nickname: 'Legacy' }], gmId: 'gm' }
    let bindings: Record<string, string> = {}
    const enemyAsset: RoomTokenAsset = { id: 'e1', name: 'Boss', category: 'enemy', image: 'avatar-circle:data:image/webp;base64,UklGRg==', createdAt: 1, createdBy: 'gm' }
    const db = {
      meta: () => meta,
      metaRow: () => ({ seq: 5 }),
      sessionAccess: () => ({ roomId: meta.roomId, inviteCode: meta.inviteCode }),
      transaction: (fn: () => void) => fn(),
      updateMeta: (value: typeof meta) => { meta = value },
      saveCharacterBindings: (value: typeof bindings) => { bindings = value },
      advance: () => undefined,
      activeMapId: () => 'default',
      tokenAssets: () => [enemyAsset],
      snapshot: (actor: string) => ({
        room: {
          ...meta,
          seq: 5,
          characters: [{ name: '阿岚' }],
          characterBindings: bindings,
          members: [],
          tokenLibrary: actor === 'gm'
            ? [enemyAsset]
            : [],
        },
        receipts: [],
      }),
    }
    const ctx = {
      storage: { sql: { exec: () => ({ toArray: () => [] }) } },
      getWebSockets: () => sockets,
      acceptWebSocket: (socket: MockSocket) => sockets.push(socket),
      blockConcurrencyWhile: (callback: () => Promise<void>) => callback(),
    }
    const room = new RoomV2DurableObject(ctx as never, { SESSION_SECRET: 'secret' } as never)
    Object.defineProperty(room, 'db', { value: db })

    const NativeResponse = globalThis.Response
    vi.stubGlobal('Response', class extends NativeResponse {
      constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: MockSocket }) {
        super(body, init?.status === 101 ? { status: 200 } : init)
        if (init?.status === 101) Object.defineProperties(this, { status: { value: 101 }, webSocket: { value: init.webSocket } })
      }
    })
    vi.stubGlobal('WebSocketPair', class {
      0 = new MockSocket()
      1 = new MockSocket()
      constructor() { this[0].peer = this[1] }
    })

    const connect = async (seat: RoomSeatId | undefined, playerId: string, legacy = false) => {
      const token = await signRoomV2Session('secret', { roomId: 'room', inviteCode: 'ABC123', playerId, nickname: playerId, ...(!legacy ? { seatProtocol: 1 as const } : {}), ...(seat ? { seat } : {}) })
      const response = await room.fetch(new Request(`https://room/internal/v2/ws?token=${token}`, { headers: { Upgrade: 'websocket' } }))
      return (response as unknown as { webSocket: MockSocket }).webSocket.peer!
    }

    const gmSocket = await connect('gm', 'gm')
    const plSocket = await connect('character:阿岚', 'pl')
    const legacySocket = await connect(undefined, 'legacy', true)
    gmSocket.sent.length = 0
    plSocket.sent.length = 0
    legacySocket.sent.length = 0

    const publish = room as unknown as { broadcast(event: RoomEvent, actorId?: string): void }

    // 1. Enemy token asset event is strictly gm_only
    publish.broadcast({
      type: 'map.tokenAsset.created',
      seq: 6,
      requestId: 'req-e1',
      asset: { id: 'e1', name: 'Boss', category: 'enemy', image: 'avatar-circle:data:image/webp;base64,UklGRg==', createdAt: 1, createdBy: 'gm' },
    }, 'gm')
    expect(gmSocket.sent.some(msg => msg.type === 'map.tokenAsset.created')).toBe(true)
    expect(plSocket.sent).toHaveLength(0)
    expect(legacySocket.sent).toHaveLength(0)

    // 2. When GM places an enemy token referencing assetId='e1', PL receives the inlined real image (with assetId stripped)
    gmSocket.sent.length = 0
    plSocket.sent.length = 0
    publish.broadcast({
      type: 'map.token.changed',
      seq: 7,
      requestId: 'req-tok-e1',
      token: { id: 'tok-boss', image: 'dragon', assetId: 'e1', name: 'Boss', labelColor: '#263950', x: 10, y: 10 },
    }, 'gm')
    expect(gmSocket.sent[0]).toMatchObject({ type: 'map.token.changed', token: { id: 'tok-boss', image: 'dragon', assetId: 'e1' } })
    expect(plSocket.sent[0]).toMatchObject({ type: 'map.token.changed', token: { id: 'tok-boss', image: enemyAsset.image } })
    expect((plSocket.sent[0].token as Record<string, unknown>).assetId).toBeUndefined()

    // 3. Map switch with sceneEnded nominates statusExecutor='all' on modern GM, projects enemy tokens for PL, and pushes snapshot to legacy stable socket
    gmSocket.sent.length = 0
    plSocket.sent.length = 0
    legacySocket.sent.length = 0
    publish.broadcast({
      type: 'map.switched',
      seq: 8,
      requestId: 'req-sw',
      activeMapId: 'm2',
      map: { tokens: [{ id: 'tok-m2', image: 'dragon', assetId: 'e1', name: 'Boss', labelColor: '#263950', x: 4, y: 4 }], strokes: [], groundVfx: [] },
      spotlightTokenId: null,
      sceneActive: false,
      sceneEnded: true,
    }, 'gm')
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(gmSocket.sent[0]).toMatchObject({ type: 'map.switched', statusExecutor: 'all' })
    expect(plSocket.sent[0]).toMatchObject({ type: 'map.switched', map: { tokens: [{ id: 'tok-m2', image: enemyAsset.image }] } })
    expect(plSocket.sent[0].statusExecutor).toBeUndefined()
    expect(legacySocket.sent.some(msg => msg.type === 'room.snapshot')).toBe(true)

    // 4. Deleting a player asset filters backfilledTokens to activeMapId only for PL (hiding inactive map tokens)
    gmSocket.sent.length = 0
    plSocket.sent.length = 0
    publish.broadcast({
      type: 'map.tokenAsset.deleted',
      seq: 9,
      requestId: 'req-del-pl-asset',
      id: 'p1',
      category: 'player',
      backfilledTokens: [
        { mapId: 'default', token: { id: 'tok-active', image: enemyAsset.image, name: '阿岚', labelColor: '#263950', x: 1, y: 1 } },
        { mapId: 'secret-map', token: { id: 'tok-secret', image: enemyAsset.image, name: '隐藏棋子', labelColor: '#263950', x: 9, y: 9 } },
      ],
    }, 'pl')
    expect((gmSocket.sent[0] as { backfilledTokens?: Array<{ mapId: string }> }).backfilledTokens?.map(item => item.mapId)).toEqual(['default', 'secret-map'])
    expect((plSocket.sent[0] as { backfilledTokens?: Array<{ mapId: string }> }).backfilledTokens?.map(item => item.mapId)).toEqual(['default'])
  })
})
