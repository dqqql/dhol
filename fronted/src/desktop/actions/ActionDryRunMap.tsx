import type { ActionScript, ActorStatus } from '@dhgc/shared/desktop'
import { statusBadgeVisual } from '../map/TokenStatusBadges'
import { computeDryRunPreview, DRY_RUN_GRID_SIZE, type SimToken } from './action-editor-helpers'

function actorKeyForSimToken(token: SimToken): string {
  if (token.binding?.kind === 'character') return `pc:${token.binding.characterName}`
  if (token.binding?.kind === 'enemy') return `enemy:${token.binding.enemyId}`
  return `enemy:${token.id}`
}

export default function ActionDryRunMap({
  action,
  tokens,
  primaryTargetId,
  activeEditTokenId,
  statuses,
  onSelectToken,
  onMoveTokenToCell,
  onReset,
}: {
  action: ActionScript | null
  tokens: SimToken[]
  primaryTargetId: string
  activeEditTokenId: string
  statuses: ActorStatus[]
  onSelectToken: (tokenId: string) => void
  onMoveTokenToCell: (x: number, y: number) => void
  onReset: () => void
}) {
  const preview = computeDryRunPreview(action, tokens, primaryTargetId)

  return (
    <div className="ae-minimap" aria-label="战术小地图预览">
      <div className="ae-minimap__head">
        <span>战术预览 (7×7)</span>
        <button type="button" className="ae-btn-sm" onClick={onReset}>
          重置位置
        </button>
      </div>
      <div className="ae-minimap__board-wrap">
        <svg
          className="ae-minimap__svg"
          viewBox={`0 0 ${DRY_RUN_GRID_SIZE} ${DRY_RUN_GRID_SIZE}`}
          role="img"
          aria-label="模拟运行 7×7 战术网格"
        >
          <defs>
            <clipPath id="ae-minimap-clip">
              <rect x="0" y="0" width={DRY_RUN_GRID_SIZE} height={DRY_RUN_GRID_SIZE} />
            </clipPath>
          </defs>
          <rect width={DRY_RUN_GRID_SIZE} height={DRY_RUN_GRID_SIZE} fill="#FAF9F6" />

          {Array.from({ length: DRY_RUN_GRID_SIZE * DRY_RUN_GRID_SIZE }, (_, idx) => {
            const cx = idx % DRY_RUN_GRID_SIZE
            const cy = Math.floor(idx / DRY_RUN_GRID_SIZE)
            const occupant = tokens.find(t => t.x === cx && t.y === cy)
            const isTargetCell = occupant ? preview.selectedTokenIds.has(occupant.id) : false
            return (
              <rect
                key={`${cx}-${cy}`}
                x={cx}
                y={cy}
                width={1}
                height={1}
                fill={isTargetCell ? 'rgba(230, 51, 42, 0.14)' : 'transparent'}
                stroke="#D0D0C8"
                strokeWidth={0.03}
                className={occupant ? undefined : 'ae-minimap__cell'}
                data-grid-cell={`${cx},${cy}`}
                onClick={() => {
                  if (!occupant) onMoveTokenToCell(cx, cy)
                }}
              />
            )
          })}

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
            const isSelectedTarget = preview.selectedTokenIds.has(token.id)
            const isPrimary = token.id === primaryTargetId
            const isActiveEdit = token.id === activeEditTokenId
            const key = actorKeyForSimToken(token)
            const tokenStatuses = statuses.filter(s => s.actorKey === key)
            const visibleBadges = tokenStatuses.slice(0, 3).map(statusBadgeVisual)

            return (
              <g
                key={token.id}
                className={`ae-minimap__token ${token.role !== 'caster' ? 'is-clickable' : ''}`}
                data-sim-token={token.id}
                data-cell={`${token.x},${token.y}`}
                data-selected-target={isSelectedTarget ? 'true' : undefined}
                style={{
                  transform: `translate(${token.x}px, ${token.y}px)`,
                  transition: 'transform 0.32s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
                onClick={() => {
                  if (token.role !== 'caster') onSelectToken(token.id)
                }}
              >
                <title>{token.name}</title>
                {isSelectedTarget && (
                  <rect
                    x={0.05}
                    y={0.05}
                    width={0.9}
                    height={0.9}
                    fill="none"
                    stroke={isPrimary ? '#E6332A' : '#004BD6'}
                    strokeWidth={0.07}
                  />
                )}
                {isActiveEdit && !isSelectedTarget && (
                  <rect
                    x={0.06}
                    y={0.06}
                    width={0.88}
                    height={0.88}
                    fill="none"
                    stroke="#111111"
                    strokeWidth={0.04}
                    strokeDasharray="0.12 0.08"
                  />
                )}
                <rect
                  x={0.14}
                  y={0.14}
                  width={0.72}
                  height={0.72}
                  fill={token.labelColor}
                  stroke="#111111"
                  strokeWidth={0.04}
                />
                <text
                  x={0.5}
                  y={0.61}
                  fill="#FFFFFF"
                  textAnchor="middle"
                  fontSize={token.shortLabel.length > 1 ? 0.28 : 0.36}
                  fontWeight="900"
                >
                  {token.shortLabel}
                </text>
                {visibleBadges.map((badge, index) => {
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
                        stroke="#111111"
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

          <rect width={DRY_RUN_GRID_SIZE} height={DRY_RUN_GRID_SIZE} fill="none" stroke="#111111" strokeWidth={0.08} pointerEvents="none" />
        </svg>
      </div>
      <div className="ae-minimap__legend">
        <span><i style={{ background: '#004BD6' }} />施法者</span>
        <span><i style={{ background: '#E6332A' }} />敌人</span>
        <span><i style={{ background: '#15803D' }} />友方</span>
        <span className="ae-minimap__hint">点击敌人设主目标 · 点空格移位</span>
      </div>
    </div>
  )
}
