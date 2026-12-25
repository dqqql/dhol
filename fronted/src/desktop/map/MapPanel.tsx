import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { MAP_SIZE, MAX_ROOM_MAPS, VFX_BY_ID, mapTokenSize, fitMapToken, nearestFreeMapCell, nextNumberedTokenName, resolveActorStatusModifiers, resolveTokenImage, type ActionBlock, type ActionRange, type ActionScript, type ActorStatus, type CharacterSummary, type DiceModifierMode, type MapGroundVfx, type MapPoint, type MapStroke, type MapToken, type MapTokenBinding, type RoomAutomationSettings, type RoomEnemyTemplate, type RoomMap, type RoomMapEntry, type RoomStatusDef, type RoomTokenAsset, type TokenAssetCategory } from '@dhgc/shared/desktop'
import type { EnemyHandCard } from '../combat/enemy-types'
import { resolveAreaAroundSelfTokens, resolveAreaAroundTargetTokens } from '../actions/action-editor-helpers'
import { resolveDynamicInt } from '../actions/action-runner'
import type { RoomSync } from '../state/room-sync'
import type { PendingOperation } from '../sync/room-outbox'
import { clamp, miniMapBounds, mapPoint, simplifyStroke, shapePoints, MAP_SHAPES, MAP_RANGES, tokenActorKey, tokenTouchesRange, type MapShape } from './map-geometry'
import MapOverlayEditor, { type MapOverlayEditorHandle } from './MapOverlayEditor'
import TokenIcon from './token-icons'
import TokenLibraryPopover from './TokenLibraryPopover'
import MapTokenEditor from './MapTokenEditor'
import MapContextMenu, { type ContextMenuTarget } from './MapContextMenu'
import MiniMap from './MiniMap'
import TokenStatusBars from './TokenStatusBars'
import TokenStatusBadges from './TokenStatusBadges'
import { animateMapWindow } from './map-window-animation'
import MapVfxLayer from './MapVfxLayer'
import type { VfxSelection } from '../vfx/VfxPickerDialog'
import './map.css'

const VfxPickerDialog = lazy(() => import('../vfx/VfxPickerDialog'))

const RANGE_TO_INDEX: Partial<Record<ActionRange, number>> = {
  melee: 1,
  very_close: 2,
  close: 3,
  far: 4,
  very_far: 4,
}

const DEFAULT_VIEW = { x: 5, y: 10, zoom: 1 }
const VIEW_WIDTH = 15
const VIEW_HEIGHT = 10
const MIN_ZOOM = 0.25
const MAX_ZOOM = 4.0
const WIDTHS = [0.08, 0.16, 0.32]
const PEN_COLORS = ['#111111', '#E6332A', '#16A34A', '#004BD6', '#E5A000']
const IMPROVISED_HINT_TEXT = '此处的优劣势选项非「常规」时会覆盖行动预设的优劣势配置，调用经历则会叠加加值，用来保留即兴判定的能力。'

const TOOLS = [
  ['select', '选择', '1'],
  ['pen', '画笔', '2'],
  ['eraser', '擦除', '3'],
] as const

type View = typeof DEFAULT_VIEW
type Tool = typeof TOOLS[number][0] | 'shape' | 'vfx_ground'
type StrokeStatus = 'drawing' | 'confirmed' | 'pending' | 'failed' | 'erasing'
type Gesture =
  | { type: 'pan'; pointer: number; from: MapPoint; view: View; button: number; startClient: MapPoint; tokenId: string | null; moved: boolean }
  | { type: 'pen'; pointer: number; stroke: MapStroke }
  | { type: 'shape'; pointer: number; stroke: MapStroke; from: MapPoint; shape: MapShape }
  | { type: 'token'; pointer: number; from: MapPoint; offset: MapPoint; id: string; origin: MapPoint }
  | { type: 'vfx'; pointer: number; from: MapPoint }

function moveView(view: View): View {
  const visibleW = VIEW_WIDTH / view.zoom
  const visibleH = VIEW_HEIGHT / view.zoom
  const x = visibleW >= MAP_SIZE ? (MAP_SIZE - visibleW) / 2 : clamp(view.x, 0, MAP_SIZE - visibleW)
  const y = visibleH >= MAP_SIZE ? (MAP_SIZE - visibleH) / 2 : clamp(view.y, 0, MAP_SIZE - visibleH)
  return { ...view, x, y }
}

function groundVfxHitRadius(item: MapGroundVfx): number {
  if (item.geometry.kind === 'line' || item.geometry.kind === 'token_line') return 0.65
  const baseRadius = VFX_BY_ID[item.fxId].radiusCells * (item.scale ?? 1)
  return clamp(baseRadius > 0 ? baseRadius * 0.5 : 0.75, 0.75, 2.0)
}

function resolveGroundVfxLine(item: MapGroundVfx, tokens: ReadonlyMap<string, MapToken>): [MapPoint, MapPoint] | null {
  if (item.geometry.kind === 'line') return [item.geometry.from, item.geometry.to]
  if (item.geometry.kind === 'token_line') {
    const { fromTokenId, toTokenId } = item.geometry
    const fromToken = tokens.get(fromTokenId)
    const toToken = tokens.get(toTokenId)
    if (!fromToken || !toToken) return null
    const fromHalf = mapTokenSize(fromToken) / 2
    const toHalf = mapTokenSize(toToken) / 2
    return [[fromToken.x + fromHalf, fromToken.y + fromHalf], [toToken.x + toHalf, toToken.y + toHalf]]
  }
  return null
}

function groundVfxDistance(item: MapGroundVfx, point: MapPoint, tokens: ReadonlyMap<string, MapToken>): number {
  if (item.geometry.kind === 'point') {
    return Math.hypot(point[0] - item.geometry.point[0], point[1] - item.geometry.point[1])
  }
  const segment = resolveGroundVfxLine(item, tokens)
  if (!segment) return Infinity
  const [a, b] = segment
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const t = dx || dy ? clamp(((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy), 0, 1) : 0
  return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dy)
}

function findGroundVfxAt(items: readonly MapGroundVfx[], point: MapPoint, tokens: ReadonlyMap<string, MapToken>): MapGroundVfx | null {
  let best: MapGroundVfx | null = null
  let bestDist = Infinity
  for (const item of items) {
    const dist = groundVfxDistance(item, point, tokens)
    if (dist <= groundVfxHitRadius(item) && dist < bestDist) {
      best = item
      bestDist = dist
    }
  }
  return best
}

function projectMap(map: RoomMap, pending: PendingOperation[]) {
  const tokens = new Map(map.tokens.map(item => [item.id, item]))
  const strokes = new Map(map.strokes.map(item => [item.id, { stroke: item, status: 'confirmed' as StrokeStatus }]))
  const pendingTokens = new Set<string>()
  const erased = new Set<string>()
  let overlay = map.overlay
  for (const { command } of pending) {
    switch (command.type) {
      case 'map.overlay.set':
        overlay = command.image
        break
      case 'map.token.create':
        tokens.set(command.token.id, command.token)
        pendingTokens.add(command.token.id)
        break
      case 'map.token.update': {
        const existing = tokens.get(command.id)
        if (existing) {
          tokens.set(command.id, fitMapToken({ ...existing, ...command.patch }))
          pendingTokens.add(command.id)
        }
        break
      }
      case 'map.token.delete':
        tokens.delete(command.id)
        break
      case 'map.stroke.add':
        strokes.set(command.stroke.id, { stroke: command.stroke, status: 'pending' })
        break
      case 'map.stroke.delete': {
        const existing = strokes.get(command.id)
        if (existing) strokes.set(command.id, { ...existing, status: 'erasing' })
        erased.add(command.id)
        break
      }
    }
  }
  return { tokens, strokes, pendingTokens, erased, overlay }
}

const Stroke = memo(function Stroke({
  stroke,
  status,
  reason,
  isHovered,
}: {
  stroke: MapStroke
  status: StrokeStatus
  reason?: string
  isHovered?: boolean
}) {
  const [x, y] = stroke.points[0]
  const dot = stroke.points.length === 1
  const path = stroke.points.map(([px, py]) => `${px},${py}`).join(' ')
  const color = status === 'failed' || isHovered ? 'var(--semantic-enemy)' : stroke.color
  return (
    <g
      data-stroke-id={stroke.id}
      data-stroke-status={status}
      className={`room-map-stroke room-map-stroke--${status} ${isHovered ? 'is-eraser-hover' : ''}`}
    >
      {reason && <title>{reason}</title>}
      {dot ? (
        <circle className="room-map-stroke-shape" cx={x} cy={y} r={isHovered ? stroke.width / 2 + 0.05 : stroke.width / 2} fill={color} />
      ) : (
        <polyline
          className="room-map-stroke-shape"
          points={path}
          stroke={color}
          strokeWidth={isHovered ? stroke.width + 0.08 : stroke.width}
          strokeDasharray={status === 'failed' || isHovered ? '0.3 0.2' : undefined}
        />
      )}
      {dot ? (
        <circle className="room-map-stroke-hit" cx={x} cy={y} r={Math.max(0.3, stroke.width / 2)} fill="transparent" />
      ) : (
        <polyline className="room-map-stroke-hit" points={path} stroke="transparent" strokeWidth={Math.max(0.55, stroke.width)} />
      )}
      {status === 'failed' && (
        <g className="room-map-failed-marker">
          <circle cx={x} cy={y} r={0.32} fill="var(--semantic-enemy)" />
          <text x={x} y={y} dy=".12" fontSize=".36" fill="var(--on-color)" textAnchor="middle">
            !
          </text>
        </g>
      )}
    </g>
  )
})

function labelInk(hex: string) {
  const channels = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255)
  const [r, g, b] = channels.map(channel => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#FFFFFF'
}

function RangeRings({
  center,
  footprint,
  activeRange,
}: {
  center: MapPoint
  footprint: number
  activeRange: (typeof MAP_RANGES)[number]
}) {
  const [exitingRange, setExitingRange] = useState<(typeof MAP_RANGES)[number] | null>(null)
  const [currentRange, setCurrentRange] = useState(activeRange)
  const [animationKey, setAnimationKey] = useState(0)

  if (currentRange !== activeRange) {
    setExitingRange(currentRange)
    setCurrentRange(activeRange)
    setAnimationKey(k => k + 1)
  }

  useEffect(() => {
    if (!exitingRange) return
    const timer = setTimeout(() => {
      setExitingRange(null)
    }, 280)
    return () => clearTimeout(timer)
  }, [exitingRange])

  return (
    <g className="room-map-range-rings" transform={`translate(${center[0]} ${center[1]})`} pointerEvents="none">
      {exitingRange && (
        <g key={`exiting-${animationKey}`} className="room-map-range-shrink">
          <circle
            cx={0}
            cy={0}
            r={exitingRange.radius + (footprint - 1) / 2}
            fill={exitingRange.color}
            fillOpacity={0.07}
            stroke={exitingRange.color}
            strokeWidth={0.06}
            strokeOpacity={0.75}
          />
        </g>
      )}
      <g key={`active-${animationKey}`} className={exitingRange ? 'room-map-range-expand' : undefined}>
        <circle
          cx={0}
          cy={0}
          r={currentRange.radius + (footprint - 1) / 2}
          fill={currentRange.color}
          fillOpacity={0.07}
          stroke={currentRange.color}
          strokeWidth={0.06}
          strokeOpacity={0.85}
        />
      </g>
    </g>
  )
}

