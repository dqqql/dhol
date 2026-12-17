import { describe, expect, it } from 'vitest'
import {
  BUILTIN_ROOM_STATUS_DEFS,
  MAX_ROOM_STATUS_DEFS,
  VFX_CATALOG,
  computeEffectiveCharacter,
  computeEffectiveEnemy,
  formatStatBreakdownTooltip,
  isDualRollSuccess,
  isStatusVfxId,
  parseMapOperation,
  parseMutationCommand,
  renderStatusSummaryZh,
  removeStatusStacks,
  findTrait,
  statusDefToActorStatus,
  validateActorStatus,
  validateRoomStatusDef,
  validateRoomStatusDefs,
  validateStatusTargetCompatibility,
  type ActorStatus,
  type CharacterSummary,
  type RoomStatusDef,
} from '../desktop'

const baseCharacter: CharacterSummary = {
  name: '阿岚',
  ruleSetId: 'daggerheart',
  generation: 1,
  position: 0,
  proficiency: 2,
  spellcastTrait: 'knowledge',
  level: '3',
  profession: '法师',
  evasion: '10',
  armorValue: '3',
  minorThreshold: '7',
  majorThreshold: '14',
  attributes: {
    agility: '+1',
    strength: '0',
    finesse: '+1',
    instinct: '-1',
    presence: '0',
    knowledge: '+2',
  },
  resources: {
    hope: 3,
    hopeMax: 6,
    hp: [false, false, false, false, false, false],
    stress: [false, false, false, false, false, false],
    armor: [false, false, false],
  },
  primaryWeaponName: '法杖',
  primaryWeaponTrait: 'knowledge',
  primaryWeaponRange: '远距离',
  primaryWeaponDamage: '1d8',
  secondaryWeaponName: null,
  secondaryWeaponTrait: null,
  secondaryWeaponRange: null,
  secondaryWeaponDamage: null,
}

const arcaneShieldDef: RoomStatusDef = {
  id: 'arcane_shield',
  name: '奥术护盾',
  polarity: 'buff',
  reminderText: '闪避提升并强化法术检定',
  clearOn: 'scene_end',
  clearCount: 1,
  modifiers: [
    { id: 'm1', kind: 'evasion', value: 2 },
    { id: 'm2', kind: 'armorScore', value: 1 },
    { id: 'm3', kind: 'majorThreshold', value: 2 },
    { id: 'm4', kind: 'severeThreshold', value: 3 },
    { id: 'm5', kind: 'proficiency', value: 1 },
    { id: 'm6', kind: 'knowledge', value: 1 },
    { id: 'm7', kind: 'damageBonus', value: 4 },
    { id: 'm8', kind: 'rollBonus', value: 2, rollScope: 'spellcast' },
    { id: 'm9', kind: 'rollBonus', value: 1, rollScope: 'all' },
    { id: 'm10', kind: 'rollAdvantage' },
  ],
  triggers: [
    {
      id: 't1',
      when: 'on_armor_marked',
      blocks: [{ kind: 'modify_resource', id: 'b1', target: 'self', resource: 'hope', mode: 'add', amount: 1 }],
    },
  ],
}

const frostbiteDef: RoomStatusDef = {
  id: 'frostbite',
  name: '霜冻',
  polarity: 'debuff',
  clearOn: 'on_roll',
  clearCount: 2,
  modifiers: [
    { id: 'f1', kind: 'evasion', value: -1 },
    { id: 'f2', kind: 'rollBonus', value: -2, rollScope: 'weapon' },
    { id: 'f3', kind: 'preventMovement' },
    { id: 'f4', kind: 'preventArmorMark' },
  ],
  triggers: [],
}

