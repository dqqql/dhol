import { VFX_BY_ID, isGroundPlaceableVfxId, isTokenLineVfxId, isValidHexColor } from './vfx-catalog'

export const MAP_SIZE = 40
export const MAX_ROOM_MAPS = 5
export const MAX_ROOM_TOKEN_ASSETS = 48
export const MAP_MESSAGE_BYTES = 16 * 1024
export const TOKEN_ASSET_MESSAGE_BYTES = 64 * 1024
export const MAP_OVERLAY_MESSAGE_BYTES = 256 * 1024
export const MAP_OVERLAY_MAX_LENGTH = MAP_OVERLAY_MESSAGE_BYTES - 512
export const MAP_DATA_BYTES = 512 * 1024
export const MAP_STROKE_POINTS = 512
export const MAP_TOKEN_LIMIT = 128
export const MAP_STROKE_LIMIT = 256
export const MAP_VFX_LIMIT = 64
export const MAP_VFX_ITEM_BYTES = 512
export const MAP_CLASS_IMAGES = ['bard', 'druid', 'guardian', 'ranger', 'rogue', 'seraph', 'sorcerer', 'warrior', 'wizard'] as const
export const MAP_MONSTER_IMAGES = ['dragon', 'golem', 'ghost', 'dark-mage', 'demon'] as const
export const MAP_IMAGES = [...MAP_CLASS_IMAGES, ...MAP_MONSTER_IMAGES] as const
export const TOKEN_ASSET_IMAGE_MAX_LENGTH = 32 * 1024
export const MAP_AVATAR_MAX_LENGTH = TOKEN_ASSET_IMAGE_MAX_LENGTH
export function isMapAvatar(value: string): boolean {
  return value.length <= MAP_AVATAR_MAX_LENGTH && /^avatar-(square|circle):data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
}
export function isTokenAssetImage(value: string): boolean {
  if (value.length > TOKEN_ASSET_IMAGE_MAX_LENGTH) return false
  return isMapAvatar(value) || /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
}
export const TOKEN_ASSET_CATEGORIES = ['player', 'enemy', 'npc'] as const
export type TokenAssetCategory = (typeof TOKEN_ASSET_CATEGORIES)[number]
export interface RoomTokenAsset {
  id: string
  name: string
  category: TokenAssetCategory
  image: string
  createdAt: number
  createdBy: string
}
export type MapTokenSize = 1 | 2 | 3
export type MapTokenBinding =
  | { kind: 'enemy'; enemyId: string; enemyName: string }
  | { kind: 'character'; characterName: string }

export type MapPoint = [number, number]
export interface MapEnemyStatus {
  hpMarked: number
  hpMax: number
  stressMarked: number
  stressMax: number
  difficulty?: number
  majorThreshold?: number
  severeThreshold?: number
  attackModifier?: number
}
export interface MapToken { id: string; image: string; assetId?: string; name: string; labelColor: string; x: number; y: number; size?: MapTokenSize; binding?: MapTokenBinding | null; enemyStatus?: MapEnemyStatus | null }
export interface MapStroke { id: string; color: string; width: number; points: MapPoint[] }
export type MapVfxGeometry =
  | { kind: 'point'; point: MapPoint }
  | { kind: 'line'; from: MapPoint; to: MapPoint }
  | { kind: 'token_line'; fromTokenId: string; toTokenId: string }
export interface MapGroundVfx { id: string; fxId: import('./vfx-catalog').VfxId; geometry: MapVfxGeometry; color?: string; scale?: number; speed?: number; createdBy: string }
export interface RoomMap { tokens: MapToken[]; strokes: MapStroke[]; groundVfx?: MapGroundVfx[]; overlay?: string | null }
export interface RoomMapEntry extends RoomMap {
  id: string
  name: string
  spotlightTokenId?: string | null
}
export const EMPTY_MAP: RoomMap = { tokens: [], strokes: [], groundVfx: [] }

export function resolveTokenImage(token: Pick<MapToken, 'image' | 'assetId'>, tokenLibrary?: readonly RoomTokenAsset[]): string {
  if (token.assetId && tokenLibrary?.length) {
    const asset = tokenLibrary.find(item => item.id === token.assetId)
    if (asset?.image) return asset.image
  }
  return token.image
}

export function nextNumberedTokenName(baseName: string, existingNames: Iterable<string>): string {
  const clean = baseName.trim().slice(0, 48) || 'Token'
  const used = new Set<string>()
  for (const item of existingNames) used.add(item.trim())
  if (!used.has(clean)) return clean
  for (let index = 2; index < 1000; index++) {
    const suffix = ` #${index}`
    const candidate = `${clean.slice(0, 48 - suffix.length)}${suffix}`
    if (!used.has(candidate)) return candidate
  }
  return clean
}