export default function MapPanel({
  map,
  maps,
  activeMapId,
  tokenLibrary = [],
  enemies = [],
  sync,
  pending,
  connected,
  onClose,
  automation,
  isGm,
  canEditOverlay = true,
  myBoundCharacterName,
  canOperateUnbound = true,
  onHope,
  onMark,
  enemyHand,
  characters,
  characterActions = {},
  statuses = [],
  statusDefs = [],
  sceneActive = false,
  spotlightTokenId = null,
  betaEnabled = true,
  onToggleScene,
  onSetSpotlight,
  onMapAttack,
  onInspectEnemy,
  onExecuteAction,
  tokenMoveModes = {},
  onOpenActionEditor,
  onApplyStatus,
  onRemoveStatus,
  combatToast,
  onDialogChange,
}: {
  map: RoomMap
  maps?: readonly RoomMapEntry[]
  activeMapId?: string
  tokenLibrary?: readonly RoomTokenAsset[]
  enemies?: readonly RoomEnemyTemplate[]
  sync: RoomSync
  pending: PendingOperation[]
  connected: boolean
  onClose(): void
  automation: RoomAutomationSettings
  isGm: boolean
  canEditOverlay?: boolean
  myBoundCharacterName?: string
  canOperateUnbound?: boolean
  onHope?: (character: CharacterSummary, delta: 1 | -1) => void
  onMark?: (character: CharacterSummary, resource: 'hp' | 'stress' | 'armor', index: number, marked: boolean) => void
  enemyHand: EnemyHandCard[]
  characters: CharacterSummary[]
  characterActions?: Record<string, ActionScript[]>
  statuses?: ActorStatus[]
  statusDefs?: readonly RoomStatusDef[]
  sceneActive?: boolean
  spotlightTokenId?: string | null
  betaEnabled?: boolean
  onToggleScene?: () => void
  onSetSpotlight?: (tokenId: string | null) => void
  onMapAttack: (enemy: EnemyHandCard, target: CharacterSummary, advantage: DiceModifierMode) => Promise<void>
  onInspectEnemy?: (enemyId: string) => void
  onExecuteAction?: (character: CharacterSummary, sourceToken: MapToken, action: ActionScript, targetTokens: MapToken[], selectTargets: (block: Extract<ActionBlock, { kind: 'select_targets' }>) => Promise<MapToken[] | null>, getImprovised: () => { advantageCount: number; experienceBonus: number; experienceCount: number }) => Promise<void>
  tokenMoveModes?: Record<string, 'knockback' | 'pull'>
  onOpenActionEditor?: (character: CharacterSummary) => void
  onApplyStatus?: (status: Omit<ActorStatus, 'createdAt'>) => void
  onRemoveStatus?: (status: ActorStatus) => void
  combatToast?: ReactNode
  onDialogChange?: (node: HTMLDialogElement | null) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [minimized, setMinimized] = useState(false)
  useEffect(() => {
    if (minimized) { onDialogChange?.(null); return }
    onDialogChange?.(dialog.current)
    return () => { onDialogChange?.(null) }
  }, [minimized, onDialogChange])
  const [transitionFrom, setTransitionFrom] = useState<DOMRect | undefined>(undefined)
  const closing = useRef(false)
  const board = useRef<SVGSVGElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const viewKey = `dhol-map-view-${sync.options.roomId}`
  const [view, setView] = useState<View>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(viewKey) ?? 'null')
      if (saved && [saved.x, saved.y, saved.zoom].every(value => typeof value === 'number' && Number.isFinite(value)) && saved.zoom >= MIN_ZOOM && saved.zoom <= MAX_ZOOM) {
        return moveView({ x: saved.x, y: saved.y, zoom: saved.zoom })
      }
    } catch { /* Storage may be unavailable or contain invalid data. */ }
    return DEFAULT_VIEW
  })
  const addMenu = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const overlayEditorRef = useRef<MapOverlayEditorHandle>(null)
  const [addMenuOpen, setAddMenuOpen] = useState(false)

  useEffect(() => {
    try { localStorage.setItem(viewKey, JSON.stringify(view)) } catch { /* Keep the map usable when storage is unavailable. */ }
  }, [view, viewKey])

  useEffect(() => {
    if (!addMenuOpen) return
    const closeOutside = (event: PointerEvent) => {
      if (!addMenu.current?.contains(event.target as Node)) setAddMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [addMenuOpen])
  const [tool, setTool] = useState<Tool>('select')
  const [mapListOpen, setMapListOpen] = useState(false)
  const [renamingMapId, setRenamingMapId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [vfxPickerOpen, setVfxPickerOpen] = useState(false)
  const [vfxSelection, setVfxSelection] = useState<VfxSelection | null>(null)
  const [hoverGroundVfxId, setHoverGroundVfxId] = useState<string | null>(null)
  const [shape, setShape] = useState<MapShape>('rectangle')
  const [color, setColor] = useState('#111111')
  const [width, setWidth] = useState(WIDTHS[1])
  const [selectedId, setSelectedId] = useState('')
  const [quickResource, setQuickResource] = useState<{ tokenId: string; x: number; y: number } | null>(null)
  const longPress = useRef<{ timer: number; pointer: number; x: number; y: number } | null>(null)
  const resourceRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const cancelLongPress = () => { if (longPress.current) { window.clearTimeout(longPress.current.timer); longPress.current = null } }
  useEffect(() => () => cancelLongPress(), [])
  useEffect(() => {
    const timer = window.setTimeout(() => { setQuickResource(null); cancelLongPress() }, 0)
    return () => window.clearTimeout(timer)
  }, [activeMapId, minimized])
  useEffect(() => {
    if (!quickResource) return
    const outside = (event: PointerEvent) => { if (!resourceRef.current?.contains(event.target as Node)) setQuickResource(null) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setQuickResource(null) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [quickResource])
  const [rangeIndex, setRangeIndex] = useState(0)
  const [draft, setDraft] = useState<MapStroke | null>(null)
  const [dragged, setDragged] = useState<{ id: string; position: MapPoint; anchor: MapPoint } | null>(null)
  const [recentlyDraggedId, setRecentlyDraggedId] = useState<string | null>(null)
  const dragTransitionTimer = useRef<number | null>(null)
  useEffect(() => () => { if (dragTransitionTimer.current !== null) window.clearTimeout(dragTransitionTimer.current) }, [])
  const [notice, setNotice] = useState('')
  const [isSpaceHeld, setIsSpaceHeld] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const [hoverStrokeId, setHoverStrokeId] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<(ContextMenuTarget & { closing: boolean }) | null>(null)
  const [aiming, setAiming] = useState<{ sourceId: string; enemyId: string; targetId: string | null; advantage: DiceModifierMode } | null>(null)
  const [actionAiming, setActionAiming] = useState<{
    sourceId: string
    characterName: string
    action: ActionScript
    selectBlock: Extract<ActionBlock, { kind: 'select_targets' }>
    targetIds: string[]
    resolve?: (tokens: MapToken[] | null) => void
  } | null>(null)
  const [aimPoint, setAimPoint] = useState<MapPoint | null>(null)
  const [attackBusy, setAttackBusy] = useState(false)
  const [improvised, setImprovised] = useState<{ advantageCount: number; experienceIndices: number[] }>({ advantageCount: 0, experienceIndices: [] })
  const improvisedRef = useRef(improvised)
  const [experienceOpen, setExperienceOpen] = useState(false)
  const improvisedHintBtnRef = useRef<HTMLButtonElement>(null)
  const improvisedTooltipRef = useRef<HTMLSpanElement>(null)
  const [improvisedTooltipPos, setImprovisedTooltipPos] = useState<{ side: 'top' | 'bottom'; shiftX: number }>({ side: 'top', shiftX: 0 })
  const updateImprovisedTooltipPosition = useCallback(() => {
    const anchor = improvisedHintBtnRef.current
    const tooltip = improvisedTooltipRef.current
    if (!anchor || !tooltip) return
    const anchorRect = anchor.getBoundingClientRect()
    const tipWidth = tooltip.offsetWidth || 260
    const tipHeight = tooltip.offsetHeight || 64
    const containerRect = dialog.current?.getBoundingClientRect()
    const hasContainer = Boolean(containerRect && containerRect.width > 0 && containerRect.height > 0)
    const minLeft = Math.max(8, (hasContainer ? containerRect!.left : 0) + 8)
    const maxRight = Math.min(window.innerWidth - 8, (hasContainer ? containerRect!.right : window.innerWidth) - 8)
    const minTop = Math.max(8, (hasContainer ? containerRect!.top : 0) + 8)
    const maxBottom = Math.min(window.innerHeight - 8, (hasContainer ? containerRect!.bottom : window.innerHeight) - 8)
    const topSpace = anchorRect.top - minTop
    const bottomSpace = maxBottom - anchorRect.bottom
    const side: 'top' | 'bottom' = topSpace < tipHeight + 8 && bottomSpace > topSpace ? 'bottom' : 'top'
    const clampedLeft = Math.max(minLeft, Math.min(anchorRect.left, maxRight - tipWidth))
    const shiftX = Math.round(clampedLeft - anchorRect.left)
    setImprovisedTooltipPos(current => (current.side === side && current.shiftX === shiftX ? current : { side, shiftX }))
  }, [])
  useEffect(() => { improvisedRef.current = improvised }, [improvised])
  const resetImprovised = () => {
    const reset = { advantageCount: 0, experienceIndices: [] }
    improvisedRef.current = reset
    setImprovised(reset)
    setExperienceOpen(false)
  }

  const runPlayerAction = (character: CharacterSummary, sourceToken: MapToken, action: ActionScript, targets: MapToken[]) => {
    if (!onExecuteAction) return
    setAttackBusy(true)
    const getImprovised = () => {
      const { advantageCount, experienceIndices } = improvisedRef.current
      const selected = experienceIndices.map(index => character.experiences?.[index]).filter(Boolean)
      const experienceBonus = selected.reduce((sum, experience) => sum + (Number(experience?.bonus?.match(/[+-]?\d+/)?.[0]) || 2), 0)
      return { advantageCount, experienceCount: selected.length, experienceBonus }
    }
    void onExecuteAction(character, sourceToken, action, targets, selectTargetsForAction(character, sourceToken, action), getImprovised).finally(() => {
      setAttackBusy(false)
      resetImprovised()
    })
  }
  const selectTargetsForAction = (character: CharacterSummary, sourceToken: MapToken, action: ActionScript) =>
    (selectBlock: Extract<ActionBlock, { kind: 'select_targets' }>) => new Promise<MapToken[] | null>(resolve => {
      setActionAiming({ sourceId: sourceToken.id, characterName: character.name, action, selectBlock, targetIds: [], resolve })
    })
  const cancelActionAiming = useCallback(() => {
    actionAiming?.resolve?.(null)
    setActionAiming(null)
  }, [actionAiming])
  const dismissContextMenu = useCallback(() => {
    setContextMenu(current => current && !current.closing ? { ...current, closing: true } : current)
  }, [])

  const openContextMenu = (next: ContextMenuTarget) => setContextMenu({ ...next, closing: false })

  useEffect(() => {
    if (!contextMenu?.closing) return
    const timer = window.setTimeout(() => setContextMenu(null), 140)
    return () => window.clearTimeout(timer)
  }, [contextMenu])

  const projected = useMemo(() => projectMap(map, pending), [map, pending])
  const contextCharacter = contextMenu?.kind === 'character' ? characters.find(c => c.name === contextMenu.characterName) : undefined
  const aimingCharacter = actionAiming ? characters.find(c => c.name === actionAiming.characterName) : undefined
  const startPlayerAction = (action: ActionScript) => {
    dismissContextMenu()
    const sourceToken = contextMenu && projected.tokens.get(contextMenu.tokenId)
    if (!contextCharacter || !sourceToken) return
    resetImprovised()
    const selectBlock = action.body.find((block): block is Extract<ActionBlock, { kind: 'select_targets' }> => block.kind === 'select_targets')
    if (!selectBlock || selectBlock.mode === 'self') {
      runPlayerAction(contextCharacter, sourceToken, action, [])
      return
    }
    const targetIds = selectBlock.mode === 'area_around_self'
      ? resolveAreaAroundSelfTokens(projected.tokens.values(), sourceToken, selectBlock.faction, selectBlock.range,
        selectBlock.maxCount === undefined ? 12 : resolveDynamicInt(selectBlock.maxCount, contextCharacter, 1, 12).value).map(token => token.id)
      : []
    setActionAiming({ sourceId: sourceToken.id, characterName: contextCharacter.name, action, selectBlock, targetIds })
  }
  const miniBounds = miniMapBounds(projected.tokens.values())
  const failures = [...sync.mapFailures().values()].filter(item => !projected.erased.has(item.stroke.id))
  const pendingCount = pending.filter(item => item.command.type.startsWith('map.')).length
  const selected = projected.tokens.get(selectedId)
  const targetCharacter = (token: MapToken | undefined): CharacterSummary | undefined => {
    const binding = token?.binding
    return binding?.kind === 'character' ? characters.find(character => character.name === binding.characterName) : undefined
  }
  const aimingSource = aiming ? projected.tokens.get(aiming.sourceId) : undefined
  const aimingTarget = aiming?.targetId ? projected.tokens.get(aiming.targetId) : undefined
  const aimingEndpoint = aimingTarget ? [aimingTarget.x + mapTokenSize(aimingTarget) / 2, aimingTarget.y + mapTokenSize(aimingTarget) / 2] as MapPoint : aimPoint
  const aimingStart: MapPoint | null = aimingSource ? [aimingSource.x + mapTokenSize(aimingSource) / 2, aimingSource.y + mapTokenSize(aimingSource) / 2] : null
  const aimingTip: MapPoint | null = aimingStart && aimingEndpoint ? (() => {
    const dx = aimingEndpoint[0] - aimingStart[0]
    const dy = aimingEndpoint[1] - aimingStart[1]
    const distance = Math.hypot(dx, dy)
    const inset = aimingTarget ? mapTokenSize(aimingTarget) / 2 + 0.06 : 0.36
    return distance > 0.5 ? [aimingEndpoint[0] - dx / distance * inset, aimingEndpoint[1] - dy / distance * inset] : aimingEndpoint
  })() : null
  const actionAimSource = actionAiming ? projected.tokens.get(actionAiming.sourceId) : undefined
  const actionAimRangeIndex = actionAiming ? (RANGE_TO_INDEX[actionAiming.selectBlock.range] ?? 0) : 0
  const effectiveRangeIndex = actionAiming ? actionAimRangeIndex : rangeIndex
  const activeRange = effectiveRangeIndex > 0 ? MAP_RANGES[effectiveRangeIndex - 1] : null
  const rangeToken = actionAiming ? actionAimSource : selected
  const rangeSource = rangeToken ? {
    ...rangeToken,
    x: dragged?.id === rangeToken.id ? dragged.anchor[0] : rangeToken.x,
    y: dragged?.id === rangeToken.id ? dragged.anchor[1] : rangeToken.y,
  } : null
  const rangeCenter: MapPoint | null = rangeSource ? [
    rangeSource.x + mapTokenSize(rangeSource) / 2,
    rangeSource.y + mapTokenSize(rangeSource) / 2,
  ] : null
  const actionOutOfRange = Boolean(
    actionAiming && actionAimSource && activeRange && actionAiming.targetIds.some(id => {
      const t = projected.tokens.get(id)
      return t ? !tokenTouchesRange(actionAimSource, activeRange.radius, t) : false
    })
  )
  const actionPrimaryToken = actionAiming?.selectBlock.mode === 'area_around_target' && actionAiming.targetIds[0]
    ? projected.tokens.get(actionAiming.targetIds[0])
    : undefined
  const actionAoeRange = actionAiming?.selectBlock.mode === 'area_around_target'
    ? MAP_RANGES[(RANGE_TO_INDEX[actionAiming.selectBlock.aoeRadius ?? 'very_close'] ?? 2) - 1] ?? MAP_RANGES[1]
    : null
  const effectiveActionTargetTokens: MapToken[] = useMemo(() => {
    if (!actionAiming) return []
    if (actionAiming.selectBlock.mode === 'area_around_target') {
      if (!actionPrimaryToken) return []
      return resolveAreaAroundTargetTokens(
        projected.tokens.values(),
        actionPrimaryToken,
        actionAiming.selectBlock.faction,
        actionAiming.selectBlock.aoeRadius ?? 'very_close',
        actionAiming.selectBlock.maxCount === undefined ? 12 : resolveDynamicInt(actionAiming.selectBlock.maxCount, characters.find(c=>c.name===actionAiming.characterName), 1, 12).value,
      )
    }
    return actionAiming.targetIds.map(id => projected.tokens.get(id)).filter((t): t is MapToken => Boolean(t))
  }, [actionAiming, actionPrimaryToken, projected.tokens, characters])
  const effectiveActionTargetIds = useMemo(() => new Set(effectiveActionTargetTokens.map(t => t.id)), [effectiveActionTargetTokens])
  const syncFailure = sync.getState().save === 'failed' ? sync.getState().reason : null

  useLayoutEffect(() => {
    if (minimized) return
    const element = dialog.current
    element?.showModal()
    if (element && transitionFrom) animateMapWindow(element, transitionFrom)
    return () => {
      element?.close()
    }
  }, [minimized, transitionFrom])

  async function closeMap() {
    if (closing.current) return
    cancelActionAiming()
    closing.current = true
    if (dialog.current) await animateMapWindow(dialog.current)?.finished.catch(() => {})
    onClose()
  }

  function minimizeMap() {
    if (closing.current) return
    setTransitionFrom(dialog.current?.getBoundingClientRect())
    gesture.current = null
    setDraft(null)
    setDragged(null)
    setIsPanning(false)
    setIsSpaceHeld(false)
    setHoverStrokeId(null)
    setHoverGroundVfxId(null)
    setAddMenuOpen(false)
    setVfxPickerOpen(false)
    setContextMenu(null)
    setAiming(null)
    cancelActionAiming()
    setMinimized(true)
  }

  const submit = useCallback((command: Parameters<RoomSync['submit']>[0]): boolean => {
    try {
      sync.submit(command)
      setNotice('')
      return true
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '地图操作失败')
      return false
    }
  }, [sync])

  useEffect(() => {
    if (minimized) return
    const isTextEditable = (el: EventTarget | null) =>
      el instanceof HTMLInputElement
      || el instanceof HTMLSelectElement
      || el instanceof HTMLTextAreaElement
      || (el instanceof HTMLElement && el.isContentEditable)
    const isInput = (el: EventTarget | null) =>
      isTextEditable(el) || el instanceof HTMLButtonElement

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (quickResource) { e.preventDefault(); setQuickResource(null); return }
        if (vfxPickerOpen) { e.preventDefault(); setVfxPickerOpen(false); return }
        if (aiming || actionAiming || contextMenu) { e.preventDefault(); setAiming(null); cancelActionAiming(); dismissContextMenu(); return }
        if (tool === 'vfx_ground' || tool === 'eraser') { e.preventDefault(); setTool('select'); setHoverGroundVfxId(null); return }
      }
      if (!e.ctrlKey && !e.altKey && !e.metaKey && !vfxPickerOpen && !isTextEditable(e.target) && !dialog.current?.querySelector('dialog[open]')) {
        if (e.key === '1') { e.preventDefault(); setTool('select'); setHoverGroundVfxId(null); return }
        if (e.key === '2') { e.preventDefault(); setTool('pen'); setHoverGroundVfxId(null); return }
        if (e.key === '3') { e.preventDefault(); setTool('eraser'); return }
        if (e.key === '4' && betaEnabled && automation.mapVfxEnabled) {
          e.preventDefault()
          setHoverGroundVfxId(null)
          if (vfxSelection) setTool('vfx_ground')
          else setVfxPickerOpen(true)
          return
        }
      }
      if (isInput(e.target)) return

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault()
        setIsSpaceHeld(true)
      }
    }

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpaceHeld(false)
      }
    }

    const releaseSpace = () => setIsSpaceHeld(false)
    window.addEventListener('blur', releaseSpace)
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    return () => {
      window.removeEventListener('blur', releaseSpace)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
    }
  }, [minimized, aiming, actionAiming, contextMenu, quickResource, dismissContextMenu, cancelActionAiming, vfxPickerOpen, tool, betaEnabled, automation.mapVfxEnabled, vfxSelection])

  useEffect(() => {
    if (minimized) return
    const element = board.current
    if (!element) return
    const zoom = (event: WheelEvent) => {
      event.preventDefault()
      if (gesture.current) return
      const bounds = element.getBoundingClientRect()
      const fracX = (event.clientX - bounds.left) / bounds.width
      const fracY = (event.clientY - bounds.top) / bounds.height
      setView(current => {
        const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15
        const zoom = clamp(current.zoom * factor, MIN_ZOOM, MAX_ZOOM)
        const newX = current.x + fracX * VIEW_WIDTH * (1 / current.zoom - 1 / zoom)
        const newY = current.y + fracY * VIEW_HEIGHT * (1 / current.zoom - 1 / zoom)
        return moveView({ zoom, x: newX, y: newY })
      })
    }
    element.addEventListener('wheel', zoom, { passive: false })
    return () => element.removeEventListener('wheel', zoom)
  }, [minimized])

  function pointAt(event: Pick<PointerEvent, 'clientX' | 'clientY'>, frame = view): MapPoint {
    const bounds = board.current!.getBoundingClientRect()
    return [
      frame.x + ((event.clientX - bounds.left) / bounds.width) * (VIEW_WIDTH / frame.zoom),
      frame.y + ((event.clientY - bounds.top) / bounds.height) * (VIEW_HEIGHT / frame.zoom),
    ]
  }

  function placeGroundVfx(from: MapPoint, to: MapPoint) {
    if (!vfxSelection || !automation.mapVfxEnabled) return
    const fx = VFX_BY_ID[vfxSelection.fxId]
    if (!fx.groundPlaceable) return
    const end = mapPoint(to)
    const start = mapPoint(from)
    submit({
      type: 'map.vfx.create',
      vfx: {
        id: crypto.randomUUID(),
        fxId: vfxSelection.fxId,
        geometry: fx.spatial === 'line' ? { kind: 'line', from: start, to: end } : { kind: 'point', point: end },
        color: vfxSelection.color,
        scale: vfxSelection.scale,
        speed: vfxSelection.speed,
      },
    })
  }

  function eraseGroundVfx(point: MapPoint) {
    const hit = findGroundVfxAt(map.groundVfx ?? [], point, projected.tokens)
    if (hit) {
      submit({ type: 'map.vfx.delete', id: hit.id })
      setHoverGroundVfxId(null)
    }
  }

  function pointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    cancelLongPress()
    if (gesture.current) return
    if (aiming && event.button === 0) {
      event.preventDefault()
      const id = (event.target as Element).closest('[data-token-id]')?.getAttribute('data-token-id')
      if (id && targetCharacter(projected.tokens.get(id))) setAiming(current => current ? { ...current, targetId: id } : null)
      return
    }
    if (actionAiming && event.button === 0) {
      event.preventDefault()
      const id = (event.target as Element).closest('[data-token-id]')?.getAttribute('data-token-id')
      if (id && projected.tokens.has(id)) {
        setActionAiming(current => {
          if (!current) return null
          const exists = current.targetIds.includes(id)
          if (current.selectBlock.mode === 'single' || current.selectBlock.mode === 'area_around_target') {
            return { ...current, targetIds: exists ? [] : [id] }
          }
          const maxCount = current.selectBlock.maxCount === undefined ? 12 : resolveDynamicInt(current.selectBlock.maxCount, aimingCharacter, 1, 12).value
          if (exists) return { ...current, targetIds: current.targetIds.filter(item => item !== id) }
          if (current.targetIds.length >= maxCount) return current
          return { ...current, targetIds: [...current.targetIds, id] }
        })
      }
      return
    }
    dismissContextMenu()
    const isPan =
      event.button === 2 ||
      event.button === 1 ||
      (event.button === 0 && isSpaceHeld)

    if (!isPan && event.button !== 0) return
    event.preventDefault()

    const point = pointAt(event)
    const target = event.target as Element

    if (isPan) {
      gesture.current = { type: 'pan', pointer: event.pointerId, view, from: point, button: event.button, startClient: [event.clientX, event.clientY], tokenId: target.closest('[data-token-id]')?.getAttribute('data-token-id') ?? null, moved: false }
      if (event.button !== 2) setIsPanning(true)
    } else if (tool === 'vfx_ground') {
      if (!vfxSelection) return
      const shape = VFX_BY_ID[vfxSelection.fxId].spatial
      if (shape === 'line' || shape === 'cone') gesture.current = { type: 'vfx', pointer: event.pointerId, from: mapPoint(point) }
      else placeGroundVfx(point, point)
    } else if (tool === 'eraser') {
      const id = target.closest('[data-stroke-id]')?.getAttribute('data-stroke-id')
      if (id && sync.mapFailures().has(id)) sync.clearMapFailure(id)
      else if (id) submit({ type: 'map.stroke.delete', id })
      else eraseGroundVfx(point)
    } else if (tool === 'pen') {
      const stroke = { id: crypto.randomUUID(), color, width, points: [mapPoint(point)] }
      gesture.current = { type: 'pen', pointer: event.pointerId, stroke }
      setDraft(stroke)
    } else if (tool === 'shape') {
      gesture.current = {
        type: 'shape', pointer: event.pointerId, shape, from: mapPoint(point),
        stroke: { id: crypto.randomUUID(), color, width, points: [] },
      }
    } else {
      const node = target.closest('[data-token-id]')
      const id = node?.getAttribute('data-token-id') ?? ''
      const token = projected.tokens.get(id)
      setSelectedId(id)
      if (token) {
        const binding = token.binding
        const canAdjust = binding?.kind === 'enemy' ? isGm : binding?.kind === 'character' && characters.some(item => item.name === binding.characterName) && (isGm || binding.characterName === myBoundCharacterName || canOperateUnbound)
        if (canAdjust && node && event.button === 0) {
          const rect = node.getBoundingClientRect()
          const stage = stageRef.current?.getBoundingClientRect()
          if (stage) {
            const panelWidth = 270
            const panelHeight = binding?.kind === 'enemy' ? 110 : 200
            const rightX = rect.right - stage.left + 8
            const leftX = rect.left - stage.left - panelWidth - 8
            const preferredX = rightX + panelWidth <= stage.width - 8 ? rightX : leftX
            const x = Math.max(8, Math.min(Math.max(8, stage.width - panelWidth - 8), preferredX))
            const rawY = rect.top - stage.top
            const preferredY = rawY + panelHeight <= stage.height - 8 ? rawY : rect.bottom - stage.top - panelHeight
            const y = Math.max(8, Math.min(Math.max(8, stage.height - panelHeight - 8), preferredY))
            const pointer = event.pointerId
            const timer = window.setTimeout(() => {
              if (longPress.current?.pointer !== pointer) return
              longPress.current = null
              gesture.current = null
              setDragged(null)
              setQuickResource({ tokenId: id, x, y })
            }, 320)
            longPress.current = { timer, pointer, x: event.clientX, y: event.clientY }
          }
        }
        const key = tokenActorKey(token)
        if (automation.statusAutomationEnabled && key && resolveActorStatusModifiers(key, statuses, true, statusDefs).flags.preventMovement) {
          sync.ui.setNotice(`「${token.name}」处于禁止移动状态，无法拖动`)
          return
        }
        const offset: MapPoint = [
          Number(node?.getAttribute('data-offset-x')),
          Number(node?.getAttribute('data-offset-y')),
        ]
        gesture.current = {
          type: 'token',
          pointer: event.pointerId,
          id,
          from: point,
          offset,
          origin: [token.x, token.y],
        }
      }
    }
    if (gesture.current) event.currentTarget.setPointerCapture(event.pointerId)
  }

  function appendPoints(active: Extract<Gesture, { type: 'pen' }>, event: ReactPointerEvent<SVGSVGElement>) {
    const events = event.nativeEvent.getCoalescedEvents?.()
    const points = active.stroke.points
    for (const sample of events?.length ? events : [event]) {
      const point = mapPoint(pointAt(sample))
      const last = points.at(-1)!
      if (point[0] !== last[0] || point[1] !== last[1]) points.push(point)
    }
    if (points.length > 4096) active.stroke.points = simplifyStroke(points, active.stroke.width)
  }

  function dragPosition(active: Extract<Gesture, { type: 'token' }>, point: MapPoint): MapPoint {
    return [
      clamp(active.origin[0] + point[0] - active.from[0], 0, MAP_SIZE - mapTokenSize(projected.tokens.get(active.id) ?? {})),
      clamp(active.origin[1] + point[1] - active.from[1], 0, MAP_SIZE - mapTokenSize(projected.tokens.get(active.id) ?? {})),
    ]
  }

  function pointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (longPress.current?.pointer === event.pointerId && Math.hypot(event.clientX - longPress.current.x, event.clientY - longPress.current.y) >= 5) cancelLongPress()
    const point = pointAt(event)
    if (aiming) setAimPoint(point)

    if (tool === 'eraser') {
      const strokeId = (event.target as Element).closest('[data-stroke-id]')?.getAttribute('data-stroke-id') ?? null
      setHoverStrokeId(strokeId)
      if (strokeId) {
        setHoverGroundVfxId(null)
      } else {
        const hit = findGroundVfxAt(map.groundVfx ?? [], point, projected.tokens)
        setHoverGroundVfxId(hit?.id ?? null)
      }
    }

    const active = gesture.current
    if (!active || active.pointer !== event.pointerId) return

    if (active.type === 'pan') {
      if (Math.hypot(event.clientX - active.startClient[0], event.clientY - active.startClient[1]) >= 4) active.moved = true
      if (active.button === 2 && !active.moved) return
      setIsPanning(true)
      const curr = pointAt(event, active.view)
      setView(
        moveView({
          ...active.view,
          x: active.view.x + active.from[0] - curr[0],
          y: active.view.y + active.from[1] - curr[1],
        })
      )
    } else if (active.type === 'pen') {
      appendPoints(active, event)
      setDraft({ ...active.stroke, points: [...active.stroke.points] })
    } else if (active.type === 'shape') {
      const points = shapePoints(active.shape, active.from, mapPoint(point))
      setDraft(points.length ? { ...active.stroke, points } : null)
    } else if (active.type === 'token') {
      const [x, y] = dragPosition(active, point)
      setDragged({ id: active.id, position: [x + active.offset[0], y + active.offset[1]], anchor: [x, y] })
    }
  }

  function pointerEnd(event: ReactPointerEvent<SVGSVGElement>, cancelled = false) {
    cancelLongPress()
    setIsPanning(false)
    const active = gesture.current
    if (!active || active.pointer !== event.pointerId) return
    gesture.current = null

    if (!cancelled && active.type === 'pan' && active.button === 2 && !active.moved && Math.hypot(event.clientX - active.startClient[0], event.clientY - active.startClient[1]) < 4 && active.tokenId) {
      const token = projected.tokens.get(active.tokenId)
      const binding = token?.binding
      if (automation.enabled && binding?.kind === 'enemy' && automation.enemyEnabled && automation.mapCombatBinding && isGm && enemyHand.some(card => card.instanceId === binding.enemyId)) {
        openContextMenu({ kind: 'enemy', tokenId: active.tokenId, x: event.clientX, y: event.clientY })
      } else if (automation.enabled && binding?.kind === 'character' && automation.actionEditor && (isGm || binding.characterName === myBoundCharacterName)) {
        openContextMenu({ kind: 'character', tokenId: active.tokenId, characterName: binding.characterName, x: event.clientX, y: event.clientY })
      } else if (token && onSetSpotlight) {
        openContextMenu({ kind: 'token', tokenId: active.tokenId, tokenName: token.name, x: event.clientX, y: event.clientY })
      }
    }

    if (!cancelled && active.type === 'pen') {
      appendPoints(active, event)
      submit({
        type: 'map.stroke.add',
        stroke: { ...active.stroke, points: simplifyStroke(active.stroke.points, active.stroke.width) },
      })
    } else if (!cancelled && active.type === 'shape') {
      const points = shapePoints(active.shape, active.from, mapPoint(pointAt(event)))
      if (points.length) {
        submit({ type: 'map.stroke.add', stroke: { ...active.stroke, points } })
        setTool('pen')
      }
    } else if (!cancelled && active.type === 'vfx') {
      placeGroundVfx(active.from, pointAt(event))
    } else if (!cancelled && active.type === 'token') {
      setRecentlyDraggedId(active.id)
      if (dragTransitionTimer.current !== null) window.clearTimeout(dragTransitionTimer.current)
      dragTransitionTimer.current = window.setTimeout(() => setRecentlyDraggedId(null), 400)
      const [x, y] = dragPosition(active, pointAt(event)).map(Math.round)
      if (x !== active.origin[0] || y !== active.origin[1]) {
        submit({ type: 'map.token.update', id: active.id, patch: { x, y } })
      }
    }
    setDraft(null)
    setDragged(null)
  }

  const groups = new Map<string, MapToken[]>()
  for (const token of projected.tokens.values()) {
    const key = `${token.x},${token.y},${mapTokenSize(token)}`
    const group = groups.get(key)
    if (group) group.push(token)
    else groups.set(key, [token])
  }

  const mapBoard = (
        <svg
          ref={board}
          data-spotlight-active={spotlightTokenId ? 'true' : undefined}
          className={`room-map-board ${isPanning ? 'is-panning' : ''} ${isSpaceHeld ? 'is-space-held' : ''}`}
          data-tool={minimized ? 'readonly' : tool}
          aria-label="40 × 40 格房间地图"
          data-map-pending={pendingCount}
          viewBox={minimized ? `${miniBounds.x} ${miniBounds.y} ${miniBounds.width} ${miniBounds.height}` : `${view.x} ${view.y} ${VIEW_WIDTH / view.zoom} ${VIEW_HEIGHT / view.zoom}`}
          onContextMenu={event => { event.preventDefault(); if (actionAiming) cancelActionAiming() }}
          onPointerDown={minimized ? undefined : pointerDown}
          onPointerMove={minimized ? undefined : pointerMove}
          onPointerUp={minimized ? undefined : event => pointerEnd(event)}
          onPointerCancel={minimized ? undefined : event => pointerEnd(event, true)}
          onLostPointerCapture={minimized ? undefined : event => pointerEnd(event, true)}
          onPointerLeave={() => {
            setHoverStrokeId(null)
            setHoverGroundVfxId(null)
          }}
        >
          <defs>
            <marker id="room-map-attack-arrow" markerWidth="0.34" markerHeight="0.26" refX="0.28" refY="0.13" orient="auto" markerUnits="userSpaceOnUse"><path d="M 0 0 L 0.34 0.13 L 0 0.26 L 0.08 0.13 Z" fill="var(--semantic-enemy)" /></marker>
            <pattern id="room-map-grid-minor" width="1" height="1" patternUnits="userSpaceOnUse">
              <path d="M 1 0 H 0 V 1" fill="none" stroke="var(--theme-mapGrid)" strokeWidth=".04" />
            </pattern>
            <pattern id="room-map-grid-major" width="5" height="5" patternUnits="userSpaceOnUse">
              <path d="M 5 0 H 0 V 5" fill="none" stroke="var(--theme-mapGridMajor)" strokeWidth=".08" />
            </pattern>
          </defs>

          {/* 地图背景与多级网格 */}
          <rect width={MAP_SIZE} height={MAP_SIZE} fill="var(--theme-mapBg)" />
          {!minimized && projected.overlay && (
            <image className="room-map-overlay-image" href={projected.overlay} width={MAP_SIZE} height={MAP_SIZE} pointerEvents="none" />
          )}
          <rect width={MAP_SIZE} height={MAP_SIZE} fill="url(#room-map-grid-minor)" />
          <rect width={MAP_SIZE} height={MAP_SIZE} fill="url(#room-map-grid-major)" />
          <rect width={MAP_SIZE} height={MAP_SIZE} fill="none" stroke="var(--theme-line)" strokeWidth=".1" />
          {!minimized && (map.groundVfx ?? []).map(item => {
            const isEraseMode = tool === 'eraser'
            const isHovered = isEraseMode && hoverGroundVfxId === item.id
            const strokeColor = isHovered ? 'var(--semantic-enemy)' : (item.color ?? VFX_BY_ID[item.fxId].color)
            if (item.geometry.kind === 'point') {
              const [cx, cy] = item.geometry.point
              return (
                <g key={`vfx-${item.id}`} data-ground-vfx-id={item.id} data-vfx-hovered={isHovered || undefined} pointerEvents="none">
                  <circle cx={cx} cy={cy} r="0.25" fill="none" stroke={strokeColor} strokeWidth={isHovered ? '0.1' : '0.07'} />
                  {isEraseMode && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={groundVfxHitRadius(item)}
                      fill={isHovered ? 'rgba(230, 51, 42, 0.14)' : 'transparent'}
                      stroke={isHovered ? 'var(--semantic-enemy)' : strokeColor}
                      strokeWidth={isHovered ? '0.09' : '0.05'}
                      strokeDasharray="0.22 0.14"
                      strokeOpacity={isHovered ? 0.95 : 0.45}
                    />
                  )}
                </g>
              )
            }
            const segment = resolveGroundVfxLine(item, projected.tokens)
            if (!segment) return null
            const [[x1, y1], [x2, y2]] = segment
            return (
              <g key={`vfx-${item.id}`} data-ground-vfx-id={item.id} data-vfx-hovered={isHovered || undefined} pointerEvents="none">
                {isHovered && (
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--semantic-enemy)" strokeWidth="0.48" strokeOpacity="0.22" strokeLinecap="round" />
                )}
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={strokeColor} strokeWidth={isHovered ? '0.14' : '0.08'} strokeDasharray="0.15 0.1" />
              </g>
            )
          })}

          {/* 地图中心十字标记 (20, 20) */}
          <line x1="19.4" y1="20" x2="20.6" y2="20" stroke="var(--theme-mapGridMajor)" strokeWidth=".06" strokeLinecap="round" />
          <line x1="20" y1="19.4" x2="20" y2="20.6" stroke="var(--theme-mapGridMajor)" strokeWidth=".06" strokeLinecap="round" />

          {!minimized && rangeCenter && rangeToken && activeRange && (
            <RangeRings key={rangeToken.id} center={rangeCenter} footprint={mapTokenSize(rangeToken)} activeRange={activeRange} />
          )}
          {!minimized && actionPrimaryToken && actionAoeRange && (
            <RangeRings
              key={`aoe-${actionPrimaryToken.id}`}
              center={[actionPrimaryToken.x + mapTokenSize(actionPrimaryToken) / 2, actionPrimaryToken.y + mapTokenSize(actionPrimaryToken) / 2]}
              footprint={mapTokenSize(actionPrimaryToken)}
              activeRange={actionAoeRange}
            />
          )}

          {/* 笔迹层 */}
          {[...projected.strokes.values()].map(item => (
            <Stroke
              key={item.stroke.id}
              {...item}
              isHovered={tool === 'eraser' && hoverStrokeId === item.stroke.id}
            />
          ))}
          {failures.map(item => (
            <Stroke
              key={`failed-${item.stroke.id}`}
              {...item}
              status="failed"
              isHovered={tool === 'eraser' && hoverStrokeId === item.stroke.id}
            />
          ))}
          {draft && <Stroke stroke={draft} status="drawing" />}

          {/* 拖动 Token 时的目标格子吸附高亮框 */}
          {dragged && (
            <g className="room-map-drag-indicator" pointerEvents="none">
              <rect
                x={clamp(Math.round(dragged.position[0]), 0, MAP_SIZE - mapTokenSize(projected.tokens.get(dragged.id) ?? {}))}
                y={clamp(Math.round(dragged.position[1]), 0, MAP_SIZE - mapTokenSize(projected.tokens.get(dragged.id) ?? {}))}
                width={mapTokenSize(projected.tokens.get(dragged.id) ?? {})}
                height={mapTokenSize(projected.tokens.get(dragged.id) ?? {})}
                fill="rgba(0, 75, 214, 0.12)"
                stroke="var(--theme-mapHighlight)"
                strokeWidth="0.06"
                strokeDasharray="0.16 0.1"
                rx="0.05"
              />
            </g>
          )}

          {/* Token 列表 */}
          <g className="room-map-tokens">
            {[...groups.values()].flatMap(group =>
              group.map((token, index) => {
                const clustered = group.length > 1
                const offset: MapPoint = clustered
                  ? [(index % 2 ? 1 : -1) * 0.19, (index % 4 < 2 ? -1 : 1) * 0.17]
                  : [0, 0]
                const [x, y] =
                  dragged?.id === token.id ? dragged.position : [token.x + offset[0], token.y + offset[1]]
                const footprint = mapTokenSize(token)
                const size = clustered ? footprint * 0.65 : footprint - 0.12
                const centerX = footprint / 2
                const centerY = footprint / 2
                const labelY = footprint - 0.24
                const initials = [...token.name]
                const label = initials.length > 7 ? `${initials.slice(0, 6).join('')}…` : token.name
                const labelLength = Math.min(
                  1.95,
                  Math.max(
                    0.42,
                    [...label].reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 0.26 : 0.15), 0) + 0.17
                  )
                )
                const isSelected = !minimized && selectedId === token.id
                const isSpotlighted = spotlightTokenId === token.id
                const isAttackTarget = Boolean((aiming && targetCharacter(token)) || actionAiming)
                const isActionSelected = effectiveActionTargetIds.has(token.id)
                const inRange = !minimized && !isSelected && rangeSource !== null && activeRange !== null && tokenTouchesRange(rangeSource, activeRange.radius, token)
                const actorKey = tokenActorKey(token)
                const tokenStatuses = actorKey ? statuses.filter(s => s.actorKey === actorKey) : []

                return (
                  <g
                    key={token.id}
                    className={`room-map-token ${isSelected ? 'is-selected' : ''} ${isAttackTarget ? 'is-attack-target' : ''}`}
                    data-token-id={token.id}
                    data-cell={`${token.x},${token.y}`}
                    data-token-size={footprint}
                    data-spotlighted={isSpotlighted || undefined}
                    data-in-range={inRange || undefined}
                    data-token-status={projected.pendingTokens.has(token.id) ? 'pending' : 'confirmed'}
                    data-move-mode={tokenMoveModes[token.id] ?? 'knockback'}
                    data-dragging={dragged?.id === token.id || recentlyDraggedId === token.id || undefined}
                    data-offset-x={offset[0]}
                    data-offset-y={offset[1]}
                    transform={`translate(${x} ${y})`}
                  >
                    <title>
                      {token.name}
                    </title>

                    {/* 聚焦：地面柔影 + 整个 Token 轻微悬浮、倾斜并缓慢呼吸（其余 Token 在 CSS 中退居次层） */}
                    {isSpotlighted && (
                      <ellipse className="room-map-spotlight-shadow" data-spotlight-token={token.id} cx={centerX} cy={centerY + size / 2 - 0.02} rx={size * 0.36} ry={size * 0.07} pointerEvents="none" />
                    )}
                    <g
                      className={isSpotlighted ? 'room-map-spotlight-float' : undefined}
                      style={isSpotlighted ? { transformOrigin: `${centerX}px ${centerY}px` } : undefined}
                    >
{/* 选中高亮光环 */}
                    {isSelected && (
                      <g className="room-map-selection-halo">
                        <circle
                          cx={centerX}
                          cy={centerY}
                          r={size / 2 + 0.08}
                          fill="rgba(0, 75, 214, 0.18)"
                          stroke="var(--theme-mapHighlight)"
                          strokeWidth="0.06"
                        />
                      </g>
                    )}

                    <TokenIcon image={resolveTokenImage(token, tokenLibrary)} x={centerX - size / 2} y={centerY - size / 2} size={size} />
                    {!minimized && <TokenStatusBars token={token} automation={automation} isGm={isGm} characters={characters} enemyHand={enemyHand} geometry={{ centerX, centerY, size, labelY }} />}
                    {!minimized && tokenStatuses.length > 0 && (
                      <TokenStatusBadges token={token} statuses={tokenStatuses} />
                    )}
                    {isAttackTarget && <circle className="room-map-range-highlight" cx={centerX} cy={centerY} r={size / 2 + 0.035} fill="none" stroke={aiming?.targetId === token.id || isActionSelected ? 'var(--semantic-enemy)' : 'var(--theme-mapHighlight)'} strokeWidth={aiming?.targetId === token.id || isActionSelected ? '0.085' : '0.065'} pointerEvents="none" />}
                    {inRange && activeRange && (
                      <circle className="room-map-range-highlight" cx={centerX} cy={centerY} r={size / 2 + 0.035}
                        fill="none" stroke={activeRange.color} strokeWidth="0.065" pointerEvents="none" />
                    )}

                    {(!clustered || isSelected || index === group.length - 1) && (
                      <g className="room-map-token-label-group">
                        <rect
                          x={centerX - labelLength / 2}
                          y={labelY}
                          width={labelLength}
                          height=".31"
                          rx=".04"
                          fill={token.labelColor}
                          stroke="var(--theme-line)"
                          strokeWidth="0.02"
                        />
                        <text
                          x={centerX}
                          y={labelY + 0.22}
                          fill={labelInk(token.labelColor)}
                          textAnchor="middle"
                          fontSize=".23"
                          fontWeight="800"
                        >
                          {label}
                        </text>
                      </g>
                    )}
                    <circle cx={centerX} cy={centerY} r={size / 2} fill="transparent" />
                    </g>
                  </g>
                )
              })
            )}
          </g>
          {aimingStart && aimingTip && <line x1={aimingStart[0]} y1={aimingStart[1]} x2={aimingTip[0]} y2={aimingTip[1]} stroke="var(--semantic-enemy)" strokeWidth="0.065" strokeLinecap="round" markerEnd="url(#room-map-attack-arrow)" pointerEvents="none" />}
        </svg>
  )

  const effectiveMaps: readonly RoomMapEntry[] = useMemo(() => {
    if (maps?.length) return maps
    return [{ id: activeMapId ?? 'default', name: '默认地图', ...map, spotlightTokenId }]
  }, [maps, activeMapId, map, spotlightTokenId])
  const currentMapId = activeMapId ?? effectiveMaps[0]?.id ?? 'default'
  const activeMapName = effectiveMaps.find(entry => entry.id === currentMapId)?.name ?? '默认地图'

  const placeTokenFromLibrary = (opts: {
    baseName: string
    image: string
    assetId?: string
    category: TokenAssetCategory
    explicitCharacterName?: string
  }) => {
    const position = nearestFreeMapCell(
      [view.x + VIEW_WIDTH / view.zoom / 2, view.y + VIEW_HEIGHT / view.zoom / 2],
      projected.tokens.values(),
    )
    if (!position) {
      setNotice('地图上没有可用的空格')
      return
    }
    const existingNames = Array.from(projected.tokens.values(), item => item.name)
    const tokenName = nextNumberedTokenName(opts.baseName, existingNames)
    let tokenBinding: MapTokenBinding | undefined
    let enemyStatus: MapToken['enemyStatus'] | undefined
    if (!isGm) {
      if (myBoundCharacterName) {
        tokenBinding = { kind: 'character', characterName: myBoundCharacterName }
      }
    } else if (opts.explicitCharacterName) {
      tokenBinding = { kind: 'character', characterName: opts.explicitCharacterName }
    } else if (opts.category === 'enemy') {
      const matched = enemies.find(item => item.name.trim() === opts.baseName.trim())
      if (matched) {
        tokenBinding = { kind: 'enemy', enemyId: matched.id, enemyName: matched.name }
        enemyStatus = {
          hpMarked: 0,
          hpMax: matched.hpMax,
          stressMarked: 0,
          stressMax: matched.stressMax,
          difficulty: matched.difficulty,
          majorThreshold: matched.majorThreshold,
          severeThreshold: matched.severeThreshold,
          attackModifier: matched.attackModifier,
        }
      }
    } else if (opts.category === 'player') {
      const matched = characters.find(item => item.name.trim() === opts.baseName.trim())
      if (matched) {
        tokenBinding = { kind: 'character', characterName: matched.name }
      }
    }
    const id = crypto.randomUUID()
    if (submit({
      type: 'map.token.create',
      token: {
        id,
        image: opts.image,
        ...(opts.assetId ? { assetId: opts.assetId } : {}),
        name: tokenName,
        labelColor: '#263950',
        x: position[0],
        y: position[1],
        ...(tokenBinding ? { binding: tokenBinding } : {}),
        ...(enemyStatus ? { enemyStatus } : {}),
      },
    })) {
      setSelectedId(id)
      setTool('select')
    }
  }

  const commitMapRename = (mapId: string) => {
    const trimmed = renameDraft.trim()
    setRenamingMapId(null)
    if (!trimmed) return
    const existing = effectiveMaps.find(item => item.id === mapId)
    if (existing && existing.name !== trimmed) {
      submit({ type: 'map.rename', id: mapId, name: trimmed })
    }
  }

  if (minimized) return <MiniMap mapWidth={miniBounds.width} mapHeight={miniBounds.height} from={transitionFrom}
    onExpand={rect => { setTransitionFrom(rect); setMinimized(false) }} onClose={onClose}>{mapBoard}{combatToast}</MiniMap>

  return (
    <dialog
      ref={dialog}
      className="room-map-dialog"
      onContextMenu={event => { if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) event.preventDefault() }}
      aria-labelledby="room-map-heading"
      onCancel={event => {
        event.preventDefault()
        if (quickResource) { setQuickResource(null); return }
        if (vfxPickerOpen) { setVfxPickerOpen(false); return }
        if (aiming || actionAiming || contextMenu) { setAiming(null); cancelActionAiming(); dismissContextMenu(); return }
        if (tool === 'vfx_ground' || tool === 'eraser') { setTool('select'); setHoverGroundVfxId(null); return }
        void closeMap()
      }}
    >
      {combatToast}
      <header className="room-map-header">
        <div className="room-map-header-left">
          {isGm ? (
            <h2 id="room-map-heading" className="room-map-heading-switcher">
              <button
                type="button"
                className={`room-map-btn room-map-switcher-trigger ${mapListOpen ? 'is-active' : ''}`}
                aria-expanded={mapListOpen}
                aria-controls="room-map-sidebar-drawer"
                aria-label={mapListOpen ? '收起地图列表' : '展开地图列表'}
                title="切换或管理房间地图"
                onClick={() => {
                  setAddMenuOpen(false)
                  setMapListOpen(open => !open)
                }}
              >
                <span className="room-map-switcher-label">地图 · {activeMapName}</span>
                <span className="room-map-switcher-count">({effectiveMaps.length}/{MAX_ROOM_MAPS})</span>
                <span aria-hidden="true">{mapListOpen ? '▴' : '▾'}</span>
              </button>
            </h2>
          ) : (
            <h2 id="room-map-heading">{activeMapName || '房间地图'}</h2>
          )}
          <p className="room-map-header-hint">
            {tool === 'shape'
              ? '按住左键拖动绘制图形'
              : tool === 'vfx_ground'
                ? vfxSelection
                  ? `点击或拖动放置「${VFX_BY_ID[vfxSelection.fxId].nameZh}」（Esc 退出）`
                  : '点击地图放置地面特效（Esc 退出）'
                : tool === 'eraser'
                  ? '点击笔迹或地面特效直接擦除（Esc 退出）'
                  : '右键移动 左键选中 长按调整资源 滚轮缩放'}
          </p>
        </div>
        <div className="room-map-status-bar">
          <p className="room-map-status" role="status">
            <span
              className={`room-map-sync-dot ${
                !connected || syncFailure ? 'is-offline' : pendingCount ? 'is-pending' : 'is-synced'
              }`}
            />
            <span className="room-map-sync-text">
              {syncFailure ? '地图未保存' : connected
                ? pendingCount
                  ? `${pendingCount} 项待确认`
                  : '地图已同步'
                : pendingCount
                ? `连接中断，${pendingCount} 项待同步`
                : '连接中断'}
            </span>
            {failures.length > 0 && (
              <strong className="room-map-failure-text">
                {failures.length} 条笔迹失败（可用橡皮擦清除）
              </strong>
            )}
            {(notice || syncFailure) && <strong className="room-map-notice-text"> {notice || syncFailure}</strong>}
          </p>
        </div>
        <div className="room-map-window-actions">
          <div className="room-map-add" ref={addMenu} onKeyDown={event => {
            if (event.key === 'Escape' && addMenuOpen) {
              event.preventDefault()
              event.stopPropagation()
              setAddMenuOpen(false)
              addButton.current?.focus()
            }
          }}>
            <button
              ref={addButton}
              type="button"
              className={`room-map-close room-map-library-trigger ${addMenuOpen ? 'is-active' : ''}`}
              aria-expanded={addMenuOpen}
              aria-controls="room-map-token-library"
              onClick={() => {
                setMapListOpen(false)
                setAddMenuOpen(open => !open)
              }}
              title="打开 Token 素材库并一键放置棋子"
            >
              <span>Token 库</span>
            </button>
            {addMenuOpen && (
              <TokenLibraryPopover
                isGm={isGm}
                connected={connected}
                assets={tokenLibrary}
                characters={characters}
                onUploadAsset={draft => submit({ type: 'map.tokenAsset.create', asset: draft })}
                onDeleteAsset={id => submit({ type: 'map.tokenAsset.delete', id })}
                onPlaceAsset={asset => placeTokenFromLibrary({
                  baseName: asset.name,
                  image: asset.category === 'enemy' ? 'dragon' : 'warrior',
                  assetId: asset.id,
                  category: asset.category,
                })}
                onPlaceCharacterPortrait={character => placeTokenFromLibrary({
                  baseName: character.name,
                  image: character.avatar!.startsWith('avatar-') ? character.avatar! : `avatar-circle:${character.avatar!}`,
                  category: 'player',
                  explicitCharacterName: character.name,
                })}
                onPlaceBuiltin={(spriteId, label, category) => placeTokenFromLibrary({
                  baseName: label,
                  image: spriteId,
                  category,
                })}
                onClose={() => {
                  setAddMenuOpen(false)
                  addButton.current?.focus()
                }}
              />
            )}
          </div>
          <button type="button" className="room-map-close" onClick={minimizeMap}>最小化</button>
          <button type="button" className="room-map-close" onClick={closeMap}>关闭</button>
        </div>
      </header>

      <div className="room-map-tools" role="group" aria-label="地图工具">
        <div className="room-map-tools-left">
          <div className="room-map-tool-group">
            {TOOLS.map(([id, label, shortcut]) => (
              <button
                type="button"
                key={id}
                className={`room-map-btn ${tool === id ? 'is-active' : ''}`}
                aria-label={label}
                aria-pressed={tool === id}
                onClick={() => { setTool(id); setHoverGroundVfxId(null) }}
                title={`${label} (${shortcut})`}
              >
                <span className="room-map-tool-key" aria-hidden="true">{shortcut}</span>
                <span>{label}</span>
              </button>
            ))}
            {betaEnabled && (
              <button
                type="button"
                className={`room-map-btn ${tool === 'vfx_ground' ? 'is-active' : ''}`}
                aria-label="放置特效"
                aria-pressed={tool === 'vfx_ground'}
                disabled={!automation.mapVfxEnabled}
                onClick={() => {
                  setAddMenuOpen(false)
                  setHoverGroundVfxId(null)
                  setVfxPickerOpen(true)
                }}
                title={automation.mapVfxEnabled ? '放置特效 (4)' : '当前房间未开启地图特效'}
              >
                <span className="room-map-tool-key" aria-hidden="true">4</span>
                <span>放置特效</span>
              </button>
            )}
          </div>

          <div className="room-map-divider" />

          {/* 画笔调色盘与粗细 */}
          <div className="room-map-brush">
            <span className="room-map-label-sm">线色</span>
            <div className="room-map-color-swatches" role="group" aria-label="快捷线色">
              {PEN_COLORS.map(c => (
                <button
                  key={c}
                  type="button"
                  className={`room-map-color-swatch ${color.toLowerCase() === c.toLowerCase() ? 'is-active' : ''}`}
                  aria-pressed={color.toLowerCase() === c.toLowerCase()}
                  style={{ backgroundColor: c }}
                  title={c}
                  aria-label={`选择颜色 ${c}`}
                  onClick={() => {
                    setColor(c)
                    setTool(current => current === 'shape' ? current : 'pen')
                  }}
                />
              ))}
              <label className="room-map-color-picker-label" title="自定义颜色">
                <input
                  aria-label="画笔颜色"
                  type="color"
                  value={color}
                  onChange={event => {
                    setColor(event.target.value)
                    setTool(current => current === 'shape' ? current : 'pen')
                  }}
                />
              </label>
            </div>

            <div className="room-map-divider-sm" />

            <span className="room-map-label-sm">粗细</span>
            <select
              aria-label="画笔粗细"
              className="room-map-btn room-map-width-select"
              value={String(width)}
              onChange={event => {
                const next = Number(event.target.value)
                if (Number.isFinite(next)) setWidth(next)
                setTool(current => current === 'shape' ? current : 'pen')
              }}
            >
              {WIDTHS.map((val, idx) => (
                <option key={val} value={String(val)}>
                  {['细', '中', '粗'][idx]}
                </option>
              ))}
            </select>
            <select
              aria-label="绘制图形"
              className={`room-map-btn ${tool === 'shape' ? 'is-active' : ''}`}
              value={tool === 'shape' ? shape : ''}
              onChange={event => {
                const value = event.target.value
                if (value) setShape(value as MapShape)
                setTool(value ? 'shape' : 'pen')
              }}
            >
              <option value="">图形</option>
              {Object.entries(MAP_SHAPES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </div>
        </div>

        {isGm && onToggleScene && (
          <button
            type="button"
            className={`room-map-btn room-map-scene-btn ${sceneActive ? 'is-active' : ''}`}
            disabled={!connected}
            onClick={onToggleScene}
          >
            {sceneActive ? '结束场景' : '开始场景'}
          </button>
        )}
      </div>

      <div className="room-map-workspace">
        {isGm && mapListOpen && (
          <aside id="room-map-sidebar-drawer" className="room-map-sidebar" aria-label="地图列表">
            <div className="room-map-sidebar-header">
              <strong className="room-map-sidebar-title">地图列表 ({effectiveMaps.length}/{MAX_ROOM_MAPS})</strong>
              <button
                type="button"
                className="room-map-sidebar-toggle"
                aria-label="关闭地图列表"
                title="收起地图列表"
                onClick={() => setMapListOpen(false)}
              >
                ×
              </button>
            </div>
            <ul className="room-map-sidebar-list">
              {effectiveMaps.map(entry => {
                const isActive = entry.id === currentMapId
                const isRenaming = renamingMapId === entry.id
                return (
                  <li key={entry.id} className={`room-map-sidebar-item ${isActive ? 'is-active' : ''}`}>
                    {isRenaming && isGm ? (
                      <form
                        className="room-map-sidebar-rename-form"
                        onSubmit={event => {
                          event.preventDefault()
                          commitMapRename(entry.id)
                        }}
                      >
                        <input
                          type="text"
                          className="room-map-sidebar-rename-input"
                          aria-label="地图名称"
                          maxLength={40}
                          autoFocus
                          value={renameDraft}
                          onChange={event => setRenameDraft(event.target.value)}
                          onBlur={() => commitMapRename(entry.id)}
                          onKeyDown={event => {
                            if (event.key === 'Escape') {
                              event.stopPropagation()
                              setRenamingMapId(null)
                            }
                          }}
                        />
                      </form>
                    ) : (
                      <>
                        {isGm ? (
                          <button
                            type="button"
                            className="room-map-sidebar-name-btn"
                            aria-current={isActive ? 'true' : undefined}
                            disabled={!connected}
                            onClick={() => {
                              if (!isActive) submit({ type: 'map.switch', id: entry.id })
                            }}
                          >
                            <span className="room-map-sidebar-name">{entry.name}</span>
                          </button>
                        ) : (
                          <span className="room-map-sidebar-name is-readonly" aria-current={isActive ? 'true' : undefined}>
                            {entry.name}
                          </span>
                        )}
                        {(isGm || (canEditOverlay && isActive)) && (
                          <span className="room-map-sidebar-actions">
                            {canEditOverlay && (isGm || isActive) && (
                              <button
                                type="button"
                                className={`room-map-sidebar-icon-btn ${entry.overlay ? 'has-overlay' : ''}`}
                                aria-label={`覆盖地图 ${entry.name}`}
                                title={entry.overlay ? '覆盖地图（已设置底图）' : '覆盖地图'}
                                disabled={!connected}
                                onClick={() => {
                                  if (isGm && !isActive) submit({ type: 'map.switch', id: entry.id })
                                  overlayEditorRef.current?.open()
                                }}
                              >
                                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                  <rect x="1.5" y="2.5" width="13" height="11" stroke="currentColor" strokeWidth="1.5" />
                                  <circle cx="5.5" cy="6" r="1.2" fill="currentColor" />
                                  <path d="M2.5 11.5L6.2 8.2L8.8 10.6L11 8.6L13.5 11.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                              </button>
                            )}
                            {isGm && (
                              <>
                                <button
                                  type="button"
                                  className="room-map-sidebar-icon-btn"
                                  aria-label={`重命名 ${entry.name}`}
                                  title="重命名地图"
                                  disabled={!connected}
                                  onClick={() => {
                                    setRenamingMapId(entry.id)
                                    setRenameDraft(entry.name)
                                  }}
                                >
                                  ✎
                                </button>
                                <button
                                  type="button"
                                  className="room-map-sidebar-icon-btn is-danger"
                                  aria-label={`删除 ${entry.name}`}
                                  title={effectiveMaps.length <= 1 ? '至少保留 1 张地图' : '删除地图'}
                                  disabled={!connected || effectiveMaps.length <= 1}
                                  onClick={() => submit({ type: 'map.delete', id: entry.id })}
                                >
                                  ×
                                </button>
                              </>
                            )}
                          </span>
                        )}
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
            {isGm && (
              <div className="room-map-sidebar-footer">
                <button
                  type="button"
                  className="room-map-btn-sm room-map-sidebar-create-btn"
                  disabled={!connected || effectiveMaps.length >= MAX_ROOM_MAPS}
                  title={effectiveMaps.length >= MAX_ROOM_MAPS ? `已达上限（最多 ${MAX_ROOM_MAPS} 张）` : '新建一张空白地图'}
                  onClick={() => submit({ type: 'map.create', id: crypto.randomUUID(), name: `地图 ${effectiveMaps.length + 1}` })}
                >
                  {effectiveMaps.length >= MAX_ROOM_MAPS ? `已达上限 (${MAX_ROOM_MAPS}/${MAX_ROOM_MAPS})` : '+ 新建地图'}
                </button>
              </div>
            )}
          </aside>
        )}

        {canEditOverlay && (
          <MapOverlayEditor
            ref={overlayEditorRef}
            hideTrigger
            overlay={projected.overlay}
            onOpen={() => setAddMenuOpen(false)}
            onApply={image => submit({ type: 'map.overlay.set', image })}
          />
        )}

        <div className="room-map-board-container">
          <div className="room-map-vfx-stage" ref={stageRef}>
            {mapBoard}
            {quickResource && (() => {
              const token = projected.tokens.get(quickResource.tokenId)
              if (!token?.binding) return null
              const binding = token.binding
              const character = binding.kind === 'character' ? characters.find(item => item.name === binding.characterName) : null
              const enemy = binding.kind === 'enemy' ? enemyHand.find(item => item.instanceId === binding.enemyId) : null
              const status = enemy ?? token.enemyStatus
              const rows: Array<{ key: 'hope' | 'hp' | 'stress' | 'armor'; label: string; total: number; marked: number; marks?: boolean[]; color: string }> = character ? [
                { key: 'hope', label: '希望', total: Math.min(6, character.resources.hopeMax), marked: character.resources.hope, color: 'var(--semantic-hope)' },
                { key: 'hp', label: '生命', total: character.resources.hp.length, marked: character.resources.hp.filter(Boolean).length, marks: character.resources.hp, color: 'var(--red)' },
                { key: 'stress', label: '压力', total: character.resources.stress.length, marked: character.resources.stress.filter(Boolean).length, marks: character.resources.stress, color: 'var(--yellow)' },
                { key: 'armor', label: '护甲', total: character.resources.armor.length, marked: character.resources.armor.filter(Boolean).length, marks: character.resources.armor, color: 'var(--status-armor)' },
              ] : token.binding.kind === 'enemy' && status ? [
                { key: 'hp', label: '生命', total: status.hpMax, marked: status.hpMarked, color: 'var(--red)' },
                { key: 'stress', label: '压力', total: status.stressMax, marked: status.stressMarked, color: 'var(--yellow)' },
              ] : []
              return <div className="room-map-resource" ref={resourceRef} style={{ left: quickResource.x, top: quickResource.y }} onPointerDown={event => event.stopPropagation()}>
                {rows.map(row => <div className="room-map-resource__row" key={row.key}><span>{row.label}</span><div className="room-map-resource__segments">{row.key === 'hope' && character && <button type="button" aria-label="希望 0" className="room-map-resource__zero" onClick={() => { for (let n = 0; n < row.marked; n++) onHope?.(character, -1) }}>0</button>}{Array.from({ length: row.total }, (_, index) => {
                  const isMarked = row.marks ? Boolean(row.marks[index]) : index < row.marked
                  return <button key={index} type="button" aria-label={`${row.label} ${index + 1}`} aria-pressed={isMarked} style={{ '--resource-color': row.color } as React.CSSProperties} className={isMarked ? 'is-marked' : ''} onClick={() => {
                    if (character) {
                      if (row.key === 'hope') { const target = row.marked === index + 1 ? index : index + 1; for (let n = 0; n < Math.abs(target - row.marked); n++) onHope?.(character, target > row.marked ? 1 : -1) }
                      else onMark?.(character, row.key, index, !isMarked)
                    } else if (token.binding?.kind === 'enemy' && status) {
                      const next = row.marked === index + 1 ? index : index + 1
                      submit({ type: 'map.token.update', id: token.id, patch: { enemyStatus: {
                        hpMarked: row.key === 'hp' ? next : status.hpMarked,
                        hpMax: status.hpMax,
                        stressMarked: row.key === 'stress' ? next : status.stressMarked,
                        stressMax: status.stressMax,
                        ...(status.difficulty !== undefined ? { difficulty: status.difficulty } : {}),
                        ...(status.majorThreshold !== undefined ? { majorThreshold: status.majorThreshold } : {}),
                        ...(status.severeThreshold !== undefined ? { severeThreshold: status.severeThreshold } : {}),
                        ...(status.attackModifier !== undefined ? { attackModifier: status.attackModifier } : {}),
                      } } })
                    }
                  }} />
                })}</div><small>{row.marked}/{row.total}</small></div>)}
              </div>
            })()}
            {betaEnabled && automation.mapVfxEnabled && <MapVfxLayer map={map} sync={sync} view={view} statuses={statuses} statusDefs={statusDefs} />}
          </div>
        </div>
      </div>

      {vfxPickerOpen && (
        <Suspense fallback={null}>
          <VfxPickerDialog
            mode="ground"
            value={vfxSelection ?? undefined}
            onClose={() => setVfxPickerOpen(false)}
            onChoose={selection => {
              setVfxSelection(selection)
              setTool('vfx_ground')
              setHoverGroundVfxId(null)
              setVfxPickerOpen(false)
            }}
          />
        </Suspense>
      )}

      {contextMenu && (
        <MapContextMenu
          menu={contextMenu}
          actions={contextMenu.kind === 'character' ? characterActions[contextMenu.characterName] : undefined}
          isSpotlighted={spotlightTokenId === contextMenu.tokenId}
          onToggleSpotlight={onSetSpotlight ? () => {
            onSetSpotlight(spotlightTokenId === contextMenu.tokenId ? null : contextMenu.tokenId)
            dismissContextMenu()
          } : undefined}
          onDismiss={dismissContextMenu}
          onAttack={() => {
            const token = projected.tokens.get(contextMenu.tokenId)
            if (token?.binding?.kind === 'enemy') setAiming({ sourceId: token.id, enemyId: token.binding.enemyId, targetId: null, advantage: 'normal' })
            dismissContextMenu()
          }}
          onInspectEnemyFeatures={(() => {
            if (contextMenu.kind !== 'enemy' || !onInspectEnemy) return undefined
            const token = projected.tokens.get(contextMenu.tokenId)
            if (token?.binding?.kind !== 'enemy') return undefined
            const enemyId = token.binding.enemyId
            return () => {
              dismissContextMenu()
              onInspectEnemy(enemyId)
            }
          })()}
          onAction={startPlayerAction}
          onEdit={contextCharacter && onOpenActionEditor ? () => {
            dismissContextMenu()
            onOpenActionEditor(contextCharacter)
          } : undefined}
        />
      )}
      {actionAiming && (
        <div className="room-map-aim-bar" role="group" aria-label="行动目标选择">
          <strong>
            {actionAiming.characterName} · {actionAiming.action.name} → {effectiveActionTargetTokens.length > 0 ? effectiveActionTargetTokens.map(t => t.name).join('、') : '点击地图 Token 选择目标'}
          </strong>
          {actionOutOfRange && <span className="room-map-aim-warning">部分目标超出建议射程（仍可执行）</span>}
          <span className="room-map-improv-wrap">
            <span
              className="room-map-improv-hint"
              onMouseEnter={updateImprovisedTooltipPosition}
              onFocus={updateImprovisedTooltipPosition}
            >
              <button
                ref={improvisedHintBtnRef}
                type="button"
                className="room-map-improv-hint__badge"
                aria-label={IMPROVISED_HINT_TEXT}
                aria-describedby="room-map-improv-tooltip"
                title={IMPROVISED_HINT_TEXT}
              >
                !
              </button>
              <span
                ref={improvisedTooltipRef}
                id="room-map-improv-tooltip"
                role="tooltip"
                className={`room-map-improv-hint__tooltip${improvisedTooltipPos.side === 'bottom' ? ' is-side-bottom' : ''}`}
                style={improvisedTooltipPos.shiftX !== 0 ? { transform: `translateX(${improvisedTooltipPos.shiftX}px)` } : undefined}
              >
                {IMPROVISED_HINT_TEXT}
              </span>
            </span>
            <span className="room-map-improv" role="group" aria-label="即兴优劣势">
              {([0, 1, -1] as const).map((value, index) => <button key={value} type="button" className={(value === 0 ? improvised.advantageCount === 0 : Math.sign(improvised.advantageCount) === value) ? 'is-active' : ''} onClick={() => setImprovised(current => ({ ...current, advantageCount: value === 0 ? 0 : Math.sign(current.advantageCount) === value ? current.advantageCount + value : value }))}>{['常', `优${improvised.advantageCount > 1 ? `×${improvised.advantageCount}` : ''}`, `劣${improvised.advantageCount < -1 ? `×${-improvised.advantageCount}` : ''}`][index]}</button>)}
            </span>
          </span>
          <span className="room-map-experience"><button type="button" disabled={!aimingCharacter?.experiences?.length} onClick={() => setExperienceOpen(open => !open)}>调用经历{improvised.experienceIndices.length ? ` ×${improvised.experienceIndices.length}` : ''}</button>
            {experienceOpen && <span className="room-map-experience-menu">{(aimingCharacter?.experiences ?? []).map((experience, index) => <label key={index}><input type="checkbox" checked={improvised.experienceIndices.includes(index)} disabled={!improvised.experienceIndices.includes(index) && improvised.experienceIndices.length >= (aimingCharacter?.resources.hope ?? 0)} onChange={() => setImprovised(current => ({ ...current, experienceIndices: current.experienceIndices.includes(index) ? current.experienceIndices.filter(i => i !== index) : [...current.experienceIndices, index] }))} />{experience.name} {experience.bonus ?? '+2'}</label>)}</span>}
          </span>
          <button
            type="button"
            className="room-map-aim-confirm"
            disabled={!connected || (attackBusy && !actionAiming.resolve) || effectiveActionTargetTokens.length === 0}
            onClick={() => {
              if (!aimingCharacter || !actionAimSource || !onExecuteAction) return
              setActionAiming(null)
              if (actionAiming.resolve) actionAiming.resolve(effectiveActionTargetTokens)
              else runPlayerAction(aimingCharacter, actionAimSource, actionAiming.action, effectiveActionTargetTokens)
            }}
          >
            {(attackBusy && !actionAiming.resolve) ? '执行中…' : '确认执行'}
          </button>
          <button type="button" onClick={cancelActionAiming}>取消 (Esc)</button>
        </div>
      )}
      {aiming && <div className="room-map-aim-bar" role="group" aria-label="地图攻击">
        <strong>{enemyHand.find(card => card.instanceId === aiming.enemyId)?.name ?? '怪物'} → {targetCharacter(aimingTarget)?.name ?? '选择角色 Token'}</strong>
        {(['normal', 'advantage', 'disadvantage'] as const).map((mode, index) => <button key={mode} type="button" className={aiming.advantage === mode ? 'is-active' : ''} onClick={() => setAiming(current => current ? { ...current, advantage: mode } : null)}>{['常', '优', '劣'][index]}</button>)}
        <button type="button" className="room-map-aim-confirm" disabled={!connected || !targetCharacter(aimingTarget) || attackBusy} onClick={() => {
          const enemy = enemyHand.find(card => card.instanceId === aiming.enemyId)
          const target = targetCharacter(aimingTarget)
          if (!enemy || !target) return
          setAttackBusy(true)
          void onMapAttack(enemy, target, aiming.advantage).finally(() => { setAttackBusy(false); setAiming(null) })
        }}>{attackBusy ? '攻击中…' : '确认攻击'}</button>
        <button type="button" onClick={() => setAiming(null)}>取消</button>
      </div>}

      {selected && (
        <div className="room-map-footer">
          <MapTokenEditor
            key={selected.id}
            token={selected}
            resolvedImage={resolveTokenImage(selected, tokenLibrary)}
            rangeIndex={rangeIndex}
            onRangeChange={setRangeIndex}
            save={patch => submit({ type: 'map.token.update', id: selected.id, patch })}
            remove={() => submit({ type: 'map.token.delete', id: selected.id })}
            bindingEnabled={automation.enabled && automation.mapCombatBinding}
            enemyEnabled={automation.enemyEnabled}
            actionEditorEnabled={automation.enabled && automation.actionEditor}
            isGm={isGm}
            canUnbind={isGm || selected.binding?.kind === 'character' && selected.binding.characterName === myBoundCharacterName}
            enemyHand={enemyHand}
            enemies={enemies}
            characters={characters}
            tokenStatuses={(() => {
              const key = tokenActorKey(selected)
              return key ? statuses.filter(s => s.actorKey === key) : []
            })()}
            statusDefs={statusDefs}
            onApplyStatus={onApplyStatus}
            onRemoveStatus={onRemoveStatus}
          />
        </div>
      )}
    </dialog>
  )
}
