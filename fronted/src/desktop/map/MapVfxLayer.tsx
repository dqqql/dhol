import { useEffect, useRef } from 'react'
import { VFX_BY_ID, clampVfxSpeed, findStatusDef, isStatusVfxId, mapTokenSize, type ActorStatus, type MapGroundVfx, type RoomMap, type RoomStatusDef, type VfxPlayMessage } from '@dhgc/shared/desktop'
import type { RoomSync } from '../state/room-sync'
import type { VfxAnchors, VfxEngine, VfxHandle, VfxPoint } from '../vfx/types'
import { tokenActorKey } from './map-geometry'

interface View { x: number; y: number; zoom: number }

const EMPTY_STATUSES: readonly ActorStatus[] = []
const EMPTY_STATUS_DEFS: readonly RoomStatusDef[] = []

export default function MapVfxLayer({
  map,
  sync,
  view,
  statuses = EMPTY_STATUSES,
  statusDefs = EMPTY_STATUS_DEFS,
}: {
  map: RoomMap
  sync: RoomSync
  view: View
  statuses?: readonly ActorStatus[]
  statusDefs?: readonly RoomStatusDef[]
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<VfxEngine | null>(null)
  const handlesRef = useRef(new Map<string, VfxHandle>())
  const statusHandlesRef = useRef(new Map<string, VfxHandle>())
  const viewRef = useRef(view)
  const mapRef = useRef(map)
  const statusesRef = useRef(statuses)
  const statusDefsRef = useRef(statusDefs)
  const refs = useRef(new WeakMap<VfxAnchors, VfxPlayMessage['anchors']>())
  const pending = useRef<VfxPlayMessage[]>([])

  const syncGround = () => {
    const engine = engineRef.current
    if (!engine) return
    const tokens = mapRef.current.tokens
    const entries = (mapRef.current.groundVfx ?? []).filter(item => {
      if (item.geometry.kind !== 'token_line') return true
      const { fromTokenId, toTokenId } = item.geometry
      return tokens.some(t => t.id === fromTokenId) && tokens.some(t => t.id === toTokenId)
    })
    const current = handlesRef.current
    const ids = new Set(entries.map(item => item.id))
    for (const [id, handle] of current) if (!ids.has(id)) { engine.stop(handle); current.delete(id) }
    for (const item of entries) if (!current.has(item.id)) {
      let anchors: VfxAnchors
      if (item.geometry.kind === 'token_line') {
        anchors = {}
        refs.current.set(anchors, {
          start: { kind: 'token', tokenId: item.geometry.fromTokenId },
          end: { kind: 'token', tokenId: item.geometry.toTokenId },
        })
      } else {
        anchors = groundAnchors(item)
      }
      const handle = engine.playPreset(item.fxId, anchors, { color: item.color, scale: item.scale, speed: item.speed })
      if (handle) current.set(item.id, handle)
    }
  }

  const syncStatuses = () => {
    const engine = engineRef.current
    if (!engine) return
    const tokens = mapRef.current.tokens
    const defs = statusDefsRef.current
    const current = statusHandlesRef.current
    const desired = new Map<string, { fxId: NonNullable<RoomStatusDef['vfx']>['fxId']; anchorRefs: VfxPlayMessage['anchors']; color?: string; scale?: number; speed?: number }>()

    for (const status of statusesRef.current) {
      const def = findStatusDef(status.statusId, defs)
      const vfx = def?.vfx
      if (!vfx || !isStatusVfxId(vfx.fxId)) continue
      const targetToken = tokens.find(token => tokenActorKey(token) === status.actorKey)
      if (!targetToken) continue
      const anchorRefs: VfxPlayMessage['anchors'] = {
        self: { kind: 'token', tokenId: targetToken.id },
        start: { kind: 'token', tokenId: targetToken.id },
        end: { kind: 'token', tokenId: targetToken.id },
      }
      const key = `${status.id}|${targetToken.id}|${vfx.fxId}|${vfx.color ?? ''}|${vfx.scale ?? ''}|${vfx.speed ?? ''}`
      desired.set(key, { fxId: vfx.fxId, anchorRefs, color: vfx.color, scale: vfx.scale, speed: vfx.speed })
    }

    for (const [key, handle] of current) {
      if (!desired.has(key)) {
        engine.stop(handle)
        current.delete(key)
      }
    }
    for (const [key, spec] of desired) {
      if (!current.has(key)) {
        const anchors: VfxAnchors = {}
        refs.current.set(anchors, spec.anchorRefs)
        const handle = engine.playPreset(spec.fxId, anchors, { color: spec.color, scale: spec.scale, speed: spec.speed })
        if (handle) current.set(key, handle)
      }
    }
  }

  useEffect(() => {
    mapRef.current = map
    statusesRef.current = statuses
    statusDefsRef.current = statusDefs
    syncGround()
    syncStatuses()
  }, [map, statuses, statusDefs])
  useEffect(() => {
    let active = true
    const canvas = canvasRef.current
    const stage = canvas?.parentElement
    const ctx = canvas?.getContext('2d')
    if (!canvas || !stage || !ctx) return
    const resolve = (anchors: VfxAnchors, key: string): VfxPoint | undefined => {
      const reference = refs.current.get(anchors)?.[key as keyof VfxPlayMessage['anchors']]
      let point = anchors[key]
      if (reference?.kind === 'point') point = { x: reference.point[0], y: reference.point[1] }
      if (reference?.kind === 'token') {
        const token = mapRef.current.tokens.find(item => item.id === reference.tokenId)
        point = token ? { x: token.x + mapTokenSize(token) / 2, y: token.y + mapTokenSize(token) / 2 } : undefined
      }
      if (!point) return undefined
      const frame = viewRef.current
      const width = stage.getBoundingClientRect().width
      const cell = width / (15 / frame.zoom)
      return { x: (point.x - frame.x) * cell, y: (point.y - frame.y) * cell }
    }
    const resize = () => {
      const engine = engineRef.current
      if (!engine) return
      const bounds = stage.getBoundingClientRect()
      engine.resize(bounds.width, bounds.height, window.devicePixelRatio || 1)
      engine.setCellSize(bounds.width / (15 / viewRef.current.zoom))
    }
    const unsubscribe = sync.subscribeVfx(message => {
      if (!active) return
      const engine = engineRef.current
      if (!engine) { pending.current.push(message); return }
      play(message, engine)
    })
    const autoStopTimers = new Set<number>()
    const play = (message: VfxPlayMessage, engine: VfxEngine) => {
      const anchors: VfxAnchors = {}
      refs.current.set(anchors, message.anchors)
      const handle = engine.playPreset(message.fxId, anchors, { color: message.color, scale: message.scale, speed: message.speed })
      if (handle && VFX_BY_ID[message.fxId]?.persistent) {
        const durationMs = Math.round(1400 / clampVfxSpeed(message.speed ?? 1))
        const timer = window.setTimeout(() => {
          autoStopTimers.delete(timer)
          if (active && engineRef.current === engine) engine.stop(handle)
        }, durationMs)
        autoStopTimers.add(timer)
      }
    }
    const observer = new ResizeObserver(resize)
    observer.observe(stage)
    window.addEventListener('resize', resize)
    void import('../vfx').then(module => module.loadVfxEngine()).then(create => {
      if (!active) return
      engineRef.current = create(ctx, resolve, 50)
      resize()
      syncGround()
      syncStatuses()
      for (const message of pending.current.splice(0)) play(message, engineRef.current)
    })
    const handles = handlesRef.current
    const statusHandles = statusHandlesRef.current
    return () => {
      active = false
      unsubscribe()
      observer.disconnect()
      window.removeEventListener('resize', resize)
      for (const timer of autoStopTimers) window.clearTimeout(timer)
      autoStopTimers.clear()
      pending.current = []
      engineRef.current?.destroy()
      engineRef.current = null
      handles.clear()
      statusHandles.clear()
    }
  }, [sync])
  useEffect(() => {
    viewRef.current = view
    const stage = canvasRef.current?.parentElement
    if (stage && engineRef.current) engineRef.current.setCellSize(stage.getBoundingClientRect().width / (15 / view.zoom))
  }, [view])

  return <canvas ref={canvasRef} className="room-map-vfx-canvas" aria-hidden="true" />
}

function groundAnchors(item: MapGroundVfx): VfxAnchors {
  if (item.geometry.kind === 'point') {
    const point = { x: item.geometry.point[0], y: item.geometry.point[1] }
    return { self: point, start: point, end: point }
  }
  if (item.geometry.kind === 'line') {
    return { start: { x: item.geometry.from[0], y: item.geometry.from[1] }, end: { x: item.geometry.to[0], y: item.geometry.to[1] } }
  }
  return {}
}
