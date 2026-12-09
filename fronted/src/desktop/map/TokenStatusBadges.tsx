import { mapTokenSize, type ActorStatus, type MapToken } from '@dhgc/shared/desktop'

export interface BadgeVisual {
  id: string
  glyph: string
  fill: string
  textColor: string
  gmOnly: boolean
  stacks: number
  title: string
}

const PRESET_VISUALS: Record<string, { glyph: string; fill: string; textColor: string }> = {
  vulnerable: { glyph: '易', fill: '#E6332A', textColor: '#FFFFFF' },
  restrained: { glyph: '束', fill: '#E5A000', textColor: '#111111' },
  hidden: { glyph: '隐', fill: '#004BD6', textColor: '#FFFFFF' },
  resistance_phy: { glyph: '盾', fill: '#004BD6', textColor: '#FFFFFF' },
  resistance_mag: { glyph: '盾', fill: '#004BD6', textColor: '#FFFFFF' },
}

// eslint-disable-next-line react-refresh/only-export-components
export function statusBadgeVisual(status: ActorStatus): BadgeVisual {
  const preset = PRESET_VISUALS[status.statusId]
  const firstChar = [...status.label.trim()][0] ?? '?'
  if (status.visibility === 'gm_only') {
    return {
      id: status.id,
      glyph: preset?.glyph ?? firstChar,
      fill: '#4A4A45',
      textColor: '#FFFFFF',
      gmOnly: true,
      stacks: status.stacks,
      title: `${status.label}${status.stacks > 1 ? ` ×${status.stacks}` : ''}（仅 GM）`,
    }
  }
  if (preset) {
    return {
      id: status.id,
      glyph: preset.glyph,
      fill: preset.fill,
      textColor: preset.textColor,
      gmOnly: false,
      stacks: status.stacks,
      title: `${status.label}${status.stacks > 1 ? ` ×${status.stacks}` : ''}`,
    }
  }
  const fill = status.polarity === 'debuff' ? '#E6332A' : status.polarity === 'buff' ? '#004BD6' : '#334155'
  return {
    id: status.id,
    glyph: firstChar,
    fill,
    textColor: '#FFFFFF',
    gmOnly: false,
    stacks: status.stacks,
    title: `${status.label}${status.stacks > 1 ? ` ×${status.stacks}` : ''}`,
  }
}

export default function TokenStatusBadges({
  token,
  statuses,
}: {
  token: MapToken
  statuses: ActorStatus[]
}) {
  if (!statuses.length) return null
  const footprint = mapTokenSize(token)
  const visible = statuses.slice(0, 3).map(statusBadgeVisual)
  const overflow = statuses.length - visible.length
  const stampSize = 0.22
  const gap = 0.015
  const rightX = footprint - stampSize - 0.02

  return (
    <g className="room-map-token-status-badges" pointerEvents="none">
      {visible.map((badge, index) => {
        const y = 0.02 + index * (stampSize + gap)
        return (
          <g key={badge.id} data-status-badge={badge.id}>
            <title>{badge.title}</title>
            <rect
              x={rightX}
              y={y}
              width={stampSize}
              height={stampSize}
              fill={badge.fill}
              stroke="#111111"
              strokeWidth="0.02"
              strokeDasharray={badge.gmOnly ? '0.045 0.03' : undefined}
            />
            <text
              x={rightX + stampSize / 2}
              y={y + stampSize * 0.74}
              fill={badge.textColor}
              textAnchor="middle"
              fontSize="0.145"
              fontWeight="900"
            >
              {badge.glyph}
            </text>
            {badge.stacks > 1 && (
              <g>
                <rect
                  x={rightX - 0.08}
                  y={y + stampSize - 0.1}
                  width={0.12}
                  height={0.11}
                  fill="#111111"
                />
                <text
                  x={rightX - 0.02}
                  y={y + stampSize - 0.015}
                  fill="#FFFFFF"
                  textAnchor="middle"
                  fontSize="0.085"
                  fontWeight="900"
                >
                  {badge.stacks}
                </text>
              </g>
            )}
          </g>
        )
      })}
      {overflow > 0 && (
        <g data-status-overflow={overflow}>
          <rect
            x={rightX - stampSize - gap}
            y={0.02}
            width={stampSize}
            height={stampSize}
            fill="#111111"
            stroke="#FFFFFF"
            strokeWidth="0.015"
          />
          <text
            x={rightX - stampSize / 2 - gap}
            y={0.02 + stampSize * 0.72}
            fill="#FFFFFF"
            textAnchor="middle"
            fontSize="0.12"
            fontWeight="900"
          >
            +{overflow}
          </text>
        </g>
      )}
    </g>
  )
}
