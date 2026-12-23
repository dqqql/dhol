import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { radialPositions, type Position } from './quick-dock-geometry'
import './quick-dock.css'

const SIZE = 52
const EDGE = 16
const STORAGE_KEY = 'dhgc:quick-dock-position:v1'
const POSITION_EVENT = 'dhgc:quick-dock-position-changed'
type Bounds = { left: number; top: number; width: number; height: number }
function viewportBounds(): Bounds { return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight } }
function clampToBounds(value: Position, bounds: Bounds): Position {
  const edge = bounds.left || bounds.top ? 6 : 0
  return {
    x: Math.max(bounds.left + edge, Math.min(bounds.left + bounds.width - SIZE - edge, value.x)),
    y: Math.max(bounds.top + edge, Math.min(bounds.top + bounds.height - SIZE - edge, value.y)),
  }
}

function limits() { return { x: Math.max(0, window.innerWidth - SIZE), y: Math.max(0, window.innerHeight - SIZE) } }
function clamp(value: Position): Position {
  const max = limits()
  return { x: Math.min(max.x, Math.max(0, value.x)), y: Math.min(max.y, Math.max(0, value.y)) }
}
function initialPosition(): Position {
  const max = limits()
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { x?: number; y?: number } | null
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) return clamp({ x: saved.x! * max.x, y: saved.y! * max.y })
  } catch { /* Storage may be unavailable. */ }
  return clamp({ x: max.x - EDGE, y: max.y - 104 })
}

function ActionIcon({ id }: { id: string }) {
  if (id === 'enemy') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18V9l3-4 4 3 4-3 3 4v9H5Zm3-6h2m4 0h2m-6 4h4" /></svg>
  if (id === 'map') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5Zm6-2v16m6-14v16" /></svg>
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5c-2-2-5-2-9-1v15c4-1 7-1 9 1 2-2 5-2 9-1V4c-4-1-7-1-9 1Zm0 0v15M5 8h4m6 0h4M5 12h4m6 0h4" /></svg>
}

export default function QuickDock({ isGm, enemyEnabled, mapEnabled, onEnemy, onMap, onGuide, insideMap = false }: {
  isGm: boolean
  enemyEnabled: boolean
  mapEnabled: boolean
  onEnemy: () => void
  onMap: () => void
  onGuide: () => void
  insideMap?: boolean
}) {
  const [position, setPosition] = useState<Position>(initialPosition)
  const [bounds, setBounds] = useState<Bounds>(viewportBounds)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointerId: number; startX: number; startY: number; origin: Position; moved: boolean } | null>(null)

  useEffect(() => {
    let frame = 0
    const readBounds = (): Bounds => {
      const dialog = insideMap ? root.current?.closest('dialog') : null
      const rect = dialog?.getBoundingClientRect()
      return rect && rect.width > 0 && rect.height > 0
        ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        : viewportBounds()
    }
    const measure = () => {
      const next = readBounds()
      setBounds(next)
      setPosition(current => clampToBounds(current, next))
    }
    const resize = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure) }
    const syncPosition = () => setPosition(clampToBounds(initialPosition(), readBounds()))
    frame = requestAnimationFrame(measure)
    window.addEventListener('resize', resize)
    window.addEventListener(POSITION_EVENT, syncPosition)
    return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', resize); window.removeEventListener(POSITION_EVENT, syncPosition) }
  }, [insideMap])
  useEffect(() => {
    if (!open) return
    const outside = (event: globalThis.PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])

  function persist(next: Position) {
    const max = limits()
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ x: max.x ? next.x / max.x : 0, y: max.y ? next.y / max.y : 0 })) } catch { /* Position still works in this tab. */ }
    window.dispatchEvent(new Event(POSITION_EVENT))
  }
  function pointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, origin: position, moved: false }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  function pointerMove(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    const dx = event.clientX - current.startX
    const dy = event.clientY - current.startY
    if (!current.moved && Math.hypot(dx, dy) < 5) return
    current.moved = true
    setOpen(false)
    setPosition(clampToBounds({ x: current.origin.x + dx, y: current.origin.y + dy }, bounds))
  }
  function pointerUp(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    drag.current = null
    if (current.moved) {
      const next = clampToBounds({ x: current.origin.x + event.clientX - current.startX, y: current.origin.y + event.clientY - current.startY }, bounds)
      setPosition(next)
      persist(next)
    }
    else setOpen(value => !value)
  }

  const items = [
    { id: 'enemy', label: '敌人', visible: isGm && enemyEnabled, action: onEnemy },
    { id: 'map', label: '地图', visible: mapEnabled, action: onMap },
    { id: 'guide', label: '使用指南', visible: true, action: onGuide },
  ].filter(item => item.visible)
  const offsets = radialPositions({ x: position.x - bounds.left, y: position.y - bounds.top }, items.length, bounds)

  return <div ref={root} className={`quick-dock${insideMap ? ' quick-dock--in-map' : ' quick-dock--outside'}`} style={{ left: position.x, top: position.y }}
    onKeyDownCapture={event => { if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false) } }}>
    {<div className="quick-dock__actions" role="menu" aria-label="快捷入口" aria-hidden={!open} data-open={open}>
      {items.map((item, index) => <button key={item.id} type="button" role="menuitem" tabIndex={open ? 0 : -1}
        style={{ '--dx': `${offsets[index].x}px`, '--dy': `${offsets[index].y}px` } as CSSProperties}
        onClick={() => { setOpen(false); item.action() }}><ActionIcon id={item.id} /><span>{item.id === 'guide' ? '指南' : item.label}</span></button>)}
    </div>}
    <button type="button" className="quick-dock__button" aria-label="快捷入口" aria-expanded={open} aria-haspopup="menu"
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={() => { drag.current = null }}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpen(value => !value) } }}>
      <svg viewBox="0 0 256 256" role="img" aria-label="潮刃" focusable="false">
        <path className="quick-dock__spark" d="M128 10C133 38 141 45 162 51C140 57 133 63 128 89C123 63 116 57 94 51C116 45 123 38 128 10Z" />
        <path className="quick-dock__blade" d="M16 117Q62 71 128 101Q192 131 240 85Q219 135 150 136L129 239Q128 244 127 239L106 127Q61 102 16 117Z" />
      </svg>
    </button>
  </div>
}
