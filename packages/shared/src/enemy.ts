export interface EnemyFeature {
  name: string
  originalName?: string
  kind: string
  description: string
}

export interface RoomEnemyTemplate {
  id: string
  name: string
  hpMax: number
  stressMax: number
  majorThreshold: number
  severeThreshold: number
  difficulty: number
  attackModifier: number
  damageFormula: string
  createdAt: number
  subtitle?: string
  tier?: string | number
  enemyType?: string
  description?: string
  motives?: string
  attackWeapon?: string
  attackRange?: string
  attackDamageType?: string
  experiences?: string
  features?: EnemyFeature[]
  source?: 'manual' | 'pbdh'
  sourceId?: string
}

export type NormalizedEnemyDelivery = Omit<RoomEnemyTemplate, 'id' | 'createdAt'>

export const MAX_ENEMY_JSON_BYTES = 64 * 1024
export const MAX_ENEMY_REQUEST_BYTES = 544 * 1024
export const MAX_ROOM_ENEMIES = 200
export const MAX_ENEMY_FEATURES = 32

export class EnemyValidationError extends Error {
  readonly code: 'INVALID_ENEMY' | 'PAYLOAD_TOO_LARGE'
  constructor(code: 'INVALID_ENEMY' | 'PAYLOAD_TOO_LARGE', message: string) {
    super(message)
    this.code = code
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function cleanText(value: unknown, maxLength: number): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const str = String(value).trim()
    return str ? str.slice(0, maxLength) : undefined
  }
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, maxLength) : undefined
}

/**
 * Safely parse numeric or signed numeric strings such as "+2", "-1", "13", or "难度 13".
 * Returns fallback when missing or non-numeric so delivery payloads never crash the parser.
 */
export function parseSafeEnemyInt(value: unknown, min: number, max: number, fallback: number): number {
  let num: number
  if (typeof value === 'number') {
    num = value
  } else if (typeof value === 'string') {
    const normalized = value.trim().replaceAll('＋', '+').replaceAll('－', '-')
    if (!normalized) return fallback
    const match = /[+-]?\d+/.exec(normalized)
    if (!match) return fallback
    num = Number(match[0])
  } else {
    return fallback
  }
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, Math.round(num)))
}

function normalizeDamageFormulaInput(value: unknown, fallback = '1d8+2'): string {
  const raw = cleanText(value, 120)
  if (!raw) return fallback
  const ascii = raw
    .replaceAll('＋', '+')
    .replaceAll('－', '-')
    .replaceAll('D', 'd')
  const match = /([+-]?(?:\d*d\d+|\d+)(?:\s*[+-]\s*(?:\d*d\d+|\d+))*)/i.exec(ascii)
  if (!match) return fallback
  const compact = match[1].replace(/\s+/g, '')
  return compact || fallback
}

function normalizeExperiences(value: unknown): string | undefined {
  if (typeof value === 'string') return cleanText(value, 600)
  if (!Array.isArray(value)) return undefined
  const parts: string[] = []
  for (const item of value) {
    if (typeof item === 'string') {
      const text = cleanText(item, 120)
      if (text) parts.push(text)
      continue
    }
    const obj = asRecord(item)
    if (!obj) continue
    const label = cleanText(obj.名称 ?? obj.name ?? obj.label, 80)
    const bonus = cleanText(obj.加值 ?? obj.bonus ?? obj.modifier ?? obj.value, 24)
    if (label && bonus) parts.push(`${label} ${bonus}`)
    else if (label) parts.push(label)
  }
  if (parts.length === 0) return undefined
  return parts.join('、').slice(0, 600)
}

function normalizeFeatures(value: unknown): EnemyFeature[] | undefined {
  if (!Array.isArray(value)) return undefined
  const features: EnemyFeature[] = []
  for (const entry of value) {
    if (features.length >= MAX_ENEMY_FEATURES) break
    const obj = asRecord(entry)
    if (!obj) continue
    const name = cleanText(obj.特性名称 ?? obj.name ?? obj.名称, 120)
    const originalName = cleanText(obj.特性原文 ?? obj.originalName ?? obj.原文, 120)
    const kind = cleanText(obj.特性类型 ?? obj.kind ?? obj.type ?? obj.类型, 48) ?? '特性'
    const description = cleanText(obj.特性描述 ?? obj.description ?? obj.描述, 2000) ?? ''
    if (!name && !description) continue
    features.push({
      name: name ?? '未命名特性',
      ...(originalName ? { originalName } : {}),
      kind,
      description,
    })
  }
  return features
}

function unwrapEnemyObject(value: unknown): Record<string, unknown> {
  const root = asRecord(value)
  if (!root) throw new EnemyValidationError('INVALID_ENEMY', '敌人数据必须是 JSON 对象')
  const inner = asRecord(root.adversary) ?? asRecord(root.enemy)
  return inner ?? root
}

/**
 * Normalize PBDH Chinese AdversaryData JSON, wrapped `{ adversary / enemy }`, or standard English
 * enemy JSON into a validated `NormalizedEnemyDelivery`.
 */
