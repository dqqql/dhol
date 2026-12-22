import { describe, expect, it } from 'vitest'
import {
  characterTierFromLevel,
  parseMutationCommand,
  resolveTopToast,
  STATUS_CLEAR_ON_VALUES,
  STATUS_CLEAR_ON_ZH,
  STATUS_TRIGGER_WHEN_VALUES,
  STATUS_TRIGGER_WHEN_ZH,
  validateActorStatus,
  validateRoomStatusDef,
} from '../desktop'

describe('rest shared contracts', () => {
  it('computes character tier from level with safe defaults', () => {
    expect(characterTierFromLevel(null)).toBe(1)
    expect(characterTierFromLevel(undefined)).toBe(1)
    expect(characterTierFromLevel('')).toBe(1)
    expect(characterTierFromLevel('未知')).toBe(1)
    expect(characterTierFromLevel('1')).toBe(1)
    expect(characterTierFromLevel(2)).toBe(2)
    expect(characterTierFromLevel('Lv.4')).toBe(2)
    expect(characterTierFromLevel('5')).toBe(3)
    expect(characterTierFromLevel(7)).toBe(3)
    expect(characterTierFromLevel('8')).toBe(4)
    expect(characterTierFromLevel(10)).toBe(4)
  })

  it('supports short_rest, long_rest, and any_rest in status clearOn and triggers', () => {
    for (const key of ['short_rest', 'long_rest', 'any_rest'] as const) {
      expect(STATUS_CLEAR_ON_VALUES).toContain(key)
      expect(STATUS_CLEAR_ON_ZH[key]).toBeTruthy()
      expect(STATUS_TRIGGER_WHEN_VALUES).toContain(key)
      expect(STATUS_TRIGGER_WHEN_ZH[key]).toBeTruthy()
      const def = validateRoomStatusDef({
        id: `rest_${key}`,
        name: `休整状态_${key}`,
        polarity: 'buff',
        clearOn: key,
        clearCount: 2,
        modifiers: [],
        triggers: [{
          id: `trg_${key}`,
          when: key,
          blocks: [{ id: 'b1', kind: 'modify_resource', target: 'self', resource: 'hope', mode: 'add', amount: 1 }],
        }],
      })
      expect(def.clearOn).toBe(key)
      expect(def.clearCount).toBe(2)
      expect(def.triggers[0].when).toBe(key)

      const actorStatus = validateActorStatus({
        id: `st_${key}`,
        actorKey: 'pc:卡亚',
        statusId: def.id,
        label: def.name,
        polarity: 'buff',
        stacks: 1,
        visibility: 'public',
        expiresOn: 'manual',
        clearOn: key,
        remainingCount: 2,
      })
      expect(actorStatus.clearOn).toBe(key)
    }
  })

  it('parses room.setRest and character.restAction commands', () => {
    expect(parseMutationCommand({
      type: 'room.setRest',
      rest: 'short',
      requestId: 'r1',
      protocolVersion: 2,
    })).toEqual({ type: 'room.setRest', rest: 'short', requestId: 'r1', protocolVersion: 2 })

    expect(parseMutationCommand({
      type: 'room.setRest',
      rest: null,
      requestId: 'r2',
      protocolVersion: 2,
    })).toEqual({ type: 'room.setRest', rest: null, requestId: 'r2', protocolVersion: 2 })

    expect(() => parseMutationCommand({
      type: 'room.setRest',
      rest: 'invalid',
      requestId: 'r3',
      protocolVersion: 2,
    })).toThrow('INVALID_COMMAND')

    expect(parseMutationCommand({
      type: 'character.restAction',
      name: '卡亚',
      generation: 1,
      action: 'heal_hp',
      requestId: 'r4',
      protocolVersion: 2,
    })).toEqual({
      type: 'character.restAction',
      name: '卡亚',
      generation: 1,
      action: 'heal_hp',
      requestId: 'r4',
      protocolVersion: 2,
    })
  })

  it('emits top toast only for GM start rest and not for end rest or player rest action', () => {
    const startShort = resolveTopToast({
      id: 'l1',
      text: '开始短休：1d4[3]=3，恐惧 2→5',
      createdAt: '2026-01-01T00:00:00Z',
      actorId: 'gm',
      actorName: '主持人',
      notice: { kind: 'room.restChanged', actor: '主持人', action: '开始短休', result: '恐惧 +3 (2→5)', category: '房间' },
    })
    expect(startShort).toEqual({ actor: '主持人', action: '开始短休', result: '恐惧 +3 (2→5)', tone: 'info' })

    const endShort = resolveTopToast({
      id: 'l2',
      text: '结束短休',
      createdAt: '2026-01-01T00:00:00Z',
      actorId: 'gm',
      actorName: '主持人',
      notice: { kind: 'room.restChanged', actor: '主持人', action: '结束短休', category: '房间' },
    })
    expect(endShort).toBeNull()

    const playerAction = resolveTopToast({
      id: 'l3',
      text: '卡亚 短休·恢复生命：1d4[3]+2=5，清除 3 格生命',
      createdAt: '2026-01-01T00:00:00Z',
      actorId: 'pl',
      actorName: '玩家甲',
      notice: { kind: 'character.restAction', actor: '卡亚', action: '短休·恢复生命', result: '1d4[3]+2=5，清除 3 格生命', category: '资源' },
    })
    expect(playerAction).toBeNull()
  })
})
