import { removeStatusStacks, fitMapToken, mergeRoomAutomation, mergeRoomPermissions, normalizeRoomAutomation, normalizeRoomPermissions, type CharacterSummary, type MapStroke, type MutationCommand, type MutationError, type RoomEvent, type RoomServerMessage, type RoomSnapshot, type RoomSynced, type RoomV2Model, type VfxPlayMessage, type VfxPlayRequest } from '@dhgc/shared/desktop'
import { createRoomStore, type RoomStore } from './room-store'
import { createUiStore } from './ui-store'
import { RoomOutbox, type OutboxStorage, type PendingOperation } from '../sync/room-outbox'
import { RoomClient, type ConnectionStatus, type RoomClientOptions } from '../sync/room-client'

export type SaveStatus = 'saved' | 'saving' | 'failed'
type DraftCommand<T> = T extends MutationCommand ? Omit<T, 'requestId' | 'protocolVersion'> : never
export interface RoomSyncState { room: RoomV2Model | null; connection: ConnectionStatus; save: SaveStatus; reason: string | null }
export interface RoomSyncOptions {
  roomId: string
  actorId: string
  websocketUrl: string
  storage: OutboxStorage
  client?: Partial<Pick<RoomClientOptions, 'socketFactory' | 'setTimer' | 'clearTimer' | 'visibilityTarget'>>
}

function project(room: RoomV2Model, pending: PendingOperation[], actorId: string): RoomV2Model {
  let view = room
  for (const entry of pending) {
    const command = entry.command
    if (command.type === 'character.bindOwner') {
      const bindings = { ...(view.characterBindings ?? {}) }
      if (command.playerId === null) {
        delete bindings[command.name]
      } else {
        for (const [name, playerId] of Object.entries(bindings)) {
          if (name !== command.name && playerId === command.playerId) delete bindings[name]
        }
        bindings[command.name] = command.playerId
      }
      view = { ...view, characterBindings: bindings }
    } else if (command.type === 'character.saveActions') {
      view = { ...view, characterActions: { ...view.characterActions, [command.name]: command.actions } }
    } else if (command.type === 'status.apply') {
      view = { ...view, statuses: [...(view.statuses ?? []).filter(status => status.id !== command.status.id), { ...command.status, createdAt: new Date().toISOString() }] }
    } else if (command.type === 'status.remove') {
      view = { ...view, statuses: removeStatusStacks(view.statuses ?? [], command) }
    } else if (command.type === 'statusDef.save') {
      const existing = view.statusDefs ?? []
      view = { ...view, statusDefs: existing.some(item => item.id === command.def.id) ? existing.map(item => item.id === command.def.id ? command.def : item) : [...existing, command.def] }
    } else if (command.type === 'statusDef.delete') {
      view = { ...view, statusDefs: (view.statusDefs ?? []).filter(item => item.id !== command.id) }
    } else if (command.type === 'room.setScene') {
      view = { ...view, sceneActive: command.active }
    } else if (command.type === 'room.setRest') {
      view = { ...view, activeRest: command.rest }
    } else if (command.type === 'map.setSpotlight') {
      view = { ...view, spotlightTokenId: command.tokenId }
    } else if (command.type === 'enemy.upsert') {
      const current = view.enemies ?? []
      const exists = current.some(item => item.id === command.enemy.id)
      view = {
        ...view,
        enemies: exists
          ? current.map(item => (item.id === command.enemy.id ? command.enemy : item))
          : [...current, command.enemy],
      }
    } else if (command.type === 'enemy.delete') {
      view = { ...view, enemies: (view.enemies ?? []).filter(item => item.id !== command.id) }
    } else if ('name' in command && 'generation' in command) {
      if (command.type === 'character.delete') continue
      const character = view.characters.find(item => item.name === command.name && item.generation === command.generation)
      if (!character) continue
      const resources = { ...character.resources }
      if (command.type === 'character.adjustHope') resources.hope = Math.max(0, Math.min(resources.hopeMax, resources.hope + command.delta))
      else if (command.type === 'character.addIndicator') {
        if ((resources.indicators?.length ?? 0) >= 6) continue
        resources.indicators = [...(resources.indicators ?? []), { id: command.id, name: command.indicatorName, value: command.value }]
      } else if (command.type === 'character.adjustIndicator') {
        resources.indicators = (resources.indicators ?? []).flatMap(item => item.id !== command.id ? [item] : item.value === 1 && command.delta === -1 ? [] : [{ ...item, value: Math.min(999, item.value + command.delta) }])
      } else if (command.type === 'character.setMark') {
        const track = command.resource === 'gold' ? resources.gold ?? Array(21).fill(false) as boolean[] : resources[command.resource]
        if (command.index >= track.length) continue
        resources[command.resource] = track.map((mark, index) => index === command.index ? command.marked : mark)
      }
      view = { ...view, characters: view.characters.map(item => item === character ? { ...character, resources } : item) }
    } else if (command.type === 'room.adjustFear') view = { ...view, fear: { ...view.fear, value: Math.max(0, Math.min(view.fear.max, view.fear.value + command.delta)) } }
    else if (command.type === 'room.updateAutomation') view = { ...view, automation: mergeRoomAutomation(normalizeRoomAutomation(view.automation), command.patch) }
    else if (command.type === 'room.updatePermissions') view = { ...view, permissions: mergeRoomPermissions(normalizeRoomPermissions(view.permissions), command.patch) }
    else if (command.type === 'room.setGm') view = { ...view, gmId: command.targetPlayerId }
    else if (command.type === 'map.token.update' && view.map) view = { ...view, map: { ...view.map, tokens: view.map.tokens.map(token => token.id === command.id ? fitMapToken({ ...token, ...command.patch }) : token) } }
    else if (command.type === 'map.vfx.create' && view.map) view = { ...view, map: { ...view.map, groundVfx: [...(view.map.groundVfx ?? []).filter(item => item.id !== command.vfx.id), { ...command.vfx, createdBy: actorId }] } }
    else if (command.type === 'map.vfx.delete' && view.map) view = { ...view, map: { ...view.map, groundVfx: (view.map.groundVfx ?? []).filter(item => item.id !== command.id) } }
    else if (command.type === 'clock.create') view = { ...view, clocks: [...view.clocks, { id: command.id, name: command.name, value: command.value ?? 0, max: command.max }] }
    else if (command.type === 'clock.delete') view = { ...view, clocks: view.clocks.filter(clock => clock.id !== command.id) }
    else if (command.type === 'clock.adjust' || command.type === 'clock.reset') view = { ...view, clocks: view.clocks.map(clock => clock.id === command.id ? { ...clock, value: command.type === 'clock.reset' ? 0 : Math.max(0, Math.min(clock.max, clock.value + command.delta)) } : clock) }
    else if (command.type === 'xcard.set') view = { ...view, xCard: { ...view.xCard, active: command.active } }
  }
  return view
}

