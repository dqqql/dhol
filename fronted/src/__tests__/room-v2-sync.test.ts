import { describe, expect, it } from 'vitest'
import type { RoomSocket } from '../desktop/sync/room-client'
import { RoomSync } from '../desktop/state/room-sync'
import { OUTBOX_RETRY_WINDOW_MS } from '../desktop/sync/room-outbox'
import { createRoomV2Fixture } from '../../../packages/shared/src/__tests__/fixtures/room-v2-fixture'
import { normalizeRoomAutomation, type RoomEvent } from '@dhgc/shared/desktop'

function harness(roomId = 'room-fixture') {
  const data = new Map<string, string>()
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) }, removeItem: (key: string) => { data.delete(key) } }
  const sent: unknown[] = []
  const socket = { readyState: 1, onopen: null, onmessage: null, onclose: null, onerror: null, send: (value: string) => { sent.push(JSON.parse(value)) }, close: () => undefined } as RoomSocket
  const sync = new RoomSync({ roomId, actorId: 'player-a', websocketUrl: 'ws://example.test', storage, client: { socketFactory: () => socket } })
  sync.start()
  socket.onopen?.call(socket as WebSocket, new Event('open'))
  const room = createRoomV2Fixture(roomId)
  sync.receive({ type: 'room.snapshot', protocolVersion: 2, room, receipts: [] })
  return { sync, room, socket, sent, storage }
}

