import { describe, expect, it } from 'vitest'
import { parseMutationCommand, parseSyncRequest, parseVfxPlayRequest, ROOM_V2_SESSION_AUDIENCE } from '../room-v2-protocol'
import { DEFAULT_ROOM_AUTOMATION, mergeRoomAutomation, normalizeRoomAutomation } from '../room-v2-model'

describe('v2 protocol', () => {
  it('validates room poll options and 10-second duration steps', () => {
    const base = { type: 'room.pollStart', protocolVersion: 2, requestId: 'poll-1', title: '今晚去哪？', options: ['海港', '森林'], anonymous: true, durationSeconds: 30 }
    expect(parseMutationCommand(base)).toMatchObject(base)
    for (const options of [[], ['一'], Array(7).fill('七'), ['一', '']]) expect(() => parseMutationCommand({ ...base, options })).toThrow('INVALID_COMMAND')
    for (const durationSeconds of [0, 9, 15, 301]) expect(() => parseMutationCommand({ ...base, durationSeconds })).toThrow('INVALID_COMMAND')
    expect(parseMutationCommand({ ...base, options: Array(6).fill('可选'), durationSeconds: 300 })).toMatchObject({ durationSeconds: 300 })
  })
  it('keeps transient VFX outside mutation commands and validates anchors', () => {
    const play = { type: 'vfx.play', protocolVersion: 2, playId: 'play-1', fxId: 'fireball', anchors: { end: { kind: 'point', point: [5, 6] } }, speed: 1.5 }
    expect(parseVfxPlayRequest(play)).toMatchObject(play)
    expect(() => parseMutationCommand(play)).toThrow('INVALID_COMMAND')
    expect(() => parseVfxPlayRequest({ ...play, fxId: 'fire' })).toThrow()
    expect(() => parseVfxPlayRequest({ ...play, anchors: { end: { kind: 'point', point: [41, 0] } } })).toThrow()
    expect(() => parseVfxPlayRequest({ ...play, color: 'red' })).toThrow()
    expect(() => parseVfxPlayRequest({ ...play, speed: 5 })).toThrow()
  })
  it('accepts only valid GM target identifiers', () => {
    const base = { protocolVersion: 2, requestId: 'gm-transfer', type: 'room.setGm' }
    expect(parseMutationCommand({ ...base, targetPlayerId: 'player-2' })).toMatchObject({ type: 'room.setGm', targetPlayerId: 'player-2' })
    for (const targetPlayerId of ['', 'has space', 'a'.repeat(129), 4, null]) expect(() => parseMutationCommand({ ...base, targetPlayerId })).toThrow('INVALID_COMMAND')
  })
  it('validates owner binding and damage prompt commands', () => {
    const base = { protocolVersion: 2, requestId: 'phase-2' }
    expect(parseMutationCommand({ ...base, type: 'room.updateAutomation', patch: { mapCombatBinding: true, damagePromptOnHit: true } })).toMatchObject({ patch: { mapCombatBinding: true, damagePromptOnHit: true } })
    expect(parseMutationCommand({ ...base, type: 'character.bindOwner', name: ' 阿岚 ', generation: 2, playerId: 'player-a' })).toMatchObject({ name: '阿岚', playerId: 'player-a' })
    expect(() => parseMutationCommand({ ...base, type: 'character.bindOwner', name: '阿岚', generation: 0, playerId: 'bad' })).toThrow('INVALID_COMMAND')
    const prompt = { id: 'prompt-1', targetCharacterName: '阿岚', targetCharacterGeneration: 2, targetPlayerId: 'player-a', attackerName: '哥布林', hitTotal: 18, evasion: 12, critical: false, damageTotal: 9, damageDetail: '1d8+1=9', severity: 'major', suggestedHp: 2 }
    expect(parseMutationCommand({ ...base, type: 'combat.sendDamagePrompt', prompt })).toMatchObject({ prompt })
    expect(parseMutationCommand({ ...base, type: 'combat.sendDamagePrompt', prompt: { ...prompt, bypassArmor: true } })).toMatchObject({ prompt: { bypassArmor: true } })
    expect(() => parseMutationCommand({ ...base, type: 'combat.sendDamagePrompt', prompt: { ...prompt, bypassArmor: 'yes' } })).toThrow('INVALID_COMMAND')
    expect(parseMutationCommand({ ...base, type: 'combat.sendDamagePrompt', prompt: { ...prompt, targetCharacterName: ' 阿岚 ' } })).toMatchObject({ prompt: { targetCharacterName: '阿岚' } })
    expect(() => parseMutationCommand({ ...base, type: 'combat.sendDamagePrompt', prompt: { ...prompt, suggestedHp: '2' } })).toThrow('INVALID_COMMAND')
    expect(parseMutationCommand({ ...base, type: 'combat.resolveDamagePrompt', promptId: 'prompt-1', characterName: '阿岚', generation: 2, action: 'armor_and_hp', hpMarks: 1, armorMarks: 1 })).toMatchObject({ action: 'armor_and_hp', hpMarks: 1 })
    expect(() => parseMutationCommand({ ...base, type: 'combat.resolveDamagePrompt', promptId: 'prompt-1', characterName: '阿岚', generation: 2, action: 'mark_hp', hpMarks: 4, armorMarks: 0 })).toThrow('INVALID_COMMAND')
  })
  it('validates exact automation patches and dice metadata', () => {
    const base = { protocolVersion: 2, requestId: 'automation' }
    expect(parseMutationCommand({ ...base, type: 'room.updateAutomation', patch: { enabled: true, autoFearOnFearRoll: true, autoEnemyDamage: true } })).toMatchObject({ patch: { enabled: true, autoFearOnFearRoll: true, autoEnemyDamage: true } })
    for (const patch of [{}, { enabled: 1 }, { unknown: true }, { enabled: true, unknown: false }, null, []]) {
      expect(() => parseMutationCommand({ ...base, type: 'room.updateAutomation', patch })).toThrow('INVALID_COMMAND')
    }
    expect(parseMutationCommand({ ...base, type: 'room.updatePermissions', patch: { playerFear: false, playerMapOverlay: false } })).toMatchObject({ patch: { playerFear: false, playerMapOverlay: false } })
    for (const patch of [{}, { playerFear: 0 }, { unknown: true }, { playerFear: false, unknown: true }, null, []]) {
      expect(() => parseMutationCommand({ ...base, type: 'room.updatePermissions', patch })).toThrow('INVALID_COMMAND')
    }
    const roll = { ...base, type: 'dice.roll', payload: { mode: 'dual', modifier_mode: 'normal', repeat: 1, modifier: 0, dice: [], reaction: true, source_character_name: ' 阿岚 ' } }
    expect(parseMutationCommand(roll)).toMatchObject({ payload: { reaction: true, source_character_name: '阿岚' } })
    for (const payload of [{ ...roll.payload, reaction: 'true' }, { ...roll.payload, source_character_name: 'a'.repeat(65) }]) {
      expect(() => parseMutationCommand({ ...roll, payload })).toThrow('INVALID_COMMAND')
    }
  })
  it('normalizes legacy settings and validates nested status patches', () => {
    expect(DEFAULT_ROOM_AUTOMATION.mapEnabled).toBe(true)
    expect(DEFAULT_ROOM_AUTOMATION.enemyEnabled).toBe(true)
    expect(normalizeRoomAutomation({}).mapEnabled).toBe(true)
    expect(normalizeRoomAutomation({}).enemyEnabled).toBe(true)
    expect(normalizeRoomAutomation({ mapEnabled: false, enemyEnabled: false })).toMatchObject({ mapEnabled: false, enemyEnabled: false })
    expect(normalizeRoomAutomation({ enabled: true }).playerTokenStatus).toEqual(DEFAULT_ROOM_AUTOMATION.playerTokenStatus)
    expect(normalizeRoomAutomation({ enemyTokenStatus: { hp: { side: 'invalid' } } }).enemyTokenStatus).toEqual(DEFAULT_ROOM_AUTOMATION.enemyTokenStatus)
    const merged = mergeRoomAutomation(DEFAULT_ROOM_AUTOMATION, { playerTokenStatus: { hp: { side: 'top' } }, enemyTokenStatus: { visibleToPlayers: true } })
    expect(merged.playerTokenStatus.hp).toEqual({ enabled: true, side: 'top' })
    expect(merged.playerTokenStatus.armor.side).toBe('left')
    expect(merged.enemyTokenStatus.visibleToPlayers).toBe(true)
    const base = { protocolVersion: 2, requestId: 'nested', type: 'room.updateAutomation' }
    expect(parseMutationCommand({ ...base, patch: { mapEnabled: false, enemyEnabled: false } })).toMatchObject({ patch: { mapEnabled: false, enemyEnabled: false } })
    expect(parseMutationCommand({ ...base, patch: { playerTokenStatus: { hp: { side: 'left' } }, enemyTokenStatus: { visibleToPlayers: true } } })).toMatchObject({ patch: { playerTokenStatus: { hp: { side: 'left' } } } })
    for (const patch of [{ mapEnabled: 'yes' }, { enemyEnabled: 0 }, { playerTokenStatus: { hp: { side: 'diagonal' } } }, { enemyTokenStatus: { visibleToPlayers: 1 } }, { playerTokenStatus: { unknown: true } }, { enemyTokenStatus: { hp: { extra: true } } }, { unknown: true }]) {
      expect(() => parseMutationCommand({ ...base, patch })).toThrow('INVALID_COMMAND')
    }
  })
  it('bounds shared log messages and discards client-supplied actor identity', () => {
    const base = { type: 'room.appendLog', protocolVersion: 2, requestId: 'log' }
    expect(parseMutationCommand({ ...base, text: ' 攻击未命中 ', actorName: '假冒主持人' })).toEqual({ ...base, text: '攻击未命中' })
    for (const text of ['', ' ', 'a'.repeat(1001), null]) expect(() => parseMutationCommand({ ...base, text })).toThrow('INVALID_COMMAND')
    expect(() => parseMutationCommand({ ...base, text: '攻击', tag: 'a'.repeat(33) })).toThrow('INVALID_COMMAND')
    expect(parseMutationCommand({ type: 'room.clearLog', protocolVersion: 2, requestId: 'clear' })).toMatchObject({ type: 'room.clearLog' })
  })
  it('has a separate audience and exact version', () => {
    expect(ROOM_V2_SESSION_AUDIENCE).toBe('dhol-room-v2')
    expect(() => parseMutationCommand({ type: 'room.adjustFear', protocolVersion: 1, requestId: 'a', delta: 1 })).toThrow('INVALID_COMMAND')
  })
  it('accepts small mutations, rejects full-track writes', () => {
    expect(parseMutationCommand({ type: 'character.setMark', protocolVersion: 2, requestId: 'a', name: '阿岚', generation: 4, resource: 'hp', index: 2, marked: true })).toMatchObject({ index: 2 })
    expect(parseMutationCommand({ type: 'character.setMark', protocolVersion: 2, requestId: 'b', name: ' 阿岚 ', generation: 4, resource: 'hp', index: 2, marked: true })).toMatchObject({ name: '阿岚' })
    expect(parseMutationCommand({ type: 'character.setMark', protocolVersion: 2, requestId: 'gold', name: '阿岚', generation: 4, resource: 'gold', index: 20, marked: true })).toMatchObject({ resource: 'gold', index: 20 })
    expect(() => parseMutationCommand({ type: 'character.setMark', protocolVersion: 2, requestId: 'a', name: '阿岚', generation: 4, resource: 'hp', index: -1, marked: true })).toThrow('INVALID_COMMAND')
    expect(() => parseMutationCommand({ type: 'dice.roll', protocolVersion: 2, requestId: 'c', payload: { mode: 'dual' } })).toThrow('INVALID_COMMAND')
  })
  it('bounds receipt lookup requests', () => {
    expect(parseSyncRequest({ type: 'room.sync', protocolVersion: 2, afterSeq: 12, pendingRequestIds: ['a'] }).afterSeq).toBe(12)
    expect(() => parseSyncRequest({ type: 'room.sync', protocolVersion: 2, afterSeq: -1, pendingRequestIds: [] })).toThrow('INVALID_COMMAND')
  })
  it('validates clock commands before they reach storage', () => {
    const base = { protocolVersion: 2, requestId: 'clock-1', id: 'clock-1' }
    expect(parseMutationCommand({ ...base, type: 'clock.create', name: ' 援军 ', max: 6 })).toMatchObject({ name: '援军', max: 6 })
    expect(parseMutationCommand({ ...base, type: 'clock.adjust', delta: 1 })).toMatchObject({ delta: 1 })
    for (const command of [
      { ...base, type: 'clock.create', name: ' ', max: 6 },
      { ...base, type: 'clock.create', name: 'a', max: 13 },
      { ...base, type: 'clock.create', name: 'a', max: 6, value: 7 },
      { ...base, type: 'clock.adjust', delta: 2 },
      { ...base, type: 'clock.reset', id: '../bad' },
    ]) expect(() => parseMutationCommand(command)).toThrow('INVALID_COMMAND')
  })

  it('validates enemy.upsert and enemy.delete commands', () => {
    const enemy = {
      id: 'enemy-1',
      name: '深渊猎犬',
      hpMax: 6,
      stressMax: 3,
      majorThreshold: 7,
      severeThreshold: 14,
      difficulty: 13,
      attackModifier: 2,
      damageFormula: '1d8+2',
      createdAt: 1000,
      features: [{ name: '影袭', kind: '动作', description: '造成额外伤害' }],
    }
    expect(parseMutationCommand({ type: 'enemy.upsert', protocolVersion: 2, requestId: 'e-1', enemy })).toMatchObject({
      type: 'enemy.upsert',
      enemy: { id: 'enemy-1', name: '深渊猎犬', features: [{ name: '影袭', kind: '动作', description: '造成额外伤害' }] },
    })
    expect(parseMutationCommand({ type: 'enemy.delete', protocolVersion: 2, requestId: 'e-2', id: 'enemy-1' })).toMatchObject({
      type: 'enemy.delete',
      id: 'enemy-1',
    })
    expect(() => parseMutationCommand({ type: 'enemy.upsert', protocolVersion: 2, requestId: 'e-bad', enemy: { ...enemy, name: ' ' } })).toThrow('INVALID_COMMAND')
    expect(() => parseMutationCommand({ type: 'enemy.delete', protocolVersion: 2, requestId: 'e-bad-del', id: 'bad id' })).toThrow('INVALID_COMMAND')
  })
})
