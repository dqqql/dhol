import type { RoomLogEntry } from './room-v2-model'

export const ROOM_NOTICE_KINDS = [
  'combat.enemyAttack',
  'action.executed',
  'action.cancelled',
  'combat.enemyDefeated',
  'combat.damageResolved',
  'action.interactionPrompted',
  'action.interactionResolved',
  'dice.rolled',
  'dice.historyCleared',
  'character.replaced',
  'character.deleted',
  'character.ownerChanged',
  'character.actionsChanged',
  'character.resourceChanged',
  'character.restAction',
  'room.fearChanged',
  'room.automationChanged',
  'room.gmChanged',
  'room.xcardChanged',
  'room.pollResolved',
  'room.sceneChanged',
  'room.restChanged',
  'clock.changed',
  'clock.deleted',
  'status.changed',
  'status.triggered',
  'statusDef.changed',
  'map.spotlightChanged',
  'map.overlayChanged',
  'map.tokenChanged',
  'map.tokenDeleted',
  'map.strokeChanged',
  'room.batched',
  'narrative.broadcast',
] as const

export type RoomNoticeKind = (typeof ROOM_NOTICE_KINDS)[number]

export const ROOM_NOTICE_TONES = ['info', 'hit', 'crit', 'miss', 'warn'] as const
export type RoomNoticeTone = (typeof ROOM_NOTICE_TONES)[number]

export const ROOM_NOTICE_CATEGORIES = ['战斗', '行动', '掷骰', '资源', '状态', '倒计时', '地图', '角色', '房间', '叙事'] as const
export type RoomNoticeCategory = (typeof ROOM_NOTICE_CATEGORIES)[number]

export interface RoomNoticeStep {
  label?: string
  value: string
}

export interface RoomNoticePayload {
  kind: RoomNoticeKind
  actor: string
  action: string
  target?: string
  result?: string
  tone?: RoomNoticeTone
  category?: RoomNoticeCategory
  steps?: RoomNoticeStep[]
}

export interface TopToastPayload {
  actor: string
  action: string
  result: string
  tone: RoomNoticeTone
}

export interface FormattedRoomLog {
  structured: boolean
  category?: RoomNoticeCategory
  actor: string
  action?: string
  target?: string
  result?: string
  tone?: RoomNoticeTone
  steps?: RoomNoticeStep[]
  fallbackText: string
}

export interface RoomNoticeRegistryEntry {
  category: RoomNoticeCategory
  defaultTone?: RoomNoticeTone
  toast: false | ((notice: RoomNoticePayload, entry: RoomLogEntry) => TopToastPayload | null)
}

const ROOM_NOTICE_KIND_SET = new Set<string>(ROOM_NOTICE_KINDS)
const ROOM_NOTICE_TONE_SET = new Set<string>(ROOM_NOTICE_TONES)
const ROOM_NOTICE_CATEGORY_SET = new Set<string>(ROOM_NOTICE_CATEGORIES)

export function isRoomNoticeKind(value: unknown): value is RoomNoticeKind {
  return typeof value === 'string' && ROOM_NOTICE_KIND_SET.has(value)
}

export function isRoomNoticeTone(value: unknown): value is RoomNoticeTone {
  return typeof value === 'string' && ROOM_NOTICE_TONE_SET.has(value)
}

export function isRoomNoticeCategory(value: unknown): value is RoomNoticeCategory {
  return typeof value === 'string' && ROOM_NOTICE_CATEGORY_SET.has(value)
}

/**
 * 房间提示统一注册表（单一事实源）：
 * - 模板 A（主面板房间记录）：所有 kind 共享结构化字段与分类映射。
 * - 模板 B（顶部 Toast 三要素）：默认仅开启 combat.enemyAttack / action.executed / action.cancelled。
 *   后续如需给其他事件开启顶部 Toast，只需把对应 kind 的 toast 从 false 改为三要素映射函数即可。
 */