describe('status-dsl validation', () => {
  it('validates room status definitions and rejects invalid bounds or builtin IDs', () => {
    const validated = validateRoomStatusDef(arcaneShieldDef)
    expect(validated.id).toBe('arcane_shield')
    expect(validated.clearCount).toBe(1)

    expect(() => validateRoomStatusDef({ ...arcaneShieldDef, id: 'vulnerable' })).toThrow('INVALID_STATUS_DEF')
    expect(() => validateRoomStatusDef({ ...arcaneShieldDef, id: 'a'.repeat(65) })).toThrow('INVALID_STATUS_DEF')
    expect(() => validateRoomStatusDef({ ...arcaneShieldDef, reminderText: '🔥'.repeat(81) })).toThrow('INVALID_STATUS_DEF')
    expect(() => validateRoomStatusDef({ ...arcaneShieldDef, name: '   ' })).toThrow('INVALID_STATUS_DEF')
    expect(() => validateRoomStatusDef({ ...arcaneShieldDef, clearCount: 21 })).toThrow('INVALID_STATUS_DEF')
    expect(() => validateRoomStatusDef({
      ...arcaneShieldDef,
      modifiers: [{ id: 'bad', kind: 'evasion', value: 25 }],
    })).toThrow('INVALID_STATUS_MODIFIER')
    expect(() => validateRoomStatusDef({
      ...arcaneShieldDef,
      triggers: [{ id: 'bad_t', when: 'on_roll', blocks: [{ kind: 'broadcast_log', id: 'x', text: 'nope' }] }],
    })).toThrow('INVALID_STATUS_TRIGGER_BLOCK')

    const tooMany = Array.from({ length: MAX_ROOM_STATUS_DEFS + 1 }, (_, i) => ({
      ...arcaneShieldDef,
      id: `status_${i}`,
      name: `状态 ${i}`,
    }))
    expect(() => validateRoomStatusDefs(tooMany)).toThrow('INVALID_STATUS_DEFS')
  })

  it('parses statusDef, scene, spotlight, and tickClear mutation commands', () => {
    const saveCmd = parseMutationCommand({ protocolVersion: 2, requestId: 'r1', type: 'statusDef.save', def: arcaneShieldDef })
    expect(saveCmd.type).toBe('statusDef.save')
    const sceneCmd = parseMutationCommand({ protocolVersion: 2, requestId: 'r2', type: 'room.setScene', active: true })
    expect(sceneCmd.type).toBe('room.setScene')
    const spotCmd = parseMutationCommand({ protocolVersion: 2, requestId: 'r3', type: 'map.setSpotlight', tokenId: 'tok_1' })
    expect(spotCmd.type).toBe('map.setSpotlight')
    const tickCmd = parseMutationCommand({ protocolVersion: 2, requestId: 'r4', type: 'status.tickClear', actorKey: 'pc:阿岚', clearOn: 'on_roll' })
    expect(tickCmd.type).toBe('status.tickClear')
    expect(() => parseMutationCommand({ protocolVersion: 2, requestId: 'r5', type: 'statusDef.delete', id: 'vulnerable' })).toThrow('INVALID_COMMAND')
  })
})