describe('Room V2 sync', () => {
  it('dispatches transient VFX without advancing seq and projects ground VFX changes', () => {
    const { sync, room, sent } = harness()
    const received: unknown[] = []
    const unsubscribe = sync.subscribeVfx(message => received.push(message))
    expect(sync.playVfx({ fxId: 'fireball', anchors: { end: { kind: 'point', point: [4, 5] } } })).toBe(false)
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, automation: normalizeRoomAutomation({ mapVfxEnabled: true }) }, receipts: [] })
    expect(sync.playVfx({ fxId: 'fireball', anchors: { end: { kind: 'point', point: [4, 5] } } })).toBe(true)
    expect(sent).toContainEqual(expect.objectContaining({ type: 'vfx.play', fxId: 'fireball' }))
    const before = sync.getConfirmed()?.seq
    const play = { type: 'vfx.play' as const, protocolVersion: 2 as const, playId: 'play-1', fxId: 'fireball' as const, anchors: { end: { kind: 'point' as const, point: [4, 5] as [number, number] } }, createdBy: 'player-b' }
    sync.receive(play)
    expect(received).toEqual([play])
    expect(sync.getConfirmed()?.seq).toBe(before)
    const vfx = { id: 'ground-1', fxId: 'fog' as const, geometry: { kind: 'point' as const, point: [3, 4] as [number, number] }, createdBy: 'player-b' }
    sync.receive({ type: 'map.vfx.created', requestId: 'create', seq: 1, vfx })
    expect(sync.getConfirmed()?.map?.groundVfx).toEqual([vfx])
    sync.receive({ type: 'map.vfx.deleted', requestId: 'delete', seq: 2, id: vfx.id })
    expect(sync.getConfirmed()?.map?.groundVfx).toEqual([])
    unsubscribe()
    sync.destroy()
  })
  it('projects a GM transfer and confirms the authoritative event', () => {
    const { sync } = harness()
    const requestId = sync.submit({ type: 'room.setGm', targetPlayerId: 'player-b' })
    expect(sync.getState().room?.gmId).toBe('player-b')
    sync.receive({ type: 'room.gmChanged', seq: 1, requestId, gmId: 'player-b' })
    expect(sync.getConfirmed()?.gmId).toBe('player-b')
    expect(sync.pending()).toHaveLength(0)
    sync.destroy()
  })
  it('projects automation changes immediately and accepts the confirmed event', () => {
    const { sync } = harness()
    const requestId = sync.submit({ type: 'room.updateAutomation', patch: { enabled: true, autoFearOnFearRoll: true } })
    expect(sync.getState().room?.automation).toMatchObject({ enabled: true, autoFearOnFearRoll: true })
    sync.receive({ type: 'room.automationChanged', seq: 1, requestId, automation: normalizeRoomAutomation({ enabled: true, reactionRollToggle: false, autoFearOnFearRoll: true, autoHopeOnHopeRoll: false, mapCombatBinding: false, damagePromptOnHit: false }) })
    sync.receive({ type: 'operation.ack', seq: 1, requestId })
    expect(sync.getConfirmed()?.automation?.autoFearOnFearRoll).toBe(true)
    expect(sync.pending()).toHaveLength(0)
    sync.destroy()
  })
  it('projects nested automation and enemy status clearing', () => {
    const { sync, room } = harness()
    sync.submit({ type: 'room.updateAutomation', patch: { playerTokenStatus: { hp: { side: 'top' } }, enemyTokenStatus: { visibleToPlayers: true } } })
    expect(sync.getState().room?.automation?.playerTokenStatus.hp).toEqual({ enabled: true, side: 'top' })
    expect(sync.getState().room?.automation?.enemyTokenStatus.visibleToPlayers).toBe(true)
    const token = { id: 'enemy-token', image: 'dragon', name: '敌人', labelColor: '#111111', x: 1, y: 1, enemyStatus: { hpMarked: 1, hpMax: 3, stressMarked: 0, stressMax: 2 } }
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, map: { tokens: [token], strokes: [] } }, receipts: [] })
    sync.submit({ type: 'map.token.update', id: token.id, patch: { enemyStatus: null } })
    expect(sync.getState().room?.map?.tokens[0].enemyStatus).toBeUndefined()
    sync.destroy()
  })
  it('projects one-to-one owner binding without transient double-binding', () => {
    const { sync } = harness()
    sync.submit({ type: 'character.bindOwner', name: '阿岚', generation: 1, playerId: 'player-a' })
    expect(sync.getState().room?.characterBindings).toEqual({ 阿岚: 'player-a' })
    sync.submit({ type: 'character.bindOwner', name: '阿德兰', generation: 1, playerId: 'player-a' })
    expect(sync.getState().room?.characterBindings).toEqual({ 阿德兰: 'player-a' })
    sync.destroy()
  })
  it('shares other members logs without duplicates across events, reconnects and clearing', () => {
    const { sync, room } = harness()
    const entry = { id: 'shared-log', text: '恐惧点 → 1', actorId: 'player-b', actorName: '乙', createdAt: '2026-11-24T02:00:00.000Z' }
    const event = { type: 'room.fearChanged' as const, seq: 1, requestId: 'other-member', fear: { value: 1, max: 12 }, log: entry }
    sync.receive(event)
    sync.receive(event)
    expect(sync.getConfirmed()?.roomLog).toEqual([entry])
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, seq: 1, fear: event.fear, roomLog: [entry] }, receipts: [] })
    expect(sync.getConfirmed()?.roomLog).toEqual([entry])
    const combat = { ...entry, id: 'combat', text: '攻击未命中', tag: '战斗' }
    sync.receive({ type: 'room.logAppended', seq: 2, requestId: 'combat', entry: combat })
    expect(sync.getConfirmed()?.roomLog).toEqual([entry, combat])
    sync.receive({ type: 'room.logCleared', seq: 3, requestId: 'clear' })
    expect(sync.getConfirmed()?.roomLog).toEqual([])
    sync.destroy()
  })
  it('keeps the resized token after the formal event, acknowledgement and reconnect snapshot', () => {
    const { sync, room } = harness()
    const token = { id: 'size-regression', image: 'dragon', name: '巨龙', labelColor: '#263950', x: 39, y: 39 }
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, map: { tokens: [token], strokes: [] } }, receipts: [] })
    const requestId = sync.submit({ type: 'map.token.update', id: token.id, patch: { size: 3 } })
    expect(sync.pending()[0].command).toMatchObject({ patch: { size: 3 } })
    const resized = { ...token, size: 3 as const, x: 37, y: 37 }
    sync.receive({ type: 'map.token.changed', requestId, seq: 1, token: resized })
    sync.receive({ type: 'operation.ack', requestId, seq: 1 })
    expect(sync.pending()).toHaveLength(0)
    expect(sync.getConfirmed()?.map?.tokens[0]).toEqual(resized)
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, seq: 1, map: { tokens: [resized], strokes: [] } }, receipts: [] })
    expect(sync.getConfirmed()?.map?.tokens[0]).toEqual(resized)
    sync.destroy()
  })

  it('does not resend a locally queued operation past the receipt retention window', () => {
    const data = new Map<string, string>()
    data.set('dhol:desktop:v2:outbox:room-fixture:player-a', JSON.stringify([{
      command: { type: 'room.adjustFear', protocolVersion: 2, requestId: 'stale', delta: 1 },
      ackSeq: null, createdAtMs: Date.now() - OUTBOX_RETRY_WINDOW_MS - 1,
    }]))
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) }, removeItem: (key: string) => { data.delete(key) } }
    const sync = new RoomSync({ roomId: 'room-fixture', actorId: 'player-a', websocketUrl: 'ws://example.test', storage })
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: createRoomV2Fixture('room-fixture'), receipts: [] })
    expect(sync.pending()).toEqual([])
    expect(sync.getState()).toMatchObject({ save: 'failed', reason: expect.stringContaining('核对房间状态') })
    sync.destroy()
  })
  it('uses a persisted acknowledgement after the server receipt has been cleaned', () => {
    const data = new Map<string, string>()
    data.set('dhol:desktop:v2:outbox:room-fixture:player-a', JSON.stringify([{
      command: { type: 'room.adjustFear', protocolVersion: 2, requestId: 'acknowledged', delta: 1 },
      ackSeq: 1, createdAtMs: Date.now() - OUTBOX_RETRY_WINDOW_MS - 1,
    }]))
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) }, removeItem: (key: string) => { data.delete(key) } }
    const sync = new RoomSync({ roomId: 'room-fixture', actorId: 'player-a', websocketUrl: 'ws://example.test', storage })
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...createRoomV2Fixture('room-fixture'), seq: 1 }, receipts: [] })
    expect(sync.pending()).toEqual([])
    expect(sync.getState().save).toBe('saved')
    sync.destroy()
  })

  it('projects clock edits locally and applies broadcasts and reconnect snapshots for other members', () => {
    const { sync, room } = harness()
    const requestId = sync.submit({ type: 'clock.create', id: 'clock-1', name: '援军抵达', max: 4 })
    expect(sync.getState().room?.clocks).toEqual([{ id: 'clock-1', name: '援军抵达', value: 0, max: 4 }])
    const clock = sync.getState().room!.clocks[0]
    sync.receive({ type: 'clock.changed', requestId, seq: 1, clock })
    sync.receive({ type: 'clock.changed', requestId: 'player-b-step', seq: 2, clock: { ...clock, value: 1 } })
    expect(sync.getState().room?.clocks[0].value).toBe(1)
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, seq: 3, clocks: [{ ...clock, value: 2 }] }, receipts: [] })
    expect(sync.getState().room?.clocks[0].value).toBe(2)
    sync.receive({ type: 'clock.deleted', requestId: 'player-b-delete', seq: 4, id: clock.id })
    expect(sync.getState().room?.clocks).toEqual([])
    sync.destroy()
  })
  it('resolves waitForEvent on matching event and rejects immediately on matching operation.error', async () => {
    const { sync, room } = harness()
    const requestId = sync.submit({ type: 'dice.roll', payload: { mode: 'standard', modifier_mode: 'normal', repeat: 1, modifier: 0, dice: [{ sides: 20, count: 1 }] } })
    const waiting = sync.waitForEvent(
      (event): event is Extract<RoomEvent, { type: 'dice.rolled' }> => event.type === 'dice.rolled' && event.requestId === requestId,
      { requestId },
    )
    sync.receive({
      type: 'dice.rolled', requestId, seq: 1,
      roll: { id: 'r1', created_at: '2026-10-09T00:00:00.000Z', actor_player_id: 'player-a', actor_name: '甲', normalized_formula: '1d20',
        request: { mode: 'standard', modifier_mode: 'normal', repeat: 1, modifier: 0, dice: [{ sides: 20, count: 1 }] }, mode: 'standard', modifier_mode: 'normal',
        results: [{ total: 14, critical: false, primary_rolls: [14], terms: [{ notation: '1d20', sides: 20, count: 1, rolls: [14], subtotal: 14 }] }],
      },
    })
    await expect(waiting).resolves.toMatchObject({ type: 'dice.rolled', requestId })

    const errId = sync.submit({ type: 'character.adjustHope', name: room.characters[0].name, generation: room.characters[0].generation, delta: 1 })
    const failed = sync.waitForEvent(event => event.requestId === errId, { requestId: errId })
    sync.receive({ type: 'operation.error', requestId: errId, code: 'INVALID_COMMAND', message: '操作被拒绝' })
    await expect(failed).rejects.toThrow('操作被拒绝')
    sync.destroy()
  })
  it('updates presence without advancing room sequence or changing dice', () => {
    const { sync, room } = harness()
    const dice = sync.getState().room?.dice
    sync.receive({
      type: 'room.presence', protocolVersion: 2,
      members: room.members.map(member => member.id === 'player-b' ? { ...member, online: false } : member),
    })
    expect(sync.getState().room?.members.filter(member => member.online)).toHaveLength(1)
    expect(sync.getState().room?.seq).toBe(room.seq)
    expect(sync.getState().room?.dice).toBe(dice)
    sync.destroy()
  })

  it('retains optimistic hope after ACK until the event is applied', () => {
    const { sync, room } = harness()
    const name = room.characters[0].name
    const generation = room.characters[0].generation
    const requestId = sync.submit({ type: 'character.adjustHope', name, generation, delta: 1 })
    expect(sync.getState().room!.characters[0].resources.hope).toBe(room.characters[0].resources.hope + 1)
    sync.receive({ type: 'operation.ack', requestId, seq: 1 })
    expect(sync.pending()).toHaveLength(1)
    expect(sync.getState().room!.characters[0].resources.hope).toBe(room.characters[0].resources.hope + 1)
    sync.receive({ type: 'character.resourcesChanged', requestId, seq: 1, name, generation, resources: { ...room.characters[0].resources, hope: room.characters[0].resources.hope + 1 } })
    expect(sync.pending()).toHaveLength(0)
    expect(sync.getState().room!.characters[0].resources.hope).toBe(room.characters[0].resources.hope + 1)
    expect(sync.getState().save).toBe('saved')
    sync.destroy()
  })

  it('keeps a gold chest mark through the pending command, event, and refreshed snapshot', () => {
    const { sync, room, sent } = harness()
    const character = room.characters[0]
    const requestId = sync.submit({ type: 'character.setMark', name: character.name, generation: character.generation, resource: 'gold', index: 20, marked: true })
    expect(sent.at(-1)).toMatchObject({ resource: 'gold', index: 20, marked: true })
    expect(sync.getState().room?.characters[0].resources.gold?.[20]).toBe(true)
    const resources = { ...character.resources, gold: [...(character.resources.gold ?? Array(21).fill(false))] }
    resources.gold[20] = true
    sync.receive({ type: 'character.resourcesChanged', requestId, seq: 1, name: character.name, generation: character.generation, resources })
    expect(sync.pending()).toHaveLength(0)
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, seq: 1, characters: [{ ...character, resources }] }, receipts: [] })
    expect(sync.getState().room?.characters[0].resources.gold?.[20]).toBe(true)
    sync.destroy()
  })

  it('ignores old snapshots and requests a current snapshot for gaps', () => {
    const { sync, room, sent } = harness()
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, seq: 12, fear: { value: 5, max: 12 } }, receipts: [] })
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, seq: 11, fear: { value: 1, max: 12 } }, receipts: [] })
    expect(sync.getConfirmed()!.seq).toBe(12)
    expect(sync.getConfirmed()!.fear.value).toBe(5)
    sync.receive({ type: 'room.fearChanged', seq: 14, requestId: 'other', fear: { value: 6, max: 12 } })
    expect(sent.at(-1)).toMatchObject({ type: 'room.sync', afterSeq: 12 })
    sync.destroy()
  })

  it('removes a lost ACK operation from a matching snapshot receipt before projection', () => {
    const { sync, room, storage } = harness()
    const requestId = sync.submit({ type: 'room.adjustFear', delta: 1 })
    const reloaded = new RoomSync({ roomId: room.roomId, actorId: 'player-a', websocketUrl: 'ws://example.test', storage })
    reloaded.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, seq: 1, fear: { value: 1, max: 12 } }, receipts: [{ type: 'operation.ack', requestId, seq: 1 }] })
    expect(reloaded.pending()).toHaveLength(0)
    expect(reloaded.getState().room!.fear.value).toBe(1)
    sync.destroy(); reloaded.destroy()
  })

  it('discards stale generation operations and detail fetches', async () => {
    const { sync, room } = harness()
    const old = room.characters[0]
    const requestId = sync.submit({ type: 'character.adjustHope', name: old.name, generation: old.generation, delta: 1 })
    let resolve!: (value: unknown) => void
    const detail = sync.detail(old.name, old.generation, () => new Promise(complete => { resolve = complete }))
    sync.receive({ type: 'character.replaced', requestId: 'delivery-new', seq: 1, name: old.name, generation: 1, summary: { ...old, generation: 1 } })
    sync.receive({ type: 'character.replaced', requestId: 'delivery-newer', seq: 2, name: old.name, generation: 2, summary: { ...old, generation: 2 } })
    resolve({ sheet: 'old' })
    await expect(detail).rejects.toThrow('重新投递')
    expect(sync.pending().some(entry => entry.command.requestId === requestId)).toBe(false)
    expect(sync.ui.getState().notice).toContain('重新投递')
    sync.destroy()
  })

  it('retries a detail read after a canceled request', async () => {
    const { sync, room } = harness()
    const character = room.characters[0]
    await expect(sync.detail(character.name, character.generation, async () => { throw new Error('aborted') })).rejects.toThrow('aborted')
    await expect(sync.detail(character.name, character.generation, async () => ({ sheet: 'retry' }))).resolves.toEqual({ sheet: 'retry' })
    sync.destroy()
  })

  it('applies the formal roll and clears its pending request in one UI notification', () => {
    const { sync } = harness()
    const requestId = sync.submit({ type: 'dice.roll', payload: { mode: 'standard', modifier_mode: 'normal', repeat: 1, modifier: 0, dice: [{ sides: 20, count: 1 }] } })
    let updates = 0
    const unsubscribe = sync.subscribe(() => { updates++ })
    sync.receive({
      type: 'dice.rolled', requestId, seq: 1,
      roll: { id: 'formal-roll', created_at: '2026-10-10T00:00:00.000Z', actor_player_id: 'player-a', actor_name: '甲', normalized_formula: '1d20',
        request: { mode: 'standard', modifier_mode: 'normal', repeat: 1, modifier: 0, dice: [{ sides: 20, count: 1 }] }, mode: 'standard', modifier_mode: 'normal',
        results: [{ total: 12, critical: false, primary_rolls: [12], terms: [{ notation: '1d20', sides: 20, count: 1, rolls: [12], subtotal: 12 }] }],
      },
    })
    expect(sync.getState().room?.dice.at(-1)?.id).toBe('formal-roll')
    expect(sync.pending()).toHaveLength(0)
    expect(updates).toBe(1)
    unsubscribe(); sync.destroy()
  })

  it('settles pending acks via compact room.synced fast path and deduplicates concurrent gap syncs', () => {
    const { sync, room, sent } = harness()
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, seq: 5 }, receipts: [] })
    const ackedId = sync.submit({ type: 'room.adjustFear', delta: 1 })
    const unsentId = sync.submit({ type: 'room.adjustFear', delta: 1 })
    const syncsBefore = sent.filter(item => (item as { type?: string }).type === 'room.sync').length
    sync.receive({ type: 'room.fearChanged', seq: 8, requestId: 'gap-1', fear: { value: 3, max: 12 } })
    sync.receive({ type: 'room.fearChanged', seq: 9, requestId: 'gap-2', fear: { value: 4, max: 12 } })
    // Single-flight deduplication: only one room.sync sent for consecutive gap events
    expect(sent.filter(item => (item as { type?: string }).type === 'room.sync')).toHaveLength(syncsBefore + 1)

    // Matching room.synced clears ackedRequestIds while keeping unacked entries
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, seq: 9 }, receipts: [] })
    const sentBeforeSynced = sent.length
    sync.receive({ type: 'room.synced', protocolVersion: 2, seq: 9, ackedRequestIds: [ackedId] })
    expect(sync.pending().map(entry => entry.command.requestId)).toEqual([unsentId])
    expect(sync.getState().connection).toBe('ready')
    expect(sent.slice(sentBeforeSynced).some(item => (item as { requestId?: string }).requestId === unsentId)).toBe(true)
    sync.destroy()
  })
})