export function nearestFreeMapCell(
  center: MapPoint,
  tokens: Iterable<Pick<MapToken, 'x' | 'y' | 'size'>>,
  size: MapTokenSize = 1,
): MapPoint | null {
  const occupied = new Set<string>()
  for (const item of tokens) {
    const span = mapTokenSize(item)
    for (let dx = 0; dx < span; dx++) {
      for (let dy = 0; dy < span; dy++) {
        occupied.add(`${item.x + dx},${item.y + dy}`)
      }
    }
  }
  const fits = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x + size > MAP_SIZE || y + size > MAP_SIZE) return false
    for (let dx = 0; dx < size; dx++) {
      for (let dy = 0; dy < size; dy++) {
        if (occupied.has(`${x + dx},${y + dy}`)) return false
      }
    }
    return true
  }
  const cx = Math.max(0, Math.min(MAP_SIZE - size, Math.round(center[0])))
  const cy = Math.max(0, Math.min(MAP_SIZE - size, Math.round(center[1])))
  if (fits(cx, cy)) return [cx, cy]
  for (let radius = 1; radius < MAP_SIZE; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue
        if (fits(cx + dx, cy + dy)) return [cx + dx, cy + dy]
      }
    }
  }
  return null
}

export type MapOperation =
  | { type: 'map.overlay.set'; image: string | null }
  | { type: 'map.token.create'; token: MapToken }
  | { type: 'map.token.update'; id: string; patch: Partial<Omit<MapToken, 'id'>> }
  | { type: 'map.token.delete'; id: string }
  | { type: 'map.stroke.add'; stroke: MapStroke }
  | { type: 'map.stroke.delete'; id: string }
  | { type: 'map.vfx.create'; vfx: Omit<MapGroundVfx, 'createdBy'> }
  | { type: 'map.vfx.delete'; id: string }

export type MapChange =
  | { type: 'map.overlay.changed'; image: string | null }
  | { type: 'map.token.changed'; token: MapToken }
  | { type: 'map.token.deleted'; id: string }
  | { type: 'map.stroke.added'; stroke: MapStroke }
  | { type: 'map.stroke.deleted'; id: string }
  | { type: 'map.vfx.created'; vfx: MapGroundVfx }
  | { type: 'map.vfx.deleted'; id: string }

const encoder = new TextEncoder()
export function utf8Bytes(text: string): number { return encoder.encode(text).byteLength }

function invalid(): never { throw new Error('地图操作数据无效') }
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  return value as Record<string, unknown>
}
function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[\w-]{1,128}$/.test(value)) invalid()
  return value
}
function color(value: unknown): string {
  if (typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value)) invalid()
  return value
}
function number(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) invalid()
  return value
}
function cell(value: unknown): number {
  const index = number(value, 0, MAP_SIZE - 1)
  if (!Number.isInteger(index)) invalid()
  return index
}
function name(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 48) invalid()
  return value.trim()
}
function image(value: unknown): string {
  if (typeof value !== 'string' || (!/^[\w-]{1,32}$/.test(value) && !isMapAvatar(value))) invalid()
  return value
}

function overlayImage(value: unknown): string | null {
  if (value === null) return null
  if (typeof value !== 'string' || value.length > MAP_OVERLAY_MAX_LENGTH ||
    !/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) invalid()
  return value
}
export function mapTokenSize(token: Pick<MapToken, 'size'>): MapTokenSize { return token.size ?? 1 }

export function fitMapToken(token: MapToken): MapToken {
  const max = MAP_SIZE - mapTokenSize(token)
  const { binding, enemyStatus, assetId, ...rest } = token
  return {
    ...rest,
    ...(assetId ? { assetId } : {}),
    ...(binding ? { binding } : {}),
    ...(enemyStatus ? { enemyStatus } : {}),
    x: Math.min(token.x, max),
    y: Math.min(token.y, max),
  }
}
function enemyStatus(value: unknown): MapEnemyStatus | null {
  if (value === null) return null
  const item = record(value)
  const integer = (n: unknown, max: number, min = 0): n is number => Number.isInteger(n) && typeof n === 'number' && n >= min && n <= max
  if (!integer(item.hpMax, 99) || !integer(item.stressMax, 99) || !integer(item.hpMarked, item.hpMax) || !integer(item.stressMarked, item.stressMax)) invalid()
  const next: MapEnemyStatus = { hpMarked: item.hpMarked, hpMax: item.hpMax, stressMarked: item.stressMarked, stressMax: item.stressMax }
  if (item.difficulty !== undefined) {
    if (!integer(item.difficulty, 99, 0)) invalid()
    next.difficulty = item.difficulty
  }
  if (item.majorThreshold !== undefined) {
    if (!integer(item.majorThreshold, 999, 0)) invalid()
    next.majorThreshold = item.majorThreshold
  }
  if (item.severeThreshold !== undefined) {
    if (!integer(item.severeThreshold, 999, 0)) invalid()
    next.severeThreshold = item.severeThreshold
  }
  if (item.attackModifier !== undefined) {
    if (!integer(item.attackModifier, 100, -100)) invalid()
    next.attackModifier = item.attackModifier
  }
  return next
}

