import { memo, useCallback, useEffect, useMemo, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { BUILTIN_STATUS_PRESETS, MAP_IMAGES, MAP_CLASS_IMAGES, MAP_MONSTER_IMAGES, MAP_SIZE, mapTokenSize, fitMapToken, type ActionBlock, type ActionRange, type ActionScript, type ActorKey, type ActorStatus, type CharacterSummary, type DiceModifierMode, type MapTokenBinding, type MapTokenSize, type MapPoint, type MapStroke, type MapToken, type RoomAutomationSettings, type RoomMap } from '@dhgc/shared/desktop'
import type { EnemyHandCard } from '../combat/enemy-types'
import { actionCostBadge, actionPrimaryRange, actionRangeRadius, RANGE_LABELS, resolveAreaAroundTargetTokens } from '../actions/action-editor-helpers'
import { resolveDynamicInt } from '../actions/action-runner'
import type { RoomSync } from '../state/room-sync'
import type { PendingOperation } from '../sync/room-outbox'
import { clamp, miniMapBounds, mapPoint, simplifyStroke, shapePoints, MAP_SHAPES, MAP_RANGES, tokenTouchesRange, nearestFreeTokenCell, type MapShape } from './map-geometry'
import AvatarUpload from './AvatarUpload'
import MapOverlayEditor from './MapOverlayEditor'
import TokenIcon from './token-icons'
import RangeControl from './RangeControl'
import MiniMap from './MiniMap'
import TokenStatusBars from './TokenStatusBars'
import TokenStatusBadges from './TokenStatusBadges'
import { animateMapWindow } from './map-window-animation'
import './map.css'

const RANGE_TO_INDEX: Partial<Record<ActionRange, number>> = {
  melee: 1,
  very_close: 2,
  close: 3,
  far: 4,
  very_far: 4,
}

function tokenActorKey(token: MapToken): ActorKey | null {
  if (!token.binding) return null
  return token.binding.kind === 'character' ? `pc:${token.binding.characterName}` : `enemy:${token.binding.enemyId}`
}

const DEFAULT_VIEW = { x: 5, y: 10, zoom: 1 }
const VIEW_WIDTH = 15
const VIEW_HEIGHT = 10
const MIN_ZOOM = 0.25
const MAX_ZOOM = 4.0
const WIDTHS = [0.08, 0.16, 0.32]
const PEN_COLORS = ['#111111', '#004BD6', '#E6332A', '#16A34A', '#E5A000', '#7C3AED', '#64748B']
const LABEL_COLORS = ['#263950', '#004BD6', '#E6332A', '#16A34A', '#E5A000', '#7C3AED', '#111111']
const IMPROVISED_HINT_TEXT = '此处的选项与行动编辑器里预设的动作独立，会叠加在原来的结算上，用来保留即兴判定的能力。'

const imageLabels: Record<typeof MAP_IMAGES[number], string> = {
  bard: '吟游诗人',
  druid: '德鲁伊',
  guardian: '守护者',
  ranger: '游侠',
  rogue: '游荡者',
  seraph: '神使',
  sorcerer: '术士',
  warrior: '战士',
  wizard: '法师',
  dragon: '巨龙',
  golem: '魔像',
  ghost: '幽灵',
  'dark-mage': '黑暗法师',
  demon: '恶魔',
}

const TOOLS = [
  ['select', '选择', '🖱️'],
  ['pen', '画笔', '✏️'],
  ['eraser', '橡皮擦', '🧹'],
] as const

type View = typeof DEFAULT_VIEW
type Tool = typeof TOOLS[number][0] | 'place' | 'shape'
type StrokeStatus = 'drawing' | 'confirmed' | 'pending' | 'failed' | 'erasing'
type Gesture =
  | { type: 'pan'; pointer: number; from: MapPoint; view: View; button: number; startClient: MapPoint; tokenId: string | null; moved: boolean }
  | { type: 'pen'; pointer: number; stroke: MapStroke }
  | { type: 'shape'; pointer: number; stroke: MapStroke; from: MapPoint; shape: MapShape }
  | { type: 'token'; pointer: number; from: MapPoint; offset: MapPoint; id: string; origin: MapPoint }

function moveView(view: View): View {
  const visibleW = VIEW_WIDTH / view.zoom
  const visibleH = VIEW_HEIGHT / view.zoom
  const x = visibleW >= MAP_SIZE ? (MAP_SIZE - visibleW) / 2 : clamp(view.x, 0, MAP_SIZE - visibleW)
  const y = visibleH >= MAP_SIZE ? (MAP_SIZE - visibleH) / 2 : clamp(view.y, 0, MAP_SIZE - visibleH)
  return { ...view, x, y }
}

function cellIndex(value: number) {
  return clamp(Math.floor(value), 0, MAP_SIZE - 1)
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
  const color = status === 'failed' || isHovered ? '#E6332A' : stroke.color
  return (
    <g
      data-stroke-id={stroke.id}
      data-stroke-status={status}
      className={`room-map-stroke room-map-stroke--${status} ${isHovered ? 'is-eraser-hover' : ''}`}
    >
      {reason && <title>{reason}</title>}
      {dot ? (
        <circle cx={x} cy={y} r={isHovered ? stroke.width * 0.75 : stroke.width / 2} fill={color} />
      ) : (
        <polyline
          points={path}
          stroke={color}
          strokeWidth={isHovered ? stroke.width * 1.6 : stroke.width}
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
          <circle cx={x} cy={y} r={0.32} fill="#E6332A" />
          <text x={x} y={y} dy=".12" fontSize=".36" fill="#fff" textAnchor="middle">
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

function TokenEditor({
  token,
  save,
  remove,
  rangeIndex,
  onRangeChange,
  bindingEnabled,
  enemyEnabled,
  actionEditorEnabled,
  isGm,
  canUnbind,
  enemyHand,
  tokenStatuses,
  onApplyStatus,
  onRemoveStatus,
}: {
  token: MapToken
  save(patch: { name?: string; labelColor?: string; size?: MapTokenSize; binding?: MapTokenBinding | null; enemyStatus?: MapToken['enemyStatus'] }): boolean
  remove(): void
  rangeIndex: number
  onRangeChange(index: number): void
  bindingEnabled: boolean
  enemyEnabled: boolean
  actionEditorEnabled: boolean
  isGm: boolean
  canUnbind: boolean
  enemyHand: EnemyHandCard[]
  tokenStatuses: ActorStatus[]
  onApplyStatus?: (status: Omit<ActorStatus, 'createdAt'>) => void
  onRemoveStatus?: (status: ActorStatus) => void
}) {
  const [name, setName] = useState(token.name)
  const [color, setColor] = useState(token.labelColor)
  const [bindingMenuOpen, setBindingMenuOpen] = useState(false)
  const [colorPopoverOpen, setColorPopoverOpen] = useState(false)
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false)
  const [customStatus, setCustomStatus] = useState('')
  const colorPopoverRef = useRef<HTMLDivElement>(null)
  const actorKey = tokenActorKey(token)
  useEffect(() => {
    if (!colorPopoverOpen) return
    const dismiss = (event: PointerEvent) => {
      if (!colorPopoverRef.current?.contains(event.target as Node)) setColorPopoverOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setColorPopoverOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [colorPopoverOpen])
  const handleColorPreset = (c: string) => {
    setColor(c)
    save({ labelColor: c })
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    const patch = {
      ...(name.trim() && name.trim() !== token.name ? { name: name.trim() } : {}),
      ...(color && color !== token.labelColor ? { labelColor: color } : {}),
    }
    if (Object.keys(patch).length) save(patch)
  }

  const hasChanges = Boolean((name.trim() && name.trim() !== token.name) || color !== token.labelColor)

  return (
    <form className="room-map-token-editor" onSubmit={handleSubmit}>
      <div className="room-map-editor-badge" title={token.name}>
        <TokenIcon image={token.image} size={24} />
      </div>
      <label className="room-map-editor-field">
        <span className="room-map-field-label">名称</span>
        <input
          aria-label="Token 名称"
          required
          maxLength={48}
          value={name}
          onChange={event => setName(event.target.value)}
        />
      </label>
      <div className="room-map-editor-size">
        <span className="room-map-field-label">体型</span>
        <div className="room-map-width-group" role="group" aria-label="Token 体型">
          {([1, 2, 3] as const).map((size, index) => (
            <button key={size} type="button" className={`room-map-width-btn ${mapTokenSize(token) === size ? 'is-active' : ''}`}
              aria-pressed={mapTokenSize(token) === size} title={`${size}×${size} 格`} onClick={() => save({ size })}>
              {['小', '中', '大'][index]}
            </button>
          ))}
        </div>
      </div>
      <div className="room-map-editor-colors" ref={colorPopoverRef}>
        <button type="button" className="room-map-color-trigger room-map-btn-sm" aria-expanded={colorPopoverOpen} aria-controls="room-map-color-popover" onClick={() => setColorPopoverOpen(open => !open)}>
          <span className="room-map-color-preview" style={{ backgroundColor: color }} />名牌底色
        </button>
        {colorPopoverOpen && <div id="room-map-color-popover" className="room-map-color-popover" role="group" aria-label="名牌底色">
          <div className="room-map-color-swatches" role="group" aria-label="快捷名牌底色">
            {LABEL_COLORS.map(c => (
              <button
                key={c}
                type="button"
                className={`room-map-color-swatch ${color.toLowerCase() === c.toLowerCase() ? 'is-active' : ''}`}
                style={{ backgroundColor: c }}
                title={c}
                aria-label={`名牌底色 ${c}`}
                onClick={() => { handleColorPreset(c); setColorPopoverOpen(false) }}
              />
            ))}
            <label className="room-map-color-picker-label" title="自定义名牌底色">
              <input
                aria-label="名牌底色"
                type="color"
                value={color}
                onChange={event => setColor(event.target.value)}
              />
            </label>
          </div>
        </div>}
      </div>
      <div className="room-map-editor-actions">
        {actionEditorEnabled && actorKey && (
          <div className="room-map-token-statuses" aria-label="Token 状态">
            {tokenStatuses.map(status => (
              <span key={status.id} className={`room-map-status-pill room-map-status-pill--${status.polarity}`}>
                <span>{status.label}{status.stacks > 1 ? ` ×${status.stacks}` : ''}</span>
                {onRemoveStatus && <button type="button" aria-label={`移除 ${status.label}`} onClick={() => onRemoveStatus(status)}>×</button>}
              </span>
            ))}
            {onApplyStatus && (
              <span className="room-map-status-add-wrap">
                <button type="button" className="room-map-btn-sm" onClick={() => setStatusPopoverOpen(open => !open)}>+ 状态</button>
                {statusPopoverOpen && (
                  <div className="room-map-status-popover" role="group" aria-label="施加 Token 状态">
                    <div className="room-map-status-presets">
                      {BUILTIN_STATUS_PRESETS.map(preset => (
                        <button key={preset.statusId} type="button" onClick={() => {
                          onApplyStatus({
                            id: crypto.randomUUID(),
                            actorKey,
                            statusId: preset.statusId,
                            label: preset.label,
                            polarity: preset.polarity,
                            stacks: 1,
                            visibility: 'public',
                            expiresOn: 'manual',
                            effects: preset.effects.map(e => ({ ...e })),
                          })
                          setStatusPopoverOpen(false)
                        }}>{preset.label}</button>
                      ))}
                    </div>
                    <div className="room-map-status-custom">
                      <input
                        maxLength={24}
                        placeholder="自定义标签"
                        value={customStatus}
                        onChange={e => setCustomStatus(e.target.value)}
                        onKeyDown={e => {
                          if (e.key !== 'Enter') return
                          e.preventDefault()
                          const trimmed = customStatus.trim()
                          if (!trimmed) return
                          onApplyStatus({
                            id: crypto.randomUUID(),
                            actorKey,
                            statusId: `custom_${Date.now().toString(36)}`,
                            label: trimmed,
                            polarity: 'debuff',
                            stacks: 1,
                            visibility: 'public',
                            expiresOn: 'manual',
                          })
                          setCustomStatus('')
                          setStatusPopoverOpen(false)
                        }}
                      />
                      <button type="button" className="room-map-btn-sm button--primary" onClick={() => {
                        const trimmed = customStatus.trim()
                        if (!trimmed) return
                        onApplyStatus({
                          id: crypto.randomUUID(),
                          actorKey,
                          statusId: `custom_${Date.now().toString(36)}`,
                          label: trimmed,
                          polarity: 'debuff',
                          stacks: 1,
                          visibility: 'public',
                          expiresOn: 'manual',
                        })
                        setCustomStatus('')
                        setStatusPopoverOpen(false)
                      }}>加</button>
                    </div>
                  </div>
                )}
              </span>
            )}
          </div>
        )}
        {bindingEnabled && (token.binding ? <span className="room-map-binding-pill"><span title={token.binding.kind === 'enemy' ? token.binding.enemyName : token.binding.characterName}>已绑: {token.binding.kind === 'enemy' ? token.binding.enemyName : token.binding.characterName}</span>{canUnbind && <button type="button" aria-label="解绑 Token" title="解绑 Token" onClick={() => save({ binding: null, enemyStatus: null })}>×</button>}</span> : isGm && enemyEnabled && enemyHand.length > 0 ? <span className="room-map-binding-menu-wrap"><button type="button" className="room-map-btn-sm" aria-expanded={bindingMenuOpen} onClick={() => setBindingMenuOpen(open => !open)}>绑定</button>{bindingMenuOpen && <span className="room-map-binding-menu" role="group" aria-label="绑定怪物手牌">{enemyHand.map(card => <button type="button" key={card.instanceId} onClick={() => { save({ binding: { kind: 'enemy', enemyId: card.instanceId, enemyName: card.name }, enemyStatus: { hpMarked: card.hpMarked, hpMax: card.hpMax, stressMarked: card.stressMarked, stressMax: card.stressMax } }); setBindingMenuOpen(false) }}>{card.name}</button>)}</span>}</span> : null)}
        <RangeControl value={rangeIndex} onChange={onRangeChange} />
        <button type="submit" className="button--primary room-map-btn-sm" disabled={!hasChanges}>
          保存
        </button>
        <button type="button" className="button--danger room-map-btn-sm" onClick={remove}>
          删除
        </button>
      </div>
    </form>
  )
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
  sync,
  pending,
  connected,
  onClose,
  automation,
  isGm,
  myBoundCharacterName,
  enemyHand,
  characters,
  characterActions = {},
  statuses = [],
  onMapAttack,
  onExecuteAction,
  tokenMoveModes = {},
  onOpenActionEditor,
  onApplyStatus,
  onRemoveStatus,
  combatToast,
}: {
  map: RoomMap
  sync: RoomSync
  pending: PendingOperation[]
  connected: boolean
  onClose(): void
  automation: RoomAutomationSettings
  isGm: boolean
  myBoundCharacterName?: string
  enemyHand: EnemyHandCard[]
  characters: CharacterSummary[]
  characterActions?: Record<string, ActionScript[]>
  statuses?: ActorStatus[]
  onMapAttack: (enemy: EnemyHandCard, target: CharacterSummary, advantage: DiceModifierMode) => Promise<void>
  onExecuteAction?: (character: CharacterSummary, sourceToken: MapToken, action: ActionScript, targetTokens: MapToken[], selectTargets: (block: Extract<ActionBlock, { kind: 'select_targets' }>) => Promise<MapToken[] | null>, getImprovised: () => { advantageCount: number; experienceBonus: number; experienceCount: number }) => Promise<void>
  tokenMoveModes?: Record<string, 'knockback' | 'pull'>
  onOpenActionEditor?: (character: CharacterSummary) => void
  onApplyStatus?: (status: Omit<ActorStatus, 'createdAt'>) => void
  onRemoveStatus?: (status: ActorStatus) => void
  combatToast?: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [minimized, setMinimized] = useState(false)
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
  const [shape, setShape] = useState<MapShape>('rectangle')
  const [image, setImage] = useState<typeof MAP_IMAGES[number]>('bard')
  const [color, setColor] = useState('#111111')
  const [width, setWidth] = useState(WIDTHS[1])
  const [selectedId, setSelectedId] = useState('')
  const [rangeIndex, setRangeIndex] = useState(0)
  const [draft, setDraft] = useState<MapStroke | null>(null)
  const [dragged, setDragged] = useState<{ id: string; position: MapPoint; anchor: MapPoint } | null>(null)
  const [recentlyDraggedId, setRecentlyDraggedId] = useState<string | null>(null)
  const dragTransitionTimer = useRef<number | null>(null)
  useEffect(() => () => { if (dragTransitionTimer.current !== null) window.clearTimeout(dragTransitionTimer.current) }, [])
  const [notice, setNotice] = useState('')
  const [isSpaceHeld, setIsSpaceHeld] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const [hoverCell, setHoverCell] = useState<MapPoint | null>(null)
  const [hoverStrokeId, setHoverStrokeId] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<
    | { kind: 'enemy'; tokenId: string; x: number; y: number; closing: boolean }
    | { kind: 'character'; tokenId: string; characterName: string; x: number; y: number; closing: boolean }
    | null
  >(null)
  const contextCloseTimerRef = useRef<number | null>(null)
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
  const changeImprovised = (next: { advantageCount: number; experienceIndices: number[] }) => setImprovised(next)
  const resetImprovised = () => { changeImprovised({ advantageCount: 0, experienceIndices: [] }); setExperienceOpen(false) }
  const getImprovised = () => {
    const character = characters.find(c => c.name === actionAiming?.characterName) ?? characters.find(c => c.name === actionActorNameRef.current)
    const selected = improvisedRef.current.experienceIndices.map(index => character?.experiences?.[index]).filter(Boolean)
    return { advantageCount: improvisedRef.current.advantageCount, experienceCount: selected.length, experienceBonus: selected.reduce((sum, experience) => sum + (Number(experience?.bonus?.match(/[+-]?\d+/)?.[0]) || 2), 0) }
  }
  const actionActorNameRef = useRef('')
  const selectTargetsForAction = (character: CharacterSummary, sourceToken: MapToken, action: ActionScript) =>
    (selectBlock: Extract<ActionBlock, { kind: 'select_targets' }>) => new Promise<MapToken[] | null>(resolve => {
      actionActorNameRef.current = character.name
      setActionAiming({ sourceId: sourceToken.id, characterName: character.name, action, selectBlock, targetIds: [], resolve })
    })
  const cancelActionAiming = useCallback(() => {
    actionAiming?.resolve?.(null)
    setActionAiming(null)
  }, [actionAiming])
  const contextMenuRef = useRef<HTMLDivElement>(null)

  const dismissContextMenu = useCallback(() => {
    setContextMenu(current => {
      if (!current || current.closing) return current
      if (contextCloseTimerRef.current !== null) window.clearTimeout(contextCloseTimerRef.current)
      contextCloseTimerRef.current = window.setTimeout(() => {
        contextCloseTimerRef.current = null
        setContextMenu(null)
      }, 140)
      return { ...current, closing: true }
    })
  }, [])

  const openContextMenu = useCallback((next: { kind: 'enemy'; tokenId: string; x: number; y: number } | { kind: 'character'; tokenId: string; characterName: string; x: number; y: number }) => {
    if (contextCloseTimerRef.current !== null) {
      window.clearTimeout(contextCloseTimerRef.current)
      contextCloseTimerRef.current = null
    }
    setContextMenu({ ...next, closing: false })
  }, [])

  useEffect(() => () => {
    if (contextCloseTimerRef.current !== null) window.clearTimeout(contextCloseTimerRef.current)
  }, [])

  useEffect(() => {
    if (!contextMenu || contextMenu.closing) return
    const closeOutside = (event: PointerEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(event.target as Node)) dismissContextMenu()
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [contextMenu, dismissContextMenu])

  const projected = useMemo(() => projectMap(map, pending), [map, pending])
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
    setHoverCell(null)
    setHoverStrokeId(null)
    setAddMenuOpen(false)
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
    const isInput = (el: EventTarget | null) =>
      el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement || el instanceof HTMLButtonElement

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (aiming || actionAiming || contextMenu)) { e.preventDefault(); setAiming(null); cancelActionAiming(); dismissContextMenu(); return }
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
  }, [minimized, aiming, actionAiming, contextMenu, dismissContextMenu, cancelActionAiming])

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

  function pointerDown(event: ReactPointerEvent<SVGSVGElement>) {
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
           const maxCount = current.selectBlock.maxCount === undefined ? 12 : resolveDynamicInt(current.selectBlock.maxCount, characters.find(c=>c.name===current.characterName), 1, 12).value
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
    } else if (tool === 'eraser') {
      const id = target.closest('[data-stroke-id]')?.getAttribute('data-stroke-id')
      if (id && sync.mapFailures().has(id)) sync.clearMapFailure(id)
      else if (id) submit({ type: 'map.stroke.delete', id })
    } else if (tool === 'place') {
      const id = crypto.randomUUID()
      if (
        submit({
          type: 'map.token.create',
          token: {
            id,
            image,
            name: imageLabels[image],
            labelColor: '#263950',
            x: cellIndex(point[0]),
            y: cellIndex(point[1]),
            ...(automation.enabled && automation.mapCombatBinding && myBoundCharacterName ? { binding: { kind: 'character' as const, characterName: myBoundCharacterName } } : {}),
          },
        })
      ) {
        setSelectedId(id)
        setTool('select')
      }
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
    const point = pointAt(event)
    if (aiming) setAimPoint(point)

    if (tool === 'place') {
      setHoverCell([cellIndex(point[0]), cellIndex(point[1])])
    }
    if (tool === 'eraser') {
      const strokeNode = (event.target as Element).closest('[data-stroke-id]')
      setHoverStrokeId(strokeNode?.getAttribute('data-stroke-id') ?? null)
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
    } else {
      const [x, y] = dragPosition(active, point)
      setDragged({ id: active.id, position: [x + active.offset[0], y + active.offset[1]], anchor: [x, y] })
    }
  }

  function pointerEnd(event: ReactPointerEvent<SVGSVGElement>, cancelled = false) {
    setIsPanning(false)
    const active = gesture.current
    if (!active || active.pointer !== event.pointerId) return
    gesture.current = null

    if (!cancelled && active.type === 'pan' && active.button === 2 && !active.moved && Math.hypot(event.clientX - active.startClient[0], event.clientY - active.startClient[1]) < 4 && active.tokenId && automation.enabled) {
      const token = projected.tokens.get(active.tokenId)
      const binding = token?.binding
      if (binding?.kind === 'enemy' && automation.enemyEnabled && automation.mapCombatBinding && isGm && enemyHand.some(card => card.instanceId === binding.enemyId)) {
        openContextMenu({ kind: 'enemy', tokenId: active.tokenId, x: event.clientX, y: event.clientY })
      } else if (binding?.kind === 'character' && automation.actionEditor && (isGm || binding.characterName === myBoundCharacterName)) {
        openContextMenu({ kind: 'character', tokenId: active.tokenId, characterName: binding.characterName, x: event.clientX, y: event.clientY })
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
            setHoverCell(null)
            setHoverStrokeId(null)
          }}
        >
          <defs>
            <marker id="room-map-attack-arrow" markerWidth="0.34" markerHeight="0.26" refX="0.28" refY="0.13" orient="auto" markerUnits="userSpaceOnUse"><path d="M 0 0 L 0.34 0.13 L 0 0.26 L 0.08 0.13 Z" fill="#E6332A" /></marker>
            <pattern id="room-map-grid-minor" width="1" height="1" patternUnits="userSpaceOnUse">
              <path d="M 1 0 H 0 V 1" fill="none" stroke="#DCDCD4" strokeWidth=".04" />
            </pattern>
            <pattern id="room-map-grid-major" width="5" height="5" patternUnits="userSpaceOnUse">
              <path d="M 5 0 H 0 V 5" fill="none" stroke="#B8B8AE" strokeWidth=".08" />
            </pattern>
          </defs>

          {/* 地图背景与多级网格 */}
          <rect width={MAP_SIZE} height={MAP_SIZE} fill="#F9F9F6" />
          {!minimized && projected.overlay && (
            <image className="room-map-overlay-image" href={projected.overlay} width={MAP_SIZE} height={MAP_SIZE} pointerEvents="none" />
          )}
          <rect width={MAP_SIZE} height={MAP_SIZE} fill="url(#room-map-grid-minor)" />
          <rect width={MAP_SIZE} height={MAP_SIZE} fill="url(#room-map-grid-major)" />
          <rect width={MAP_SIZE} height={MAP_SIZE} fill="none" stroke="#111111" strokeWidth=".1" />

          {/* 地图中心十字标记 (20, 20) */}
          <line x1="19.4" y1="20" x2="20.6" y2="20" stroke="#888882" strokeWidth=".06" strokeLinecap="round" />
          <line x1="20" y1="19.4" x2="20" y2="20.6" stroke="#888882" strokeWidth=".06" strokeLinecap="round" />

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
                stroke="#004BD6"
                strokeWidth="0.06"
                strokeDasharray="0.16 0.1"
                rx="0.05"
              />
            </g>
          )}

          {/* 新增 Token 模式下的实时预览虚影 */}
          {tool === 'place' && hoverCell && (
            <g className="room-map-place-ghost" transform={`translate(${hoverCell[0]} ${hoverCell[1]})`} pointerEvents="none">
              <rect
                x="0.05"
                y="0.05"
                width="0.9"
                height="0.9"
                fill="rgba(0, 75, 214, 0.14)"
                stroke="#004BD6"
                strokeWidth="0.05"
                strokeDasharray="0.12 0.08"
                rx="0.05"
              />
              <g opacity="0.8">
                <TokenIcon image={image} x={0.06} y={0.06} size={0.88} />
              </g>
              <rect x="0.18" y="0.77" width="0.64" height="0.22" rx="0.04" fill="#004BD6" />
              <text x="0.5" y="0.93" fill="#ffffff" textAnchor="middle" fontSize="0.15" fontWeight="800">
                放置
              </text>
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

                    {/* 选中高亮光环 */}
                    {isSelected && (
                      <g className="room-map-selection-halo">
                        <circle
                          cx={centerX}
                          cy={centerY}
                          r={size / 2 + 0.08}
                          fill="rgba(0, 75, 214, 0.18)"
                          stroke="#004BD6"
                          strokeWidth="0.06"
                        />
                      </g>
                    )}

                    <TokenIcon image={token.image} x={centerX - size / 2} y={centerY - size / 2} size={size} />
                    {!minimized && <TokenStatusBars token={token} automation={automation} isGm={isGm} characters={characters} enemyHand={enemyHand} geometry={{ centerX, centerY, size, labelY }} />}
                    {!minimized && automation.enabled && automation.actionEditor && tokenStatuses.length > 0 && (
                      <TokenStatusBadges token={token} statuses={tokenStatuses} />
                    )}
                    {isAttackTarget && <circle className="room-map-range-highlight" cx={centerX} cy={centerY} r={size / 2 + 0.035} fill="none" stroke={aiming?.targetId === token.id || isActionSelected ? '#E6332A' : '#004BD6'} strokeWidth={aiming?.targetId === token.id || isActionSelected ? '0.085' : '0.065'} pointerEvents="none" />}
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
                          stroke="#111111"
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
                )
              })
            )}
          </g>
          {aimingStart && aimingTip && <line x1={aimingStart[0]} y1={aimingStart[1]} x2={aimingTip[0]} y2={aimingTip[1]} stroke="#E6332A" strokeWidth="0.065" strokeLinecap="round" markerEnd="url(#room-map-attack-arrow)" pointerEvents="none" />}
        </svg>
  )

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
        if (aiming || actionAiming || contextMenu) { setAiming(null); cancelActionAiming(); dismissContextMenu(); return }
        void closeMap()
      }}
    >
      {combatToast}
      <header className="room-map-header">
        <div className="room-map-header-left">
          <h2 id="room-map-heading">房间地图</h2>
          <p className="room-map-header-hint">{tool === 'shape' ? '按住左键拖动绘制图形' : '右键移动 左键选中 滚轮缩放'}</p>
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
          <button type="button" className="room-map-close" onClick={minimizeMap}>最小化</button>
          <button type="button" className="room-map-close" onClick={closeMap}>关闭</button>
        </div>
      </header>

      <div className="room-map-tools" role="group" aria-label="地图工具">
        <div className="room-map-tools-left">
          <div className="room-map-tool-group">
            {TOOLS.map(([id, label, icon]) => (
              <button
                type="button"
                key={id}
                className={`room-map-btn ${tool === id ? 'is-active' : ''}`}
                aria-label={label}
                aria-pressed={tool === id}
                onClick={() => setTool(id)}
                title={label}
              >
                <span className="room-map-tool-icon">{icon}</span>
                <span>{label}</span>
              </button>
            ))}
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
            <div className="room-map-width-group" role="group" aria-label="画笔粗细">
              {WIDTHS.map((val, idx) => (
                <button
                  key={val}
                  type="button"
                  className={`room-map-width-btn ${width === val ? 'is-active' : ''}`}
                  aria-pressed={width === val}
                  onClick={() => {
                    setWidth(val)
                    setTool(current => current === 'shape' ? current : 'pen')
                  }}
                  title={['细 (0.08)', '中 (0.16)', '粗 (0.32)'][idx]}
                >
                  <span className="room-map-width-line" style={{ height: `${(idx + 1) * 2 + 1}px` }} />
                  <span>{['细', '中', '粗'][idx]}</span>
                </button>
              ))}
            </div>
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

        <MapOverlayEditor
          overlay={projected.overlay}
          onOpen={() => setAddMenuOpen(false)}
          onApply={image => submit({ type: 'map.overlay.set', image })}
        />

        {/* 新增 Token 选项 */}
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
            className={`room-map-btn ${tool === 'place' ? 'is-active' : ''}`}
            aria-expanded={addMenuOpen}
            aria-controls="room-map-add-menu"
            onClick={() => setAddMenuOpen(open => !open)}
            title="选择图案后在地图上放置新 Token"
          >
            <span>➕ 新增 Token</span>
          </button>
          {addMenuOpen && (
            <div id="room-map-add-menu" className="room-map-add-menu" role="group" aria-label="新增 Token 类型">
              {([['职业', MAP_CLASS_IMAGES], ['怪物', MAP_MONSTER_IMAGES]] as const).map(([category, images]) => (
                <div key={category} className="room-map-add-column" role="group" aria-label={category}>
                  <span className="room-map-menu-heading">{category}</span>
                  {images.map(id => (
                    <button key={id} type="button" className="room-map-btn" onClick={() => {
                      setImage(id)
                      setTool('place')
                      setAddMenuOpen(false)
                      addButton.current?.focus()
                    }}>
                      <TokenIcon image={id} size={26} />
                      <span>{imageLabels[id]}</span>
                    </button>
                  ))}
                  {category === '怪物' && <AvatarUpload onConfirm={avatar => {
                    const position = nearestFreeTokenCell([view.x + VIEW_WIDTH / view.zoom / 2, view.y + VIEW_HEIGHT / view.zoom / 2], projected.tokens.values())
                    if (!position) { setNotice('地图上没有可用的空格'); return false }
                    const id = crypto.randomUUID()
                    if (!submit({ type: 'map.token.create', token: {
                      id, image: avatar, name: '自选头像', labelColor: '#263950', x: position[0], y: position[1],
                      ...(automation.enabled && automation.mapCombatBinding && myBoundCharacterName ? { binding: { kind: 'character' as const, characterName: myBoundCharacterName } } : {}),
                    } })) return false
                    setSelectedId(id)
                    setTool('select')
                    setAddMenuOpen(false)
                    addButton.current?.focus()
                    return true
                  }} />}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="room-map-board-container">
        {mapBoard}
      </div>

      {contextMenu && (
        <div
          ref={contextMenuRef}
          className={`room-map-context-menu ${contextMenu.kind === 'enemy' ? 'room-map-enemy-context' : 'room-map-player-context'} ${contextMenu.closing ? 'is-closing' : ''}`}
          onContextMenu={event => event.preventDefault()}
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          {contextMenu.kind === 'enemy' ? (
            <button type="button" onClick={() => {
              const token = projected.tokens.get(contextMenu.tokenId)
              const binding = token?.binding
              if (binding?.kind === 'enemy') setAiming({ sourceId: token!.id, enemyId: binding.enemyId, targetId: null, advantage: 'normal' })
              dismissContextMenu()
            }}>攻击</button>
          ) : (/* eslint-disable react-hooks/refs -- the nested callbacks read refs only after clicks */ (() => {
            const character = characters.find(c => c.name === contextMenu.characterName)
            const sourceToken = projected.tokens.get(contextMenu.tokenId)
            const equipped = (characterActions[contextMenu.characterName] ?? []).filter(a => a.equipped)
            const grouped = new Map<string, ActionScript[]>()
            for (const act of equipped) {
              const key = act.groupName?.trim() || ''
              const list = grouped.get(key)
              if (list) list.push(act)
              else grouped.set(key, [act])
            }
            const startAction = (action: ActionScript) => {
              dismissContextMenu()
              if (!character || !sourceToken) return
              resetImprovised()
              const selectBlock = action.body.find((b): b is Extract<ActionBlock, { kind: 'select_targets' }> => b.kind === 'select_targets')
              if (selectBlock && selectBlock.mode !== 'self') {
                let preselected: string[] = []
                if (selectBlock.mode === 'area_around_self') {
                  const radius = actionRangeRadius(selectBlock.range)
                  preselected = [...projected.tokens.values()]
                    .filter(t => t.id !== sourceToken.id && tokenTouchesRange(sourceToken, radius, t))
                    .filter(t => selectBlock.faction === 'any' || (selectBlock.faction === 'enemy' ? t.binding?.kind === 'enemy' : t.binding?.kind === 'character'))
                    .slice(0, selectBlock.maxCount === undefined ? 12 : resolveDynamicInt(selectBlock.maxCount, character, 1, 12).value)
                    .map(t => t.id)
                }
                setActionAiming({
                  sourceId: sourceToken.id,
                  characterName: character.name,
                  action,
                  selectBlock,
                  targetIds: preselected,
                })
                return
              }
              if (onExecuteAction) {
                setAttackBusy(true)
                void onExecuteAction(character, sourceToken, action, [], selectTargetsForAction(character, sourceToken, action), getImprovised).finally(() => { setAttackBusy(false); resetImprovised() })
              }
            }
            return (
              <>
                <div className="room-map-context-menu__head">{contextMenu.characterName} · 装配区行动</div>
                {equipped.length === 0 ? (
                  <div className="room-map-context-menu__empty">装配区暂无行动</div>
                ) : (
                  [...grouped.entries()].map(([groupName, items]) => (
                    <div key={groupName || '__default__'}>
                      {groupName && <div className="room-map-context-menu__group">{groupName}</div>}
                      {items.map(action => {
                        const range = actionPrimaryRange(action)
                        const cost = actionCostBadge(action)
                        return (
                          <button key={action.id} type="button" onClick={() => startAction(action)}>
                            <span>{action.name}</span>
                            <span className="room-map-context-menu__meta">
                              {range && <span className="room-map-context-menu__pill">{RANGE_LABELS[range]}</span>}
                              {cost && <span className="room-map-context-menu__pill">{cost}</span>}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  ))
                )}
                {character && onOpenActionEditor && (
                  <button
                    type="button"
                    className="room-map-context-menu__footer"
                    onClick={() => { dismissContextMenu(); onOpenActionEditor(character) }}
                  >
                    {equipped.length === 0 ? '⚙ 打开行动编辑器…' : '⚙ 编辑行动…'}
                  </button>
                )}
              </>
            )
          })() /* eslint-enable react-hooks/refs */)}
        </div>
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
              {([0, 1, -1] as const).map((value, index) => <button key={value} type="button" className={(value === 0 ? improvised.advantageCount === 0 : Math.sign(improvised.advantageCount) === value) ? 'is-active' : ''} onClick={() => changeImprovised({ ...improvisedRef.current, advantageCount: value === 0 ? 0 : Math.sign(improvisedRef.current.advantageCount) === value ? improvisedRef.current.advantageCount + value : value })}>{['常', `优${improvised.advantageCount > 1 ? `×${improvised.advantageCount}` : ''}`, `劣${improvised.advantageCount < -1 ? `×${-improvised.advantageCount}` : ''}`][index]}</button>)}
            </span>
          </span>
          <span className="room-map-experience"><button type="button" disabled={!characters.find(c => c.name === actionAiming.characterName)?.experiences?.length} onClick={() => setExperienceOpen(open => !open)}>调用经历{improvised.experienceIndices.length ? ` ×${improvised.experienceIndices.length}` : ''}</button>
            {experienceOpen && <span className="room-map-experience-menu">{(characters.find(c => c.name === actionAiming.characterName)?.experiences ?? []).map((experience, index) => <label key={index}><input type="checkbox" checked={improvised.experienceIndices.includes(index)} disabled={!improvised.experienceIndices.includes(index) && improvised.experienceIndices.length >= (characters.find(c => c.name === actionAiming.characterName)?.resources.hope ?? 0)} onChange={() => changeImprovised({ ...improvisedRef.current, experienceIndices: improvisedRef.current.experienceIndices.includes(index) ? improvisedRef.current.experienceIndices.filter(i => i !== index) : [...improvisedRef.current.experienceIndices, index] })} />{experience.name} {experience.bonus ?? '+2'}</label>)}</span>}
          </span>
          <button
            type="button"
            className="room-map-aim-confirm"
            disabled={!connected || (attackBusy && !actionAiming.resolve) || effectiveActionTargetTokens.length === 0}
            onClick={() => {
              const character = characters.find(c => c.name === actionAiming.characterName)
              const sourceToken = projected.tokens.get(actionAiming.sourceId)
              const targets = effectiveActionTargetTokens
              if (!character || !sourceToken || !onExecuteAction) return
              const act = actionAiming.action
              if (actionAiming.resolve) { actionAiming.resolve(targets); setActionAiming(null); return }
              setAttackBusy(true)
              setActionAiming(null)
              void onExecuteAction(character, sourceToken, act, targets, selectTargetsForAction(character, sourceToken, act), getImprovised).finally(() => { setAttackBusy(false); resetImprovised() })
            }}
          >
            {attackBusy ? '执行中…' : '确认执行'}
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
          <TokenEditor
            key={selected.id}
            token={selected}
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
            tokenStatuses={(() => {
              const key = tokenActorKey(selected)
              return key ? statuses.filter(s => s.actorKey === key) : []
            })()}
            onApplyStatus={onApplyStatus}
            onRemoveStatus={onRemoveStatus}
          />
        </div>
      )}
    </dialog>
  )
}
