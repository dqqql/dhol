import { useEffect, useRef, useState, type PointerEvent } from 'react'
import './quick-dock.css'

const SIZE = 52
const EDGE = 16
const STORAGE_KEY = 'dhgc:quick-dock-position:v1'
const POSITION_EVENT = 'dhgc:quick-dock-position-changed'
type Position = { x: number; y: number }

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
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointerId: number; startX: number; startY: number; origin: Position; moved: boolean } | null>(null)

  useEffect(() => {
    const resize = () => setPosition(current => clamp(current))
    const syncPosition = () => setPosition(initialPosition())
    window.addEventListener('resize', resize)
    window.addEventListener(POSITION_EVENT, syncPosition)
    return () => { window.removeEventListener('resize', resize); window.removeEventListener(POSITION_EVENT, syncPosition) }
  }, [])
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
    setPosition(clamp({ x: current.origin.x + dx, y: current.origin.y + dy }))
  }
  function pointerUp(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    drag.current = null
    if (current.moved) {
      const next = clamp({ x: current.origin.x + event.clientX - current.startX, y: current.origin.y + event.clientY - current.startY })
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
  const menuLeft = position.x + SIZE / 2 < window.innerWidth / 2
  const menuBelow = position.y + SIZE / 2 < window.innerHeight / 2

  return <div ref={root} className={`quick-dock${insideMap ? ' quick-dock--in-map' : ' quick-dock--outside'}`} style={{ left: position.x, top: position.y }}
    onKeyDownCapture={event => { if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false) } }}>
    {open && <div className={`quick-dock__menu${menuLeft ? ' is-right' : ' is-left'}${menuBelow ? ' is-below' : ' is-above'}`} role="menu" aria-label="快捷入口">
      {items.map(item => <button key={item.id} type="button" role="menuitem" onClick={() => { setOpen(false); item.action() }}>{item.label}</button>)}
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
