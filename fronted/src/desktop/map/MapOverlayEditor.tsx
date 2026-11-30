import { useEffect, useId, useRef, useState } from 'react'
import { MAP_OVERLAY_MAX_LENGTH, MAP_SIZE, type MapPoint } from '@dhgc/shared/desktop'
import { clamp } from './map-geometry'

const MIN_ZOOM = 0.5
const MAX_ZOOM = 4
const CENTER: MapPoint = [MAP_SIZE / 2, MAP_SIZE / 2]

function imageFrame(image: HTMLImageElement, zoom: number, center: MapPoint) {
  const scale = MAP_SIZE * zoom / Math.max(image.naturalWidth, image.naturalHeight)
  const width = image.naturalWidth * scale
  const height = image.naturalHeight * scale
  const maxX = Math.abs(width - MAP_SIZE) / 2
  const maxY = Math.abs(height - MAP_SIZE) / 2
  return {
    width, height,
    x: clamp(center[0], CENTER[0] - maxX, CENTER[0] + maxX) - width / 2,
    y: clamp(center[1], CENTER[1] - maxY, CENTER[1] + maxY) - height / 2,
  }
}

function encodeOverlay(image: HTMLImageElement, frame: ReturnType<typeof imageFrame>) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法裁剪图片')
  for (const size of [1600, 1200, 900, 640, 400, 240]) {
    canvas.width = canvas.height = size
    const scale = size / MAP_SIZE
    context.drawImage(image, frame.x * scale, frame.y * scale, frame.width * scale, frame.height * scale)
    for (const quality of [0.88, 0.72, 0.55]) {
      const data = canvas.toDataURL('image/webp', quality)
      if (data.length <= MAP_OVERLAY_MAX_LENGTH) return data
    }
  }
  throw new Error('图片压缩后仍然过大，请换一张图片')
}

export default function MapOverlayEditor({ overlay, onApply, onClose }: {
  overlay?: string | null
  onApply(image: string | null): boolean
  onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const upload = useRef({ request: 0, url: '' })
  const drag = useRef<{ pointer: number; x: number; y: number; center: MapPoint } | null>(null)
  const heading = useId()
  const hint = useId()
  const grid = useId()
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [zoom, setZoom] = useState(1)
  const [center, setCenter] = useState<MapPoint>(CENTER)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const frame = image && imageFrame(image, zoom, center)
  const position: MapPoint = frame ? [frame.x + frame.width / 2, frame.y + frame.height / 2] : CENTER

  useEffect(() => {
    const element = dialog.current
    const pending = upload.current
    element?.showModal()
    return () => {
      element?.close()
      pending.request++
      if (pending.url) URL.revokeObjectURL(pending.url)
    }
  }, [])

  async function load(file?: File) {
    if (!file) return
    const pending = upload.current
    const current = ++pending.request
    setLoading(false)
    setError('')
    if (file.size > 20 * 1024 * 1024) {
      setError('图片不能超过 20 MB')
      return
    }
    const url = URL.createObjectURL(file)
    setLoading(true)
    try {
      const decoded = new Image()
      decoded.src = url
      await decoded.decode()
      if (current !== pending.request) return
      if (pending.url) URL.revokeObjectURL(pending.url)
      pending.url = url
      setImage(decoded)
      setZoom(1)
      setCenter(CENTER)
    } catch {
      if (current === pending.request) setError('无法读取图片，请换一张图片')
    } finally {
      if (pending.url !== url) URL.revokeObjectURL(url)
      if (current === pending.request) setLoading(false)
    }
  }

  function changeZoom(value: number) {
    setCenter(position)
    setZoom(clamp(value, MIN_ZOOM, MAX_ZOOM))
  }

  function apply() {
    if (!image || !frame) return
    try {
      if (!onApply(encodeOverlay(image, frame))) setError('暂时无法保存，请查看地图的同步状态')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法裁剪图片')
    }
  }

  return (
    <dialog ref={dialog} className="room-map-overlay-editor" aria-labelledby={heading} onCancel={event => {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }}>
      <h3 id={heading}>覆盖地图</h3>
      <label className="room-map-overlay-file">
        上传地图图片
        <input type="file" accept="image/*" onChange={event => {
          void load(event.target.files?.[0])
          event.target.value = ''
        }} />
      </label>
      {(image || overlay) && (
        <>
          <p id={hint}>{image ? `拖动图片调整裁剪位置，或用方向键移动。仅保留 ${MAP_SIZE} × ${MAP_SIZE} 格内的部分。` : '当前覆盖图'}</p>
          <svg
            className={`room-map-overlay-preview ${image ? 'is-editable' : ''}`}
            viewBox={`0 0 ${MAP_SIZE} ${MAP_SIZE}`}
            aria-label="覆盖图裁剪预览"
            aria-describedby={hint}
            tabIndex={image ? 0 : undefined}
            onKeyDown={event => {
              const offsets: Record<string, MapPoint> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
              const offset = offsets[event.key]
              if (!offset || !image) return
              event.preventDefault()
              setCenter([position[0] + offset[0], position[1] + offset[1]])
            }}
            onPointerDown={event => {
              if (!image || event.button !== 0 || drag.current) return
              event.currentTarget.setPointerCapture(event.pointerId)
              drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, center: position }
            }}
            onPointerMove={event => {
              const active = drag.current
              if (!active || active.pointer !== event.pointerId) return
              const scale = MAP_SIZE / event.currentTarget.getBoundingClientRect().width
              setCenter([
                active.center[0] + (event.clientX - active.x) * scale,
                active.center[1] + (event.clientY - active.y) * scale,
              ])
            }}
            onLostPointerCapture={() => { drag.current = null }}
          >
            <defs>
              <pattern id={grid} width="1" height="1" patternUnits="userSpaceOnUse">
                <path d="M 1 0 H 0 V 1" fill="none" stroke="#B8B8AE" strokeWidth=".04" />
              </pattern>
            </defs>
            {image && frame
              ? <image href={image.src} {...frame} />
              : <image href={overlay ?? undefined} width={MAP_SIZE} height={MAP_SIZE} />}
            <rect width={MAP_SIZE} height={MAP_SIZE} fill={`url(#${grid})`} />
          </svg>
        </>
      )}
      {image && (
        <label className="room-map-overlay-zoom">
          <span>缩放</span>
          <input type="range" min={MIN_ZOOM} max={MAX_ZOOM} step={0.05} value={zoom}
            aria-valuetext={`${Math.round(zoom * 100)}%`} onChange={event => changeZoom(event.target.valueAsNumber)} />
          <output>{Math.round(zoom * 100)}%</output>
        </label>
      )}
      {loading && <p role="status">正在读取图片…</p>}
      {error && <p role="alert" className="room-map-notice-text">{error}</p>}
      <div className="room-map-overlay-actions">
        {overlay && <button type="button" className="room-map-btn" disabled={loading} onClick={() => {
          if (!onApply(null)) setError('暂时无法移除覆盖图，请查看地图的同步状态')
        }}>移除覆盖图</button>}
        <button type="button" className="room-map-btn" onClick={onClose}>取消</button>
        <button type="button" className="room-map-btn is-active" disabled={!image || loading} onClick={apply}>应用裁剪</button>
      </div>
    </dialog>
  )
}
