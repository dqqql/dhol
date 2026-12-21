import type { MutationCommand, RoomServerMessage, SyncRequest, VfxPlayRequest } from '@dhgc/shared/desktop'

export type ConnectionStatus = 'disconnected' | 'connecting' | 'synchronizing' | 'ready' | 'reconnecting' | 'expired'
export type RoomSocket = Pick<WebSocket, 'readyState' | 'onopen' | 'onmessage' | 'onclose' | 'onerror' | 'send' | 'close'>
export interface RoomClientOptions {
  roomId: string
  websocketUrl: string
  socketFactory?: (url: string) => RoomSocket
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void
  visibilityTarget?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>
  windowTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'>
  random?: () => number
  now?: () => number
  pendingIds: () => string[]
  afterSeq: () => number
  onMessage: (message: RoomServerMessage) => void
  onStatus: (status: ConnectionStatus, reason?: string) => void
}

const HEARTBEAT_BASE_MS = 15_000
const HEARTBEAT_JITTER_MS = 2_000
const PONG_TIMEOUT_MS = 6_000
const RECONNECT_BASE_MS = 500
const RECONNECT_MAX_MS = 10_000
const FAST_RECONNECT_JITTER_MS = 150

export class RoomClient {
  private socket: RoomSocket | null = null
  private status: ConnectionStatus = 'disconnected'
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private pingTimer: ReturnType<typeof setTimeout> | null = null
  private pongTimer: ReturnType<typeof setTimeout> | null = null
  private awaitingPong = false
  private syncInFlight = false
  private lastActivityAt = 0
  private generation = 0
  private attempt = 0
  private destroyed = false
  private readonly factory: (url: string) => RoomSocket
  private readonly setTimer: NonNullable<RoomClientOptions['setTimer']>
  private readonly clearTimer: NonNullable<RoomClientOptions['clearTimer']>
  private readonly random: () => number
  private readonly now: () => number
  private readonly windowTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'>
  private readonly options: RoomClientOptions
  constructor(options: RoomClientOptions) {
    this.options = options
    this.factory = options.socketFactory ?? (url => new WebSocket(url))
    this.setTimer = options.setTimer ?? ((callback, ms) => globalThis.setTimeout(callback, ms))
    this.clearTimer = options.clearTimer ?? (handle => globalThis.clearTimeout(handle))
    this.random = options.random ?? Math.random
    this.now = options.now ?? Date.now
    this.windowTarget = options.windowTarget ?? (typeof window !== 'undefined' ? window : undefined)
    options.visibilityTarget?.addEventListener('visibilitychange', this.onForeground)
    this.windowTarget?.addEventListener('online', this.onForeground)
    this.windowTarget?.addEventListener('offline', this.onOffline)
    this.windowTarget?.addEventListener('pageshow', this.onForeground)
  }
  get connectionStatus(): ConnectionStatus { return this.status }
  get lastActivityTimestamp(): number { return this.lastActivityAt }
  private update(status: ConnectionStatus, reason?: string): void {
    this.status = status
    this.options.onStatus(status, reason)
  }
  private clearHeartbeat(): void {
    if (this.pingTimer) { this.clearTimer(this.pingTimer); this.pingTimer = null }
    if (this.pongTimer) { this.clearTimer(this.pongTimer); this.pongTimer = null }
    this.awaitingPong = false
  }
  private clearRetry(): void {
    if (this.retryTimer) { this.clearTimer(this.retryTimer); this.retryTimer = null }
  }
  private schedulePing(gen: number): void {
    if (this.destroyed || this.generation !== gen || !this.socket || this.socket.readyState !== 1) return
    if (this.pingTimer) { this.clearTimer(this.pingTimer); this.pingTimer = null }
    const delay = Math.round(HEARTBEAT_BASE_MS + (this.random() * 2 - 1) * HEARTBEAT_JITTER_MS)
    this.pingTimer = this.setTimer(() => {
      this.pingTimer = null
      this.sendPing(gen)
    }, delay)
  }
  private sendPing(gen: number): void {
    if (this.destroyed || this.generation !== gen || !this.socket || this.socket.readyState !== 1 || this.awaitingPong) return
    if (this.pingTimer) { this.clearTimer(this.pingTimer); this.pingTimer = null }
    try { this.socket.send('ping') }
    catch { this.closeHalfOpen(gen, '连接无响应', true); return }
    this.awaitingPong = true
    this.pongTimer = this.setTimer(() => {
      this.pongTimer = null
      if (!this.destroyed && this.generation === gen && this.awaitingPong) {
        this.closeHalfOpen(gen, '连接无响应', true)
      }
    }, PONG_TIMEOUT_MS)
  }
  private closeHalfOpen(gen: number, reason: string, fastReconnect: boolean): void {
    if (this.destroyed || this.generation !== gen) return
    this.clearHeartbeat()
    this.syncInFlight = false
    const socket = this.socket
    this.socket = null
    if (socket) {
      socket.onopen = null; socket.onmessage = null; socket.onclose = null; socket.onerror = null
      try { socket.close(4000, reason) } catch { /* ignore already-closed socket */ }
    }
    this.update('reconnecting', reason)
    this.scheduleReconnect(fastReconnect)
  }
  connect(): void {
    if (this.destroyed || this.socket || this.status === 'expired') return
    this.clearRetry()
    this.clearHeartbeat()
    this.syncInFlight = false
    const gen = ++this.generation
    this.update(this.attempt ? 'reconnecting' : 'connecting')
    let socket: RoomSocket
    try { socket = this.factory(this.options.websocketUrl) }
    catch { this.update('reconnecting', '网络连接失败'); this.scheduleReconnect(); return }
    this.socket = socket
    socket.onopen = () => {
      if (this.socket !== socket || this.generation !== gen || this.destroyed) return
      this.lastActivityAt = this.now()
      this.update('synchronizing')
      this.sync(true)
      this.schedulePing(gen)
    }
    socket.onmessage = event => {
      if (this.socket !== socket || this.generation !== gen || this.destroyed) return
      this.lastActivityAt = this.now()
      if (this.pongTimer) { this.clearTimer(this.pongTimer); this.pongTimer = null }
      this.awaitingPong = false
      this.schedulePing(gen)
      if (event.data === 'pong') return
      try {
        const message = JSON.parse(event.data)
        if (message.type === 'seat.evicted') {
          this.clearHeartbeat(); this.clearRetry()
          this.update('expired', 'SEAT_EVICTED')
          socket.close(4003, 'SEAT_EVICTED')
          return
        }
        this.options.onMessage(message as RoomServerMessage)
      }
      catch { this.update('synchronizing', '服务器消息无效'); this.sync(true) }
    }
    socket.onclose = event => {
      if (this.socket !== socket || this.generation !== gen || this.destroyed) return
      this.clearHeartbeat()
      this.syncInFlight = false
      this.socket = null
      if (event.code === 4003 || event.code === 4004 || event.code === 1008 || /expired|retired/i.test(event.reason)) { this.update('expired', event.reason); return }
      this.update('reconnecting', event.reason || '连接中断')
      this.scheduleReconnect()
    }
    socket.onerror = () => {
      if (this.socket === socket && this.generation === gen && !this.destroyed) {
        this.update('reconnecting', '网络连接失败')
      }
    }
  }
  private scheduleReconnect(fast = false): void {
    if (this.retryTimer || this.destroyed || this.status === 'expired') return
    let delay: number
    if (fast) {
      delay = Math.floor(this.random() * FAST_RECONNECT_JITTER_MS)
    } else {
      const base = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** Math.min(5, this.attempt++))
      delay = Math.min(RECONNECT_MAX_MS, Math.round(base * (0.85 + this.random() * 0.3)))
    }
    this.retryTimer = this.setTimer(() => { this.retryTimer = null; this.connect() }, delay)
  }
  sync(force = false): boolean {
    if (!this.socket || this.socket.readyState !== 1 || this.destroyed) return false
    if (this.syncInFlight && !force) return false
    // A background reconciliation uses the existing healthy socket; it is not a reconnect.
    if (this.status !== 'ready') this.update('synchronizing')
    const request: SyncRequest = { type: 'room.sync', protocolVersion: 2, afterSeq: this.options.afterSeq(), pendingRequestIds: this.options.pendingIds().slice(0, 256), mapEvents: true }
    try {
      this.socket.send(JSON.stringify(request))
      this.syncInFlight = true
      return true
    } catch {
      this.closeHalfOpen(this.generation, '同步发送失败', true)
      return false
    }
  }
  syncSettled(): void { this.syncInFlight = false }
  ready(): void {
    if (this.destroyed || !this.socket || this.socket.readyState !== 1) return
    this.syncInFlight = false
    this.attempt = 0
    this.update('ready')
  }
  send(command: MutationCommand | VfxPlayRequest): boolean {
    if (this.status !== 'ready' || !this.socket || this.socket.readyState !== 1) return false
    try { this.socket.send(JSON.stringify(command)); return true }
    catch { return false }
  }
  private onForeground = (): void => {
    if (this.destroyed || this.status === 'expired') return
    if (this.options.visibilityTarget && this.options.visibilityTarget.visibilityState === 'hidden') return
    if (!this.socket || this.socket.readyState !== 1) {
      this.clearRetry()
      this.attempt = 0
      this.scheduleReconnect(true)
      return
    }
    this.sendPing(this.generation)
  }
  private onOffline = (): void => {
    if (this.destroyed || this.status === 'expired') return
    if (this.socket) this.closeHalfOpen(this.generation, '网络已断开', false)
  }
  destroy(): void {
    this.destroyed = true
    this.generation++
    this.options.visibilityTarget?.removeEventListener('visibilitychange', this.onForeground)
    this.windowTarget?.removeEventListener('online', this.onForeground)
    this.windowTarget?.removeEventListener('offline', this.onOffline)
    this.windowTarget?.removeEventListener('pageshow', this.onForeground)
    this.clearRetry()
    this.clearHeartbeat()
    this.syncInFlight = false
    const socket = this.socket
    this.socket = null
    if (socket) { socket.onopen = null; socket.onmessage = null; socket.onclose = null; socket.onerror = null; socket.close(1000, 'Room changed') }
    this.update('disconnected')
  }
}
