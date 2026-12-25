import { describe, expect, it } from 'vitest'
import daggerheart from '../../../../packages/shared/src/__tests__/fixtures/daggerheart-sheet.json'
import type { CharacterSheetJson, DiceRollRecord, RoomEvent } from '@dhgc/shared/desktop'
import { RoomV2Commands, type CommandStorage, type RollCommandMetric, type RoomV2CommandOptions } from '../room-v2-commands'
import { RoomV2DurableObject } from '../room-v2'

function fixture(options: RoomV2CommandOptions = {}, persistenceOrder?: string[]) {
  let seq = 0
  let activeTransactions = 0
  const receipts = new Map<string, { payload_hash: string; seq: number; result_json: string }>()
  const dice: DiceRollRecord[] = []
  const events: RoomEvent[] = []
  const metrics: RollCommandMetric[] = []
  const db: CommandStorage = {
    receipt: (actor, requestId) => receipts.get(`${actor}:${requestId}`) ?? null,
    metaRow: () => ({ room_json: '{"players":[]}', seq, fear: 0, xcard_json: null }),
    characterHeader: () => null,
    resources: () => null,
    nextPosition: () => 0,
    transaction: callback => { activeTransactions++; try { return callback() } finally { activeTransactions-- } },
    advance: next => { persistenceOrder?.push(`advance:${next}`); seq = next },
    saveReceipt: (actor, requestId, hash, receiptSeq, result) => { persistenceOrder?.push(`receipt:${requestId}`); receipts.set(`${actor}:${requestId}`, { payload_hash: hash, seq: receiptSeq, result_json: JSON.stringify(result) }) },
    saveResources: () => undefined,
    saveCharacter: () => undefined,
    deleteCharacter: () => undefined,
    saveDice: (rollSeq, roll) => { expect(activeTransactions).toBe(1); persistenceOrder?.push(`save:${rollSeq}:${roll.actor_name}`); dice.push(roll) },
    clearDice: () => undefined,
    saveRoomLog: () => undefined, clearRoomLog: () => undefined,
    clocks: () => [], clock: () => null, saveClock: () => undefined, deleteClock: () => undefined,
  }
  const commands = new RoomV2Commands(db, event => { expect(activeTransactions).toBe(0); persistenceOrder?.push(`publish:${event.seq}`); events.push(event) }, { ...options, onRollMetric: metric => { metrics.push(metric); options.onRollMetric?.(metric) } })
  return { commands, db, dice, events, metrics, receipts, seq: () => seq }
}

const standardRoll = (requestId: string) => ({
  type: 'dice.roll' as const,
  protocolVersion: 2 as const,
  requestId,
  payload: { mode: 'standard' as const, modifier_mode: 'normal' as const, repeat: 1, modifier: 0, dice: [{ sides: 20, count: 1 }] },
})

