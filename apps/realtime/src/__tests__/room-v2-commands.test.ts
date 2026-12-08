import { describe, expect, it } from 'vitest'
import { RoomV2Commands, CommandFailure, type CommandStorage } from '../room-v2-commands'
import type { RoomEvent } from '@dhgc/shared/desktop'

function fixture(randomInt?: (max: number) => number) {
  let seq = 0
  let fear = 3
  let automation_json: string | null = null
  let failNext = false
  const receipts = new Map<string, { payload_hash: string; seq: number; result_json: string }>()
  const dice = new Map<string, unknown>()
  const clocks = new Map<string, { id: string; name: string; value: number; max: number }>()
  const events: RoomEvent[] = []
  const db: CommandStorage = {
    receipt: (actor, requestId) => receipts.get(`${actor}:${requestId}`) ?? null,
    metaRow: () => ({ room_json: '{}', seq, fear, xcard_json: null, automation_json }),
    characterHeader: () => null, resources: () => null, nextPosition: () => 0,
    transaction: callback => { if (failNext) { failNext = false; throw new Error('disk failed') } return callback() },
    advance: (next, nextFear, _xCard, automation) => { seq = next; if (nextFear !== undefined) fear = nextFear; if (automation) automation_json = JSON.stringify(automation) },
    saveReceipt: (actor, requestId, hash, receiptSeq, result) => { receipts.set(`${actor}:${requestId}`, { payload_hash: hash, seq: receiptSeq, result_json: JSON.stringify(result) }) },
    saveResources: () => undefined, saveCharacter: () => undefined, deleteCharacter: () => undefined,
    saveDice: (_seq, roll) => { dice.set(roll.id, roll) }, clearDice: () => { dice.clear() },
    saveRoomLog: () => undefined, clearRoomLog: () => undefined,
    clocks: () => [...clocks.values()], clock: id => clocks.get(id) ?? null,
    saveClock: clock => { clocks.set(clock.id, clock) }, deleteClock: id => { clocks.delete(id) },
  }
  return { db, events, dice, clocks, commands: new RoomV2Commands(db, event => events.push(event), { randomInt }), fail: () => { failNext = true }, setFear: (value: number) => { fear = value }, state: () => ({ seq, fear, automation_json, receipts: receipts.size }) }
}