function sameCharacter(left: CharacterSummary | undefined, right: CharacterSummary | undefined): boolean {
  if (left === right) return true
  if (!left || !right || left.generation !== right.generation) return false
  const a = left.resources; const b = right.resources
  return a.hope === b.hope && a.hopeMax === b.hopeMax &&
    (['hp', 'stress', 'armor'] as const).every(track => a[track].length === b[track].length && a[track].every((mark, index) => mark === b[track][index])) &&
    (a.gold ?? []).length === (b.gold ?? []).length && (a.gold ?? []).every((mark, index) => mark === b.gold?.[index]) &&
    (a.indicators ?? []).length === (b.indicators ?? []).length && (a.indicators ?? []).every((item, index) => item.id === b.indicators?.[index]?.id && item.name === b.indicators?.[index]?.name && item.value === b.indicators?.[index]?.value)
}

export class RoomSync {
  readonly confirmed: RoomStore = createRoomStore()
  readonly ui = createUiStore()
  readonly outbox: RoomOutbox
  readonly client: RoomClient
  private subscribers = new Set<() => void>()
  private eventSubscribers = new Set<(event: RoomEvent, previous: RoomV2Model) => void>()
  private vfxSubscribers = new Set<(event: VfxPlayMessage) => void>()
  private errorSubscribers = new Set<(error: MutationError) => void>()
  private connection: ConnectionStatus = 'disconnected'
  private reason: string | null = null
  private save: SaveStatus = 'saved'
  private highestSeenSeq = 0
  private detailCache = new Map<string, unknown>()
  private confirmationTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private failedStrokes = new Map<string, { stroke: MapStroke; reason: string }>()
  private readonly setTimer: NonNullable<RoomClientOptions['setTimer']>
  private readonly clearTimer: NonNullable<RoomClientOptions['clearTimer']>
  private destroyed = false
  private staleOutbox = false
  private viewState: RoomSyncState = { room: null, connection: 'disconnected', save: 'saved', reason: null }
  readonly options: RoomSyncOptions

