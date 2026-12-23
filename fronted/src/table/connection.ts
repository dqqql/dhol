import type { TablePatch, TableSession, TableState } from '@dhgc/shared/desktop'
import { apiBase } from '../desktop/desktop-api'

function tokenFor(pin: string) {
  const key = 'dhol:table:token:' + pin
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  const token = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  try {
    const saved = localStorage.getItem(key)
    if (saved && /^[a-f0-9]{32}$/.test(saved)) return saved
    localStorage.setItem(key, token)
  } catch { /* Private browsing may disable persistent identity. */ }
  return token
}

export async function enterTable(pin: string, signal: AbortSignal, receive: (session: TableSession) => void, leave: () => void) {
  const clientToken = tokenFor(pin)
  const base = apiBase() + '/api/v2/table/' + pin
  const response = await fetch(base + '/enter', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientToken }), signal,
  })
  if (!response.ok) throw new Error('Table unavailable')
  const initial: TableSession = await response.json()
  signal.throwIfAborted()
  const url = new URL(base + '/ws')
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('token', clientToken)
  let role = initial.role
  let socket: WebSocket
  let timer: number | undefined
  let delay = 500
  let ready = false
  // Absolute field edits are idempotent. Replay unacknowledged edits after reconnect.
  const queue: TablePatch[] = []
  function flush() {
    if (ready && queue.length && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(queue[0]))
    }
  }
  function connect() {
    if (signal.aborted) return
    socket = new WebSocket(url)
    socket.onmessage = event => {
      if (signal.aborted) return
      const msg = JSON.parse(event.data) as { state: TableState; role?: TableSession['role']; ack?: boolean }
      if (msg.role) {
        role = msg.role
        ready = true
        delay = 500
        if (role === 'viewer') queue.length = 0
      }
      if (msg.ack) queue.shift()
      if (!queue.length) receive({ state: msg.state, role })
      else if (msg.role || msg.ack) flush()
    }
    socket.onclose = event => {
      ready = false
      if (signal.aborted) return
      if ([4001, 4002, 4003].includes(event.code)) return leave()
      timer = window.setTimeout(connect, delay)
      delay = Math.min(delay * 2, 10000)
    }
  }
  signal.addEventListener('abort', () => {
    window.clearTimeout(timer)
    socket?.close()
  }, { once: true })
  connect()
  return {
    initial,
    send(patch: TablePatch) {
      if (role !== 'creator' || signal.aborted) return
      queue.push(patch)
      if (queue.length === 1) flush()
    },
  }
}