describe('Room V2 dice hot path', () => {
  it('returns the supplied request ID when a command cannot be parsed', async () => {
    const sent: Array<{ requestId: string; code: string }> = []
    const room = Object.create(RoomV2DurableObject.prototype) as unknown as {
      db: Record<string, unknown>
      commands: Record<string, unknown>
      webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void>
    }
    room.db = { sessionAccess: () => ({ roomId: 'room', inviteCode: 'ABC123', expiresAt: '2030-01-01T00:00:00.000Z', member: true }) }
    room.commands = { mutate: () => { throw new Error('invalid command reached commit') } }
    const socket = { deserializeAttachment: () => ({ aud: 'dhol-room-v2', roomId: 'room', inviteCode: 'ABC123', playerId: 'player-a', nickname: '甲', exp: Math.floor(Date.now() / 1000) + 60 }), send: (value: string) => sent.push(JSON.parse(value)), close: () => undefined }
    await room.webSocketMessage(socket as unknown as WebSocket, JSON.stringify({ type: 'character.futureCommand', protocolVersion: 2, requestId: 'unsupported-1' }))
    expect(sent).toEqual([{ type: 'operation.error', requestId: 'unsupported-1', code: 'INVALID_COMMAND', message: 'INVALID_COMMAND' }])
  })
  it('authorizes a WebSocket roll without reading or parsing the complete room metadata', async () => {
    const sent: unknown[] = []
    const session = { aud: 'dhol-room-v2', roomId: 'room', inviteCode: 'ABC123', playerId: 'player-a', nickname: '甲', exp: Math.floor(Date.now() / 1000) + 60 }
    const room = Object.assign(Object.create(RoomV2DurableObject.prototype), { env: {} }) as unknown as {
      db: Record<string, unknown>
      commands: Record<string, unknown>
      webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void>
    }
    room.db = {
      meta: () => { throw new Error('complete meta must stay cold') },
      sessionAccess: (playerId: string) => ({ roomId: 'room', inviteCode: 'ABC123', expiresAt: '2020-01-01T00:00:00.000Z', member: playerId === 'player-a' }),
    }
    room.commands = { mutate: async () => ({ ack: { type: 'operation.ack', requestId: 'roll-hot', seq: 1 }, event: null, duplicate: false }) }
    const socket = {
      deserializeAttachment: () => session,
      send: (value: string) => sent.push(JSON.parse(value)),
      close: () => { throw new Error('valid session must not close') },
    }

    await room.webSocketMessage(socket as unknown as WebSocket, JSON.stringify(standardRoll('roll-hot')))
    expect(sent).toEqual([{ type: 'operation.ack', requestId: 'roll-hot', seq: 1 }])
  })

  it.each([
    [null, 'Session expired'],
    [{ roomId: 'another-room', inviteCode: 'ABC123', member: true }, 'Session expired'],
  ])('rejects missing room access and mismatched rooms using minimal access data', async (access, expectedReason) => {
    const room = Object.create(RoomV2DurableObject.prototype) as unknown as {
      db: Record<string, unknown>
      commands: Record<string, unknown>
      webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void>
    }
    room.db = { meta: () => { throw new Error('complete meta must stay cold') }, sessionAccess: () => access }
    room.commands = { mutate: async () => { throw new Error('unauthorized command reached commit') } }
    const closed: string[] = []
    const socket = {
      deserializeAttachment: () => ({ aud: 'dhol-room-v2', roomId: 'room', inviteCode: 'ABC123', playerId: 'player-a', nickname: '甲', exp: Math.floor(Date.now() / 1000) + 60 }),
      send: () => undefined,
      close: (_code: number, reason: string) => { closed.push(reason) },
    }
    await room.webSocketMessage(socket as unknown as WebSocket, JSON.stringify(standardRoll('rejected')))
    expect(closed).toEqual([expectedReason])
  })

  it('persists once, then gives initiator and observers the same formal roll', async () => {
    const room = fixture()
    const result = await room.commands.mutate('player-a', '甲', standardRoll('roll-1'))
    const event = room.events[0]

    expect(event).toMatchObject({ type: 'dice.rolled', requestId: 'roll-1', seq: result.ack.seq })
    expect(event.type === 'dice.rolled' && event.roll).toEqual(room.dice[0])
    expect(event.type === 'dice.rolled' && event.roll.id).toBe(room.dice[0].id)
    expect(new TextEncoder().encode(JSON.stringify(event)).byteLength).toBeLessThanOrEqual(2 * 1024)
    expect(room.metrics).toHaveLength(1)
    expect(room.metrics[0]).toMatchObject({ requestId: 'roll-1', eventBytes: expect.any(Number) })
    expect(room.metrics[0].queueMs).toBeGreaterThanOrEqual(0)
    expect(room.metrics[0].storageMs).toBeGreaterThanOrEqual(0)
    expect(room.metrics[0].broadcastMs).toBeGreaterThanOrEqual(0)
  })

  it('reports exact queue, hash, compute, storage, broadcast, and total timing boundaries', async () => {
    let clock = 0
    const room = fixture({ now: () => { clock += 10; return clock }, hash: async () => 'hash' })
    await room.commands.mutate('player-a', '甲', standardRoll('timed'), { receivedAtMs: 0 })
    expect(room.metrics[0]).toMatchObject({
      requestId: 'timed', preQueueMs: 10, queueMs: 10, hashMs: 10, computeMs: 10,
      storageMs: 10, broadcastMs: 10, serverTotalMs: 60,
    })
  })

  it('records a large pool at its actual size without truncating results', async () => {
    const room = fixture()
    const command = standardRoll('large')
    command.payload.dice = [4, 6, 8, 10, 12, 20, 100].map(sides => ({ sides, count: 100 }))
    command.payload.repeat = 20
    const result = await room.commands.mutate('player-a', '甲', command)
    const roll = result.event?.type === 'dice.rolled' ? result.event.roll : null

    expect(roll?.results[0].terms).toHaveLength(7)
    expect(roll?.results[0].terms.every(term => term.rolls.length === 2_000)).toBe(true)
    expect(room.metrics[0].eventBytes).toBeGreaterThan(2 * 1024)
  })

  it('fans out twenty operations with identical roll IDs and results for both clients', async () => {
    const room = fixture()
    for (let index = 0; index < 20; index++) await room.commands.mutate(index % 2 ? 'player-a' : 'player-b', index % 2 ? '甲' : '乙', standardRoll(`pair-${index}`))
    const initiatorView = room.events.map(event => structuredClone(event))
    const observerView = room.events.map(event => JSON.parse(JSON.stringify(event)) as RoomEvent)

    expect(initiatorView).toHaveLength(20)
    expect(observerView).toEqual(initiatorView)
    expect(observerView.map(event => event.type === 'dice.rolled' ? event.roll.id : null)).toEqual(
      initiatorView.map(event => event.type === 'dice.rolled' ? event.roll.id : null),
    )
  })

  it('preserves arrival order while hashing, then stores before broadcasting with observable queue time', async () => {
    let clock = 0
    let releaseFirst!: () => void
    const firstHash = new Promise<void>(resolve => { releaseFirst = resolve })
    const hashOrder: string[] = []
    const persistenceOrder: string[] = []
    const room = fixture({
      now: () => clock++,
      hash: async value => {
        const requestId = (value as { requestId: string }).requestId
        hashOrder.push(requestId)
        if (requestId === 'first') await firstHash
        return requestId
      },
    }, persistenceOrder)
    const first = room.commands.mutate('player-a', '甲', standardRoll('first'))
    const second = room.commands.mutate('player-b', '乙', standardRoll('second'))
    await Promise.resolve()
    expect(hashOrder).toEqual(['first'])
    releaseFirst()
    await Promise.all([first, second])

    expect(hashOrder).toEqual(['first', 'second'])
    expect(room.events.map(event => event.seq)).toEqual([1, 2])
    expect(room.dice.map(roll => roll.actor_name)).toEqual(['甲', '乙'])
    expect(room.seq()).toBe(2)
    expect([...room.receipts.values()].map(receipt => receipt.seq)).toEqual([1, 2])
    expect(persistenceOrder).toEqual([
      'save:1:甲', 'advance:1', 'receipt:first', 'publish:1',
      'save:2:乙', 'advance:2', 'receipt:second', 'publish:2',
    ])
    expect(room.metrics[1].queueMs).toBeGreaterThan(0)
  })

  it('serializes fifty rolls with concurrent large character replacements and reports positive queue time', async () => {
    let clock = 0
    const room = fixture({ now: () => clock++ })
    const largeSheet = { ...daggerheart, name: '压力角色', stageEightLoad: '测'.repeat(200_000) } as unknown as CharacterSheetJson
    const work: Promise<unknown>[] = []
    for (let index = 0; index < 50; index++) {
      work.push(room.commands.mutate(index % 2 ? 'player-a' : 'player-b', index % 2 ? '甲' : '乙', standardRoll(`roll-${index}`)))
      if (index % 5 === 0) work.push(room.commands.replace('delivery', `sheet-${index}`, { ...largeSheet, name: `压力角色-${index}` }))
    }
    await Promise.all(work)

    expect(room.dice).toHaveLength(50)
    expect(new Set(room.dice.map(roll => roll.id))).toHaveLength(50)
    expect(room.metrics).toHaveLength(50)
    expect(room.metrics.slice(1).some(metric => metric.queueMs > 0)).toBe(true)
  })
})

