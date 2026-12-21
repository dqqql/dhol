import type { EnemyFeature } from '@dhgc/shared/desktop'
import { formatSignedModifier } from './damage-formula'

export interface EnemyCardDisplayData {
  name: string
  subtitle?: string
  tier?: string | number
  enemyType?: string
  description?: string
  motives?: string
  difficulty: number
  majorThreshold: number
  severeThreshold: number
  hpMax: number
  hpMarked?: number
  stressMax: number
  stressMarked?: number
  attackModifier: number
  attackWeapon?: string
  attackRange?: string
  damageFormula: string
  attackDamageType?: string
  experiences?: string
  features?: EnemyFeature[]
  source?: 'manual' | 'pbdh'
}

function formatTierLabel(tier?: string | number): string | null {
  if (tier === undefined || tier === null) return null
  const trimmed = String(tier).trim()
  if (!trimmed) return null
  if (/^\d+$/.test(trimmed)) return `位阶 ${trimmed}`
  return trimmed
}

export default function EnemyFeatureCard({
  enemy,
  variant = 'library',
  showTracks = true,
}: {
  enemy: EnemyCardDisplayData
  variant?: 'library' | 'modal'
  showTracks?: boolean
}) {
  const hpMarked = Math.max(0, Math.min(enemy.hpMax, enemy.hpMarked ?? 0))
  const stressMarked = Math.max(0, Math.min(enemy.stressMax, enemy.stressMarked ?? 0))
  const hpRemaining = enemy.hpMax - hpMarked
  const hpPct = enemy.hpMax > 0 ? Math.round((hpRemaining / enemy.hpMax) * 100) : 0
  const tierLabel = formatTierLabel(enemy.tier)
  const features = enemy.features ?? []

  const attackParts = [
    formatSignedModifier(enemy.attackModifier),
    enemy.attackWeapon,
    enemy.attackRange,
    `${enemy.damageFormula}${enemy.attackDamageType ? ` (${enemy.attackDamageType})` : ''}`,
  ].filter(Boolean)

  return (
    <div className={`enemy-card-face enemy-card-face--extended ${variant === 'modal' ? 'enemy-card-face--modal' : ''}`}>
      <header className="enemy-card-head">
        <div className="enemy-card-title-wrap">
          <div className="enemy-card-heading">
            <strong className="enemy-card-name">{enemy.name}</strong>
            {enemy.subtitle && <span className="enemy-card-subtitle">{enemy.subtitle}</span>}
          </div>
          <span className="enemy-card-mini-hp">{hpRemaining}/{enemy.hpMax}</span>
        </div>
        {(tierLabel || enemy.enemyType || enemy.source === 'pbdh') && (
          <div className="enemy-card-badges">
            {tierLabel && <span className="enemy-card-badge enemy-card-badge--tier">{tierLabel}</span>}
            {enemy.enemyType && <span className="enemy-card-badge enemy-card-badge--type">{enemy.enemyType}</span>}
            {enemy.source === 'pbdh' && <span className="enemy-card-badge enemy-card-badge--source">PBDH</span>}
          </div>
        )}
        <div className="enemy-card-hp-strip" aria-hidden="true">
          <span style={{ width: `${Math.max(0, Math.min(100, hpPct))}%` }} />
        </div>
      </header>

      {(enemy.description || enemy.motives) && (
        <div className="enemy-card-lore">
          {enemy.description && <p className="enemy-card-desc">{enemy.description}</p>}
          {enemy.motives && (
            <p className="enemy-card-motives">
              <strong>动机与战术：</strong>
              <span>{enemy.motives}</span>
            </p>
          )}
        </div>
      )}

      <div className="enemy-card-combat-stats">
        <div className="enemy-stat-cell"><span>难度</span><b>{enemy.difficulty}</b></div>
        <div className="enemy-stat-cell"><span>阈值(重/严)</span><b>{enemy.majorThreshold} / {enemy.severeThreshold}</b></div>
        <div className="enemy-stat-cell"><span>生命</span><b>{variant === 'modal' && enemy.hpMarked !== undefined ? `${hpRemaining}/${enemy.hpMax}` : enemy.hpMax}</b></div>
        <div className="enemy-stat-cell"><span>压力</span><b>{variant === 'modal' && enemy.stressMarked !== undefined ? `${stressMarked}/${enemy.stressMax}` : enemy.stressMax}</b></div>
        <div className="enemy-stat-cell enemy-stat-cell--wide">
          <span>攻击</span>
          <b>{attackParts.join(' · ')}</b>
        </div>
      </div>

      {enemy.experiences && (
        <div className="enemy-card-experiences">
          <span>经历</span>
          <p>{enemy.experiences}</p>
        </div>
      )}

      {showTracks && (
        <div className="enemy-card-tracks">
          {([
            ['生命', hpMarked, enemy.hpMax, 'hp'],
            ['压力', stressMarked, enemy.stressMax, 'stress'],
          ] as const).map(([label, marked, max, resource]) => (
            <div className="enemy-track-row" key={resource}>
              <div className="enemy-track-label">
                <span>{label}</span>
                <b>{marked}/{max}</b>
              </div>
              <div className="enemy-track-pips" aria-hidden="true">
                {Array.from({ length: max }, (_, i) => (
                  <span key={i} className={`enemy-pip enemy-pip--${resource} ${i < marked ? 'filled' : ''}`} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <section className="enemy-card-features" aria-label="敌人特性">
        <div className="enemy-card-features__head">
          <span>特性</span>
          {features.length > 0 && <b>{features.length}</b>}
        </div>
        {features.length === 0 ? (
          <p className="enemy-card-features__empty">暂无特性条目</p>
        ) : (
          <ul className="enemy-feature-list">
            {features.map((feature, index) => (
              <li key={`${feature.name}-${index}`} className="enemy-feature-item">
                <div className="enemy-feature-item__head">
                  <strong className="enemy-feature-item__name">
                    {feature.name}
                    {feature.originalName && <span className="enemy-feature-item__orig"> ({feature.originalName})</span>}
                  </strong>
                  <span className="enemy-feature-item__kind">{feature.kind || '特性'}</span>
                </div>
                {feature.description && (
                  <p className="enemy-feature-item__desc">{feature.description}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
