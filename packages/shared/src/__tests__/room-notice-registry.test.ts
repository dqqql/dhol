import { describe, expect, it } from 'vitest'
import {
  ROOM_NOTICE_KINDS,
  deduplicateLogSubject,
  formatNoticeFallbackText,
  formatRoomLogEntry,
  parseMutationCommand,
  resolveTopToast,
  validateRoomNoticePayload,
  type RoomLogEntry,
  type RoomNoticeKind,
} from '../desktop'

function makeEntry(overrides: Partial<RoomLogEntry> = {}): RoomLogEntry {
  return {
    id: 'log-1',
    text: '默认文本',
    createdAt: '2026-12-16T00:00:00.000Z',
    actorId: 'player-1',
    actorName: '阿岚',
    ...overrides,
  }
}

describe('room-notice-registry', () => {
  it('formats poll results without a top toast', () => {
    const entry = makeEntry({ notice: { kind: 'room.pollResolved', actor: '阿岚', action: '投票结束', target: '去哪？', result: '3/4 人参与 · 匿名', steps: [{ label: '森林', value: '2 票' }] } })
    expect(formatRoomLogEntry(entry)).toMatchObject({ structured: true, target: '去哪？', result: '3/4 人参与 · 匿名', steps: [{ label: '森林', value: '2 票' }] })
    expect(resolveTopToast(entry)).toBeNull()
  })
  it('formats structured room log entries (Template A)', () => {
    const entry = makeEntry({
      text: '哥布林 攻击 阿岚：1d20[18] + 2 = 20 ≥ 闪避 12（命中）→ 伤害 1d8[6] + 2 = 8',
      tag: '战斗',
      notice: {
        kind: 'combat.enemyAttack',
        actor: '哥布林',
        action: '攻击',
        target: '阿岚',
        result: '命中 · 伤害 8',
        tone: 'hit',
        steps: [
          { label: '命中', value: '1d20[18] + 2 = 20 ≥ 闪避 12' },
          { label: '伤害', value: '1d8[6] + 2 = 8' },
        ],
      },
    })
    const formatted = formatRoomLogEntry(entry)
    expect(formatted).toEqual({
      structured: true,
      category: '战斗',
      actor: '哥布林',
      action: '攻击',
      target: '阿岚',
      result: '命中 · 伤害 8',
      tone: 'hit',
      steps: [
        { label: '命中', value: '1d20[18] + 2 = 20 ≥ 闪避 12' },
        { label: '伤害', value: '1d8[6] + 2 = 8' },
      ],
      fallbackText: entry.text,
    })
  })

  it('gracefully degrades legacy entries without notice and deduplicates subject', () => {
    expect(deduplicateLogSubject('阿岚', '阿岚 希望点 → 4')).toBe('阿岚 希望点 → 4')
    expect(deduplicateLogSubject('阿岚', '【阿岚】标记 1 护甲')).toBe('【阿岚】标记 1 护甲')
    expect(deduplicateLogSubject('主持人', '恐惧点 → 5')).toBe('主持人：恐惧点 → 5')

    const legacy = formatRoomLogEntry(makeEntry({ actorName: '阿岚', text: '阿岚 使用「重击」', tag: '行动' }))
    expect(legacy).toEqual({
      structured: false,
      category: '行动',
      actor: '阿岚',
      fallbackText: '阿岚 使用「重击」',
    })
  })

  it('enables Top Toast (Template B) by default ONLY for enemyAttack, action.executed, and action.cancelled', () => {
    const enabledKinds = new Set<RoomNoticeKind>(['combat.enemyAttack', 'action.executed', 'action.cancelled'])
    for (const kind of ROOM_NOTICE_KINDS) {
      const toast = resolveTopToast(makeEntry({
        notice: {
          kind,
          actor: '主体',
          action: '动作',
          target: '目标',
          result: '结果摘要',
          tone: 'hit',
        },
      }))
      if (enabledKinds.has(kind)) {
        expect(toast).not.toBeNull()
        expect(toast?.actor).toBe('主体')
        expect(toast?.result).toBe('结果摘要')
      } else {
        expect(toast).toBeNull()
      }
    }
    expect(resolveTopToast(makeEntry())).toBeNull()
  })

  it('builds readable fallback text from notice payload', () => {
    expect(formatNoticeFallbackText({
      kind: 'status.changed',
      actor: '主持人',
      action: '施加状态',
      target: '阿岚',
      result: '【灼烧】×1',
      steps: [{ value: '施加【灼烧】×1' }],
    })).toBe('主持人 施加状态 → 阿岚：【灼烧】×1（施加【灼烧】×1）')
  })

  it('validates room.appendLog with notice and enforces limits', () => {
    const cmd = parseMutationCommand({
      type: 'room.appendLog',
      protocolVersion: 2,
      requestId: 'req-1',
      text: '',
      notice: {
        kind: 'action.executed',
        actor: '阿岚',
        action: '旋风斩',
        target: '哥布林',
        result: '命中 · 伤害 8',
        steps: [{ label: '伤害', value: '8 点物理伤害' }],
      },
    })
    expect(cmd.type).toBe('room.appendLog')
    if (cmd.type === 'room.appendLog') {
      expect(cmd.text).toContain('阿岚 旋风斩')
      expect(cmd.notice?.kind).toBe('action.executed')
    }

    expect(() => validateRoomNoticePayload({
      kind: 'unknown.kind',
      actor: 'A',
      action: 'B',
    })).toThrow('INVALID_COMMAND')

    expect(() => validateRoomNoticePayload({
      kind: 'action.executed',
      actor: 'A',
      action: 'B',
      steps: Array.from({ length: 13 }, (_, i) => ({ value: `step-${i}` })),
    })).toThrow('INVALID_COMMAND')
  })
})