export function normalizeEnemyPayload(value: unknown): NormalizedEnemyDelivery {
  const raw = unwrapEnemyObject(value)
  const name = cleanText(raw.名称 ?? raw.name, 80)
  if (!name) {
    throw new EnemyValidationError('INVALID_ENEMY', '缺少有效的敌人名称（名称 / name）')
  }

  const hasPbdhKeys = (
    raw.名称 !== undefined ||
    raw.特性 !== undefined ||
    raw.重度伤害阈值 !== undefined ||
    raw.严重伤害阈值 !== undefined ||
    raw.动机与战术 !== undefined ||
    raw.攻击命中 !== undefined
  )
  const source: 'manual' | 'pbdh' = raw.source === 'manual'
    ? 'manual'
    : (raw.source === 'pbdh' || hasPbdhKeys) ? 'pbdh' : 'manual'

  const subtitle = cleanText(raw.原文 ?? raw.subtitle ?? raw.originalName, 120)
  const tier = typeof raw.位阶 === 'number' && Number.isFinite(raw.位阶)
    ? String(raw.位阶)
    : typeof raw.tier === 'number' && Number.isFinite(raw.tier)
      ? String(raw.tier)
      : cleanText(raw.位阶 ?? raw.tier, 32)
  const enemyType = cleanText(raw.类型 ?? raw.enemyType ?? raw.role ?? raw.种类 ?? raw.type, 48)
  const description = cleanText(raw.简介 ?? raw.description, 2000)
  const motives = cleanText(raw.动机与战术 ?? raw.motives, 1000)
  const attackWeapon = cleanText(raw.攻击武器 ?? raw.attackWeapon ?? raw.attackName, 80)
  const attackRange = cleanText(raw.攻击范围 ?? raw.attackRange, 48)
  const attackDamageType = cleanText(raw.攻击属性 ?? raw.attackDamageType ?? raw.damageType, 32)
  const experiences = normalizeExperiences(raw.经历 ?? raw.experiences)
  const features = normalizeFeatures(raw.特性 ?? raw.features)
  const sourceId = cleanText(raw.sourceId ?? raw.来源ID ?? (source === 'pbdh' ? raw.id : undefined), 128)

  const hpMax = parseSafeEnemyInt(raw.生命点 ?? raw.hpMax ?? raw.hp, 1, 30, 6)
  const stressMax = parseSafeEnemyInt(raw.压力点 ?? raw.stressMax ?? raw.stress, 0, 20, 3)
  const majorThreshold = parseSafeEnemyInt(raw.重度伤害阈值 ?? raw.majorThreshold, 0, 999, 6)
  const severeThreshold = parseSafeEnemyInt(raw.严重伤害阈值 ?? raw.severeThreshold, 0, 999, 12)
  const difficulty = parseSafeEnemyInt(raw.难度 ?? raw.difficulty, 1, 99, 12)
  const attackModifier = parseSafeEnemyInt(raw.攻击命中 ?? raw.attackModifier ?? raw.attackBonus, -50, 100, 0)
  const damageFormula = normalizeDamageFormulaInput(raw.攻击伤害 ?? raw.damageFormula ?? raw.damage, '1d8+2')

  const normalized: NormalizedEnemyDelivery = {
    name,
    hpMax,
    stressMax,
    majorThreshold,
    severeThreshold,
    difficulty,
    attackModifier,
    damageFormula,
    source,
    ...(subtitle ? { subtitle } : {}),
    ...(tier ? { tier } : {}),
    ...(enemyType ? { enemyType } : {}),
    ...(description ? { description } : {}),
    ...(motives ? { motives } : {}),
    ...(attackWeapon ? { attackWeapon } : {}),
    ...(attackRange ? { attackRange } : {}),
    ...(attackDamageType ? { attackDamageType } : {}),
    ...(experiences ? { experiences } : {}),
    ...(features && features.length > 0 ? { features } : {}),
    ...(sourceId ? { sourceId } : {}),
  }

  if (new TextEncoder().encode(JSON.stringify(normalized)).byteLength > MAX_ENEMY_JSON_BYTES) {
    throw new EnemyValidationError('PAYLOAD_TOO_LARGE', '敌人数据超过 64 KiB 限制')
  }

  return normalized
}

export function parseEnemyDelivery(body: string): NormalizedEnemyDelivery {
  if (new TextEncoder().encode(body).byteLength > MAX_ENEMY_REQUEST_BYTES) {
    throw new EnemyValidationError('PAYLOAD_TOO_LARGE', '请求超过 544 KiB')
  }
  let value: unknown
  try {
    value = JSON.parse(body)
  } catch {
    throw new EnemyValidationError('INVALID_ENEMY', '无效 JSON')
  }
  return normalizeEnemyPayload(value)
}

export function validateRoomEnemyTemplate(value: unknown): RoomEnemyTemplate {
  const raw = asRecord(value)
  if (!raw || typeof raw.id !== 'string' || !/^[\w-]{1,128}$/.test(raw.id)) {
    throw new EnemyValidationError('INVALID_ENEMY', '敌人 ID 无效')
  }
  const normalized = normalizeEnemyPayload(raw)
  const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
    ? Math.max(0, Math.round(raw.createdAt))
    : Date.now()
  return {
    ...normalized,
    id: raw.id,
    createdAt,
  }
}