describe('computeEffectiveCharacter', () => {
  it('returns base unmodified values when statusAutomationEnabled is false', () => {
    const active: ActorStatus[] = [
      statusDefToActorStatus(arcaneShieldDef, 'pc:阿岚', { id: 's1' }),
      statusDefToActorStatus(frostbiteDef, 'pc:阿岚', { id: 's2' }),
    ]
    const result = computeEffectiveCharacter(baseCharacter, active, false, [arcaneShieldDef, frostbiteDef])
    expect(result.evasion.effective).toBe(10)
    expect(result.evasion.modified).toBe(false)
    expect(result.damageBonus.total).toBe(0)
    expect(result.rollBonus.forScope('spellcast').total).toBe(0)
    expect(result.flags.preventMovement).toBe(false)
    expect(result.flags.preventArmorMark).toBe(false)
  })

  it('derives all stats, scoped roll bonuses, boolean flags, and tooltip breakdown without mutating character', () => {
    const before = structuredClone(baseCharacter)
    const active: ActorStatus[] = [
      statusDefToActorStatus(arcaneShieldDef, 'pc:阿岚', { id: 's1' }),
      statusDefToActorStatus(frostbiteDef, 'pc:阿岚', { id: 's2' }),
      statusDefToActorStatus(BUILTIN_ROOM_STATUS_DEFS[0], 'pc:阿岚', { id: 's3' }),
    ]
    const result = computeEffectiveCharacter(baseCharacter, active, true, [arcaneShieldDef, frostbiteDef])

    expect(baseCharacter).toEqual(before)
    expect(result.evasion.effective).toBe(11) // 10 + 2 - 1
    expect(result.evasion.modified).toBe(true)
    expect(formatStatBreakdownTooltip(result.evasion)).toBe('基础 10 · 「奥术护盾」+2 · 「霜冻」-1')
    expect(result.armorScore.effective).toBe(4) // 3 + 1
    expect(result.majorThreshold.effective).toBe(9) // 7 + 2
    expect(result.severeThreshold.effective).toBe(17) // 14 + 3
    expect(result.proficiency.effective).toBe(3) // 2 + 1
    expect(result.attributes.knowledge.effective).toBe(3) // +2 + 1
    expect(formatStatBreakdownTooltip(result.attributes.knowledge, true)).toBe('基础 +2 · 「奥术护盾」+1')
    expect(result.damageBonus.total).toBe(4)

    // Scoped roll bonuses
    expect(result.rollBonus.forScope('all').total).toBe(1)
    expect(result.rollBonus.forScope('spellcast').total).toBe(3) // all(+1) + spellcast(+2)
    expect(result.rollBonus.forScope('weapon').total).toBe(-1) // all(+1) + weapon(-2)

    // Boolean flags (including builtin vulnerable)
    expect(result.flags.rollAdvantage).toBe(true)
    expect(result.flags.grantAdvantageAgainst).toBe(true)
    expect(result.flags.preventMovement).toBe(true)
    expect(result.flags.preventArmorMark).toBe(true)
    expect(result.flagSources.preventArmorMark).toEqual(['霜冻'])
  })

  it('renders readable Chinese summary lines with hanging-indent tree prefixes', () => {
    const lines = renderStatusSummaryZh(arcaneShieldDef)
    expect(lines.some(line => line.includes('场景结束（1 次后解除）'))).toBe(true)
    expect(lines.some(line => line.includes('施法检定 +2'))).toBe(true)
    expect(lines.some(line => line.includes('标记护甲槽时'))).toBe(true)
  })

  it('validates status VFX catalog (pure 20 self items), RoomStatusDef.vfx, and ActorStatus.sourceTokenId', () => {
    const statusEffects = VFX_CATALOG.filter(entry => isStatusVfxId(entry.id))
    expect(statusEffects).toHaveLength(20)
    expect(statusEffects.every(entry => entry.spatial === 'self' && entry.persistent && !entry.groundPlaceable)).toBe(true)
    expect(isStatusVfxId('duel')).toBe(false)
    expect(isStatusVfxId('ray')).toBe(false)
    expect(isStatusVfxId('tether')).toBe(false)
    expect(isStatusVfxId('fireball')).toBe(false)
    expect(isStatusVfxId('fog')).toBe(false)

    const withSelfVfx = validateRoomStatusDef({
      ...arcaneShieldDef,
      vfx: { fxId: 'shield', color: '#38bdf8', scale: 1.2, speed: 1.5 },
    })
    expect(withSelfVfx.vfx).toEqual({ fxId: 'shield', color: '#38bdf8', scale: 1.2, speed: 1.5 })
    expect(renderStatusSummaryZh(withSelfVfx).some(line => line.includes('持续播放「护甲护盾」（跟随目标自身）'))).toBe(true)

    expect(() => validateRoomStatusDef({ ...arcaneShieldDef, vfx: { fxId: 'duel' } })).toThrow('INVALID_STATUS_DEF')
    expect(() => validateRoomStatusDef({ ...arcaneShieldDef, vfx: { fxId: 'fireball' } })).toThrow('INVALID_STATUS_DEF')
    expect(() => validateRoomStatusDef({ ...arcaneShieldDef, vfx: { fxId: 'fog' } })).toThrow('INVALID_STATUS_DEF')
    expect(() => validateRoomStatusDef({ ...arcaneShieldDef, vfx: { fxId: 'shield', color: 'not-hex' } })).toThrow('INVALID_STATUS_DEF')
    expect(() => validateRoomStatusDef({ ...arcaneShieldDef, vfx: { fxId: 'shield', scale: 99 } })).toThrow('INVALID_STATUS_DEF')

    const applied = statusDefToActorStatus(withSelfVfx, 'enemy:e1', { id: 'st-1', sourceTokenId: 'tok-caster' })
    expect(applied.sourceTokenId).toBe('tok-caster')
    expect(validateActorStatus(applied).sourceTokenId).toBe('tok-caster')
    expect(() => validateActorStatus({ ...applied, sourceTokenId: '' })).toThrow('INVALID_STATUS')
    expect(() => validateActorStatus({ ...applied, sourceTokenId: 'x'.repeat(129) })).toThrow('INVALID_STATUS')
  })
})

