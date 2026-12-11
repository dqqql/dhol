import { describe, expect, it } from 'vitest'
import { RoomClient, type RoomSocket } from '../desktop/sync/room-client'

function fakeSocket() {
  const sent: unknown[] = []
  let closed = false
  const socket = {
    get readyState() { return closed ? 3 : 1 },
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    send: (value: string) => { sent.push(value === 'ping' ? 'ping' : JSON.parse(value)) },
    close: () => { closed = true },
  } as RoomSocket
  return { socket, sent, isClosed: () => closed }
}

function fakeTimers() {
  let nextId = 1
  const scheduled = new Map<number, { callback: () => void; ms: number }>()
  return {
    scheduled,
    setTimer: (callback: () => void, ms: number) => {
      const id = nextId++
      scheduled.set(id, { callback, ms })
      return id as unknown as ReturnType<typeof setTimeout>
    },
    clearTimer: (handle: ReturnType<typeof setTimeout>) => {
      scheduled.delete(handle as unknown as number)
    },
    runNext: () => {
      const first = scheduled.entries().next()
      if (first.done) throw new Error('No timer scheduled')
      const [id, entry] = first.value
      scheduled.delete(id)
      entry.callback()
      return entry.ms
    },
  }
}

describe('Room V2 client', () => {
  it('waits for snapshot before allowing commands and retries the same pending ID after reconnect', () => {
    const sockets = [fakeSocket(), fakeSocket()]
    let nextSocket = 0
    const statuses: string[] = []
    const timers = fakeTimers()
    const client = new RoomClient({
      roomId: 'room-a', websocketUrl: 'ws://room-a', socketFactory: () => sockets[nextSocket++].socket,
      setTimer: timers.setTimer, clearTimer: timers.clearTimer, random: () => 0.5,
      pendingIds: () => ['same-request-id'], afterSeq: () => 3,
      onMessage: () => undefined, onStatus: status => { statuses.push(status) },
    })
    client.connect()
    const first = sockets[0]
    expect(client.send({ type: 'room.adjustFear', protocolVersion: 2, requestId: 'new', delta: 1 })).toBe(false)
    first.socket.onopen?.call(first.socket as WebSocket, new Event('open'))
    expect(first.sent[0]).toMatchObject({ type: 'room.sync', afterSeq: 3, pendingRequestIds: ['same-request-id'] })
    client.ready()
    first.socket.onclose?.call(first.socket as WebSocket, { code: 1006, reason: 'network' } as CloseEvent)
    expect(client.connectionStatus).toBe('reconnecting')
    timers.runNext()
    const second = sockets[1]
    second.socket.onopen?.call(second.socket as WebSocket, new Event('open'))
    expect(second.sent[0]).toMatchObject({ pendingRequestIds: ['same-request-id'] })
    expect(statuses).toContain('synchronizing')
    client.destroy()
  })

  it('stops reconnecting after an expired room close', () => {
    const { socket } = fakeSocket()
    const timers = fakeTimers()
    const client = new RoomClient({
      roomId: 'room-a', websocketUrl: 'ws://room-a', socketFactory: () => socket,
      setTimer: timers.setTimer, clearTimer: timers.clearTimer, pendingIds: () => [], afterSeq: () => 0,
      onMessage: () => undefined, onStatus: () => undefined,
    })
    client.connect()
    socket.onclose?.call(socket as WebSocket, { code: 1008, reason: 'Room expired' } as CloseEvent)
    expect(client.connectionStatus).toBe('expired')
    expect(timers.scheduled.size).toBe(0)
    client.destroy()
  })

  it('keeps a healthy socket connected during background reconciliation and deduplicates in-flight syncs', () => {
    const { socket, sent } = fakeSocket()
    const timers = fakeTimers()
    const statuses: string[] = []
    const client = new RoomClient({
      roomId: 'room-a', websocketUrl: 'ws://room-a', socketFactory: () => socket,
      setTimer: timers.setTimer, clearTimer: timers.clearTimer,
      pendingIds: () => [], afterSeq: () => 4, onMessage: () => undefined, onStatus: status => { statuses.push(status) },
    })
    client.connect()
    socket.onopen?.call(socket as WebSocket, new Event('open'))
    client.ready()
    const statusCount = statuses.length
    expect(client.sync()).toBe(true)
    expect(client.sync()).toBe(false)
    expect(client.connectionStatus).toBe('ready')
    expect(statuses).toHaveLength(statusCount)
    expect(sent.filter(item => typeof item === 'object')).toHaveLength(2)
    expect(sent.at(-1)).toMatchObject({ type: 'room.sync', afterSeq: 4 })
    client.syncSettled()
    expect(client.sync()).toBe(true)
    client.destroy()
  })

  it('sends 15s keepalive pings, handles pong without JSON parsing, and closes half-open sockets after 6s timeout', () => {
    const sockets = [fakeSocket(), fakeSocket()]
    let nextSocket = 0
    const timers = fakeTimers()
    const messages: unknown[] = []
    let clock = 1_000
    const client = new RoomClient({
      roomId: 'room-a', websocketUrl: 'ws://room-a', socketFactory: () => sockets[nextSocket++].socket,
      setTimer: timers.setTimer, clearTimer: timers.clearTimer, random: () => 0.5, now: () => clock,
      pendingIds: () => [], afterSeq: () => 2,
      onMessage: msg => { messages.push(msg) }, onStatus: () => undefined,
    })
    client.connect()
    sockets[0].socket.onopen?.call(sockets[0].socket as WebSocket, new Event('open'))
    client.ready()

    // Heartbeat scheduled at 15s (random = 0.5 -> zero jitter)
    expect(timers.runNext()).toBe(15_000)
    expect(sockets[0].sent.at(-1)).toBe('ping')

    // Receiving plain-text pong refreshes activity and cancels pong timeout
    clock = 16_500
    sockets[0].socket.onmessage?.call(sockets[0].socket as WebSocket, { data: 'pong' } as MessageEvent)
    expect(client.lastActivityTimestamp).toBe(16_500)
    expect(messages).toHaveLength(0)

    // Next ping gets no pong -> 6s timeout closes half-open socket and schedules fast reconnect (<=150ms)
    expect(timers.runNext()).toBe(15_000)
    expect(sockets[0].sent.at(-1)).toBe('ping')
    expect(timers.runNext()).toBe(6_000)
    expect(sockets[0].isClosed()).toBe(true)
    expect(client.connectionStatus).toBe('reconnecting')
    const fastDelay = timers.runNext()
    expect(fastDelay).toBeLessThan(150)
    expect(nextSocket).toBe(2)
    client.destroy()
  })

  it('probes open links with ping on foreground return and reconnects immediately on online when disconnected', () => {
    const sockets = [fakeSocket(), fakeSocket()]
    let nextSocket = 0
    const timers = fakeTimers()
    const docListeners = new Map<string, () => void>()
    const winListeners = new Map<string, () => void>()
    const visibilityTarget = {
      visibilityState: 'visible' as DocumentVisibilityState,
      addEventListener: (type: string, fn: EventListenerOrEventListenerObject) => { docListeners.set(type, fn as () => void) },
      removeEventListener: (type: string) => { docListeners.delete(type) },
    }
    const windowTarget = {
      addEventListener: (type: string, fn: EventListenerOrEventListenerObject) => { winListeners.set(type, fn as () => void) },
      removeEventListener: (type: string) => { winListeners.delete(type) },
    }
    const client = new RoomClient({
      roomId: 'room-a', websocketUrl: 'ws://room-a', socketFactory: () => sockets[nextSocket++].socket,
      setTimer: timers.setTimer, clearTimer: timers.clearTimer, random: () => 0.5,
      visibilityTarget, windowTarget,
      pendingIds: () => [], afterSeq: () => 5, onMessage: () => undefined, onStatus: () => undefined,
    })
    client.connect()
    sockets[0].socket.onopen?.call(sockets[0].socket as WebSocket, new Event('open'))
    client.ready()

    // Foreground visibilitychange probes with ping rather than sending a full room.sync
    const syncCountBefore = sockets[0].sent.filter(item => typeof item === 'object').length
    docListeners.get('visibilitychange')?.()
    expect(sockets[0].sent.at(-1)).toBe('ping')
    expect(sockets[0].sent.filter(item => typeof item === 'object')).toHaveLength(syncCountBefore)

    // Going offline closes socket; coming back online schedules fast 0-150ms reconnect
    winListeners.get('offline')?.()
    expect(sockets[0].isClosed()).toBe(true)
    expect(client.connectionStatus).toBe('reconnecting')
    winListeners.get('online')?.()
    const delay = timers.runNext()
    expect(delay).toBeLessThan(150)
    expect(nextSocket).toBe(2)
    client.destroy()
  })
})