export const ROOM_NOTICE_REGISTRY: Record<RoomNoticeKind, RoomNoticeRegistryEntry> = {
  'combat.enemyAttack': {
    category: '战斗',
    defaultTone: 'hit',
    toast: notice => ({
      actor: notice.actor,
      action: notice.target ? `${notice.action} ${notice.target}` : notice.action,
      result: notice.result ?? '已结算',
      tone: notice.tone ?? 'hit',
    }),
  },
  'action.executed': {
    category: '行动',
    defaultTone: 'hit',
    toast: notice => ({
      actor: notice.actor,
      action: notice.target ? `${notice.action} → ${notice.target}` : notice.action,
      result: notice.result ?? '已执行',
      tone: notice.tone ?? 'hit',
    }),
  },
  'action.cancelled': {
    category: '行动',
    defaultTone: 'warn',
    toast: notice => ({
      actor: notice.actor,
      action: notice.action,
      result: notice.result ?? '行动已取消',
      tone: notice.tone ?? 'warn',
    }),
  },
  'combat.enemyDefeated': { category: '战斗', defaultTone: 'info', toast: false },
  'combat.damageResolved': { category: '战斗', defaultTone: 'info', toast: false },
  'action.interactionPrompted': { category: '行动', defaultTone: 'info', toast: false },
  'action.interactionResolved': { category: '行动', defaultTone: 'info', toast: false },
  'dice.rolled': { category: '掷骰', defaultTone: 'info', toast: false },
  'dice.historyCleared': { category: '掷骰', defaultTone: 'info', toast: false },
  'character.replaced': { category: '角色', defaultTone: 'info', toast: false },
  'character.deleted': { category: '角色', defaultTone: 'warn', toast: false },
  'character.ownerChanged': { category: '角色', defaultTone: 'info', toast: false },
  'character.actionsChanged': { category: '角色', defaultTone: 'info', toast: false },
  'character.resourceChanged': { category: '资源', defaultTone: 'info', toast: false },
  'character.restAction': { category: '资源', defaultTone: 'info', toast: false },
  'room.fearChanged': { category: '房间', defaultTone: 'info', toast: false },
  'room.automationChanged': { category: '房间', defaultTone: 'info', toast: false },
  'room.gmChanged': { category: '房间', defaultTone: 'info', toast: false },
  'room.xcardChanged': { category: '房间', defaultTone: 'warn', toast: false },
  'room.pollResolved': { category: '房间', defaultTone: 'info', toast: false },
  'room.sceneChanged': { category: '房间', defaultTone: 'info', toast: false },
  'room.restChanged': {
    category: '房间',
    defaultTone: 'info',
    toast: notice => (notice.action === '开始短休' || notice.action === '开始长休'
      ? {
          actor: notice.actor,
          action: notice.action,
          result: notice.result ?? notice.action,
          tone: notice.tone ?? 'info',
        }
      : null),
  },
  'clock.changed': { category: '倒计时', defaultTone: 'info', toast: false },
  'clock.deleted': { category: '倒计时', defaultTone: 'warn', toast: false },
  'status.changed': { category: '状态', defaultTone: 'info', toast: false },
  'status.triggered': { category: '状态', defaultTone: 'info', toast: false },
  'statusDef.changed': { category: '状态', defaultTone: 'info', toast: false },
  'map.spotlightChanged': { category: '地图', defaultTone: 'info', toast: false },
  'map.overlayChanged': { category: '地图', defaultTone: 'info', toast: false },
  'map.tokenChanged': { category: '地图', defaultTone: 'info', toast: false },
  'map.tokenDeleted': { category: '地图', defaultTone: 'warn', toast: false },
  'map.strokeChanged': { category: '地图', defaultTone: 'info', toast: false },
  'room.batched': { category: '行动', defaultTone: 'info', toast: false },
  'narrative.broadcast': { category: '叙事', defaultTone: 'info', toast: false },
}

export function formatNoticeFallbackText(notice: RoomNoticePayload): string {
  const targetPart = notice.target ? ` → ${notice.target}` : ''
  const resultPart = notice.result ? `：${notice.result}` : ''
  const stepParts = (notice.steps ?? [])
    .map(step => (step.label ? `${step.label}：${step.value}` : step.value).trim())
    .filter(Boolean)
  const detailPart = stepParts.length > 0 ? `（${stepParts.join(' · ')}）` : ''
  return `${notice.actor} ${notice.action}${targetPart}${resultPart}${detailPart}`.trim()
}

