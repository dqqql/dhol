import { describe, expect, it, vi } from 'vitest'
import { RoomV2Commands, CommandFailure, type CommandStorage } from '../room-v2-commands'
import { roomActionText } from '../room-v2-log'
import type { CombatDamagePrompt, RoomEvent } from '@dhgc/shared/desktop'

function fixture(randomInt?: (max: number) => number, initialGmId = 'gm', onlineMembers?: () => Map<string, string>, inviteCode = 'BDG666') {
  let seq = 0
  let fear = 3
  let automation_json: string | null = null
  let permissions_json: string | null = null
  let bindings: Record<string, string> = {}
  let roomMeta = { inviteCode, gmId: initialGmId, players: [{ id: 'gm' }, { id: 'player-a' }, { id: 'player-b' }] }
  const prompts = new Map<string, { prompt: CombatDamagePrompt; resolved: boolean }>()
  let failNext = false
  const receipts = new Map<string, { payload_hash: string; seq: number; result_json: string }>()
  const dice = new Map<string, unknown>()
  const clocks = new Map<string, { id: string; name: string; value: number; max: number }>()
  const events: RoomEvent[] = []
  const db: CommandStorage = {
    receipt: (actor, requestId) => receipts.get(`${actor}:${requestId}`) ?? null,
    metaRow: () => ({ room_json: JSON.stringify(roomMeta), seq, fear, xcard_json: null, automation_json, permissions_json, character_bindings_json: JSON.stringify(bindings) }),
    updateMeta: next => { roomMeta = next as typeof roomMeta },
    characterHeader: () => null, resources: () => null, nextPosition: () => 0,
    transaction: callback => { if (failNext) { failNext = false; throw new Error('disk failed') } return callback() },
    advance: (next, nextFear, _xCard, automation, permissions) => { seq = next; if (nextFear !== undefined) fear = nextFear; if (automation) automation_json = JSON.stringify(automation); if (permissions) permissions_json = JSON.stringify(permissions) },
    saveReceipt: (actor, requestId, hash, receiptSeq, result) => { receipts.set(`${actor}:${requestId}`, { payload_hash: hash, seq: receiptSeq, result_json: JSON.stringify(result) }) },
    saveResources: () => undefined, saveCharacter: () => undefined, deleteCharacter: () => undefined,
    saveCharacterBindings: next => { bindings = next },
    damagePrompt: id => prompts.get(id) ?? null,
    saveDamagePrompt: prompt => { prompts.set(prompt.id, { prompt, resolved: false }) },
    resolveDamagePrompt: id => { const stored = prompts.get(id); if (stored) stored.resolved = true },
    saveDice: (_seq, roll) => { dice.set(roll.id, roll) }, clearDice: () => { dice.clear() },
    saveRoomLog: () => undefined, clearRoomLog: () => undefined,
    clocks: () => [...clocks.values()], clock: id => clocks.get(id) ?? null,
    saveClock: clock => { clocks.set(clock.id, clock) }, deleteClock: id => { clocks.delete(id) },
  }
  return { db, events, dice, clocks, commands: new RoomV2Commands(db, event => events.push(event), { randomInt, onlineMembers }), fail: () => { failNext = true }, setFear: (value: number) => { fear = value }, state: () => ({ seq, fear, bindings, automation_json, permissions_json, gmId: roomMeta.gmId, receipts: receipts.size }) }
}