it('resolves weapon attributes without altering display values', () => {
  expect(['力量', '灵巧/近战', 'AGILITY', '未知'].map(findTrait)).toEqual(['strength', 'finesse', 'agility', null])
})

it('keeps unrelated statuses intact while removing only a requested number of stacks', () => {
  const original = statusDefToActorStatus(BUILTIN_ROOM_STATUS_DEFS[0], 'pc:Hero', { id: 's', stacks: 3 })
  const other = { ...original, id: 'other' }
  const reduced = removeStatusStacks([original, other], { actorKey: original.actorKey, id: 's', stacks: 1 })
  expect(reduced).toEqual([{ ...original, stacks: 2 }, other])
  expect(removeStatusStacks(reduced, { actorKey: original.actorKey, id: 's', stacks: 2 })).toEqual([other])
})

it('allows overriding expiry on builtin status presets and shares dual-roll critical success logic', () => {
  const nextRoll = statusDefToActorStatus(BUILTIN_ROOM_STATUS_DEFS[0], 'pc:Hero', { expiresOn: 'on_next_roll' })
  expect(nextRoll).toMatchObject({ expiresOn: 'on_next_roll', clearOn: 'on_roll', remainingCount: 1 })
  const endScene = statusDefToActorStatus(BUILTIN_ROOM_STATUS_DEFS[0], 'pc:Hero', { expiresOn: 'end_of_scene' })
  expect(endScene).toMatchObject({ expiresOn: 'end_of_scene', clearOn: 'scene_end', remainingCount: 1 })
  expect(isDualRollSuccess({ total: 6, critical: true }, 15)).toBe(true)
  expect(isDualRollSuccess({ total: 14, critical: false }, 15)).toBe(false)
  expect(isDualRollSuccess({ total: 15, critical: false }, 15)).toBe(true)
})

