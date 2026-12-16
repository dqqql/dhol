import { describe, expect, it } from 'vitest'
import { RoomV2Commands, type CommandStorage } from '../room-v2-commands'
import { RoomV2Storage } from '../room-v2-storage'
import type { ActorStatus, MapToken, RoomEvent, RoomLogEntry } from '@dhgc/shared/desktop'

function createCommandFixture() {
  let seq = 0
  const events: RoomEvent[] = []
  const logs: RoomLogEntry[] = []
  const savedDice: unknown[] = []
  const statuses: ActorStatus[] = []
  const tokens = new Map<string, MapToken>()
  const receipts = new Map<string, { payload_hash: string; seq: number; result_json: string }>()
  const roomMeta = { inviteCode: 'BETA01', gmId: 'gm', players: [{ id: 'gm' }, { id: 'p1' }] }

  const db: CommandStorage & {
    mapToken: (id: string) => MapToken | null
    mapHasStroke: () => boolean
    mapHasVfx: () => boolean
    saveMapItem: () => boolean
    deleteMapItem: (kind: 'token' | 'stroke' | 'vfx', id: string) => void
    setMapOverlay: () => void
  } = {
    receipt: (actor, requestId) => receipts.get(`${actor}:${requestId}`) ?? null,
    metaRow: () => ({ room_json: JSON.stringify(roomMeta), seq, fear: 0, xcard_json: null, automation_json: null, character_bindings_json: '{}' }),
    characterHeader: name => name === '阿岚' ? { name, generation: 1, position: 0 } : null,
    resources: () => null,
    nextPosition: () => 0,
    transaction: cb => cb(),
    advance: next => { seq = next },
    saveReceipt: (actor, requestId, hash, receiptSeq, result) => {
      receipts.set(`${actor}:${requestId}`, { payload_hash: hash, seq: receiptSeq, result_json: JSON.stringify(result) })
    },
    saveResources: () => undefined,
    saveCharacter: () => undefined,
    deleteCharacter: () => undefined,
    saveDice: (_seq, roll) => { savedDice.push(roll) },
    clearDice: () => { savedDice.length = 0 },
    saveRoomLog: (_seq, entry) => { logs.push(entry) },
    clearRoomLog: () => { logs.length = 0 },
    clocks: () => [],
    clock: () => null,
    saveClock: () => undefined,
    deleteClock: () => undefined,
    statuses: () => [...statuses],
    saveStatus: status => {
      const idx = statuses.findIndex(item => item.id === status.id)
      if (idx >= 0) statuses[idx] = status
      else statuses.push(status)
    },
    deleteStatus: id => {
      const idx = statuses.findIndex(item => item.id === id)
      if (idx >= 0) statuses.splice(idx, 1)
    },
    mapToken: id => tokens.get(id) ?? null,
    mapHasStroke: () => false,
    mapHasVfx: () => false,
    saveMapItem: () => true,
    deleteMapItem: (_kind, id) => { tokens.delete(id) },
    setMapOverlay: () => undefined,
  }

  return {
    db,
    events,
    logs,
    savedDice,
    statuses,
    tokens,
    commands: new RoomV2Commands(db, event => events.push(event), { randomInt: () => 4 }),
  }
}

