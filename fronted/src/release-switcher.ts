// Retry channel checks without dropping the current room session during a transient outage.
export function createReleaseSwitcher(initialId: string, getRoom: () => string,
  select: (code: string) => Promise<{ release: { id: string } }>, reload: () => void) {
  let currentRoom = getRoom()
  let checking = false
  let disposed = false
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let retryDelay = 1000
  const checkRoom = async () => {
    if (currentRoom === getRoom() || checking || disposed) return
    checking = true
    try {
      while (!disposed && currentRoom !== getRoom()) {
        const code = getRoom()
        const next = await select(code)
        if (disposed) return
        if (code !== getRoom()) continue
        currentRoom = code
        retryDelay = 1000
        if (next.release.id !== initialId) { reload(); return }
      }
    } finally { checking = false }
  }
  const check = () => {
    clearTimeout(retryTimer)
    void checkRoom().catch(() => {
      if (disposed) return
      retryTimer = setTimeout(check, retryDelay)
      retryDelay = Math.min(retryDelay * 2, 30_000)
    })
  }
  return { check, dispose: () => { disposed = true; clearTimeout(retryTimer) } }
}