  constructor(options: RoomSyncOptions) {
    this.options = options
    this.setTimer = options.client?.setTimer ?? ((callback, ms) => globalThis.setTimeout(callback, ms))
    this.clearTimer = options.client?.clearTimer ?? (handle => globalThis.clearTimeout(handle))
    this.outbox = new RoomOutbox(options.storage, options.roomId, options.actorId)
    this.save = this.outbox.list().length ? 'saving' : 'saved'
    this.client = new RoomClient({
      roomId: options.roomId, websocketUrl: options.websocketUrl,
      ...options.client,
      pendingIds: () => this.outbox.list().map(entry => entry.command.requestId),
      afterSeq: () => this.confirmed.getState().room?.seq ?? 0,
      onMessage: message => this.receive(message),
      onStatus: (status, reason) => { this.connection = status; this.reason = reason ?? (this.staleOutbox ? '超过 30 天的未确认操作已停止重发，请核对房间状态' : null); this.emit() },
    })
    this.emit()
  }

  start(): void { this.client.connect() }
  subscribe(listener: () => void): () => void { this.subscribers.add(listener); return () => { this.subscribers.delete(listener) } }
  subscribeEvent(listener: (event: RoomEvent, previous: RoomV2Model) => void): () => void { this.eventSubscribers.add(listener); return () => { this.eventSubscribers.delete(listener) } }
  subscribeVfx(listener: (event: VfxPlayMessage) => void): () => void { this.vfxSubscribers.add(listener); return () => { this.vfxSubscribers.delete(listener) } }
  playVfx(request: Omit<VfxPlayRequest, 'type' | 'protocolVersion' | 'playId'>): boolean {
    if (!this.getState().room?.automation?.mapVfxEnabled) return false
    return this.client.send({ ...request, type: 'vfx.play', protocolVersion: 2, playId: crypto.randomUUID() })
  }
  // Only a correlated event proves a change. A receipt alone proves completion.
  waitForCommit(requestId: string): Promise<RoomEvent | null> {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        stopEvent()
        stopState()
        this.errorSubscribers.delete(onError)
        this.clearTimer(timer)
      }
      const onError = (error: MutationError) => {
        if (error.requestId !== requestId) return
        cleanup()
        reject(new Error(error.message))
      }
      const stopEvent = this.subscribeEvent(event => {
        if (event.requestId !== requestId) return
        cleanup()
        resolve(event)
      })
      const stopState = this.subscribe(() => {
        if (this.pending().some(entry => entry.command.requestId === requestId)) return
        cleanup()
        resolve(null)
      })
      this.errorSubscribers.add(onError)
      const timer = this.setTimer(() => {
        cleanup()
        reject(new Error('等待服务端确认超时，请重试'))
      }, 20_000)
    })
  }
  waitForEvent<T extends RoomEvent = RoomEvent>(
    match: (event: RoomEvent) => event is T,
    options?: { requestId?: string; timeoutMs?: number; timeoutMessage?: string },
  ): Promise<T>
  waitForEvent(
    match: (event: RoomEvent) => boolean,
    options?: { requestId?: string; timeoutMs?: number; timeoutMessage?: string },
  ): Promise<RoomEvent>
  waitForEvent(
    match: (event: RoomEvent) => boolean,
    options?: { requestId?: string; timeoutMs?: number; timeoutMessage?: string },
  ): Promise<RoomEvent> {
    const timeoutMs = options?.timeoutMs ?? 15_000
    const timeoutMessage = options?.timeoutMessage ?? '等待服务端响应超时'
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        stopEvent()
        this.errorSubscribers.delete(onError)
        this.clearTimer(timer)
      }
      const stopEvent = this.subscribeEvent(event => {
        if (!match(event)) return
        cleanup()
        resolve(event)
      })
      const onError = (error: MutationError) => {
        if (!options?.requestId || error.requestId !== options.requestId) return
        cleanup()
        reject(new Error(error.message))
      }
      if (options?.requestId) this.errorSubscribers.add(onError)
      const timer = this.setTimer(() => {
        cleanup()
        reject(new Error(timeoutMessage))
      }, timeoutMs)
    })
  }
  private emit(): void {
    const room = this.confirmed.getState().room
    let projected = room ? project(room, this.outbox.list(), this.options.actorId) : null
    const previous = this.viewState.room
    if (projected && previous?.roomId === projected.roomId) {
      projected = { ...projected, characters: projected.characters.map(character => {
        const old = previous.characters.find(item => item.name === character.name)
        return sameCharacter(old, character) ? old! : character
      }) }
    }
    this.viewState = { room: projected, connection: this.connection, save: this.save, reason: this.reason }
    for (const listener of this.subscribers) listener()
  }
  getState(): RoomSyncState { return this.viewState }
  getConfirmed(): RoomV2Model | null { return this.confirmed.getState().room }
  pending(): PendingOperation[] { return this.outbox.list() }
  mapFailures(): ReadonlyMap<string, { stroke: MapStroke; reason: string }> { return this.failedStrokes }
  clearMapFailure(id: string): void { if (this.failedStrokes.delete(id)) this.emit() }

  submit(command: DraftCommand<MutationCommand>): string {
    const offlineMap = command.type.startsWith('map.') && this.connection !== 'expired' && this.getConfirmed()?.map !== undefined
    if (this.connection !== 'ready' && !offlineMap) throw new Error('连接尚未就绪')
    const requestId = crypto.randomUUID()
    const operation = { ...command, requestId, protocolVersion: 2 } as MutationCommand
    try { this.outbox.add(operation) }
    catch (error) {
      this.save = 'failed'
      this.reason = error instanceof Error ? error.message : '浏览器存储失败'
      if (command.type === 'map.stroke.add') this.failedStrokes.set(command.stroke.id, { stroke: command.stroke, reason: this.reason })
      this.emit()
      throw error
    }
    this.save = 'saving'
    this.emit()
    if (!this.sendPending(operation)) { this.reason = '操作已保存在本机，等待重连'; this.emit() }
    return requestId
  }

  private sendPending(command: MutationCommand): boolean {
    if (!this.client.send(command)) return false
    if (!this.confirmationTimers.has(command.requestId)) {
      this.confirmationTimers.set(command.requestId, this.setTimer(() => {
        this.confirmationTimers.delete(command.requestId)
        if (this.outbox.list().some(entry => entry.command.requestId === command.requestId)) this.client.sync()
      }, 8000))
    }
    return true
  }

  private finish(requestId: string, notify = true): void {
    const timer = this.confirmationTimers.get(requestId)
    if (timer) this.clearTimer(timer)
    this.confirmationTimers.delete(requestId)
    this.outbox.remove(requestId)
    this.save = this.outbox.list().length ? 'saving' : 'saved'
    if (notify) this.emit()
  }

  private discardStaleOutbox(): void {
    if (this.outbox.discardExpired() > 0) {
      this.staleOutbox = true
      this.save = 'failed'
      this.reason = '超过 30 天的未确认操作已停止重发，请核对房间状态'
      this.ui.setNotice(this.reason)
    }
  }

  private receiveSynced(message: RoomSynced): void {
    this.client.syncSettled()
    const current = this.confirmed.getState().room
    if (!current || message.seq !== current.seq) {
      this.client.sync(true)
      return
    }
    for (const requestId of message.ackedRequestIds) {
      if (this.outbox.list().some(entry => entry.command.requestId === requestId)) {
        this.finish(requestId, false)
      }
    }
    for (const entry of this.outbox.list()) {
      if (entry.ackSeq !== null && current.seq >= entry.ackSeq) this.finish(entry.command.requestId, false)
    }
    this.discardStaleOutbox()
    if (this.highestSeenSeq > current.seq) { this.client.sync(true); return }
    this.client.ready()
    for (const entry of this.outbox.list()) if (entry.ackSeq === null) this.sendPending(entry.command)
    this.emit()
  }

  private receiveSnapshot(message: RoomSnapshot): void {
    this.client.syncSettled()
    if (message.room.roomId !== this.options.roomId) return
    const current = this.confirmed.getState().room
    if (!current || message.room.seq >= current.seq) this.confirmed.setRoom(message.room)
    const appliedSeq = this.confirmed.getState().room?.seq ?? 0
    if (current) for (const previous of current.characters) {
      const next = this.confirmed.getState().room?.characters.find(item => item.name === previous.name)
      if (!next || next.generation !== previous.generation) this.detailCache.delete(`${previous.name}:${previous.generation}`)
    }
    for (const receipt of message.receipts) {
      if (!this.outbox.list().some(entry => entry.command.requestId === receipt.requestId)) continue
      if (appliedSeq >= receipt.seq) this.finish(receipt.requestId, false)
      else this.outbox.acknowledge(receipt.requestId, receipt.seq)
    }
    for (const entry of this.outbox.list()) {
      if (entry.ackSeq !== null && appliedSeq >= entry.ackSeq) this.finish(entry.command.requestId, false)
    }
    this.discardStaleOutbox()
    for (const entry of this.outbox.list()) {
      const command = entry.command
      if ('name' in command && 'generation' in command) {
        const character = this.confirmed.getState().room?.characters.find(item => item.name === command.name)
        if (!character || character.generation !== command.generation) {
          this.finish(entry.command.requestId)
          this.ui.setNotice('角色已重新投递，旧卡未确认修改未应用')
        }
      }
    }
    if (this.highestSeenSeq > appliedSeq) { this.client.sync(true); return }
    this.client.ready()
    for (const entry of this.outbox.list()) if (entry.ackSeq === null) this.sendPending(entry.command)
    this.emit()
  }

  receive(message: RoomServerMessage): void {
    if (this.destroyed) return
    if (message.type === 'vfx.play') { for (const listener of this.vfxSubscribers) listener(message); return }
    if (message.type === 'vfx.error') { this.ui.setNotice(message.message); return }
    if (message.type === 'room.snapshot') { this.receiveSnapshot(message); return }
    if (message.type === 'room.synced') { this.receiveSynced(message); return }
    if (message.type === 'room.presence') {
      const current = this.confirmed.getState().room
      if (current) { this.confirmed.setRoom({ ...current, members: message.members }); this.emit() }
      return
    }
    if (message.type === 'operation.ack') {
      const entry = this.outbox.list().find(item => item.command.requestId === message.requestId)
      if (!entry) return
      const seq = this.confirmed.getState().room?.seq ?? 0
      if (seq >= message.seq) this.finish(message.requestId)
      else { this.outbox.acknowledge(message.requestId, message.seq); this.emit() }
      return
    }
    if (message.type === 'operation.error') {
      const failed = this.outbox.list().find(entry => entry.command.requestId === message.requestId)?.command
      if (message.code === 'CHARACTER_REPLACED' || message.code === 'INVALID_COMMAND' || message.code === 'FORBIDDEN' || message.code === 'REQUEST_ID_REUSED' || message.code === 'ROOM_EXPIRED' || failed?.type === 'map.stroke.add') {
        if (failed?.type === 'map.stroke.add' && !this.outbox.list().some(({ command }) => command.type === 'map.stroke.delete' && command.id === failed.stroke.id)) {
          this.failedStrokes.set(failed.stroke.id, { stroke: failed.stroke, reason: message.message })
        }
        if (failed) this.finish(message.requestId, false)
        this.save = this.outbox.list().length ? 'saving' : 'failed'
        this.reason = message.message
        if (message.code === 'CHARACTER_REPLACED') { this.ui.setNotice('角色已重新投递，旧卡未确认修改未应用'); this.client.sync() }
      } else {
        this.save = 'failed'
        this.reason = message.message
      }
      for (const listener of this.errorSubscribers) listener(message)
      this.emit()
      return
    }
    this.receiveEvent(message)
  }

  private receiveEvent(event: RoomEvent): void {
    const current = this.confirmed.getState().room
    if (!current) { this.highestSeenSeq = Math.max(this.highestSeenSeq, event.seq); this.client.sync(); return }
    if (event.seq <= current.seq) return
    if (event.seq !== current.seq + 1) { this.highestSeenSeq = Math.max(this.highestSeenSeq, event.seq); this.client.sync(); return }
    if (event.type === 'character.replaced') {
      const old = current.characters.find(item => item.name === event.name)
      if (old) {
        this.detailCache.delete(`${event.name}:${old.generation}`)
        const removed = this.outbox.removeGeneration(event.name, old.generation)
        if (removed.length) this.ui.setNotice('角色已重新投递，旧卡未确认修改未应用')
      }
    }
    this.confirmed.apply(event)
    for (const listener of this.eventSubscribers) listener(event, current)
    if (this.outbox.list().some(entry => entry.command.requestId === event.requestId)) this.finish(event.requestId, false)
    this.emit()
  }

  async detail(name: string, generation: number, fetcher: (name: string, generation: number) => Promise<unknown>): Promise<unknown> {
    const key = `${name}:${generation}`
    if (this.detailCache.has(key)) return this.detailCache.get(key)
    const value = await fetcher(name, generation)
    const current = this.confirmed.getState().room?.characters.find(item => item.name === name)
    if (!this.destroyed && current?.generation === generation) { this.detailCache.set(key, value); return value }
    throw new Error('角色已重新投递，请重新打开完整信息')
  }

  destroy(): void {
    this.destroyed = true
    for (const timer of this.confirmationTimers.values()) this.clearTimer(timer)
    this.confirmationTimers.clear()
    this.client.destroy()
    this.confirmed.destroy()
    this.ui.destroy()
    this.detailCache.clear()
    this.eventSubscribers.clear()
    this.vfxSubscribers.clear()
    this.errorSubscribers.clear()
    this.subscribers.clear()
  }
}