describe('Room V2 structured logs & notice_json persistence', () => {
  it('records detailed status.changed diffs and never leaks gm_only statuses', async () => {
    const fx = createCommandFixture()

    // 1. Apply public status
    const applyPublic = await fx.commands.mutate('gm', '主持人', {
      type: 'status.apply',
      protocolVersion: 2,
      requestId: 'st-1',
      status: { id: 's1', actorKey: 'pc:阿岚', statusId: 'burning', label: '灼烧', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual' },
    })
    expect(applyPublic.event?.log?.text).toContain('阿岚 施加【灼烧】×1')
    expect(applyPublic.event?.log?.notice).toMatchObject({
      kind: 'status.changed',
      action: '施加状态',
      target: '阿岚',
      result: '【灼烧】×1',
    })

    // 2. Update public status stacks
    const updatePublic = await fx.commands.mutate('gm', '主持人', {
      type: 'status.apply',
      protocolVersion: 2,
      requestId: 'st-2',
      status: { id: 's1', actorKey: 'pc:阿岚', statusId: 'burning', label: '灼烧', polarity: 'debuff', stacks: 2, visibility: 'public', expiresOn: 'manual' },
    })
    expect(updatePublic.event?.log?.text).toContain('更新【灼烧】×1 → ×2')
    expect(updatePublic.event?.log?.notice?.result).toBe('【灼烧】×1 → ×2')

    // 3. Apply gm_only status -> MUST NOT produce public room log
    const applyHidden = await fx.commands.mutate('gm', '主持人', {
      type: 'status.apply',
      protocolVersion: 2,
      requestId: 'st-3',
      status: { id: 's-hidden', actorKey: 'pc:阿岚', statusId: 'cursed', label: '暗中诅咒', polarity: 'debuff', stacks: 1, visibility: 'gm_only', expiresOn: 'manual' },
    })
    expect(applyHidden.event?.log).toBeUndefined()

    // 4. Remove gm_only status -> MUST NOT produce public room log
    const removeHidden = await fx.commands.mutate('gm', '主持人', {
      type: 'status.remove',
      protocolVersion: 2,
      requestId: 'st-4',
      actorKey: 'pc:阿岚',
      id: 's-hidden',
    })
    expect(removeHidden.event?.log).toBeUndefined()

    // 5. Remove public status -> records removal
    const removePublic = await fx.commands.mutate('gm', '主持人', {
      type: 'status.remove',
      protocolVersion: 2,
      requestId: 'st-5',
      actorKey: 'pc:阿岚',
      id: 's1',
    })
    expect(removePublic.event?.log?.text).toContain('移除【灼烧】')
    expect(removePublic.event?.log?.notice?.action).toBe('移除状态')
  })

  it('includes deleted token name in map.token.deleted log', async () => {
    const fx = createCommandFixture()
    fx.tokens.set('tok-1', {
      id: 'tok-1',
      name: '哥布林',
      image: 'goblin',
      x: 1,
      y: 1,
      labelColor: '#000000',
    })
    const deleted = await fx.commands.mutate('gm', '主持人', {
      type: 'map.token.delete',
      protocolVersion: 2,
      requestId: 'del-tok-1',
      id: 'tok-1',
    })
    expect(deleted.event?.log?.text).toBe('移除 Token【哥布林】')
    expect(deleted.event?.log?.notice).toMatchObject({
      kind: 'map.tokenDeleted',
      action: '移除 Token',
      target: '哥布林',
    })
  })

  it('passes notice through room.appendLog and records dice.rolled label once', async () => {
    const fx = createCommandFixture()
    const appended = await fx.commands.mutate('gm', '主持人', {
      type: 'room.appendLog',
      protocolVersion: 2,
      requestId: 'log-1',
      text: '哥布林 攻击 阿岚：命中',
      tag: '战斗',
      notice: {
        kind: 'combat.enemyAttack',
        actor: '哥布林',
        action: '攻击',
        target: '阿岚',
        result: '命中 · 伤害 6',
        tone: 'hit',
      },
    })
    expect(appended.event?.type).toBe('room.logAppended')
    if (appended.event?.type === 'room.logAppended') {
      expect(appended.event.entry.notice?.kind).toBe('combat.enemyAttack')
    }

    const rolled = await fx.commands.mutate('p1', '玩家甲', {
      type: 'dice.roll',
      protocolVersion: 2,
      requestId: 'roll-1',
      payload: {
        mode: 'dual',
        modifier_mode: 'normal',
        repeat: 1,
        modifier: 2,
        dice: [],
        source_character_name: '阿岚',
        label: '敏捷',
      },
    })
    expect(rolled.event?.log?.notice).toMatchObject({
      kind: 'dice.rolled',
      actor: '阿岚',
      action: '掷敏捷',
    })

    const logCountBefore = fx.logs.length
    const silentRoll = await fx.commands.mutate('p1', '玩家甲', {
      type: 'dice.roll',
      protocolVersion: 2,
      requestId: 'roll-silent-1',
      silentLog: true,
      payload: {
        mode: 'standard',
        modifier_mode: 'normal',
        repeat: 1,
        modifier: 2,
        dice: [{ sides: 8, count: 2 }],
        label: '旋风斩 · 伤害',
      },
    })
    expect(silentRoll.event?.type).toBe('dice.rolled')
    expect(silentRoll.event?.log).toBeUndefined()
    expect(fx.logs.length).toBe(logCountBefore)
    expect(fx.savedDice.length).toBeGreaterThanOrEqual(2)
  })

  it('migrates panel_v2_room_log notice_json safely and reads legacy NULL rows', () => {
    const rows: Array<{ seq: number; entry_json: string; notice_json: string | null }> = [
      { seq: 1, entry_json: JSON.stringify({ id: 'old-1', text: '历史记录', createdAt: '2026-01-01T00:00:00Z', actorId: 'p1', actorName: '甲' }), notice_json: null },
    ]
    let hasNoticeColumn = false
    const executedSql: string[] = []
    const fakeStorage = {
      sql: {
        exec: (sql: string, ...args: unknown[]) => {
          executedSql.push(sql)
          if (sql.includes('PRAGMA table_info(panel_v2_room_log)')) {
            return { toArray: () => (hasNoticeColumn ? [{ name: 'seq' }, { name: 'entry_json' }, { name: 'notice_json' }] : [{ name: 'seq' }, { name: 'entry_json' }]) }
          }
          if (sql.includes('ALTER TABLE panel_v2_room_log ADD COLUMN notice_json TEXT')) {
            hasNoticeColumn = true
            return { toArray: () => [] }
          }
          if (sql.includes('PRAGMA table_info')) {
            return { toArray: () => [{ name: 'created_at_ms' }, { name: 'automation_json' }, { name: 'character_bindings_json' }, { name: 'scene_active' }, { name: 'spotlight_token_id' }] }
          }
          if (sql.startsWith('INSERT INTO panel_v2_room_log')) {
            rows.push({ seq: args[0] as number, entry_json: args[1] as string, notice_json: args[2] as string | null })
            return { toArray: () => [] }
          }
          if (sql.startsWith('SELECT entry_json, notice_json FROM panel_v2_room_log')) {
            return { toArray: () => [...rows].sort((a, b) => b.seq - a.seq) }
          }
          return { toArray: () => [], one: () => ({ count: 0, position: 0 }) }
        },
      },
      transactionSync: <T>(cb: () => T) => cb(),
    } as unknown as DurableObjectStorage

    const storage = new RoomV2Storage(fakeStorage)
    storage.initialize()
    expect(hasNoticeColumn).toBe(true)
    expect(executedSql.some(s => s.includes('ALTER TABLE panel_v2_room_log ADD COLUMN notice_json TEXT'))).toBe(true)

    storage.saveRoomLog(2, {
      id: 'new-2',
      text: '新记录',
      createdAt: '2026-12-16T00:00:00Z',
      actorId: 'gm',
      actorName: '主持人',
      notice: { kind: 'room.fearChanged', actor: '主持人', action: '恐惧点', result: '→ 4' },
    })

    const loaded = storage.roomLog()
    expect(loaded).toHaveLength(2)
    expect(loaded[0]).toMatchObject({ id: 'old-1', text: '历史记录' })
    expect(loaded[0].notice).toBeUndefined()
    expect(loaded[1]).toMatchObject({
      id: 'new-2',
      text: '新记录',
      notice: { kind: 'room.fearChanged', actor: '主持人', action: '恐惧点', result: '→ 4' },
    })
  })
})
