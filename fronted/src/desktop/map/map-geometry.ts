import { MAP_SIZE, MAP_STROKE_POINTS, mapTokenSize, type ActorKey, type MapPoint, type MapToken } from '@dhgc/shared/desktop'

export function tokenActorKey(token: MapToken): ActorKey | null {
  if (!token.binding) return null
  return token.binding.kind === 'character' ? `pc:${token.binding.characterName}` : `enemy:${token.binding.enemyId}`
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export const OVERLAY_MIN_ZOOM = 0.25
export const OVERLAY_MAX_ZOOM = 4
const OVERLAY_ZOOM_RATIO = OVERLAY_MAX_ZOOM / OVERLAY_MIN_ZOOM

export function overlayZoomFromSlider(t: number): number {
  return OVERLAY_MIN_ZOOM * Math.pow(OVERLAY_ZOOM_RATIO, clamp(t, 0, 1))
}

export function overlaySliderFromZoom(zoom: number): number {
  return Math.log(clamp(zoom, OVERLAY_MIN_ZOOM, OVERLAY_MAX_ZOOM) / OVERLAY_MIN_ZOOM) / Math.log(OVERLAY_ZOOM_RATIO)
}

export function miniMapBounds(tokens: Iterable<MapToken>) {
  const items = [...tokens]
  if (!items.length) return { x: 0, y: 0, width: MAP_SIZE, height: MAP_SIZE }
  // Include clustered offsets, nameplates and large token footprints.
  const left = Math.min(...items.map(token => token.x)) - 0.75
  const top = Math.min(...items.map(token => token.y)) - 0.75
  const right = Math.max(...items.map(token => token.x + mapTokenSize(token))) + 0.75
  const bottom = Math.max(...items.map(token => token.y + mapTokenSize(token))) + 0.75
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function nearestFreeTokenCell(center: MapPoint, tokens: Iterable<MapToken>): MapPoint | null {
  const occupied = [...tokens]
  let nearest: MapPoint | null = null
  let distance = Infinity
  for (let y = 0; y < MAP_SIZE; y++) for (let x = 0; x < MAP_SIZE; x++) {
    if (occupied.some(token => x < token.x + mapTokenSize(token) && x + 1 > token.x && y < token.y + mapTokenSize(token) && y + 1 > token.y)) continue
    const next = (x + 0.5 - center[0]) ** 2 + (y + 0.5 - center[1]) ** 2
    if (next < distance) { nearest = [x, y]; distance = next }
  }
  return nearest
}

export function mapPoint([x, y]: MapPoint): MapPoint {
  return [x, y].map(value => Math.round(clamp(value, 0, MAP_SIZE) * 100) / 100) as MapPoint
}

export const MAP_SHAPES = {
  triangle: '三角形', circle: '圆形', rectangle: '矩形', square: '正方形', sector: '扇形',
} as const
export type MapShape = keyof typeof MAP_SHAPES

export function shapePoints(shape: MapShape, start: MapPoint, end: MapPoint): MapPoint[] {
  const [x, y] = start
  const [endX, endY] = end
  const dx = endX - x
  const dy = endY - y
  const minSize = 0.05
  const arc = (angle: number, sweep: number, segments: number): MapPoint[] =>
    Array.from({ length: segments + 1 }, (_, index) => {
      const step = angle + sweep * index / segments
      return [Math.cos(step), Math.sin(step)]
    })

  if (shape === 'sector') {
    const angle = Math.atan2(dy, dx)
    const directions = arc(angle - Math.PI / 4, Math.PI / 2, 24)
    // Shorten the entire fan at the map edge so its arc stays circular.
    const radius = directions.reduce((limit, [u, v]) => Math.min(limit,
      u > 0 ? (MAP_SIZE - x) / u : u < 0 ? -x / u : Infinity,
      v > 0 ? (MAP_SIZE - y) / v : v < 0 ? -y / v : Infinity,
    ), Math.hypot(dx, dy))
    return radius < minSize ? [] : [start, ...directions.map(([u, v]) => mapPoint([x + radius * u, y + radius * v])), start]
  }

  let right = endX
  let bottom = endY
  if (shape === 'square' || shape === 'circle') {
    const side = Math.min(Math.max(Math.abs(dx), Math.abs(dy)), dx < 0 ? x : MAP_SIZE - x, dy < 0 ? y : MAP_SIZE - y)
    if (side < minSize) return []
    right = x + (dx < 0 ? -side : side)
    bottom = y + (dy < 0 ? -side : side)
    if (shape === 'circle') {
      return arc(0, 2 * Math.PI, 64).map(([u, v]) => mapPoint([(x + right + u * side) / 2, (y + bottom + v * side) / 2]))
    }
  }

  if (Math.abs(right - x) < minSize || Math.abs(bottom - y) < minSize) return []
  const points: MapPoint[] = shape === 'triangle'
    ? [[(x + right) / 2, y], [right, bottom], [x, bottom], [(x + right) / 2, y]]
    : [start, [right, y], [right, bottom], [x, bottom], start]
  return points.map(mapPoint)
}

function segmentDistanceSquared(point: MapPoint, start: MapPoint, end: MapPoint): number {
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  const length = dx * dx + dy * dy
  const t = length ? clamp(((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / length, 0, 1) : 0
  return (point[0] - start[0] - t * dx) ** 2 + (point[1] - start[1] - t * dy) ** 2
}

function simplify(points: MapPoint[], tolerance: number): MapPoint[] {
  const last = points.length - 1
  const keep = new Set([0, last])
  const segments = [[0, last]]
  while (segments.length) {
    const [start, end] = segments.pop()!
    let furthest = start
    let distance = tolerance ** 2
    for (let index = start + 1; index < end; index++) {
      const candidate = segmentDistanceSquared(points[index], points[start], points[end])
      if (candidate > distance) { furthest = index; distance = candidate }
    }
    if (furthest === start) continue
    keep.add(furthest)
    segments.push([start, furthest], [furthest, end])
  }
  return points.filter((_, index) => keep.has(index))
}

export function simplifyStroke(points: MapPoint[], width: number): MapPoint[] {
  const end = points.at(-1)
  if (!end || points.length <= 1) return points
  if (points.every(point => point[0] === end[0] && point[1] === end[1])) return [end]
  let tolerance = Math.min(0.04, width / 4)
  let result = simplify(points, tolerance)
  while (result.length > MAP_STROKE_POINTS) {
    tolerance *= 1.5
    result = simplify(points, tolerance)
  }
  return result
}

export const MAP_RANGES = [
  { label: '近战', radius: 1, color: '#DC2626' },
  { label: '邻近', radius: 3, color: '#EA580C' },
  { label: '近距离', radius: 6, color: '#CA8A04' },
  { label: '远距离', radius: 12, color: '#16A34A' },
] as const

// Extend the occupied cell-center hull by the requested grid distance. Testing
// against the target's full footprint counts partial/corner hits in its favor.
export function tokenTouchesRange(source: Pick<MapToken, 'x' | 'y' | 'size'>, radius: number, target: Pick<MapToken, 'x' | 'y' | 'size'>): boolean {
  const sourceSize = mapTokenSize(source)
  const targetSize = mapTokenSize(target)
  const dx = Math.max(0, target.x - (source.x + sourceSize - 0.5), source.x + 0.5 - (target.x + targetSize))
  const dy = Math.max(0, target.y - (source.y + sourceSize - 0.5), source.y + 0.5 - (target.y + targetSize))
  return dx ** 2 + dy ** 2 <= radius ** 2 + 1e-9
}