function binding(value: unknown): MapTokenBinding | null {
  if (value === null) return null
  const item = record(value)
  if (item.kind === 'enemy') {
    if (typeof item.enemyName !== 'string' || !item.enemyName.trim() || item.enemyName.trim().length > 64) invalid()
    return { kind: 'enemy', enemyId: identifier(item.enemyId), enemyName: item.enemyName.trim() }
  }
  if (item.kind === 'character') {
    if (typeof item.characterName !== 'string' || !item.characterName.trim() || item.characterName.trim().length > 80) invalid()
    return { kind: 'character', characterName: item.characterName.trim() }
  }
  return invalid()
}

function tokenSize(value: unknown): MapTokenSize {
  if (value !== 1 && value !== 2 && value !== 3) invalid()
  return value
}
function token(value: unknown): MapToken {
  const item = record(value)
  return fitMapToken({
    id: identifier(item.id),
    image: image(item.image),
    ...(item.assetId !== undefined && item.assetId !== null ? { assetId: identifier(item.assetId) } : {}),
    name: name(item.name),
    labelColor: color(item.labelColor),
    x: cell(item.x),
    y: cell(item.y),
    ...(item.size !== undefined ? { size: tokenSize(item.size) } : {}),
    ...(item.binding !== undefined ? { binding: binding(item.binding) } : {}),
    ...(item.enemyStatus !== undefined ? { enemyStatus: enemyStatus(item.enemyStatus) } : {}),
  })
}
function stroke(value: unknown): MapStroke {
  const item = record(value)
  if (!Array.isArray(item.points) || item.points.length < 1 || item.points.length > MAP_STROKE_POINTS) invalid()
  const points = item.points.map((point): MapPoint => {
    if (!Array.isArray(point) || point.length !== 2) invalid()
    return [number(point[0], 0, MAP_SIZE), number(point[1], 0, MAP_SIZE)]
  })
  const parsed = { id: identifier(item.id), color: color(item.color), width: number(item.width, 0.05, 0.5), points }
  if (utf8Bytes(JSON.stringify(parsed)) > MAP_MESSAGE_BYTES - 512) invalid()
  return parsed
}

function point(value: unknown): MapPoint {
  if (!Array.isArray(value) || value.length !== 2) invalid()
  return [number(value[0], 0, MAP_SIZE), number(value[1], 0, MAP_SIZE)]
}
function groundVfx(value: unknown, createdBy?: string): MapGroundVfx {
  const item = record(value)
  const geometry = record(item.geometry)
  let shape: MapVfxGeometry
  if (geometry.kind === 'token_line') {
    if (!isTokenLineVfxId(item.fxId)) invalid()
    const fromTokenId = identifier(geometry.fromTokenId)
    const toTokenId = identifier(geometry.toTokenId)
    if (fromTokenId === toTokenId) invalid()
    shape = { kind: 'token_line', fromTokenId, toTokenId }
  } else {
    if (!isGroundPlaceableVfxId(item.fxId)) invalid()
    shape = geometry.kind === 'point'
      ? { kind: 'point', point: point(geometry.point) }
      : geometry.kind === 'line' ? { kind: 'line', from: point(geometry.from), to: point(geometry.to) } : invalid()
    if (VFX_BY_ID[item.fxId].spatial !== shape.kind) invalid()
  }
  if (item.color !== undefined && !isValidHexColor(item.color)) invalid()
  if (item.scale !== undefined && (typeof item.scale !== 'number' || !Number.isFinite(item.scale) || item.scale < 0.25 || item.scale > 3)) invalid()
  if (item.speed !== undefined && (typeof item.speed !== 'number' || !Number.isFinite(item.speed) || item.speed < 0.25 || item.speed > 3)) invalid()
  const actor = createdBy ?? identifier(item.createdBy)
  const result: MapGroundVfx = { id: identifier(item.id), fxId: item.fxId, geometry: shape, ...(item.color === undefined ? {} : { color: item.color }), ...(item.scale === undefined ? {} : { scale: item.scale }), ...(item.speed === undefined ? {} : { speed: item.speed }), createdBy: actor }
  if (utf8Bytes(JSON.stringify(result)) > MAP_VFX_ITEM_BYTES) invalid()
  return result
}

