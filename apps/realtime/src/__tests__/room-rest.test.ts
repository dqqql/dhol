import { describe, expect, it } from 'vitest'
import { RoomV2Commands, type CommandStorage } from '../room-v2-commands'
import type { ActorStatus, CharacterResources, DiceRollRecord, RoomEvent, RoomLogEntry } from '@dhgc/shared/desktop'

function createRestHarness(options?: { statusAutomationEnabled?: boolean; initialFear?: number; characterCount?: number; level?: string }) {
  let seq = 1
  let fear = options?.initialFear ?? 2
  let activeRest: 'short' | 'long' | null = null
  const bindings: Record<string, string> = { 卡亚: 'pl-1' }
  let resources: CharacterResources = {
    hope: 2,
    hopeMax: 6,
    hp: [true, true, true, true, false, false],
    stress: [true, true, true, false, false, false],
    armor: [true, true, false, false],
  }
  const receipts = new Map<string, { payload_hash: string; seq: number; result_json: string }>()
  const dice: DiceRollRecord[] = []
  const logs: RoomLogEntry[] = []
  let statuses: ActorStatus[] = [
    { id: 's-short', actorKey: 'pc:卡亚', statusId: 'st1', label: '短休态', polarity: 'buff', stacks: 1, visibility: 'public', expiresOn: 'manual', clearOn: 'short_rest', remainingCount: 1 },
    { id: 's-long', actorKey: 'pc:卡亚', statusId: 'st2', label: '长休态', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual', clearOn: 'long_rest', remainingCount: 1 },
    { id: 's-any', actorKey: 'pc:卡亚', statusId: 'st3', label: '休息态', polarity: 'neutral', stacks: 1, visibility: 'public', expiresOn: 'manual', clearOn: 'any_rest', remainingCount: 1 },
  ]
  const events: RoomEvent[] = []
  const db: CommandStorage = {
    receipt: (actor, id) => receipts.get(`${actor}:${id}`) ?? null,
    metaRow: () => ({
      room_json: JSON.stringify({ roomId: 'r1', name: '测试房', inviteCode: 'ABC123', createdAt: '2026-01-01T00:00:00Z', expiresAt: '9999-12-31T23:59:59.999Z', players: [{ id: 'gm-1', nickname: '主持人' }], gmId: 'gm-1', protocolVersion: 2 }),
      seq,
      fear,
      xcard_json: null,
      automation_json: JSON.stringify({ statusAutomationEnabled: options?.statusAutomationEnabled ?? false }),
      permissions_json: null,
      character_bindings_json: JSON.stringify(bindings),
      scene_active: 0,
      active_rest: activeRest,
      spotlight_token_id: null,
    }),
    characterHeader: name => name === '卡亚' ? { name: '卡亚', generation: 1, position: 0 } : null,
    characterCount: () => options?.characterCount ?? 3,
    characterLevel: name => name === '卡亚' ? (options?.level ?? '3') : null,
    resources: name => name === '卡亚' ? structuredClone(resources) : null,
    nextPosition: () => 1,
    transaction: fn => fn(),
    advance: (nextSeq, nextFear) => { seq = nextSeq; if (nextFear !== undefined) fear = nextFear },
    saveReceipt: (actor, id, hash, nextSeq, result) => { receipts.set(`${actor}:${id}`, { payload_hash: hash, seq: nextSeq, result_json: JSON.stringify(result) }) },
    saveResources: (_name, next) => { resources = structuredClone(next) },
    saveCharacter: () => undefined,
    deleteCharacter: () => undefined,
    saveDice: (_seq, roll) => { dice.push(roll) },
    clearDice: () => { dice.length = 0 },
    clocks: () => [],
    clock: () => null,
    saveClock: () => undefined,
    deleteClock: () => undefined,
    saveRoomLog: (_seq, entry) => { logs.push(entry) },
    clearRoomLog: () => { logs.length = 0 },
    setActiveRest: rest => { activeRest = rest },
    statuses: () => statuses,
    expireStatuses: (actorKey, expiry) => {
      const before = statuses.length
      statuses = statuses.filter(status => !(status.actorKey === actorKey && status.expiresOn === expiry))
      return statuses.length !== before ? [...statuses] : undefined
    },
    tickStatuses: clearOn => {
      const targets = Array.isArray(clearOn) ? clearOn : [clearOn]
      const before = statuses.length
      statuses = statuses.filter(status => !targets.includes(status.clearOn as never))
      return statuses.length !== before ? [...statuses] : undefined
    },
  }
  const commands = new RoomV2Commands(db, event => { events.push(event) }, { randomInt: () => 2 }) // 1d4 => 3
  return { commands, events, dice, logs, state: () => ({ seq, fear, activeRest, resources, statuses }) }
}

describe('room rest commands', () => {
  it('lets GM start short rest (1d4 fear + dice), blocks long rest while in short rest, and ends rest cleanly', async () => {
    const h = createRestHarness({ initialFear: 10 })
    await expect(h.commands.mutate('pl-1', '玩家甲', { type: 'room.setRest', rest: 'short', requestId: 'p1', protocolVersion: 2 }))
      .rejects.toThrow('仅 GM')

    const started = await h.commands.mutate('gm-1', '主持人', { type: 'room.setRest', rest: 'short', requestId: 'g1', protocolVersion: 2 })
    expect(started.event?.type).toBe('room.restChanged')
    expect(h.state().activeRest).toBe('short')
    expect(h.state().fear).toBe(12) // 10 + 3 capped at 12
    expect(h.dice).toHaveLength(1)
    expect(h.dice[0].normalized_formula).toBe('1d4')
    expect(h.logs[0].notice).toMatchObject({ kind: 'room.restChanged', action: '开始短休', result: '恐惧 +3 (10→12)' })

    await expect(h.commands.mutate('gm-1', '主持人', { type: 'room.setRest', rest: 'long', requestId: 'g2', protocolVersion: 2 }))
      .rejects.toThrow('先结束当前短休')

    await h.commands.mutate('gm-1', '主持人', { type: 'room.setRest', rest: null, requestId: 'g3', protocolVersion: 2 })
    expect(h.state().activeRest).toBeNull()
    expect(h.logs.at(-1)?.notice).toMatchObject({ kind: 'room.restChanged', action: '结束短休' })
  })

  it('rolls 1d4 + characterCount fear for long rest and executes all 5 short/long player rest actions without click limit', async () => {
    const h = createRestHarness({ initialFear: 1, characterCount: 4, level: '3' }) // tier = 2
    await h.commands.mutate('gm-1', '主持人', { type: 'room.setRest', rest: 'short', requestId: 's1', protocolVersion: 2 })

    // Short rest: heal_hp (1d4[3]+2 = 5 -> clears all 4 marked HP)
    await h.commands.mutate('pl-1', '玩家甲', { type: 'character.restAction', name: '卡亚', generation: 1, action: 'heal_hp', requestId: 'a1', protocolVersion: 2 })
    expect(h.state().resources.hp.filter(Boolean)).toHaveLength(0)
    expect(h.dice.at(-1)?.normalized_formula).toBe('1d4 + 2')
    expect(h.logs.at(-1)?.text).toContain('卡亚 短休·恢复生命：1d4[3]+2=5，清除 4 格生命')

    // Unlimited clicks: clear_stress + repair_armor + hope +1 + hope +2 (capped at 6)
    await h.commands.mutate('pl-1', '玩家甲', { type: 'character.restAction', name: '卡亚', generation: 1, action: 'clear_stress', requestId: 'a2', protocolVersion: 2 })
    await h.commands.mutate('pl-1', '玩家甲', { type: 'character.restAction', name: '卡亚', generation: 1, action: 'repair_armor', requestId: 'a3', protocolVersion: 2 })
    await h.commands.mutate('pl-1', '玩家甲', { type: 'character.restAction', name: '卡亚', generation: 1, action: 'gain_hope_1', requestId: 'a4', protocolVersion: 2 })
    await h.commands.mutate('pl-1', '玩家甲', { type: 'character.restAction', name: '卡亚', generation: 1, action: 'gain_hope_2', requestId: 'a5', protocolVersion: 2 })
    await h.commands.mutate('pl-1', '玩家甲', { type: 'character.restAction', name: '卡亚', generation: 1, action: 'gain_hope_2', requestId: 'a6', protocolVersion: 2 })
    expect(h.state().resources.stress.filter(Boolean)).toHaveLength(0)
    expect(h.state().resources.armor.filter(Boolean)).toHaveLength(0)
    expect(h.state().resources.hope).toBe(6)

    // End short rest -> start long rest (1d4[3]+4 = 7 fear, 4 -> 11)
    await h.commands.mutate('gm-1', '主持人', { type: 'room.setRest', rest: null, requestId: 's2', protocolVersion: 2 })
    const diceBeforeLong = h.dice.length
    await h.commands.mutate('gm-1', '主持人', { type: 'room.setRest', rest: 'long', requestId: 'l1', protocolVersion: 2 })
    expect(h.state().activeRest).toBe('long')
    expect(h.state().fear).toBe(11) // 1 + 3 (short) + 7 (long) = 11
    expect(h.dice.length).toBe(diceBeforeLong + 1)
    expect(h.dice.at(-1)?.normalized_formula).toBe('1d4 + 4')

    // Long rest track actions do NOT roll dice
    const diceBeforeLongAction = h.dice.length
    await h.commands.mutate('pl-1', '玩家甲', { type: 'character.restAction', name: '卡亚', generation: 1, action: 'heal_hp', requestId: 'la1', protocolVersion: 2 })
    expect(h.dice.length).toBe(diceBeforeLongAction)
  })

  it('ticks short_rest/long_rest/any_rest statuses only when statusAutomationEnabled is true', async () => {
    const off = createRestHarness({ statusAutomationEnabled: false })
    await off.commands.mutate('gm-1', '主持人', { type: 'room.setRest', rest: 'short', requestId: 'o1', protocolVersion: 2 })
    expect(off.state().statuses).toHaveLength(3)

    const onShort = createRestHarness({ statusAutomationEnabled: true })
    await onShort.commands.mutate('gm-1', '主持人', { type: 'room.setRest', rest: 'short', requestId: 'on1', protocolVersion: 2 })
    expect(onShort.state().statuses.map(item => item.id)).toEqual(['s-long'])

    const onLong = createRestHarness({ statusAutomationEnabled: true })
    await onLong.commands.mutate('gm-1', '主持人', { type: 'room.setRest', rest: 'long', requestId: 'on2', protocolVersion: 2 })
    expect(onLong.state().statuses.map(item => item.id)).toEqual(['s-short'])
  })

  it('expires on_hp_cleared statuses when character.restAction heals HP under status automation', async () => {
    const h = createRestHarness({ statusAutomationEnabled: true })
    h.state().statuses.push({
      id: 's-bleed',
      actorKey: 'pc:卡亚',
      statusId: 'bleed',
      label: '流血',
      polarity: 'debuff',
      stacks: 1,
      visibility: 'public',
      expiresOn: 'on_hp_cleared',
      clearOn: 'manual',
    })
    await h.commands.mutate('gm-1', '主持人', { type: 'room.setRest', rest: 'short', requestId: 'r-start', protocolVersion: 2 })
    const res = await h.commands.mutate('pl-1', '玩家甲', { type: 'character.restAction', name: '卡亚', generation: 1, action: 'heal_hp', requestId: 'r-heal', protocolVersion: 2 })
    expect(res.event?.type).toBe('character.restActionResolved')
    if (res.event?.type === 'character.restActionResolved') {
      expect(res.event.statuses?.some(item => item.id === 's-bleed')).toBe(false)
    }
    expect(h.state().statuses.some(item => item.id === 's-bleed')).toBe(false)
  })

  it('persists fear when room.setRest runs inside room.batch', async () => {
    const h = createRestHarness({ initialFear: 3 })
    const res = await h.commands.mutate('gm-1', '主持人', {
      type: 'room.batch',
      commands: [{ type: 'room.setRest', rest: 'short' }],
      requestId: 'batch-rest-1',
      protocolVersion: 2,
    })
    expect(res.event?.type).toBe('room.batched')
    expect(h.state().activeRest).toBe('short')
    expect(h.state().fear).toBe(6) // 3 + 3 persisted via batch advance
  })
})