describe('status targetScope, threshold triggers, compatibility, and enemy stats', () => {
  it('validates targetScope, threshold triggers, and optional MapEnemyStatus stats', () => {
    const enemyEnrage = validateRoomStatusDef({
      id: 'enemy_enrage',
      name: '狂暴',
      polarity: 'buff',
      targetScope: 'enemy',
      clearOn: 'manual',
      modifiers: [
        { id: 'm_diff', kind: 'difficulty', value: -2 },
        { id: 'm_atk', kind: 'attackModifier', value: 3 },
        { id: 'm_dmg', kind: 'damageBonus', value: 4 },
      ],
      triggers: [
        {
          id: 't_low_hp',
          when: 'on_roll',
          triggerMode: 'threshold',
          threshold: { metric: 'hpRemaining', op: '<=', value: 2 },
          blocks: [{ kind: 'modify_resource', id: 'b1', target: 'self', resource: 'stress', mode: 'heal', amount: 1 }],
        },
      ],
    })
    expect(enemyEnrage.targetScope).toBe('enemy')
    expect(enemyEnrage.triggers[0].triggerMode).toBe('threshold')
    expect(enemyEnrage.triggers[0].threshold).toEqual({ metric: 'hpRemaining', op: '<=', value: 2 })
    expect(renderStatusSummaryZh(enemyEnrage).some(line => line.includes('目标：敌人'))).toBe(true)
    expect(renderStatusSummaryZh(enemyEnrage).some(line => line.includes('当剩余生命 <= 2 时'))).toBe(true)

    expect(() => validateRoomStatusDef({ ...enemyEnrage, targetScope: 'npc' })).toThrow('INVALID_STATUS_DEF')
    expect(() => validateRoomStatusDef({
      ...enemyEnrage,
      triggers: [{ id: 'bad', when: 'on_roll', triggerMode: 'threshold', blocks: [] }],
    })).toThrow('INVALID_STATUS_TRIGGER')

    const parsedMapOp = parseMapOperation({
      type: 'map.token.update',
      id: 'tok1',
      patch: { enemyStatus: { hpMarked: 1, hpMax: 6, stressMarked: 0, stressMax: 4, difficulty: 14, majorThreshold: 8, severeThreshold: 16, attackModifier: 100 } },
    })
    expect(parsedMapOp).toMatchObject({
      patch: { enemyStatus: { difficulty: 14, majorThreshold: 8, severeThreshold: 16, attackModifier: 100 } },
    })
    expect(() => parseMapOperation({
      type: 'map.token.update',
      id: 'tok1',
      patch: { enemyStatus: { hpMarked: 1, hpMax: 6, stressMarked: 0, stressMax: 4, attackModifier: 101 } },
    })).toThrow()

    const active = statusDefToActorStatus(enemyEnrage, 'enemy:e1', { id: 'st-e1' })
    const effEnemy = computeEffectiveEnemy(
      { difficulty: 14, majorThreshold: 8, severeThreshold: 16, attackModifier: 2 },
      'enemy:e1',
      [active],
      true,
      [enemyEnrage],
    )
    expect(effEnemy.difficulty.effective).toBe(12)
    expect(effEnemy.attackModifier.effective).toBe(5)
    expect(effEnemy.damageBonus.total).toBe(4)
  })

  it('rejects cross-type status applications with clear Chinese reasons while allowing valid and builtin statuses', () => {
    const playerHopeDef: RoomStatusDef = {
      id: 'hope_aura',
      name: '希望护佑',
      polarity: 'buff',
      targetScope: 'player',
      clearOn: 'manual',
      modifiers: [{ id: 'm1', kind: 'evasion', value: 1 }],
      triggers: [{
        id: 't1',
        when: 'on_roll',
        triggerMode: 'threshold',
        threshold: { metric: 'hope', op: '>=', value: 3 },
        blocks: [{ kind: 'modify_resource', id: 'b1', target: 'self', resource: 'hope', mode: 'add', amount: 1 }],
      }],
    }
    const enemyOnlyDef: RoomStatusDef = {
      id: 'boss_phase',
      name: '首领狂怒',
      polarity: 'buff',
      targetScope: 'enemy',
      clearOn: 'manual',
      modifiers: [{ id: 'm1', kind: 'difficulty', value: 2 }],
      triggers: [],
    }
    expect(validateStatusTargetCompatibility(playerHopeDef, 'player')).toEqual({ ok: true })
    const playerOnEnemy = validateStatusTargetCompatibility(playerHopeDef, 'enemy')
    expect(playerOnEnemy.ok).toBe(false)
    if (!playerOnEnemy.ok) expect(playerOnEnemy.reason).toContain('玩家专属')

    expect(validateStatusTargetCompatibility(enemyOnlyDef, 'enemy')).toEqual({ ok: true })
    const enemyOnPlayer = validateStatusTargetCompatibility(enemyOnlyDef, 'player')
    expect(enemyOnPlayer.ok).toBe(false)
    if (!enemyOnPlayer.ok) expect(enemyOnPlayer.reason).toContain('敌人专属')

    // Builtin statuses remain universal for both players and enemies
    for (const builtin of BUILTIN_ROOM_STATUS_DEFS) {
      expect(validateStatusTargetCompatibility(builtin, 'player')).toEqual({ ok: true })
      expect(validateStatusTargetCompatibility(builtin, 'enemy')).toEqual({ ok: true })
    }
  })
})