describe('room broadcast routing', () => {
  it('delegates an effect to one GM tab, with a filtered player view after handoff', () => {
    const delivered: RoomEvent[][] = [[], [], []]
    const sockets = ['new', 'new', 'old'].map((playerId, index) => ({
      deserializeAttachment: () => ({ playerId, exp: Date.now() / 1000 + 60 }),
      send: (value: string) => delivered[index].push(JSON.parse(value)),
    }))
    const room = Object.assign(Object.create(RoomV2DurableObject.prototype), {
      ctx: { getWebSockets: () => sockets },
      db: { meta: () => ({ gmId: 'new', players: [{ id: 'old' }] }) },
      broadcastPresence: () => undefined,
    })
    const secret = { visibility: 'gm_only', id: 's' }
    room.broadcast({ type: 'room.batched', seq: 1, events: [{ type: 'room.gmChanged', gmId: 'new', statuses: [secret] }] })
    expect(delivered[0][0]).toMatchObject({ events: [{ statuses: [secret] }] })
    expect(delivered[2][0]).toMatchObject({ events: [{ statuses: [] }] })
    room.broadcast({ type: 'map.token.deleted', id: 'x', statuses: [secret], seq: 2, log: { actorId: 'old' } })
    expect(delivered.map(events => events[1].statusExecutor)).toEqual(['all', undefined, undefined])
    expect(delivered[2][1]).toMatchObject({ statuses: [] })
    room.broadcast({ type: 'room.batched', seq: 3, requestId: 'gm-batch', events: [] }, 'new')
    expect(delivered.map(events => events[2].statusExecutor)).toEqual([undefined, undefined, undefined])
    room.broadcast({ type: 'room.batched', seq: 4, requestId: 'player-batch', events: [] }, 'old')
    expect(delivered.map(events => events[3].statusExecutor)).toEqual(['hidden', undefined, undefined])
    room.broadcast({ type: 'map.token.changed', seq: 5, requestId: 'enemy-hp', token: { id: 'tok-1', image: 'dragon', name: '火龙', labelColor: '#7F1D1D', x: 1, y: 1, binding: { kind: 'enemy', enemyId: 'e1', enemyName: '火龙' }, enemyStatus: { hpMarked: 4, hpMax: 6, stressMarked: 0, stressMax: 4 } } }, 'new')
    expect(delivered.map(events => events[4].statusExecutor)).toEqual(['all', undefined, undefined])
  })

  it('sweeps inactive VFX rate windows while preserving active players', async () => {
    const now = Date.now()
    const rate = new Map([['stale', { windowStart: now - 2000, count: 16 }], ['active', { windowStart: now, count: 4 }]])
    const room = Object.assign(Object.create(RoomV2DurableObject.prototype), {
      ctx: { getWebSockets: () => [] }, vfxRate: rate, lastVfxSweep: now - 2000,
      db: { sessionAccess: () => ({ roomId: 'r', inviteCode: 'ABC123' }), metaRow: () => ({ automation_json: '{"mapVfxEnabled":true}' }) },
    })
    const socket = { deserializeAttachment: () => ({ roomId: 'r', inviteCode: 'ABC123', playerId: 'p', exp: now / 1000 + 60 }), send: () => undefined }
    await room.webSocketMessage(socket, JSON.stringify({ type: 'vfx.play', protocolVersion: 2, playId: 'fx', fxId: 'fireball', anchors: { end: { kind: 'point', point: [1, 2] } } }))
    expect([...rate.keys()]).toEqual(['active', 'p'])
  })
})

