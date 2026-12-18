import { mapTokenSize, type CharacterSummary, type MapToken, type RoomAutomationSettings, type TokenStatusSide } from '@dhgc/shared/desktop'
import type { EnemyHandCard } from '../combat/enemy-types'

type Resource = 'hope' | 'armor' | 'stress' | 'hp'
export interface StatusBar { resource: Resource; side: TokenStatusSide; total: number; filled: number; polygons: string[] }
export interface TokenStatusGeometry { centerX: number; centerY: number; size: number; labelY: number }
const COLORS: Record<Resource, { fill: string; empty: string }> = {
  hp: { fill: 'var(--red)', empty: 'var(--red-subtle)' },
  armor: { fill: 'var(--status-armor)', empty: 'var(--status-armor-subtle)' },
  stress: { fill: 'var(--yellow)', empty: 'var(--yellow-subtle)' },
  hope: { fill: 'var(--semantic-hope)', empty: 'var(--hope-subtle)' },
}
const ORDER: Resource[] = ['hope', 'armor', 'stress', 'hp']

// eslint-disable-next-line react-refresh/only-export-components
export function tokenStatusBars(token: MapToken, automation: RoomAutomationSettings, isGm: boolean, characters: CharacterSummary[], enemyHand: EnemyHandCard[], geometry?: TokenStatusGeometry): StatusBar[] {
  if (!automation.enabled || !automation.mapEnabled) return []
  const bars: Array<Omit<StatusBar, 'polygons'>> = []
  if (token.binding?.kind === 'character' && automation.playerTokenStatus.enabled) {
    const characterName = token.binding.characterName
    const character = characters.find(item => item.name === characterName)
    if (!character) return []
    const r = character.resources
    const values: Record<Resource, { total: number; filled: number }> = {
      hope: { total: r.hopeMax, filled: r.hope },
      armor: { total: r.armor.length, filled: r.armor.filter(mark => !mark).length },
      stress: { total: r.stress.length, filled: r.stress.filter(Boolean).length },
      hp: { total: r.hp.length, filled: r.hp.filter(mark => !mark).length },
    }
    for (const resource of ORDER) {
      const config = automation.playerTokenStatus[resource]
      if (config.enabled && values[resource].total > 0) bars.push({ resource, side: config.side, ...values[resource] })
    }
  } else if (token.binding?.kind === 'enemy' && automation.enemyEnabled && automation.enemyTokenStatus.enabled && (isGm || automation.enemyTokenStatus.visibleToPlayers)) {
    const enemyId = token.binding.enemyId
    const card = isGm ? enemyHand.find(item => item.instanceId === enemyId) : undefined
    const status = card ?? token.enemyStatus
    if (!status) return []
    for (const resource of ['hp', 'stress'] as const) {
      const config = automation.enemyTokenStatus[resource]
      const total = resource === 'hp' ? status.hpMax : status.stressMax
      const filled = resource === 'hp' ? Math.max(0, total - status.hpMarked) : status.stressMarked
      if (config.enabled && total > 0) bars.push({ resource, side: config.side, total, filled })
    }
  }
  const counts = { top: 0, bottom: 0, left: 0, right: 0 }
  const footprint = mapTokenSize(token)
  const centerX = geometry?.centerX ?? footprint / 2
  const centerY = geometry?.centerY ?? footprint / 2
  const size = geometry?.size ?? footprint - 0.12
  const labelY = geometry?.labelY ?? footprint - 0.24
  return bars.map(bar => {
    const stack = counts[bar.side]++
    const horizontal = bar.side === 'top' || bar.side === 'bottom'
    const length = horizontal ? Math.max(0.92, footprint * 0.96) : Math.max(0.84, footprint * 0.86)
    const gap = bar.total > 1 ? Math.min(0.022, length / (bar.total * 4)) : 0
    const segment = (length - (bar.total - 1) * gap) / bar.total
    const polygons = Array.from({ length: bar.total }, (_, i) => {
      if (horizontal) {
        const x = centerX - length / 2 - 0.0225 + i * (segment + gap)
        const y = bar.side === 'top' ? centerY - size / 2 - 0.225 - stack * 0.17 : labelY + 0.41 + stack * 0.17
        return `${x + 0.045},${y} ${x + segment + 0.045},${y} ${x + segment},${y + 0.125} ${x},${y + 0.125}`
      }
      const x = bar.side === 'left' ? centerX - size / 2 - 0.225 - stack * 0.17 : centerX + size / 2 + 0.10 + stack * 0.17
      const y = centerY - length / 2 - 0.02 + (bar.total - i - 1) * (segment + gap)
      return `${x},${y + 0.04} ${x + 0.125},${y} ${x + 0.125},${y + segment} ${x},${y + segment + 0.04}`
    })
    return { ...bar, polygons }
  })
}

