import { useLayoutEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { clamp } from './map-geometry'
import { animateMapWindow } from './map-window-animation'

export default function MiniMap({ children, mapWidth, mapHeight, from, onExpand, onClose }: {
  children: ReactNode
  mapWidth: number
  mapHeight: number
  from?: DOMRect
  onExpand(rect: DOMRect): void
  onClose(): void
}) {
  const panel = useRef<HTMLDivElement>(null)
  const initialWidth = Math.min(440, Math.max(260, mapWidth * 28 + 16), window.innerWidth - 24)
  const [frame, setFrame] = useState(() => ({
    x: Math.max(12, window.innerWidth - initialWidth - 24), y: 80,
    width: initialWidth, height: Math.min(420, Math.max(180, mapHeight * 28 + 64)),
  }))
  const [host, setHost] = useState<Element>(document.body)
  const active = useRef<{ pointer: number; x: number; y: number; resize: boolean; frame: typeof frame } | null>(null)
  const closing = useRef(false)
  const entered = useRef(false)

  useLayoutEffect(() => {
    // A popover outside a modal is inert. Keep the float inside the active
    // modal's DOM as well as above it in the browser's top layer.
    const updateHost = () => setHost([...document.querySelectorAll('dialog:modal')].at(-1) ?? document.body)
    updateHost()
    const observer = new MutationObserver(updateHost)
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] })
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const node = panel.current!
    node.showPopover()
    if (!entered.current) {
      animateMapWindow(node, from)
      entered.current = true
    }
    return () => { if (node.matches(':popover-open')) node.hidePopover() }
  }, [host, from])

  useLayoutEffect(() => {
    const fit = () => setFrame(current => {
      const width = Math.min(current.width, window.innerWidth - 16)
      const height = Math.min(current.height, window.innerHeight - 16)
      return { width, height, x: clamp(current.x, 8, window.innerWidth - width - 8), y: clamp(current.y, 8, window.innerHeight - height - 8) }
    })
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])

  function start(event: ReactPointerEvent<HTMLElement>, resize = false) {
    if (active.current || event.button !== 0 || ((event.target as Element).closest('button') && !resize)) return
    event.preventDefault()
    active.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, resize, frame }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function move(event: ReactPointerEvent) {
    const drag = active.current
    if (!drag || drag.pointer !== event.pointerId) return
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y
    setFrame(drag.resize ? {
      ...drag.frame,
      width: clamp(drag.frame.width + dx, Math.min(260, window.innerWidth - 16), window.innerWidth - drag.frame.x - 8),
      height: clamp(drag.frame.height + dy, Math.min(180, window.innerHeight - 16), window.innerHeight - drag.frame.y - 8),
    } : {
      ...drag.frame,
      x: clamp(drag.frame.x + dx, 8, window.innerWidth - drag.frame.width - 8),
      y: clamp(drag.frame.y + dy, 8, window.innerHeight - drag.frame.height - 8),
    })
  }
  function end() { active.current = null }
  async function close() {
    if (closing.current) return
    closing.current = true
    await animateMapWindow(panel.current!)?.finished.catch(() => {})
    onClose()
  }

  return createPortal(<div ref={panel} popover="manual" className="room-map-mini" role="region" aria-label="只读小地图"
    style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}>
    <header className="room-map-mini-header" onPointerDown={event => start(event)} onPointerMove={move}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <strong tabIndex={0} aria-label="移动小地图，使用方向键微调" onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
        event.preventDefault()
        setFrame(current => ({ ...current,
          x: clamp(current.x + (event.key === 'ArrowRight' ? 16 : event.key === 'ArrowLeft' ? -16 : 0), 8, window.innerWidth - current.width - 8),
          y: clamp(current.y + (event.key === 'ArrowDown' ? 16 : event.key === 'ArrowUp' ? -16 : 0), 8, window.innerHeight - current.height - 8),
        }))
      }}>房间地图</strong>
      <button type="button" className="room-map-close" onClick={() => { if (!closing.current) onExpand(panel.current!.getBoundingClientRect()) }}>展开</button>
      <button type="button" className="room-map-close" onClick={close}>关闭</button>
    </header>
    <div className="room-map-mini-content">{children}</div>
    <button type="button" className="room-map-mini-resize" aria-label="调整小地图大小" title="拖动调整大小；方向键微调"
      onPointerDown={event => start(event, true)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
        event.preventDefault()
        setFrame(current => ({ ...current,
          width: clamp(current.width + (event.key === 'ArrowRight' ? 16 : event.key === 'ArrowLeft' ? -16 : 0), Math.min(260, window.innerWidth - 16), window.innerWidth - current.x - 8),
          height: clamp(current.height + (event.key === 'ArrowDown' ? 16 : event.key === 'ArrowUp' ? -16 : 0), Math.min(180, window.innerHeight - 16), window.innerHeight - current.y - 8),
        }))
      }}>◢</button>
  </div>, host)
}
