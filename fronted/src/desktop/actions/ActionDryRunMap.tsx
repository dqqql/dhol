import { memo, useCallback, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { ActorStatus } from '@dhgc/shared/desktop'
import { statusBadgeVisual, type BadgeVisual } from '../map/TokenStatusBadges'
import {
  computeDryRunPreview,
  DRY_RUN_GRID_SIZE,
  MAX_SIM_FACTION_COUNT,
  simTokenActorKey,
  type DryRunPreviewConfig,
  type SimToken,
} from './action-editor-helpers'

const DRAG_THRESHOLD_PX = 4

const DRY_RUN_GRID_CELLS = Array.from({ length: DRY_RUN_GRID_SIZE * DRY_RUN_GRID_SIZE }, (_, idx) => {
  const cx = idx % DRY_RUN_GRID_SIZE
  const cy = Math.floor(idx / DRY_RUN_GRID_SIZE)
  return { cx, cy, key: `${cx}-${cy}` }
})

const DryRunGridCells = memo(function DryRunGridCells() {
  return (
    <g>
      {DRY_RUN_GRID_CELLS.map(cell => (
        <rect
          key={cell.key}
          x={cell.cx}
          y={cell.cy}
          width={1}
          height={1}
          fill="transparent"
          stroke="var(--theme-mapGrid)"
          strokeWidth={0.03}
          data-grid-cell={`${cell.cx},${cell.cy}`}
        />
      ))}
    </g>
  )
})

function clampGridCoord(value: number): number {
  return Math.max(0, Math.min(DRY_RUN_GRID_SIZE - 1, value))
}

interface DragSession {
  tokenId: string
  pointerId: number
  startClientX: number
  startClientY: number
  originX: number
  originY: number
  dragged: boolean
}

interface DragVisual {
  tokenId: string
  x: number
  y: number
  cellX: number
  cellY: number
}

const ActionDryRunMap = memo(function ActionDryRunMap({
  previewConfig,
  tokens,
  primaryTargetId,
  statuses,
  onSelectToken,
  onMoveToken,
  onAddEnemy,
  onAddAlly,
  onRemoveToken,
  onReset,
}: {
  previewConfig: DryRunPreviewConfig | null
  tokens: SimToken[]
  primaryTargetId: string
  statuses: ActorStatus[]
  onSelectToken: (tokenId: string) => void
  onMoveToken: (tokenId: string, x: number, y: number) => void
  onAddEnemy: () => void
  onAddAlly: () => void
  onRemoveToken: (tokenId: string) => void
  onReset: () => void
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const dragRef = useRef<DragSession | null>(null)
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null)

  const preview = useMemo(
    () => computeDryRunPreview(previewConfig, tokens, primaryTargetId),
    [previewConfig, tokens, primaryTargetId]
  )

  const { enemyCount, allyCount, selectedRemovableId } = useMemo(() => {
    let enemies = 0
    let allies = 0
    let removableId: string | null = null
    for (const token of tokens) {
      if (token.role === 'enemy') enemies++
      else if (token.role === 'ally') allies++
      if (token.id === primaryTargetId && token.role !== 'caster') removableId = token.id
    }
    return { enemyCount: enemies, allyCount: allies, selectedRemovableId: removableId }
  }, [tokens, primaryTargetId])

  const boardFull = tokens.length >= DRY_RUN_GRID_SIZE * DRY_RUN_GRID_SIZE

  const badgesByTokenId = useMemo(() => {
    const map = new Map<string, BadgeVisual[]>()
    for (const token of tokens) {
      const key = simTokenActorKey(token)
      const list = statuses.filter(s => s.actorKey === key).slice(0, 3).map(statusBadgeVisual)
      if (list.length > 0) map.set(token.id, list)
    }
    return map
  }, [tokens, statuses])

  const pointToGrid = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current
    if (!svg) return null
    const rect = svg.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const gx = ((clientX - rect.left) / rect.width) * DRY_RUN_GRID_SIZE
    const gy = ((clientY - rect.top) / rect.height) * DRY_RUN_GRID_SIZE
    return {
      x: clampGridCoord(gx - 0.5),
      y: clampGridCoord(gy - 0.5),
      cellX: clampGridCoord(Math.floor(gx)),
      cellY: clampGridCoord(Math.floor(gy)),
    }
  }, [])

  const handleTokenPointerDown = useCallback((token: SimToken, event: ReactPointerEvent<SVGGElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    event.stopPropagation()
    dragRef.current = {
      tokenId: token.id,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: token.x,
      originY: token.y,
      dragged: false,
    }
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch { /* ignore unsupported capture in test environments */ }
  }, [])

  const handleSvgPointerMove = useCallback((event: ReactPointerEvent<SVGSVGElement>) => {
    const session = dragRef.current
    if (!session || session.pointerId !== event.pointerId) return
    const dist = Math.hypot(event.clientX - session.startClientX, event.clientY - session.startClientY)
    if (!session.dragged && dist < DRAG_THRESHOLD_PX) return
    session.dragged = true
    const pos = pointToGrid(event.clientX, event.clientY)
    if (pos) {
      setDragVisual({
        tokenId: session.tokenId,
        x: pos.x,
        y: pos.y,
        cellX: pos.cellX,
        cellY: pos.cellY,
      })
    }
  }, [pointToGrid])

  const finishDrag = useCallback((event: ReactPointerEvent<SVGSVGElement>, cancelled: boolean) => {
    const session = dragRef.current
    if (!session || session.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragVisual(null)
    if (cancelled) return

    if (session.dragged) {
      const pos = pointToGrid(event.clientX, event.clientY)
      if (!pos) return
      const occupied = tokens.some(t => t.id !== session.tokenId && t.x === pos.cellX && t.y === pos.cellY)
      if (!occupied && (pos.cellX !== session.originX || pos.cellY !== session.originY)) {
        onMoveToken(session.tokenId, pos.cellX, pos.cellY)
      }
      return
    }

    const clickedToken = tokens.find(t => t.id === session.tokenId)
    if (clickedToken && clickedToken.role !== 'caster') {
      onSelectToken(clickedToken.id)
    }
  }, [onMoveToken, onSelectToken, pointToGrid, tokens])

  const dragTargetOccupied = useMemo(() => {
    if (!dragVisual) return false
    return tokens.some(t => t.id !== dragVisual.tokenId && t.x === dragVisual.cellX && t.y === dragVisual.cellY)
  }, [dragVisual, tokens])

  return (
    <div className="ae-minimap" aria-label="战术演练沙盘">
      <div className="ae-minimap__head">
        <span>演练沙盘 (7×7)</span>
      </div>
      <div className="ae-minimap__toolbar" role="toolbar" aria-label="沙盘单位操作">
        <button
          type="button"
          className="ae-btn-sm"
          disabled={enemyCount >= MAX_SIM_FACTION_COUNT || boardFull}
          title={enemyCount >= MAX_SIM_FACTION_COUNT ? `敌方最多 ${MAX_SIM_FACTION_COUNT} 个` : '在最近空位添加敌人'}
          onClick={onAddEnemy}
        >
          + 敌人
        </button>
        <button
          type="button"
          className="ae-btn-sm"
          disabled={allyCount >= MAX_SIM_FACTION_COUNT || boardFull}
          title={allyCount >= MAX_SIM_FACTION_COUNT ? `友方最多 ${MAX_SIM_FACTION_COUNT} 个` : '在最近空位添加盟友'}
          onClick={onAddAlly}
        >
          + 盟友
        </button>
        <button
          type="button"
          className={`ae-btn-sm ${selectedRemovableId ? 'is-danger' : ''}`}
          disabled={!selectedRemovableId}
          title={selectedRemovableId ? '移除当前选中的单位' : '请先点击选中要移除的非施法者单位'}
          onClick={() => { if (selectedRemovableId) onRemoveToken(selectedRemovableId) }}
        >
          移除选中
        </button>
        <button type="button" className="ae-btn-sm" onClick={onReset}>
          重置站位
        </button>
      </div>
      <div className="ae-minimap__board-wrap">
        <svg
          ref={svgRef}
          className="ae-minimap__svg"
          viewBox={`0 0 ${DRY_RUN_GRID_SIZE} ${DRY_RUN_GRID_SIZE}`}
          role="img"
          aria-label="模拟运行 7×7 战术网格"
          onContextMenu={e => e.preventDefault()}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={e => finishDrag(e, false)}
          onPointerCancel={e => finishDrag(e, true)}
        >
          <defs>
            <clipPath id="ae-minimap-clip">
              <rect x="0" y="0" width={DRY_RUN_GRID_SIZE} height={DRY_RUN_GRID_SIZE} />
            </clipPath>
          </defs>
          <rect width={DRY_RUN_GRID_SIZE} height={DRY_RUN_GRID_SIZE} fill="var(--theme-mapBg)" />

          <DryRunGridCells />

          {dragVisual && (
            <rect
              x={dragVisual.cellX + 0.04}
              y={dragVisual.cellY + 0.04}
              width={0.92}
              height={0.92}
              fill={dragTargetOccupied ? 'rgba(230, 51, 42, 0.12)' : 'rgba(0, 75, 214, 0.1)'}
              stroke={dragTargetOccupied ? 'var(--semantic-enemy)' : 'var(--theme-mapHighlight)'}
              strokeWidth={0.05}
              strokeDasharray="0.12 0.08"
              pointerEvents="none"
            />
          )}

          <g clipPath="url(#ae-minimap-clip)" pointerEvents="none">
            {preview.castRing && (
              <circle
                cx={preview.castRing.cx}
                cy={preview.castRing.cy}
                r={preview.castRing.radius}
                fill={preview.castRing.color}
                fillOpacity={0.07}
                stroke={preview.castRing.color}
                strokeWidth={0.05}
                strokeDasharray="0.16 0.1"
              />
            )}
            {preview.aoeRing && (
              <circle
                cx={preview.aoeRing.cx}
                cy={preview.aoeRing.cy}
                r={preview.aoeRing.radius}
                fill={preview.aoeRing.color}
                fillOpacity={0.12}
                stroke={preview.aoeRing.color}
                strokeWidth={0.06}
              />
            )}
          </g>

          {tokens.map(token => {
            const isSelected = token.role !== 'caster' && token.id === primaryTargetId
            const isDragging = dragVisual?.tokenId === token.id
            const renderX = isDragging ? dragVisual.x : token.x
            const renderY = isDragging ? dragVisual.y : token.y
            const visibleBadges = badgesByTokenId.get(token.id)

            return (
              <g
                key={token.id}
                className={`ae-minimap__token ${token.role !== 'caster' ? 'is-clickable' : ''} ${isDragging ? 'is-dragging' : ''}`}
                data-sim-token={token.id}
                data-cell={`${token.x},${token.y}`}
                data-selected-target={isSelected ? 'true' : undefined}
                style={{
                  transform: `translate(${renderX}px, ${renderY}px)`,
                  transition: isDragging ? 'none' : 'transform 0.32s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
                onPointerDown={e => handleTokenPointerDown(token, e)}
                onContextMenu={e => {
                  e.preventDefault()
                  e.stopPropagation()
                  if (token.role !== 'caster') onRemoveToken(token.id)
                }}
              >
                <title>{token.name}</title>
                {isSelected && (
                  <rect
                    x={0.05}
                    y={0.05}
                    width={0.9}
                    height={0.9}
                    rx={0.16}
                    fill="none"
                    stroke="var(--semantic-enemy)"
                    strokeWidth={0.08}
                  />
                )}
                <rect
                  x={0.14}
                  y={0.14}
                  width={0.72}
                  height={0.72}
                  rx={0.14}
                  fill={token.labelColor}
                />
                <text
                  x={0.5}
                  y={0.61}
                  fill="var(--theme-card)"
                  textAnchor="middle"
                  fontSize={token.shortLabel.length > 1 ? 0.28 : 0.36}
                  fontWeight="900"
                >
                  {token.shortLabel}
                </text>
                {visibleBadges?.map((badge, index) => {
                  const bx = 0.72 - index * 0.24
                  return (
                    <g key={badge.id} data-sim-badge={badge.glyph}>
                      <title>{badge.title}</title>
                      <rect
                        x={bx}
                        y={0.04}
                        width={0.24}
                        height={0.24}
                        fill={badge.fill}
                        stroke="var(--theme-line)"
                        strokeWidth={0.025}
                      />
                      <text
                        x={bx + 0.12}
                        y={0.22}
                        fill={badge.textColor}
                        textAnchor="middle"
                        fontSize={0.16}
                        fontWeight="900"
                      >
                        {badge.glyph}
                      </text>
                    </g>
                  )
                })}
              </g>
            )
          })}

          <rect width={DRY_RUN_GRID_SIZE} height={DRY_RUN_GRID_SIZE} fill="none" stroke="var(--theme-line)" strokeWidth={0.08} pointerEvents="none" />
        </svg>
      </div>
      <div className="ae-minimap__legend">
        <span><i style={{ background: 'var(--semantic-hope)' }} />施法者</span>
        <span><i style={{ background: 'var(--semantic-enemy)' }} />敌人</span>
        <span><i style={{ background: 'var(--semantic-ally)' }} />友方</span>
        <span className="ae-minimap__hint">切换行动保留沙盘；点击选中，拖动移位，右键移除</span>
      </div>
    </div>
  )
})

export default ActionDryRunMap