export default function TokenStatusBars(props: { token: MapToken; automation: RoomAutomationSettings; isGm: boolean; characters: CharacterSummary[]; enemyHand: EnemyHandCard[]; geometry?: TokenStatusGeometry; expanded?: boolean; disabled?: boolean; onSetValue?: (resource: Resource, value: number) => void }) {
  const labels = { hp: '生命', stress: '压力', armor: '护甲', hope: '希望' }
  return <g className="room-map-token-status-bars" pointerEvents={props.expanded ? 'auto' : 'none'}>
    {tokenStatusBars(props.token, props.automation, props.isGm, props.characters, props.enemyHand, props.geometry).map(bar => {
      const coords = props.expanded ? bar.polygons.flatMap(points => points.split(' ').map(pair => pair.split(',').map(Number))) : [[0, 0]]
      const cx = (Math.min(...coords.map(p => p[0])) + Math.max(...coords.map(p => p[0]))) / 2
      const cy = (Math.min(...coords.map(p => p[1])) + Math.max(...coords.map(p => p[1]))) / 2
      const dx = bar.side === 'left' ? -0.28 : bar.side === 'right' ? 0.28 : 0
      const dy = bar.side === 'top' ? -0.28 : bar.side === 'bottom' ? 0.28 : 0
      return <g key={bar.resource} className={props.expanded ? 'room-map-resource-expanded' : undefined}
        style={props.expanded ? { transformOrigin: `${cx}px ${cy}px`, transform: `translate(${dx}px, ${dy}px) scale(1.25)` } : undefined}>
        {props.expanded && <>
          <title>点击格子设置{labels[bar.resource]}，再次点击最后一个亮格可减一</title>
          <text x={cx + (bar.side === 'left' ? -0.16 : bar.side === 'right' ? 0.16 : 0)} y={cy + (bar.side === 'top' ? -0.20 : bar.side === 'bottom' ? 0.30 : 0.05)} textAnchor={bar.side === 'left' ? 'end' : bar.side === 'right' ? 'start' : 'middle'} fontSize="0.14" fontWeight="800" fill="var(--ink)" stroke="var(--surface)" strokeWidth="0.04" paintOrder="stroke" pointerEvents="none">{labels[bar.resource]} {bar.filled}/{bar.total}</text>
        </>}
        {bar.polygons.map((points, index) => {
          const value = index + 1 === bar.filled ? index : index + 1
          const setValue = () => { if (!props.disabled) props.onSetValue?.(bar.resource, value) }
          return <polygon key={index} points={points} fill={index < bar.filled ? COLORS[bar.resource].fill : COLORS[bar.resource].empty} stroke="var(--theme-line)" strokeWidth={props.expanded ? '0.025' : '0.015'}
            role={props.expanded ? 'button' : undefined} tabIndex={props.expanded && !props.disabled ? 0 : undefined}
            aria-label={props.expanded ? `${labels[bar.resource]}设为 ${value} / ${bar.total}` : undefined} aria-disabled={props.expanded ? props.disabled : undefined}
            onClick={props.expanded ? event => { event.stopPropagation(); setValue() } : undefined}
            onKeyDown={props.expanded ? event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setValue() } } : undefined} />
        })}
      </g>
    })}
  </g>
}