export function parseMapOperation(input: Record<string, unknown>): MapOperation {
  switch (input.type) {
    case 'map.overlay.set': return { type: input.type, image: overlayImage(input.image) }
    case 'map.token.create': return { type: input.type, token: token(input.token) }
    case 'map.token.update': {
      const inputPatch = record(input.patch)
      const patch: Partial<MapToken> = {}
      if (inputPatch.size !== undefined) patch.size = tokenSize(inputPatch.size)
      if (inputPatch.x !== undefined) patch.x = cell(inputPatch.x)
      if (inputPatch.y !== undefined) patch.y = cell(inputPatch.y)
      if (inputPatch.name !== undefined) patch.name = name(inputPatch.name)
      if (inputPatch.labelColor !== undefined) patch.labelColor = color(inputPatch.labelColor)
      if (inputPatch.image !== undefined) patch.image = image(inputPatch.image)
      if (inputPatch.assetId !== undefined) patch.assetId = inputPatch.assetId === null ? undefined : identifier(inputPatch.assetId)
      if (inputPatch.binding !== undefined) patch.binding = binding(inputPatch.binding)
      if (inputPatch.enemyStatus !== undefined) patch.enemyStatus = enemyStatus(inputPatch.enemyStatus)
      if (!Object.keys(patch).length) invalid()
      return { type: input.type, id: identifier(input.id), patch }
    }
    case 'map.stroke.add': return { type: input.type, stroke: stroke(input.stroke) }
    case 'map.vfx.create': {
      const parsed = groundVfx(input.vfx, 'preview')
      const { createdBy: _createdBy, ...vfx } = parsed
      return { type: input.type, vfx }
    }
    case 'map.vfx.delete': return { type: input.type, id: identifier(input.id) }
    case 'map.token.delete':
    case 'map.stroke.delete': return { type: input.type, id: identifier(input.id) }
    default: return invalid()
  }
}

export function parseRoomMap(value: unknown): RoomMap {
  if (value === undefined) return EMPTY_MAP
  const data = record(value)
  if (!Array.isArray(data.tokens) || !Array.isArray(data.strokes) || (data.groundVfx !== undefined && !Array.isArray(data.groundVfx)) || data.tokens.length > MAP_TOKEN_LIMIT || data.strokes.length > MAP_STROKE_LIMIT || ((data.groundVfx as unknown[] | undefined)?.length ?? 0) > MAP_VFX_LIMIT) invalid()
  const tokens = data.tokens.map(token)
  const strokes = data.strokes.map(stroke)
  const groundVfxItems = ((data.groundVfx ?? []) as unknown[]).map(item => groundVfx(item))
  if (new Set(tokens.map(item => item.id)).size !== tokens.length || new Set(strokes.map(item => item.id)).size !== strokes.length || new Set(groundVfxItems.map(item => item.id)).size !== groundVfxItems.length) invalid()
  const bytes = [...tokens, ...strokes, ...groundVfxItems].reduce((total, item) => total + utf8Bytes(JSON.stringify(item)), 0)
  if (bytes > MAP_DATA_BYTES) invalid()
  return { tokens, strokes, groundVfx: groundVfxItems, ...(data.overlay === undefined ? {} : { overlay: overlayImage(data.overlay) }) }
}

export function parseMapName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 40) invalid()
  return value.trim()
}

export function parseTokenAssetDraft(value: unknown): Omit<RoomTokenAsset, 'createdAt' | 'createdBy'> {
  const item = record(value)
  const category = item.category
  if (typeof category !== 'string' || !TOKEN_ASSET_CATEGORIES.includes(category as TokenAssetCategory)) invalid()
  const rawImage = item.image
  if (typeof rawImage !== 'string' || !isTokenAssetImage(rawImage)) invalid()
  return {
    id: identifier(item.id),
    name: name(item.name),
    category: category as TokenAssetCategory,
    image: rawImage,
  }
}

export function parseRoomTokenAsset(value: unknown): RoomTokenAsset {
  const item = record(value)
  const draft = parseTokenAssetDraft(item)
  const createdAt = typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? item.createdAt : Date.now()
  const createdBy = typeof item.createdBy === 'string' && item.createdBy.trim().length > 0 && item.createdBy.length <= 128 ? item.createdBy : 'unknown'
  return { ...draft, createdAt, createdBy }
}

export function parseRoomMapEntry(value: unknown): RoomMapEntry {
  const item = record(value)
  const map = parseRoomMap(item)
  const spotlightTokenId = item.spotlightTokenId === undefined || item.spotlightTokenId === null
    ? null
    : identifier(item.spotlightTokenId)
  return {
    id: identifier(item.id),
    name: parseMapName(item.name),
    ...map,
    spotlightTokenId,
  }
}
