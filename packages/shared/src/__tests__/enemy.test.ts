import { describe, expect, it } from 'vitest'
import {
  EnemyValidationError,
  MAX_ENEMY_REQUEST_BYTES,
  normalizeEnemyPayload,
  parseEnemyDelivery,
  parseSafeEnemyInt,
  validateRoomEnemyTemplate,
} from '../enemy'

describe('enemy normalization & PBDH AdversaryData parser', () => {
  it('parses full PBDH Chinese AdversaryData JSON including features and signed numeric strings', () => {
    const pbdhPayload = {
      id: 'acid-burrower-1',
      名称: '酸液钻地虫',
      原文: 'Acid Burrower',
      位阶: '1',
      种类: '敌人',
      类型: '集群',
      简介: '潜伏于地下的甲壳掠食者。',
      动机与战术: '伏击孤立目标并喷吐腐蚀酸液',
      难度: '13',
      重度伤害阈值: '7',
      严重伤害阈值: '14',
      生命点: '8',
      压力点: '3',
      攻击命中: '+2',
      攻击武器: '酸液喷吐',
      攻击范围: '近距离',
      攻击伤害: '1d10+3 物理',
      攻击属性: '物理',
      经历: ['掘地 +2', { 名称: '伏击', 加值: '+3' }],
      特性: [
        {
          特性名称: '酸液甲壳',
          特性原文: 'Acidic Carapace',
          特性类型: '被动',
          特性描述: '当近战攻击命中钻地虫时，攻击者标记 1 点护甲槽。',
        },
        {
          特性名称: '地底突袭',
          特性类型: '动作',
          特性描述: '花费 1 恐惧点，钻入地下并在近距离内破土而出。',
        },
      ],
    }

    const parsed = normalizeEnemyPayload(pbdhPayload)
    expect(parsed).toEqual({
      name: '酸液钻地虫',
      subtitle: 'Acid Burrower',
      tier: '1',
      enemyType: '集群',
      description: '潜伏于地下的甲壳掠食者。',
      motives: '伏击孤立目标并喷吐腐蚀酸液',
      difficulty: 13,
      majorThreshold: 7,
      severeThreshold: 14,
      hpMax: 8,
      stressMax: 3,
      attackModifier: 2,
      attackWeapon: '酸液喷吐',
      attackRange: '近距离',
      damageFormula: '1d10+3',
      attackDamageType: '物理',
      experiences: '掘地 +2、伏击 +3',
      features: [
        {
          name: '酸液甲壳',
          originalName: 'Acidic Carapace',
          kind: '被动',
          description: '当近战攻击命中钻地虫时，攻击者标记 1 点护甲槽。',
        },
        {
          name: '地底突袭',
          kind: '动作',
          description: '花费 1 恐惧点，钻入地下并在近距离内破土而出。',
        },
      ],
      source: 'pbdh',
      sourceId: 'acid-burrower-1',
    })
  })

  it('supports wrapped { adversary } / { enemy } payloads and standard English fields', () => {
    const wrapped = normalizeEnemyPayload({
      adversary: {
        name: 'Shadow Hound',
        tier: 2,
        enemyType: '斗士',
        difficulty: '15',
        majorThreshold: 10,
        severeThreshold: 20,
        hpMax: 6,
        stressMax: 4,
        attackModifier: '-1',
        damageFormula: '2d6+1',
        features: [{ name: 'Shadow Step', kind: '反应', description: 'Teleport in dim light.' }],
      },
    })
    expect(wrapped.name).toBe('Shadow Hound')
    expect(wrapped.tier).toBe('2')
    expect(wrapped.difficulty).toBe(15)
    expect(wrapped.attackModifier).toBe(-1)
    expect(wrapped.features).toEqual([{ name: 'Shadow Step', kind: '反应', description: 'Teleport in dim light.' }])

    const viaEnemyKey = normalizeEnemyPayload({ enemy: { 名称: '骷髅兵', 攻击命中: '+1' } })
    expect(viaEnemyKey.name).toBe('骷髅兵')
    expect(viaEnemyKey.attackModifier).toBe(1)
  })

  it('safely parses numeric strings and falls back gracefully on malformed or missing numbers', () => {
    expect(parseSafeEnemyInt('+2', -50, 100, 0)).toBe(2)
    expect(parseSafeEnemyInt('＋3', -50, 100, 0)).toBe(3)
    expect(parseSafeEnemyInt('-4', -50, 100, 0)).toBe(-4)
    expect(parseSafeEnemyInt('难度 13', 1, 99, 12)).toBe(13)
    expect(parseSafeEnemyInt('非数字', 1, 99, 12)).toBe(12)
    expect(parseSafeEnemyInt('', 1, 99, 12)).toBe(12)
    expect(parseSafeEnemyInt(null, 1, 99, 12)).toBe(12)

    const fallbackEnemy = normalizeEnemyPayload({
      名称: '未知魔物',
      难度: 'N/A',
      生命点: '999',
      压力点: '-5',
      重度伤害阈值: '无',
      严重伤害阈值: '',
      攻击命中: 'bad',
      攻击伤害: '未知公式',
      特性: [null, {}, { 特性名称: '  ', 特性描述: '  ' }, { 特性名称: '狂暴', 特性描述: '造成额外伤害' }],
    })
    expect(fallbackEnemy.difficulty).toBe(12)
    expect(fallbackEnemy.hpMax).toBe(30)
    expect(fallbackEnemy.stressMax).toBe(0)
    expect(fallbackEnemy.majorThreshold).toBe(6)
    expect(fallbackEnemy.severeThreshold).toBe(12)
    expect(fallbackEnemy.attackModifier).toBe(0)
    expect(fallbackEnemy.damageFormula).toBe('1d8+2')
    expect(fallbackEnemy.features).toEqual([{ name: '狂暴', kind: '特性', description: '造成额外伤害' }])
  })

  it('rejects missing names, malformed JSON, and oversized payloads', () => {
    expect(() => normalizeEnemyPayload({ 名称: '   ' })).toThrow(EnemyValidationError)
    expect(() => parseEnemyDelivery('{bad json')).toThrow(EnemyValidationError)
    expect(() => parseEnemyDelivery('x'.repeat(MAX_ENEMY_REQUEST_BYTES + 1))).toThrow(EnemyValidationError)
    expect(() => validateRoomEnemyTemplate({ id: 'bad id', name: '哥布林' })).toThrow(EnemyValidationError)
  })
})