describe('Room V2 command commits', () => {
  it('allows action mutations and module switches in any room', async () => {
    const room = fixture(undefined, 'gm', undefined, 'ABC123')
    room.db.characterHeader = name => name === '阿岚' ? { name, generation: 1, position: 0 } : null
    const saved = await room.commands.mutate('gm', '主持人', { type: 'character.saveActions', protocolVersion: 2, requestId: 'open-room-save', name: '阿岚', generation: 1, actions: [] })
    expect(saved.event).toMatchObject({ type: 'character.actionsChanged', name: '阿岚', actions: [] })
    const change = await room.commands.mutate('gm', '主持人', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'switch', patch: { enabled: true, actionEditor: true, mapEnabled: false, enemyEnabled: false } })
    expect(change.event).toMatchObject({ type: 'room.automationChanged', automation: { enabled: true, actionEditor: true, mapEnabled: false, enemyEnabled: false } })
  })
  it('restricts status edits and unbound action saves to their owners or GM', async () => {
    const room = fixture()
    room.db.characterHeader = name => name === '阿岚' ? { name, generation: 1, position: 0 } : null
    const actions = { type: 'character.saveActions' as const, protocolVersion: 2 as const, requestId: 'save', name: '阿岚', generation: 1, actions: [] }
    await expect(room.commands.mutate('player-a', '甲', actions)).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await room.commands.mutate('gm', '主持人', actions)
    const statuses: Array<import('@dhgc/shared/desktop').ActorStatus> = []
    room.db.statuses = () => statuses
    room.db.saveStatus = status => { const index = statuses.findIndex(item => item.id === status.id); if (index >= 0) statuses[index] = status; else statuses.push(status) }
    room.db.deleteStatus = id => { const index = statuses.findIndex(item => item.id === id); if (index >= 0) statuses.splice(index, 1) }
    const status = { id: 's1', actorKey: 'pc:阿岚' as const, statusId: 'burning', label: '点燃', polarity: 'debuff' as const, stacks: 1, visibility: 'public' as 'public' | 'gm_only', expiresOn: 'manual' as const }
    const apply = (requestId: string, target = status) => ({ type: 'status.apply' as const, protocolVersion: 2 as const, requestId, status: target })
    await expect(room.commands.mutate('player-a', '甲', apply('unbound'))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await room.commands.mutate('player-a', '甲', { type: 'character.bindOwner', protocolVersion: 2, requestId: 'bind', name: '阿岚', generation: 1, playerId: 'player-a' })
    await room.commands.mutate('player-a', '甲', apply('bound'))
    await expect(room.commands.mutate('player-b', '乙', { type: 'status.remove', protocolVersion: 2, requestId: 'remove', actorKey: 'pc:阿岚', id: 's1' })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await expect(room.commands.mutate('player-a', '甲', apply('gm-only', { ...status, id: 's2', visibility: 'gm_only' }))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
  })
  it('transfers GM authority and allows a self-claim only after the GM goes offline', async () => {
    const online = new Map([['gm', '主持人'], ['player-a', '甲'], ['player-b', '乙']])
    const room = fixture(undefined, 'gm', () => online)
    const transfer = (requestId: string, targetPlayerId: string) => ({ type: 'room.setGm' as const, protocolVersion: 2 as const, requestId, targetPlayerId })
    const automation = (requestId: string) => ({ type: 'room.updateAutomation' as const, protocolVersion: 2 as const, requestId, patch: { enabled: true, damagePromptOnHit: true } })
    await expect(room.commands.mutate('player-a', '甲', transfer('denied-transfer', 'player-b'))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await expect(room.commands.mutate('gm', '主持人', transfer('offline-target', 'absent'))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await expect(room.commands.mutate('player-a', '甲', automation('denied-settings'))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    const changed = await room.commands.mutate('gm', '主持人', transfer('transfer', 'player-b'))
    expect(changed.event).toMatchObject({ type: 'room.gmChanged', gmId: 'player-b' })
    expect(room.state().gmId).toBe('player-b')
    await expect(room.commands.mutate('gm', '主持人', automation('old-gm-settings'))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await room.commands.mutate('player-b', '乙', automation('new-gm-settings'))
    room.db.characterHeader = name => name === '阿岚' ? { name, generation: 1, position: 0 } : null
    const bind = (requestId: string, playerId: string | null) => ({ type: 'character.bindOwner' as const, protocolVersion: 2 as const, requestId, name: '阿岚', generation: 1, playerId })
    await room.commands.mutate('player-a', '甲', bind('claim-character', 'player-a'))
    await expect(room.commands.mutate('gm', '主持人', bind('old-gm-unbind', null))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await room.commands.mutate('player-b', '乙', bind('new-gm-unbind', null))
    await room.commands.mutate('player-a', '甲', bind('claim-again', 'player-a'))
    const prompt = { id: 'gm-prompt', targetCharacterName: '阿岚', targetCharacterGeneration: 1, targetPlayerId: 'player-a', attackerName: '哥布林', hitTotal: 18, evasion: 12, critical: false, damageTotal: 10, damageDetail: '10', severity: 'major' as const, suggestedHp: 2 as const }
    await expect(room.commands.mutate('gm', '主持人', { type: 'combat.sendDamagePrompt', protocolVersion: 2, requestId: 'old-gm-prompt', prompt })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await room.commands.mutate('player-b', '乙', { type: 'combat.sendDamagePrompt', protocolVersion: 2, requestId: 'new-gm-prompt', prompt })
    online.delete('player-b')
    await expect(room.commands.mutate('gm', '主持人', transfer('claim-another', 'player-a'))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await room.commands.mutate('player-a', '甲', transfer('self-claim', 'player-a'))
    expect(room.state().gmId).toBe('player-a')
  })
  it('enforces one-to-one character claims and permits owner or GM unbinding', async () => {
    const room = fixture()
    room.db.characterHeader = name => ['阿岚', '阿德兰'].includes(name) ? { name, generation: 1, position: 0 } : null
    const bind = (requestId: string, name: string, playerId: string | null) => ({ type: 'character.bindOwner' as const, protocolVersion: 2 as const, requestId, name, generation: 1, playerId })
    expect((await room.commands.mutate('player-a', '甲', bind('claim', '阿岚', 'player-a'))).event).toMatchObject({ type: 'character.ownerChanged', bindings: { 阿岚: 'player-a' } })
    await expect(room.commands.mutate('player-b', '乙', bind('steal', '阿岚', 'player-b'))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await expect(room.commands.mutate('player-a', '甲', bind('second', '阿德兰', 'player-a'))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await expect(room.commands.mutate('player-b', '乙', bind('forged', '阿德兰', 'player-a'))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await expect(room.commands.mutate('player-b', '乙', bind('unauthorized', '阿岚', null))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await room.commands.mutate('player-a', '甲', bind('release', '阿岚', null))
    await room.commands.mutate('player-b', '乙', bind('claim-b', '阿德兰', 'player-b'))
    await room.commands.mutate('gm', '主持人', bind('force', '阿德兰', null))
    expect(room.state().bindings).toEqual({})
    await room.commands.mutate('player-a', '甲', bind('reclaim', '阿岚', 'player-a'))
    await room.commands.mutate('gm', '主持人', { type: 'character.delete', protocolVersion: 2, requestId: 'delete', name: '阿岚', generation: 1 })
    expect(room.state().bindings).toEqual({})
  })

  it('treats unbinding an unclaimed character as a no-op without an event', async () => {
    const room = fixture()
    room.db.characterHeader = name => name === '阿岚' ? { name, generation: 1, position: 0 } : null
    const unbind = (requestId: string) => ({ type: 'character.bindOwner' as const, protocolVersion: 2 as const, requestId, name: '阿岚', generation: 1, playerId: null })
    const result = await room.commands.mutate('player-a', '甲', unbind('release-unbound'))
    expect(result.event).toBeNull()
    expect(room.state().seq).toBe(0)
    expect(room.state().bindings).toEqual({})
  })

  it('resolves damage prompts once with atomic HP and Armor marks or ignore', async () => {
    const room = fixture()
    let resources = { hope: 1, hopeMax: 6, hp: [true, false, false, false], stress: [false], armor: [false] }
    room.db.characterHeader = name => name === '阿岚' ? { name, generation: 1, position: 0 } : null
    room.db.resources = name => name === '阿岚' ? resources : null
    room.db.saveResources = (_name, next) => { resources = next }
    await room.commands.mutate('gm', '主持人', { type: 'character.bindOwner', protocolVersion: 2, requestId: 'claim', name: '阿岚', generation: 1, playerId: 'gm' })
    await room.commands.mutate('gm', '主持人', { type: 'character.bindOwner', protocolVersion: 2, requestId: 'release', name: '阿岚', generation: 1, playerId: null })
    await room.commands.mutate('player-a', '甲', { type: 'character.bindOwner', protocolVersion: 2, requestId: 'player-claim', name: '阿岚', generation: 1, playerId: 'player-a' })
    await room.commands.mutate('gm', '主持人', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'settings', patch: { enabled: true, damagePromptOnHit: true } })
    const prompt = (id: string) => ({ id, targetCharacterName: '阿岚', targetCharacterGeneration: 1, targetPlayerId: 'player-a', attackerName: '哥布林', hitTotal: 18, evasion: 12, critical: false, damageTotal: 10, damageDetail: '10', severity: 'major' as const, suggestedHp: 2 as const })
    await room.commands.mutate('gm', '主持人', { type: 'combat.sendDamagePrompt', protocolVersion: 2, requestId: 'send-1', prompt: prompt('p1') })
    const resolve = (requestId: string, promptId: string, action: 'armor_and_hp' | 'mark_hp' | 'ignore', hpMarks: number, armorMarks: number) => ({ type: 'combat.resolveDamagePrompt' as const, protocolVersion: 2 as const, requestId, promptId, characterName: '阿岚', generation: 1, action, hpMarks, armorMarks })
    await expect(room.commands.mutate('gm', '主持人', resolve('gm-resolve', 'p1', 'mark_hp', 2, 0))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    const changed = await room.commands.mutate('player-a', '甲', resolve('resolve-1', 'p1', 'armor_and_hp', 1, 1))
    expect(changed.event).toMatchObject({ type: 'combat.damageResolved', hpMarked: 1, armorMarked: 1, resources: { hp: [true, true, false, false], armor: [true] } })
    expect(roomActionText(resolve('resolve-1', 'p1', 'armor_and_hp', 1, 1), changed.event!)).toContain('标记 1 护甲并标记 1 点生命')
    expect(resources.hp).toEqual([true, true, false, false])
    await expect(room.commands.mutate('player-a', '甲', resolve('repeat', 'p1', 'mark_hp', 2, 0))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await room.commands.mutate('gm', '主持人', { type: 'combat.sendDamagePrompt', protocolVersion: 2, requestId: 'send-2', prompt: prompt('p2') })
    await expect(room.commands.mutate('player-a', '甲', resolve('armor-empty', 'p2', 'armor_and_hp', 1, 1))).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    const ignored = await room.commands.mutate('player-a', '甲', resolve('ignore', 'p2', 'ignore', 0, 0))
    expect(ignored.event).toMatchObject({ hpMarked: 0, armorMarked: 0 })
    expect(resources.hp).toEqual([true, true, false, false])
  })
  it('persists default-off automation updates and skips unchanged patches', async () => {
    const room = fixture(undefined, 'a')
    expect(room.state().automation_json).toBeNull()
    const changed = await room.commands.mutate('a', '甲', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'settings', patch: { enabled: true, autoFearOnFearRoll: true } })
    expect(changed.event).toMatchObject({ type: 'room.automationChanged', automation: { enabled: true, reactionRollToggle: false, autoFearOnFearRoll: true, autoHopeOnHopeRoll: false } })
    expect(JSON.parse(room.state().automation_json!)).toMatchObject({ enabled: true, autoFearOnFearRoll: true })
    const unchanged = await room.commands.mutate('a', '甲', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'same-settings', patch: { enabled: true } })
    expect(unchanged.event).toBeNull()
    expect(room.state().seq).toBe(1)
  })
  it('restricts room permissions updates to GM, persists changes, and skips no-op patches', async () => {
    const room = fixture()
    expect(room.state().permissions_json).toBeNull()
    await expect(room.commands.mutate('player-a', '甲', { type: 'room.updatePermissions', protocolVersion: 2, requestId: 'pl-perm', patch: { playerFear: false } })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    const changed = await room.commands.mutate('gm', '主持人', { type: 'room.updatePermissions', protocolVersion: 2, requestId: 'gm-perm', patch: { playerFear: false, playerMapOverlay: false } })
    expect(changed.event).toMatchObject({ type: 'room.permissionsChanged', permissions: { playerCountdown: true, playerFear: false, playerUnboundCharacter: true, playerStatusEditor: true, playerActionEditor: true, playerMapOverlay: false } })
    expect(JSON.parse(room.state().permissions_json!)).toMatchObject({ playerFear: false, playerMapOverlay: false })
    const unchanged = await room.commands.mutate('gm', '主持人', { type: 'room.updatePermissions', protocolVersion: 2, requestId: 'gm-perm-noop', patch: { playerFear: false } })
    expect(unchanged.event).toBeNull()
  })
  it('deep merges token status patches and avoids nested no-op events', async () => {
    const room = fixture()
    await room.commands.mutate('gm', '主持人', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'status-on', patch: { playerTokenStatus: { enabled: true, hp: { side: 'top' } }, enemyTokenStatus: { visibleToPlayers: true } } })
    const changed = await room.commands.mutate('gm', '主持人', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'status-slot', patch: { playerTokenStatus: { hp: { enabled: false } } } })
    expect(changed.event).toMatchObject({ type: 'room.automationChanged', automation: { playerTokenStatus: { enabled: true, hp: { enabled: false, side: 'top' }, armor: { enabled: true, side: 'left' } }, enemyTokenStatus: { visibleToPlayers: true } } })
    expect(JSON.parse(room.state().automation_json!)).toMatchObject({ playerTokenStatus: { hp: { enabled: false, side: 'top' } } })
    const unchanged = await room.commands.mutate('gm', '主持人', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'status-noop', patch: { playerTokenStatus: { hp: { enabled: false } } } })
    expect(unchanged.event).toBeNull()
  })
  it('toggles mapEnabled and enemyEnabled and blocks damage prompts when either module is disabled', async () => {
    const room = fixture()
    room.db.characterHeader = name => name === '阿岚' ? { name, generation: 1, position: 0 } : null
    await room.commands.mutate('player-a', '甲', { type: 'character.bindOwner', protocolVersion: 2, requestId: 'bind', name: '阿岚', generation: 1, playerId: 'player-a' })
    await room.commands.mutate('gm', '主持人', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'enable', patch: { enabled: true, damagePromptOnHit: true, mapEnabled: false } })
    const prompt = { id: 'p-blocked', targetCharacterName: '阿岚', targetCharacterGeneration: 1, targetPlayerId: 'player-a', attackerName: '哥布林', hitTotal: 18, evasion: 12, critical: false, damageTotal: 10, damageDetail: '10', severity: 'major' as const, suggestedHp: 2 as const }
    await expect(room.commands.mutate('gm', '主持人', { type: 'combat.sendDamagePrompt', protocolVersion: 2, requestId: 'send-no-map', prompt })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await room.commands.mutate('gm', '主持人', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'map-on-enemy-off', patch: { mapEnabled: true, enemyEnabled: false } })
    await expect(room.commands.mutate('gm', '主持人', { type: 'combat.sendDamagePrompt', protocolVersion: 2, requestId: 'send-no-enemy', prompt })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await room.commands.mutate('gm', '主持人', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'enemy-on', patch: { enemyEnabled: true } })
    const sent = await room.commands.mutate('gm', '主持人', { type: 'combat.sendDamagePrompt', protocolVersion: 2, requestId: 'send-ok', prompt })
    expect(sent.event).toMatchObject({ type: 'combat.damagePrompted' })
  })

  it('automates capped Fear only for enabled ordinary fear rolls and deduplicates requests', async () => {
    // Hope die 1, Fear die 12.
    let die = 0
    const room = fixture(() => die++ % 2 === 0 ? 0 : 11, 'a')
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
    const room = fixture(() => [11, 0, 5, 5][die++ % 4], 'a')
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
  it('records every batched clock change with the deleted name', async () => {
    const room = fixture()
    const batch = async (requestId: string, commands: Array<Record<string, unknown>>) => room.commands.mutate('player-a', '甲', {
      type: 'room.batch', protocolVersion: 2, requestId, commands: commands as never,
    })
    const created = await batch('clock-create-batch', [{ type: 'clock.create', id: 'clock-batch', name: '援军', max: 4 }])
    expect(created.event?.log?.text).toContain('新建倒计时【援军】0/4')
    const adjusted = await batch('clock-adjust-batch', [{ type: 'clock.adjust', id: 'clock-batch', delta: 1 }])
    expect(adjusted.event?.log?.text).toContain('调整倒计时【援军】1/4')
    const reset = await batch('clock-reset-batch', [{ type: 'clock.reset', id: 'clock-batch' }])
    expect(reset.event?.log?.text).toContain('重置倒计时【援军】0/4')
    const deleted = await batch('clock-delete-batch', [{ type: 'clock.delete', id: 'clock-batch' }])
    expect(deleted.event?.log?.text).toContain('已删除倒计时【援军】')
  })
  it('reads batch metadata once and applies each fear and automation change in order', async () => {
    const room = fixture()
    const readMeta = vi.spyOn(room.db, 'metaRow')
    await room.commands.mutate('gm', 'GM', {
      type: 'room.batch', protocolVersion: 2, requestId: 'metadata-batch', commands: [
        { type: 'room.adjustFear', delta: 1 }, { type: 'room.adjustFear', delta: 1 },
        { type: 'room.updateAutomation', patch: { enabled: true } },
        { type: 'room.updateAutomation', patch: { actionEditor: true } },
      ],
    })
    expect(readMeta).toHaveBeenCalledTimes(1)
    expect(room.state().fear).toBe(5)
    expect(JSON.parse(room.state().automation_json!)).toMatchObject({ enabled: true, actionEditor: true })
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

  it('allows GM to skip/resolve pending reaction interactions and enforces bypassArmor on damage prompts', async () => {
    const room = fixture()
    let resources = { hope: 2, hopeMax: 6, hp: [false, false, false, false], stress: [false], armor: [false] }
    const interactions = new Map<string, { interaction: import('@dhgc/shared/desktop').ActionInteractionPrompt; resolved: boolean }>()
    room.db.characterHeader = name => name === '阿岚' ? { name, generation: 1, position: 0 } : null
    room.db.resources = name => name === '阿岚' ? resources : null
    room.db.saveResources = (_name, next) => { resources = next }
    room.db.actionInteraction = id => interactions.get(id) ?? null
    room.db.pendingActionInteractions = playerId => [...interactions.values()].filter(i => !i.resolved && i.interaction.targetPlayerId === playerId).length
    room.db.saveActionInteraction = interaction => { interactions.set(interaction.id, { interaction, resolved: false }) }
    room.db.resolveActionInteraction = id => { const stored = interactions.get(id); if (stored) stored.resolved = true }

    await room.commands.mutate('player-a', '甲', { type: 'character.bindOwner', protocolVersion: 2, requestId: 'bind-a', name: '阿岚', generation: 1, playerId: 'player-a' })
    await room.commands.mutate('gm', '主持人', { type: 'room.updateAutomation', protocolVersion: 2, requestId: 'auto-on', patch: { enabled: true, actionEditor: true, autoEnemyDamage: true, damagePromptOnHit: true } })
    expect(JSON.parse(room.state().automation_json!)).toMatchObject({ autoEnemyDamage: true })

    await room.commands.mutate('gm', '主持人', {
      type: 'action.sendInteraction', protocolVersion: 2, requestId: 'send-react',
      interaction: { id: 'react-1', kind: 'reaction_roll', targetPlayerId: 'player-a', targetCharacterName: '阿岚', trait: 'agility', difficulty: 12, actionName: '火球术', attackerName: '法师', runId: 'run-1' },
    })
    await expect(room.commands.mutate('player-b', '乙', { type: 'action.resolveInteraction', protocolVersion: 2, requestId: 'other-skip', interactionId: 'react-1', outcome: 'ignore' })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    const gmSkip = await room.commands.mutate('gm', '主持人', { type: 'action.resolveInteraction', protocolVersion: 2, requestId: 'gm-skip', interactionId: 'react-1', outcome: 'ignore' })
    expect(gmSkip.event).toMatchObject({ type: 'action.interactionResolved', interactionId: 'react-1', outcome: 'ignore' })

    const bypassPrompt = { id: 'p-bypass', targetCharacterName: '阿岚', targetCharacterGeneration: 1, targetPlayerId: 'player-a', attackerName: '法师', hitTotal: 18, evasion: 12, critical: false, damageTotal: 10, damageDetail: '10', severity: 'major' as const, suggestedHp: 2 as const, bypassArmor: true }
    await room.commands.mutate('gm', '主持人', { type: 'combat.sendDamagePrompt', protocolVersion: 2, requestId: 'send-bypass', prompt: bypassPrompt })
    await expect(room.commands.mutate('player-a', '甲', { type: 'combat.resolveDamagePrompt', protocolVersion: 2, requestId: 'try-armor', promptId: 'p-bypass', characterName: '阿岚', generation: 1, action: 'armor_and_hp', hpMarks: 1, armorMarks: 1 })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    const hpOnly = await room.commands.mutate('player-a', '甲', { type: 'combat.resolveDamagePrompt', protocolVersion: 2, requestId: 'hp-only', promptId: 'p-bypass', characterName: '阿岚', generation: 1, action: 'mark_hp', hpMarks: 2, armorMarks: 0 })
    expect(hpOnly.event).toMatchObject({ type: 'combat.damageResolved', hpMarked: 2, armorMarked: 0 })
  })
})

describe('authoritative status transitions', () => {
  it('only ticks a bound PC on a committed non-reaction roll, once per request', async () => {
    const { db, commands } = fixture()
    db.characterHeader = name => ({ name, generation: 1, position: 0 })
    db.tickStatuses = vi.fn(() => [])
    await commands.mutate('gm', 'GM', { type: 'room.updateAutomation', requestId: 'auto', protocolVersion: 2, patch: { statusAutomationEnabled: true } })
    await commands.mutate('player-a', 'A', { type: 'character.bindOwner', protocolVersion: 2, requestId: 'bind', name: 'Hero', generation: 1, playerId: 'player-a' })
    const roll = { type: 'dice.roll', protocolVersion: 2, requestId: 'roll', payload: {
      mode: 'dual', repeat: 1, modifier_mode: 'normal', source_character_name: 'Hero', modifier: 0, dice: [] as [],
    } } as const
    for (const clearOn of ['on_roll', 'scene_end', 'spotlight_start'] as const) {
      await commands.mutate('player-a', 'A', { type: 'status.tickClear', actorKey: 'pc:Hero', clearOn, requestId: clearOn, protocolVersion: 2 })
    }
    await commands.mutate('player-b', 'B', roll)
    await commands.mutate('player-a', 'A', { ...roll, requestId: 'react', payload: { ...roll.payload, reaction: true } })
    expect(db.tickStatuses).not.toHaveBeenCalled()
    await commands.mutate('player-a', 'A', roll)
    await commands.mutate('player-a', 'A', roll)
    expect(db.tickStatuses).toHaveBeenCalledExactlyOnceWith('on_roll', 'pc:Hero')
  })

  it('leaves legacy HP expiry alone with automation disabled', async () => {
    const { db, commands } = fixture()
    db.characterHeader = name => ({ name, generation: 1, position: 0 })
    db.resources = () => ({ hp: [true], armor: [], stress: [], hope: 0, hopeMax: 6 })
    db.expireStatuses = vi.fn()
    const clear = { type: 'character.setMark', name: 'Hero', generation: 1, resource: 'hp', index: 0, marked: false, protocolVersion: 2 } as const
    await commands.mutate('gm', 'GM', { ...clear, requestId: 'off' })
    expect(db.expireStatuses).not.toHaveBeenCalled()
    await commands.mutate('gm', 'GM', { type: 'room.updateAutomation', requestId: 'auto', protocolVersion: 2, patch: { statusAutomationEnabled: true } })
    await commands.mutate('gm', 'GM', { ...clear, requestId: 'on' })
    expect(db.expireStatuses).toHaveBeenCalledExactlyOnceWith('pc:Hero', 'on_hp_cleared')
  })

  it('ends spotlight on deletion and rejects late token lines inside the write', async () => {
    const { db, commands } = fixture()
    const meta = db.metaRow
    let exists = true
    db.metaRow = () => ({ ...meta()!, spotlight_token_id: 't' })
    db.tickStatuses = vi.fn(() => [])
    const save = vi.fn(() => true)
    Object.assign(db, {
      mapToken: (id: string) => id === 't' && !exists ? null : { id, binding: { kind: 'character', characterName: 'Hero' } },
      mapHasStroke: () => false, mapHasVfx: () => false, saveMapItem: save, deleteMapItem: () => { exists = false },
    })
    await commands.mutate('gm', 'GM', { type: 'room.updateAutomation', requestId: 'auto', protocolVersion: 2, patch: { statusAutomationEnabled: true, mapVfxEnabled: true } })
    const line = { type: 'map.vfx.create', protocolVersion: 2, vfx: { id: 'vfx', fxId: 'ray', geometry: { kind: 'token_line', fromTokenId: 't', toTokenId: 'other' } } } as const
    await commands.mutate('gm', 'GM', { ...line, requestId: 'early' })
    const deleted = await commands.mutate('gm', 'GM', { type: 'map.token.delete', id: 't', requestId: 'delete', protocolVersion: 2 })
    expect(deleted.event).toMatchObject({ type: 'map.token.deleted', statuses: [] })
    expect(db.tickStatuses).toHaveBeenCalledExactlyOnceWith('spotlight_end', 'pc:Hero')
    await expect(commands.mutate('gm', 'GM', { ...line, requestId: 'late' })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    expect(save).toHaveBeenCalledOnce()
  })

  it('rejects status writes targeting deleted PCs and enforces 24-limit when moving status owners', async () => {
    const { db, commands } = fixture()
    db.characterHeader = name => name === 'Hero' ? { name, generation: 1, position: 0 } : null
    const existing = Array.from({ length: 24 }, (_, i) => ({
      id: `s-${i}`, actorKey: 'pc:Hero' as const, statusId: 'vulnerable', label: '脆弱', polarity: 'debuff' as const, stacks: 1, visibility: 'public' as const, expiresOn: 'manual' as const, createdAt: '2026-01-01T00:00:00.000Z',
    }))
    existing.push({ id: 'mover', actorKey: 'enemy:e1' as unknown as 'pc:Hero', statusId: 'vulnerable', label: '脆弱', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual', createdAt: '2026-01-01T00:00:00.000Z' })
    db.statuses = () => existing
    await expect(commands.mutate('gm', 'GM', {
      type: 'status.apply', requestId: 'ghost', protocolVersion: 2,
      status: { id: 'g1', actorKey: 'pc:Ghost', statusId: 'vulnerable', label: '脆弱', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual' },
    })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
    await expect(commands.mutate('gm', 'GM', {
      type: 'status.apply', requestId: 'move-overflow', protocolVersion: 2,
      status: { id: 'mover', actorKey: 'pc:Hero', statusId: 'vulnerable', label: '脆弱', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual' },
    })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })
  })

  it('omits public batch log when a batch only applies gm_only statuses', async () => {
    const { db, commands } = fixture()
    db.characterHeader = name => ({ name, generation: 1, position: 0 })
    db.statuses = () => []
    const result = await commands.mutate('gm', 'GM', {
      type: 'room.batch', requestId: 'hidden-batch', protocolVersion: 2,
      commands: [{
        type: 'status.apply',
        status: { id: 'h1', actorKey: 'pc:Hero', statusId: 'secret', label: '秘密标记', polarity: 'neutral', stacks: 1, visibility: 'gm_only', expiresOn: 'manual' },
      }],
    })
    expect(result.event?.type).toBe('room.batched')
    expect(result.event?.log).toBeUndefined()
  })

  it('enforces beta gate FORBIDDEN on beta-only commands while keeping official commands working', async () => {
    let betaEnabled = false
    const { db } = fixture()
    const commands = new RoomV2Commands(db, () => undefined, { betaFeaturesEnabled: () => betaEnabled })
    db.characterHeader = name => ({ name, generation: 1, position: 0 })
    db.statusDefs = () => []
    db.statuses = () => []
    Object.assign(db, {
      mapToken: (id: string) => ({ id, binding: { kind: 'character', characterName: 'Hero' } }),
      mapHasStroke: () => false, mapHasVfx: () => false, saveMapItem: () => true, deleteMapItem: () => undefined,
    })

    // Official commands succeed even when betaEnabled === false
    await expect(commands.mutate('gm', 'GM', { type: 'room.updateAutomation', requestId: 'official-auto', protocolVersion: 2, patch: { enabled: true, actionEditor: true } })).resolves.toBeTruthy()
    await expect(commands.mutate('gm', 'GM', {
      type: 'status.apply', requestId: 'manual-st', protocolVersion: 2,
      status: { id: 's1', actorKey: 'pc:Hero', statusId: 'vulnerable', label: '脆弱', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual' },
    })).resolves.toBeTruthy()

    // Beta-only commands rejected with FORBIDDEN
    await expect(commands.mutate('gm', 'GM', { type: 'room.updateAutomation', requestId: 'beta-st', protocolVersion: 2, patch: { statusAutomationEnabled: true } })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(commands.mutate('gm', 'GM', { type: 'room.updateAutomation', requestId: 'beta-vfx', protocolVersion: 2, patch: { mapVfxEnabled: true } })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(commands.mutate('gm', 'GM', { type: 'room.setScene', requestId: 'beta-scene', protocolVersion: 2, active: true })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(commands.mutate('gm', 'GM', { type: 'map.setSpotlight', requestId: 'beta-spot', protocolVersion: 2, tokenId: 't1' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(commands.mutate('gm', 'GM', {
      type: 'statusDef.save', requestId: 'beta-def', protocolVersion: 2,
      def: { id: 'custom_1', name: '测试', polarity: 'buff', clearOn: 'manual', modifiers: [], triggers: [] },
    })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(commands.mutate('gm', 'GM', {
      type: 'map.vfx.create', requestId: 'beta-mapvfx', protocolVersion: 2,
      vfx: { id: 'v1', fxId: 'fog', geometry: { kind: 'point', point: [1, 1] } },
    })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // Once betaEnabled === true, beta commands succeed
    betaEnabled = true
    await expect(commands.mutate('gm', 'GM', { type: 'room.updateAutomation', requestId: 'beta-on', protocolVersion: 2, patch: { statusAutomationEnabled: true, mapVfxEnabled: true } })).resolves.toBeTruthy()
    await expect(commands.mutate('gm', 'GM', { type: 'room.setScene', requestId: 'beta-scene-ok', protocolVersion: 2, active: true })).resolves.toBeTruthy()
    await expect(commands.mutate('gm', 'GM', {
      type: 'statusDef.save', requestId: 'beta-def-ok', protocolVersion: 2,
      def: { id: 'custom_1', name: '测试', polarity: 'buff', clearOn: 'manual', modifiers: [], triggers: [] },
    })).resolves.toBeTruthy()
  })

  it('persists targetScope/threshold on statusDef.save and rejects incompatible status.apply', async () => {
    const room = fixture()
    const defs: Array<import('@dhgc/shared/desktop').RoomStatusDef> = []
    const statuses: Array<import('@dhgc/shared/desktop').ActorStatus> = []
    room.db.characterHeader = name => name === '阿岚' ? { name, generation: 1, position: 0 } : null
    room.db.statusDefs = () => defs
    room.db.saveStatusDef = def => { const idx = defs.findIndex(item => item.id === def.id); if (idx >= 0) defs[idx] = def; else defs.push(def) }
    room.db.statuses = () => statuses
    room.db.saveStatus = st => { statuses.push(st) }

    const enemyDef: import('@dhgc/shared/desktop').RoomStatusDef = {
      id: 'boss_rage',
      name: '狂怒',
      polarity: 'buff',
      targetScope: 'enemy',
      clearOn: 'manual',
      modifiers: [{ id: 'm1', kind: 'difficulty', value: 2 }],
      triggers: [{
        id: 't1',
        when: 'on_roll',
        triggerMode: 'threshold',
        threshold: { metric: 'hpRemaining', op: '<=', value: 2 },
        blocks: [],
      }],
    }
    const saved = await room.commands.mutate('gm', 'GM', { type: 'statusDef.save', protocolVersion: 2, requestId: 'save-enemy-def', def: enemyDef })
    expect(saved.event).toMatchObject({ type: 'statusDef.changed', statusDefs: [enemyDef] })

    await expect(room.commands.mutate('gm', 'GM', {
      type: 'status.apply',
      protocolVersion: 2,
      requestId: 'bad-apply-pc',
      status: { id: 'st-bad', actorKey: 'pc:阿岚', statusId: 'boss_rage', label: '狂怒', polarity: 'buff', stacks: 1, visibility: 'public', expiresOn: 'manual' },
    })).rejects.toMatchObject({ code: 'INVALID_COMMAND' })

    const okApply = await room.commands.mutate('gm', 'GM', {
      type: 'status.apply',
      protocolVersion: 2,
      requestId: 'ok-apply-enemy',
      status: { id: 'st-ok', actorKey: 'enemy:e1', statusId: 'boss_rage', label: '狂怒', polarity: 'buff', stacks: 1, visibility: 'public', expiresOn: 'manual' },
    })
    expect(okApply.event).toMatchObject({ type: 'status.changed' })
  })

  it('enforces GM-only enemy.upsert / enemy.delete and supports hot-update delivery without public room log', async () => {
    const room = fixture()
    const enemies: Array<import('@dhgc/shared/desktop').RoomEnemyTemplate> = []
    room.db.enemies = () => [...enemies]
    room.db.enemy = id => enemies.find(item => item.id === id) ?? null
    room.db.findEnemyBySourceOrName = (sourceId, name) =>
      (sourceId ? enemies.find(item => item.sourceId === sourceId) : undefined) ??
      (name ? enemies.find(item => item.name.trim() === name.trim()) : undefined) ??
      null
    room.db.saveEnemy = enemy => {
      const idx = enemies.findIndex(item => item.id === enemy.id)
      if (idx >= 0) enemies[idx] = enemy
      else enemies.push(enemy)
    }
    room.db.deleteEnemy = id => {
      const idx = enemies.findIndex(item => item.id === id)
      if (idx >= 0) enemies.splice(idx, 1)
    }

    const manualEnemy: import('@dhgc/shared/desktop').RoomEnemyTemplate = {
      id: 'man-1',
      name: '野狼',
      hpMax: 4,
      stressMax: 2,
      majorThreshold: 5,
      severeThreshold: 10,
      difficulty: 11,
      attackModifier: 1,
      damageFormula: '1d6+1',
      createdAt: 100,
      features: [{ name: '集群狩猎', kind: '被动', description: '靠近盟友时命中 +1' }],
    }

    await expect(room.commands.mutate('player-a', '甲', {
      type: 'enemy.upsert',
      protocolVersion: 2,
      requestId: 'pl-upsert',
      enemy: manualEnemy,
    })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    const upserted = await room.commands.mutate('gm', 'GM', {
      type: 'enemy.upsert',
      protocolVersion: 2,
      requestId: 'gm-upsert',
      enemy: manualEnemy,
    })
    expect(upserted.event).toMatchObject({ type: 'enemy.upserted', enemy: manualEnemy })
    expect(upserted.event?.log).toBeUndefined()
    expect(enemies).toHaveLength(1)

    const delivered = await room.commands.deliverEnemy('delivery', 'deliv-1', {
      name: '骸骨弓手',
      hpMax: 5,
      stressMax: 2,
      majorThreshold: 6,
      severeThreshold: 12,
      difficulty: 12,
      attackModifier: 3,
      damageFormula: '1d8+2',
      source: 'pbdh',
      sourceId: 'pbdh-skel-1',
      features: [{ name: '远程狙击', kind: '动作', description: '远距离精准射击' }],
    })
    expect(delivered.updated).toBe(false)
    expect(delivered.event?.log).toBeUndefined()
    expect(enemies).toHaveLength(2)

    // Hot-update by matching sourceId preserves ID and sets updated: true
    const hotUpdated = await room.commands.deliverEnemy('delivery', 'deliv-2', {
      name: '骸骨神射手',
      hpMax: 6,
      stressMax: 3,
      majorThreshold: 7,
      severeThreshold: 14,
      difficulty: 13,
      attackModifier: 4,
      damageFormula: '1d10+3',
      source: 'pbdh',
      sourceId: 'pbdh-skel-1',
      features: [{ name: '穿透箭', kind: '动作', description: '无视 1 点护甲' }],
    })
    expect(hotUpdated.updated).toBe(true)
    expect(hotUpdated.enemy.id).toBe(delivered.enemy.id)
    expect(hotUpdated.enemy.name).toBe('骸骨神射手')
    expect(enemies).toHaveLength(2)

    await expect(room.commands.mutate('player-a', '甲', {
      type: 'enemy.delete',
      protocolVersion: 2,
      requestId: 'pl-del',
      id: manualEnemy.id,
    })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    const deleted = await room.commands.mutate('gm', 'GM', {
      type: 'enemy.delete',
      protocolVersion: 2,
      requestId: 'gm-del',
      id: manualEnemy.id,
    })
    expect(deleted.event).toMatchObject({ type: 'enemy.deleted', id: manualEnemy.id })
    expect(enemies.map(e => e.id)).toEqual([delivered.enemy.id])
  })
})
