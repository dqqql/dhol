export interface TableClock { name: string; value: number; total: number }
export interface TableState {
  pin: string
  fear: number
  progress: TableClock
  consequence: TableClock
  updatedAt: number
}
export type TablePatch = { fear?: number; progress?: Partial<TableClock>; consequence?: Partial<TableClock> }
export type TableSession = { role: 'creator' | 'viewer'; state: TableState }

export const validTablePin = (pin: unknown): pin is string => typeof pin === 'string' && /^\d{4}$/.test(pin)

export function newTable(pin: string, updatedAt: number): TableState {
  if (!validTablePin(pin)) throw new RangeError('Invalid PIN')
  return {
    pin, updatedAt, fear: 4,
    progress: { name: '破解封印', total: 6, value: 2 },
    consequence: { name: '古龙苏醒', total: 8, value: 3 },
  }
}

function fields(value: unknown, allowed: string[]): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = Object.keys(value)
  return keys.length > 0 && keys.every(key => allowed.includes(key))
}

function integer(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max
}

// Reject invalid writes atomically. Only an implicit value may be clamped when shrinking a clock.
export function updateTable(state: TableState, patch: unknown, now: number): TableState | null {
  if (!fields(patch, ['fear', 'progress', 'consequence'])) return null
  const next = { ...state, updatedAt: now }
  if ('fear' in patch) {
    if (!integer(patch.fear, 0, 12)) return null
    next.fear = patch.fear
  }
  for (const key of ['progress', 'consequence'] as const) {
    if (!(key in patch)) continue
    const delta = patch[key]
    if (!fields(delta, ['total', 'name', 'value'])) return null
    const { total = state[key].total, name = state[key].name } = delta
    if (!integer(total, 3, 12) || typeof name !== 'string' || name.length > 12) return null
    const { value = Math.min(state[key].value, total) } = delta
    if (!integer(value, 0, total)) return null
    next[key] = { total, name, value }
  }
  return next
}