describe('Room V2 command commits', () => {
  it('persists default-off automation updates and skips unchanged patches', async () => {
    const room = fixture()
    expect(room.state().automation_json).toBeNull()
    const changed = await room.commands.mutate('a', '甲', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'settings', patch: { enabled: true, autoFearOnFearRoll: true } })
    expect(changed.event).toMatchObject({ type: 'room.automationChanged', automation: { enabled: true, reactionRollToggle: false, autoFearOnFearRoll: true, autoHopeOnHopeRoll: false } })
    expect(JSON.parse(room.state().automation_json!)).toMatchObject({ enabled: true, autoFearOnFearRoll: true })
    const unchanged = await room.commands.mutate('a', '甲', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'same-settings', patch: { enabled: true } })
    expect(unchanged.event).toBeNull()
    expect(room.state().seq).toBe(1)
  })

  it('automates capped Fear only for enabled ordinary fear rolls and deduplicates requests', async () => {
    // Hope die 1, Fear die 12.
    let die = 0
    const room = fixture(() => die++ % 2 === 0 ? 0 : 11)
    const roll = (requestId: string, reaction = false) => ({ type: 'dice.roll' as const, protocolVersion: 2 as const, requestId, payload: { mode: 'dual' as const, modifier_mode: 'normal' as const, repeat: 1, modifier: 0, dice: [], ...(reaction ? { reaction: true } : {}) } })
    await room.commands.mutate('a', '甲', roll('off'))
    expect(room.state().fear).toBe(3)
    await room.commands.mutate('a', '甲', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'settings', patch: { enabled: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true } })
    const first = await room.commands.mutate('a', '甲', roll('fear'))
    expect(first.event).toMatchObject({ fear: { value: 4, max: 12 }, roll: { automation_effects: [{ type: 'fear', delta: 1, value: 4 }] } })
    await room.commands.mutate('a', '甲', roll('fear'))
    expect(room.state().fear).toBe(4)
    await room.commands.mutate('a', '甲', roll('reaction', true))
    expect(room.state().fear).toBe(4)
    room.setFear(12)
    const capped = await room.commands.mutate('a', '甲', roll('capped'))
    expect(capped.event?.type === 'dice.rolled' && capped.event.roll.automation_effects).toBeUndefined()
    expect(room.state().fear).toBe(12)
  })

  it('automates capped Hope only for a matching character on ordinary Hope and critical rolls', async () => {
    let die = 0
    const room = fixture(() => [11, 0, 5, 5][die++ % 4])
    let resources = { hope: 1, hopeMax: 3, hp: [false], stress: [false], armor: [false] }
    room.db.characterHeader = name => name === '阿岚' ? { name, generation: 2, position: 0 } : null
    room.db.resources = name => name === '阿岚' ? resources : null
    room.db.saveResources = (_name, next) => { resources = next }
    await room.commands.mutate('a', '甲', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'settings', patch: { enabled: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true } })
    const roll = (requestId: string, reaction = false, name = '阿岚') => ({ type: 'dice.roll' as const, protocolVersion: 2 as const, requestId, payload: { mode: 'dual' as const, modifier_mode: 'normal' as const, repeat: 1, modifier: 0, dice: [], source_character_name: name, ...(reaction ? { reaction: true } : {}) } })
    const hope = await room.commands.mutate('a', '甲', roll('hope'))
    expect(hope.event).toMatchObject({ characterResources: { name: '阿岚', generation: 2, resources: { hope: 2 } }, roll: { automation_effects: [{ type: 'hope', characterName: '阿岚', delta: 1, value: 2 }] } })
    await room.commands.mutate('a', '甲', roll('hope'))
    expect(resources.hope).toBe(2)
    await room.commands.mutate('a', '甲', roll('critical', true))
    expect(resources.hope).toBe(2)
    await room.commands.mutate('a', '甲', roll('missing', false, '不存在'))
    expect(resources.hope).toBe(2)
    const critical = await room.commands.mutate('a', '甲', roll('critical-normal'))
    expect(critical.event).toMatchObject({ characterResources: { resources: { hope: 3 } } })
    const capped = await room.commands.mutate('a', '甲', roll('capped'))
    expect(capped.event?.type === 'dice.rolled' && capped.event.characterResources).toBeUndefined()
    expect(resources.hope).toBe(3)
  })
  it('shares clock creation, concurrent adjustments, reset and deletion as sequenced events', async () => {
    const room = fixture()
    const create = { type: 'clock.create' as const, protocolVersion: 2 as const, requestId: 'create', id: 'clock-1', name: '援军抵达', max: 4 }
    await room.commands.mutate('player-a', '甲', create)
    await Promise.all([
      room.commands.mutate('player-a', '甲', { type: 'clock.adjust', protocolVersion: 2, requestId: 'step-a', id: 'clock-1', delta: 1 }),
      room.commands.mutate('player-b', '乙', { type: 'clock.adjust', protocolVersion: 2, requestId: 'step-b', id: 'clock-1', delta: 1 }),
    ])
    expect(room.clocks.get('clock-1')?.value).toBe(2)
    await room.commands.mutate('player-b', '乙', { type: 'clock.reset', protocolVersion: 2, requestId: 'reset', id: 'clock-1' })
    await room.commands.mutate('player-a', '甲', create)
    expect(room.events).toHaveLength(4)
    expect(room.clocks.get('clock-1')?.value).toBe(0)
    await room.commands.mutate('player-b', '乙', { type: 'clock.delete', protocolVersion: 2, requestId: 'delete', id: 'clock-1' })
    expect(room.clocks.size).toBe(0)
    expect(room.events.map(event => event.seq)).toEqual([1, 2, 3, 4, 5])
  })
  it('syncs six character indicators and compacts the row when a counter reaches zero', async () => {
    const room = fixture()
    let resources = { hope: 1, hopeMax: 6, hp: [false], stress: [false], armor: [false], indicators: [] as Array<{ id: string; name: string; value: number }> }
    room.db.characterHeader = () => ({ name: '阿岚', generation: 1, position: 0 })
    room.db.resources = () => resources
    room.db.saveResources = (_name, next) => { resources = { ...next, indicators: next.indicators ?? [] } }
    for (let index = 0; index < 6; index++) {
      await room.commands.mutate('player-a', '甲', { type: 'character.addIndicator', protocolVersion: 2, requestId: `add-${index}`, name: '阿岚', generation: 1, id: `indicator-${index}`, indicatorName: `标记${index}`, value: 1 })
    }
    expect(resources.indicators).toHaveLength(6)
    await expect(room.commands.mutate('player-a', '甲', { type: 'character.addIndicator', protocolVersion: 2, requestId: 'seventh', name: '阿岚', generation: 1, id: 'seventh', indicatorName: '超额', value: 1 })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await room.commands.mutate('player-b', '乙', { type: 'character.adjustIndicator', protocolVersion: 2, requestId: 'remove-first', name: '阿岚', generation: 1, id: 'indicator-0', delta: -1 })
    expect(resources.indicators.map(item => item.id)).toEqual(['indicator-1', 'indicator-2', 'indicator-3', 'indicator-4', 'indicator-5'])
    await room.commands.mutate('player-a', '甲', { type: 'character.adjustIndicator', protocolVersion: 2, requestId: 'increase-next', name: '阿岚', generation: 1, id: 'indicator-1', delta: 1 })
    expect(resources.indicators[0].value).toBe(2)
    expect(room.events.filter(event => event.type === 'character.resourcesChanged')).toHaveLength(8)
  })
  it('deduplicates the same operation and rejects reuse with another payload', async () => {
    const room = fixture()
    const command = { type: 'room.adjustFear' as const, protocolVersion: 2 as const, requestId: 'same', delta: 1 as const }
    const first = await room.commands.mutate('player-a', '甲', command)
    await room.commands.mutate('player-a', '甲', command)
    await room.commands.mutate('player-a', '甲', command)
    expect(room.state()).toMatchObject({ seq: 1, fear: 4, receipts: 1 })
    expect(room.events).toHaveLength(1)
    expect(first.ack.seq).toBe(1)
    await expect(room.commands.mutate('player-a', '甲', { ...command, delta: -1 })).rejects.toMatchObject({ code: 'REQUEST_ID_REUSED' })
  })

  it('does not acknowledge or broadcast failed persistence and accepts the next command', async () => {
    const room = fixture()
    room.fail()
    await expect(room.commands.mutate('player-a', '甲', { type: 'room.adjustFear', protocolVersion: 2, requestId: 'failed', delta: 1 })).rejects.toEqual(new CommandFailure('PERSISTENCE_FAILED', '保存失败，请重试'))
    expect(room.state()).toMatchObject({ seq: 0, fear: 3, receipts: 0 })
    expect(room.events).toHaveLength(0)
    await room.commands.mutate('player-a', '甲', { type: 'room.adjustFear', protocolVersion: 2, requestId: 'next', delta: 1 })
    expect(room.state()).toMatchObject({ seq: 1, fear: 4, receipts: 1 })
  })

  it('returns the original roll after a new command processor reads the receipt', async () => {
    const room = fixture()
    const command = { type: 'dice.roll' as const, protocolVersion: 2 as const, requestId: 'roll-1', payload: { mode: 'standard' as const, modifier_mode: 'normal' as const, repeat: 1, modifier: 0, dice: [{ sides: 20, count: 1 }] } }
    const first = await room.commands.mutate('player-a', '甲', command)
    room.dice.clear()
    const rebuilt = new RoomV2Commands(room.db, event => room.events.push(event))
    const retry = await rebuilt.mutate('player-a', '甲', command)
    expect(retry.ack.seq).toBe(first.ack.seq)
    expect(retry.duplicate).toBe(true)
    expect(room.events).toHaveLength(1)
    expect(room.dice.size).toBe(0)
  })
})
