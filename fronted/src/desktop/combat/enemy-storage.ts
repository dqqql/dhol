import { normalizeEnemyPayload, type EnemyFeature } from '@dhgc/shared/desktop'
import type { EnemyHandCard, EnemyTemplate } from './enemy-types'

const LIBRARY_STORAGE_KEY = 'dhol-enemy-library-v1'
const handStorageKey = (roomId: string) => `dhol-enemy-hand-${roomId}`
const migratedStorageKey = (roomId: string) => `dhol-enemy-library-migrated-${roomId}`

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.round(n)))
}

function sanitizeFeatures(value: unknown): EnemyFeature[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: EnemyFeature[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    const name = typeof raw.name === 'string' ? raw.name.trim() : ''
    const originalName = typeof raw.originalName === 'string' && raw.originalName.trim() ? raw.originalName.trim() : undefined
    const kind = typeof raw.kind === 'string' && raw.kind.trim() ? raw.kind.trim() : '特性'
    const description = typeof raw.description === 'string' ? raw.description.trim() : ''
    if (!name && !description) continue
    out.push({
      name: name || '未命名特性',
      ...(originalName ? { originalName } : {}),
      kind,
      description,
    })
  }
  return out.length > 0 ? out : undefined
}

function optionalRichFields(raw: Record<string, unknown>) {
  const str = (key: string) => (typeof raw[key] === 'string' && (raw[key] as string).trim() ? (raw[key] as string).trim() : undefined)
  const tier = typeof raw.tier === 'number' && Number.isFinite(raw.tier) ? raw.tier : str('tier')
  const features = sanitizeFeatures(raw.features)
  const source: 'manual' | 'pbdh' | undefined = raw.source === 'pbdh' ? 'pbdh' : raw.source === 'manual' ? 'manual' : undefined
  return {
    ...(str('subtitle') ? { subtitle: str('subtitle') } : {}),
    ...(tier !== undefined ? { tier } : {}),
    ...(str('enemyType') ? { enemyType: str('enemyType') } : {}),
    ...(str('description') ? { description: str('description') } : {}),
    ...(str('motives') ? { motives: str('motives') } : {}),
    ...(str('attackWeapon') ? { attackWeapon: str('attackWeapon') } : {}),
    ...(str('attackRange') ? { attackRange: str('attackRange') } : {}),
    ...(str('attackDamageType') ? { attackDamageType: str('attackDamageType') } : {}),
    ...(str('experiences') ? { experiences: str('experiences') } : {}),
    ...(features ? { features } : {}),
    ...(source ? { source } : {}),
    ...(str('sourceId') ? { sourceId: str('sourceId') } : {}),
  }
}

function sanitizeTemplate(item: unknown): EnemyTemplate | null {
  if (!item || typeof item !== 'object') return null
  const raw = item as Record<string, unknown>
  if (typeof raw.id !== 'string' || !raw.id.trim() || typeof raw.name !== 'string' || !raw.name.trim()) return null
  try {
    const normalized = normalizeEnemyPayload(raw)
    return {
      ...normalized,
      id: raw.id,
      createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
    }
  } catch {
    return null
  }
}

function sanitizeHandCard(item: unknown): EnemyHandCard | null {
  if (!item || typeof item !== 'object') return null
  const raw = item as Record<string, unknown>
  if (typeof raw.instanceId !== 'string' || typeof raw.name !== 'string' || !raw.name.trim()) return null
  const hpMax = clampInt(raw.hpMax, 1, 30, 6)
  const stressMax = clampInt(raw.stressMax, 0, 20, 3)
  return {
    instanceId: raw.instanceId,
    templateId: typeof raw.templateId === 'string' ? raw.templateId : raw.instanceId,
    name: raw.name.trim().slice(0, 80),
    hpMax,
    hpMarked: clampInt(raw.hpMarked, 0, hpMax, 0),
    stressMax,
    stressMarked: clampInt(raw.stressMarked, 0, stressMax, 0),
    majorThreshold: clampInt(raw.majorThreshold, 0, 999, 6),
    severeThreshold: clampInt(raw.severeThreshold, 0, 999, 12),
    difficulty: clampInt(raw.difficulty, 1, 99, 12),
    attackModifier: clampInt(raw.attackModifier, -50, 100, 0),
    damageFormula: typeof raw.damageFormula === 'string' && raw.damageFormula.trim() ? raw.damageFormula.trim() : '1d8+2',
    ...optionalRichFields(raw),
  }
}