describe('room poll concurrency safety', () => {
  it('deduplicates concurrent cold-start loadPoll calls and preserves an active poll alarm', async () => {
    let releaseGet!: () => void
    const getGate = new Promise<void>(resolve => { releaseGet = resolve })
    let getCalls = 0
    let deletedAlarms = 0
    const storedPoll = {
      poll: {
        id: 'p-cold', title: '冷启动投票', anonymous: true, durationSeconds: 30,
        createdAt: Date.now(), expiresAt: Date.now() + 30_000,
        createdById: 'gm', createdByName: 'GM', eligibleCount: 2, votedCount: 0,
        options: [{ id: 'option-1', label: 'A', votes: 0 }, { id: 'option-2', label: 'B', votes: 0 }],
      },
      votes: {},
    }
    const room = Object.assign(Object.create(RoomV2DurableObject.prototype), {
      activePoll: null,
      pollLoaded: false,
      pollLoadPromise: null,
      ctx: {
        storage: {
          get: async () => { getCalls++; await getGate; return storedPoll },
          deleteAlarm: async () => { deletedAlarms++ },
        },
      },
    }) as unknown as { activePoll: typeof storedPoll | null; loadPoll(): Promise<void>; alarm(): Promise<void> }

    const first = room.loadPoll()
    const second = room.alarm()
    await Promise.resolve()
    releaseGet()
    await Promise.all([first, second])

    expect(getCalls).toBe(1)
    expect(room.activePoll?.poll.id).toBe('p-cold')
    expect(deletedAlarms).toBe(0)
  })

  it('reads and advances seq synchronously after storage cleanup in resolvePoll', async () => {
    let seq = 5
    const sent: Array<{ type: string; seq: number }> = []
    const savedLogs: number[] = []
    let releaseDelete!: () => void
    const deleteGate = new Promise<void>(resolve => { releaseDelete = resolve })
    const room = Object.assign(Object.create(RoomV2DurableObject.prototype), {
      activePoll: {
        poll: {
          id: 'p-seq', title: '序号测试', anonymous: true, durationSeconds: 10,
          createdAt: Date.now() - 20_000, expiresAt: Date.now() - 1,
          createdById: 'gm', createdByName: 'GM', eligibleCount: 1, votedCount: 0,
          options: [{ id: 'option-1', label: 'A', votes: 0 }, { id: 'option-2', label: 'B', votes: 0 }],
        },
        votes: {},
      },
      pollLoaded: true,
      pollLoadPromise: null,
      ctx: {
        storage: {
          delete: async () => { await deleteGate },
          deleteAlarm: async () => undefined,
        },
        getWebSockets: () => [{
          deserializeAttachment: () => ({ playerId: 'gm' }),
          send: (value: string) => sent.push(JSON.parse(value)),
        }],
      },
      db: {
        metaRow: () => ({ seq }),
        transaction: (fn: () => void) => fn(),
        advance: (next: number) => { seq = next },
        saveRoomLog: (logSeq: number) => { savedLogs.push(logSeq) },
      },
    }) as unknown as { resolvePoll(): Promise<void> }

    const resolving = room.resolvePoll()
    await Promise.resolve()
    // Simulate another room mutation advancing seq while storage.delete is pending.
    seq = 6
    releaseDelete()
    await resolving

    expect(seq).toBe(7)
    expect(savedLogs).toEqual([7])
    expect(sent).toEqual([expect.objectContaining({ type: 'room.pollResolved', seq: 7 })])
  })
})