describe('mutation confirmation', () => {
  it('settles saves from snapshot receipts and unchanged deletes from an ack', async () => {
    const { sync, room } = harness()
    const id = sync.submit({ type: 'statusDef.delete', id: 'deleted' })
    const done = sync.waitForCommit(id)
    sync.receive({ type: 'room.snapshot', protocolVersion: 2, room: { ...room, seq: 1 }, receipts: [{ type: 'operation.ack', requestId: id, seq: 1 }] })
    await expect(done).resolves.toBeNull()
    const again = sync.submit({ type: 'statusDef.delete', id: 'deleted' })
    const ack = sync.waitForCommit(again)
    sync.receive({ type: 'operation.ack', requestId: again, seq: 1 })
    await expect(ack).resolves.toBeNull()
    const denied = sync.submit({ type: 'statusDef.delete', id: 'denied' })
    const error = sync.waitForCommit(denied)
    sync.receive({ type: 'operation.error', requestId: denied, code: 'INVALID_COMMAND', message: 'denied' })
    await expect(error).rejects.toThrow('denied')
    sync.destroy()
  })

  it('replaces the visibility set on promotion and demotion including batches', () => {
    const { sync } = harness()
    const secret = { id: 's', actorKey: 'pc:Hero', statusId: 'secret', label: 'hidden', polarity: 'neutral', stacks: 1, visibility: 'gm_only', expiresOn: 'manual' } as const
    sync.receive({ type: 'room.gmChanged', seq: 1, requestId: 'up', gmId: 'player-a', statuses: [secret] })
    expect(sync.getConfirmed()?.statuses).toEqual([secret])
    sync.receive({ type: 'room.batched', seq: 2, requestId: 'down', events: [{ type: 'room.gmChanged', seq: 2, requestId: 'down-0', gmId: 'player-b', statuses: [] }] })
    expect(sync.getConfirmed()?.statuses).toEqual([])
    sync.destroy()
  })

  it('handles vfx.error without marking room save state as failed and unbinds tokens on character.deleted', () => {
    const { sync, room } = harness()
    sync.receive({
      type: 'room.snapshot', protocolVersion: 2, receipts: [],
      room: {
        ...room, seq: 1,
        map: { tokens: [{ id: 't1', image: 'warrior', name: 'Hero', x: 1, y: 1, labelColor: '#000000', binding: { kind: 'character', characterName: 'Hero' } }], strokes: [] },
      },
    })
    sync.receive({ type: 'vfx.error', playId: 'fx-1', message: '地图特效未开启' })
    expect(sync.getState().save).not.toBe('failed')
    expect(sync.ui.getState().notice).toBe('地图特效未开启')
    sync.receive({ type: 'character.deleted', seq: 2, requestId: 'del-1', name: 'Hero', generation: 1 })
    expect(sync.getConfirmed()?.map?.tokens[0].binding).toBeUndefined()
    sync.destroy()
  })

  it('projects enemy.upsert / enemy.delete and applies confirmed enemy events and GM transfer', () => {
    const { sync } = harness()
    const enemy = {
      id: 'en-1',
      name: '深渊巨蟹',
      hpMax: 8,
      stressMax: 3,
      majorThreshold: 8,
      severeThreshold: 16,
      difficulty: 13,
      attackModifier: 3,
      damageFormula: '2d6+2',
      createdAt: 100,
      features: [{ name: '铁甲反震', kind: '被动', description: '反弹 1 点伤害。' }],
    }
    const upsertId = sync.submit({ type: 'enemy.upsert', enemy })
    expect(sync.getState().room?.enemies).toEqual([enemy])
    sync.receive({ type: 'enemy.upserted', seq: 1, requestId: upsertId, enemy })
    expect(sync.getConfirmed()?.enemies).toEqual([enemy])
    expect(sync.pending()).toHaveLength(0)

    const delId = sync.submit({ type: 'enemy.delete', id: enemy.id })
    expect(sync.getState().room?.enemies).toEqual([])
    sync.receive({ type: 'enemy.deleted', seq: 2, requestId: delId, id: enemy.id })
    expect(sync.getConfirmed()?.enemies).toEqual([])

    sync.receive({ type: 'room.gmChanged', seq: 3, requestId: 'gm-up', gmId: 'player-a', enemies: [enemy] })
    expect(sync.getConfirmed()?.enemies).toEqual([enemy])
    sync.receive({ type: 'room.gmChanged', seq: 4, requestId: 'gm-down', gmId: 'player-b' })
    expect(sync.getConfirmed()?.enemies).toBeUndefined()
    sync.destroy()
  })
})