export function hasMigratedEnemyLibrary(storage: Storage, roomId: string): boolean {
  try {
    return storage.getItem(migratedStorageKey(roomId)) === '1'
  } catch {
    return false
  }
}

export function markMigratedEnemyLibrary(storage: Storage, roomId: string): void {
  try {
    storage.setItem(migratedStorageKey(roomId), '1')
  } catch {
    /* ignore quota errors */
  }
}

export function loadEnemyLibrary(storage: Storage): EnemyTemplate[] {
  try {
    const raw = storage.getItem(LIBRARY_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map(sanitizeTemplate).filter((x): x is EnemyTemplate => x !== null)
  } catch {
    return []
  }
}

export function saveEnemyLibrary(storage: Storage, items: EnemyTemplate[]): void {
  try {
    storage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(items))
  } catch {
    /* ignore quota errors */
  }
}

export function loadEnemyHand(storage: Storage, roomId: string): EnemyHandCard[] {
  try {
    const raw = storage.getItem(handStorageKey(roomId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map(sanitizeHandCard).filter((x): x is EnemyHandCard => x !== null)
  } catch {
    return []
  }
}

export function saveEnemyHand(storage: Storage, roomId: string, items: EnemyHandCard[]): void {
  try {
    storage.setItem(handStorageKey(roomId), JSON.stringify(items))
  } catch {
    /* ignore quota errors */
  }
}

/**
 * Generates a distinct name with #N suffix when needed.
 * - alwaysNumber=false: keeps baseName if unused, otherwise appends #2, #3, ...
 * - alwaysNumber=true (for duplicate action): strips existing #N and picks the next available #2, #3, ...
 */
export function nextNumberedName(rawName: string, existingNames: string[], alwaysNumber = false): string {
  const trimmed = rawName.trim()
  const base = trimmed.replace(/\s*#\d+$/, '').trim() || trimmed
  const used = new Set(existingNames.map(n => n.trim()))

  if (!alwaysNumber && !used.has(trimmed)) {
    return trimmed
  }

  let index = 2
  while (used.has(`${base} #${index}`)) {
    index += 1
  }
  return `${base} #${index}`
}

export function createHandCardFromTemplate(template: EnemyTemplate, existingNames: string[]): EnemyHandCard {
  return {
    instanceId: crypto.randomUUID(),
    templateId: template.id,
    name: nextNumberedName(template.name, existingNames, false),
    hpMax: template.hpMax,
    hpMarked: 0,
    stressMax: template.stressMax,
    stressMarked: 0,
    majorThreshold: template.majorThreshold,
    severeThreshold: template.severeThreshold,
    difficulty: template.difficulty,
    attackModifier: template.attackModifier,
    damageFormula: template.damageFormula,
    ...(template.subtitle ? { subtitle: template.subtitle } : {}),
    ...(template.tier ? { tier: template.tier } : {}),
    ...(template.enemyType ? { enemyType: template.enemyType } : {}),
    ...(template.description ? { description: template.description } : {}),
    ...(template.motives ? { motives: template.motives } : {}),
    ...(template.attackWeapon ? { attackWeapon: template.attackWeapon } : {}),
    ...(template.attackRange ? { attackRange: template.attackRange } : {}),
    ...(template.attackDamageType ? { attackDamageType: template.attackDamageType } : {}),
    ...(template.experiences ? { experiences: template.experiences } : {}),
    ...(template.features?.length ? { features: template.features.map(item => ({ ...item })) } : {}),
    ...(template.source ? { source: template.source } : {}),
    ...(template.sourceId ? { sourceId: template.sourceId } : {}),
  }
}