export function deduplicateLogSubject(actorName: string, text: string): string {
  const cleanText = text.trim()
  const cleanActor = actorName.trim()
  if (!cleanActor) return cleanText
  if (!cleanText) return cleanActor
  if (cleanText.startsWith(cleanActor) || cleanText.startsWith(`【${cleanActor}】`)) {
    return cleanText
  }
  return `${cleanActor}：${cleanText}`
}

export function formatRoomLogEntry(entry: RoomLogEntry): FormattedRoomLog {
  const notice = entry.notice
  if (notice) {
    const def = ROOM_NOTICE_REGISTRY[notice.kind]
    const steps = notice.steps?.filter(step => step.value.trim().length > 0)
    return {
      structured: true,
      category: notice.category ?? def?.category,
      actor: notice.actor,
      action: notice.action,
      target: notice.target,
      result: notice.result,
      tone: notice.tone ?? def?.defaultTone ?? 'info',
      steps: steps && steps.length > 0 ? steps : undefined,
      fallbackText: entry.text?.trim() || formatNoticeFallbackText(notice),
    }
  }
  return {
    structured: false,
    category: isRoomNoticeCategory(entry.tag) ? entry.tag : undefined,
    actor: entry.actorName,
    fallbackText: deduplicateLogSubject(entry.actorName, entry.text),
  }
}

export function resolveTopToast(entry: RoomLogEntry): TopToastPayload | null {
  const notice = entry.notice
  if (!notice) return null
  const def = ROOM_NOTICE_REGISTRY[notice.kind]
  if (!def || def.toast === false) return null
  return def.toast(notice, entry)
}

export function validateRoomNoticePayload(value: unknown): RoomNoticePayload {
  const invalid = (): never => { throw new Error('INVALID_COMMAND') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  const raw = value as Record<string, unknown>
  if (!isRoomNoticeKind(raw.kind)) return invalid()
  if (typeof raw.actor !== 'string' || !raw.actor.trim() || raw.actor.trim().length > 80) return invalid()
  if (typeof raw.action !== 'string' || !raw.action.trim() || raw.action.trim().length > 80) return invalid()
  if (raw.target !== undefined && (typeof raw.target !== 'string' || raw.target.trim().length > 120)) return invalid()
  if (raw.result !== undefined && (typeof raw.result !== 'string' || raw.result.trim().length > 200)) return invalid()
  if (raw.tone !== undefined && !isRoomNoticeTone(raw.tone)) return invalid()
  if (raw.category !== undefined && !isRoomNoticeCategory(raw.category)) return invalid()

  let steps: RoomNoticeStep[] | undefined
  if (raw.steps !== undefined) {
    if (!Array.isArray(raw.steps) || raw.steps.length > 12) return invalid()
    steps = raw.steps.map(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return invalid()
      const step = item as Record<string, unknown>
      if (typeof step.value !== 'string' || !step.value.trim() || step.value.trim().length > 240) return invalid()
      if (step.label !== undefined && (typeof step.label !== 'string' || step.label.trim().length > 24)) return invalid()
      const label = typeof step.label === 'string' && step.label.trim() ? step.label.trim() : undefined
      return { ...(label ? { label } : {}), value: step.value.trim() }
    })
  }

  const target = typeof raw.target === 'string' && raw.target.trim() ? raw.target.trim() : undefined
  const result = typeof raw.result === 'string' && raw.result.trim() ? raw.result.trim() : undefined
  return {
    kind: raw.kind,
    actor: raw.actor.trim(),
    action: raw.action.trim(),
    ...(target ? { target } : {}),
    ...(result ? { result } : {}),
    ...(raw.tone !== undefined ? { tone: raw.tone } : {}),
    ...(raw.category !== undefined ? { category: raw.category } : {}),
    ...(steps && steps.length > 0 ? { steps } : {}),
  }
}
