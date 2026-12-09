export interface HistoryRoomItem {
  code: string
  name: string
  lastJoinedAt: number
}

const NICKNAME_KEY = 'dhol:desktop:v2:nickname'
const ROOM_HISTORY_KEY = 'dhol:desktop:v2:room_history'
const MAX_HISTORY_PER_NICKNAME = 16
const OWNER_KEY_PREFIX = 'dhol:desktop:v2:owner:'
const OWNER_CODE_PREFIX = 'dhol:desktop:v2:owner-code:'

export function getRoomOwnerKey(roomId: string, storage: Storage | null = getStorage()): string | null {
  if (!storage) return null
  try {
    const key = storage.getItem(`${OWNER_KEY_PREFIX}${roomId}`)
    return key && /^[a-f0-9]{64}$/.test(key) ? key : null
  } catch { return null }
}

export function getRoomOwnerKeyByCode(inviteCode: string, storage: Storage | null = getStorage()): string | null {
  if (!storage) return null
  try {
    const key = storage.getItem(`${OWNER_CODE_PREFIX}${inviteCode.trim().toUpperCase()}`)
    return key && /^[a-f0-9]{64}$/.test(key) ? key : null
  } catch { return null }
}

export function saveRoomOwnerKey(roomId: string, key: string, inviteCode?: string, storage: Storage | null = getStorage()): void {
  if (!storage || !roomId || !/^[a-f0-9]{64}$/.test(key)) return
  try {
    storage.setItem(`${OWNER_KEY_PREFIX}${roomId}`, key)
    if (inviteCode?.trim()) storage.setItem(`${OWNER_CODE_PREFIX}${inviteCode.trim().toUpperCase()}`, key)
  } catch { /* storage may be restricted */ }
}

export function clearRoomOwnerKey(roomId: string, inviteCode?: string, storage: Storage | null = getStorage()): void {
  try {
    storage?.removeItem(`${OWNER_KEY_PREFIX}${roomId}`)
    if (inviteCode?.trim()) storage?.removeItem(`${OWNER_CODE_PREFIX}${inviteCode.trim().toUpperCase()}`)
  } catch { /* storage may be restricted */ }
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage
    }
  } catch {
    /* storage may be restricted */
  }
  return null
}

export function getSavedNickname(storage: Storage | null = getStorage()): string {
  if (!storage) return ''
  try {
    const direct = storage.getItem(NICKNAME_KEY)
    if (direct && typeof direct === 'string') {
      const trimmed = direct.trim()
      if (trimmed && trimmed !== 'null' && trimmed !== 'undefined') return trimmed
    }
    const sessionRaw = storage.getItem('dhol:desktop:v2:session')
    if (sessionRaw && sessionRaw !== 'null') {
      const session = JSON.parse(sessionRaw) as { nickname?: string }
      if (typeof session?.nickname === 'string') {
        const trimmed = session.nickname.trim()
        if (trimmed && trimmed !== 'null') return trimmed
      }
    }
  } catch {
    /* ignore storage errors */
  }
  return ''
}

export function saveSavedNickname(nickname: string, storage: Storage | null = getStorage()): void {
  if (!storage) return
  try {
    const trimmed = nickname.trim()
    if (trimmed) {
      storage.setItem(NICKNAME_KEY, trimmed)
    }
  } catch {
    /* ignore storage errors */
  }
}

export function getRoomHistory(nickname: string, storage: Storage | null = getStorage()): HistoryRoomItem[] {
  if (!storage) return []
  const norm = nickname.trim()
  if (!norm || norm === 'null') return []
  try {
    const raw = storage.getItem(ROOM_HISTORY_KEY)
    if (!raw || raw === 'null') return []
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return []
    const list = parsed[norm]
    if (!Array.isArray(list)) return []
    return list.filter((item): item is HistoryRoomItem =>
      item !== null &&
      typeof item === 'object' &&
      typeof item.code === 'string' &&
      /^[A-Z0-9]{6}$/i.test(item.code) &&
      typeof item.name === 'string'
    ).map(item => ({
      code: item.code.toUpperCase(),
      name: item.name.trim() || '未命名房间',
      lastJoinedAt: typeof item.lastJoinedAt === 'number' ? item.lastJoinedAt : 0
    })).sort((a, b) => b.lastJoinedAt - a.lastJoinedAt)
  } catch {
    return []
  }
}

export function saveRoomHistoryItem(
  nickname: string,
  code: string,
  name: string,
  storage: Storage | null = getStorage()
): void {
  if (!storage) return
  const normNick = nickname.trim()
  const normCode = code.trim().toUpperCase()
  if (!normNick || !/^[A-Z0-9]{6}$/.test(normCode)) return
  const normName = name.trim() || '未命名房间'

  try {
    let map: Record<string, HistoryRoomItem[]> = {}
    const raw = storage.getItem(ROOM_HISTORY_KEY)
    if (raw && raw !== 'null') {
      try {
        const parsed = JSON.parse(raw) as Record<string, HistoryRoomItem[]>
        if (parsed && typeof parsed === 'object') map = parsed
      } catch {
        /* ignore json error */
      }
    }
    const currentList = Array.isArray(map[normNick]) ? map[normNick] : []
    const filtered = currentList.filter(item => item.code !== normCode)
    filtered.unshift({
      code: normCode,
      name: normName,
      lastJoinedAt: Date.now()
    })
    map[normNick] = filtered.slice(0, MAX_HISTORY_PER_NICKNAME)
    storage.setItem(ROOM_HISTORY_KEY, JSON.stringify(map))
  } catch {
    /* ignore storage errors */
  }
}

export function removeRoomHistoryItem(nickname: string, code: string, storage: Storage | null = getStorage()): boolean {
  if (!storage) return false
  const normNick = nickname.trim()
  const normCode = code.trim().toUpperCase()
  if (!normNick || !/^[A-Z0-9]{6}$/.test(normCode)) return false
  try {
    const raw = storage.getItem(ROOM_HISTORY_KEY)
    if (!raw) return false
    const map = JSON.parse(raw) as Record<string, unknown>
    if (!map || typeof map !== 'object' || Array.isArray(map)) return false
    const list = map[normNick]
    if (!Array.isArray(list)) return false
    const remaining = list.filter(item => typeof item?.code !== 'string' || item.code.toUpperCase() !== normCode)
    if (remaining.length === list.length) return false
    if (remaining.length) map[normNick] = remaining
    else delete map[normNick]
    storage.setItem(ROOM_HISTORY_KEY, JSON.stringify(map))
    return true
  } catch {
    return false
  }
}
