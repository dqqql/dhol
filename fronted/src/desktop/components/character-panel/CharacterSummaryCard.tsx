import { memo, useMemo, useState } from 'react'
import { ACTION_EXPIRY_ZH, ACTION_TRAIT_ZH, CHARACTER_ATTRIBUTES, STATUS_CLEAR_ON_ZH, computeEffectiveCharacter, effectiveStatusClearOn, formatStatBreakdownTooltip, type ActorStatus, type CharacterSummary, type EffectiveStatDetail, type RoomStatusDef, type TrackResource } from '@dhgc/shared/desktop'
import { stripWeaponTraitPrefix } from '../../combat/damage-formula'
import StatusAddPopover from '../StatusAddPopover'
import ResourceTrack from './ResourceTrack'

const attributes: Array<[keyof CharacterSummary['attributes'], string]> = CHARACTER_ATTRIBUTES.map(key => [key, ACTION_TRAIT_ZH[key]])

function CharacterSummaryCard({
  character,
  ready,
  canOperate = true,
  targetingActive = false,
  isSelectedTarget = false,
  onSelectTarget,
  onHope,
  onMark,
  onDetail,
  onActions,
  onNotes,
  onDelete,
  onAddIndicator,
  onAdjustIndicator,
  onQuickRollStat,
  binding,
  actionEditorEnabled = false,
  statusAutomationEnabled = false,
  statusDefs = [],
  equippedActionCount = 0,
  statuses = [],
  onApplyStatus,
  onRemoveStatus,
}: {
  character: CharacterSummary
  ready: boolean
  canOperate?: boolean
  targetingActive?: boolean
  isSelectedTarget?: boolean
  onSelectTarget?: () => void
  onHope: (delta: 1 | -1) => void
  onMark: (resource: TrackResource, index: number, marked: boolean) => void
  onDetail: () => void
  onActions?: () => void
  onNotes: () => void
  onDelete: () => void
  onAddIndicator: (name: string, value: number) => void
  onAdjustIndicator: (id: string, delta: 1 | -1) => void
  onQuickRollStat: (character: CharacterSummary, statName: string, statVal: string) => void
  binding?: { label: string; title: string; disabled: boolean; own: boolean; onClick: () => void }
  actionEditorEnabled?: boolean
  statusAutomationEnabled?: boolean
  statusDefs?: readonly RoomStatusDef[]
  equippedActionCount?: number
  statuses?: ActorStatus[]
  onApplyStatus?: (status: Omit<ActorStatus, 'createdAt'>) => void
  onRemoveStatus?: (status: ActorStatus) => void
}) {
  const [addingIndicator, setAddingIndicator] = useState(false)
  const [indicatorName, setIndicatorName] = useState('')
  const [indicatorValue, setIndicatorValue] = useState('1')
  const value = (item: string | null) => item ?? '—'
  const effective = useMemo(
    () => computeEffectiveCharacter(character, statuses, statusAutomationEnabled, statusDefs),
    [character, statuses, statusAutomationEnabled, statusDefs],
  )
  const formatStat = (raw: string | null, detail: EffectiveStatDetail, signed = false) => {
    if (!detail.modified || detail.effective === null) return value(raw)
    return signed && detail.effective > 0 ? `+${detail.effective}` : String(detail.effective)
  }
  const statClass = (detail: EffectiveStatDetail) =>
    !detail.modified ? '' : detail.delta > 0 ? 'stat-modified is-stat-buff' : 'stat-modified is-stat-debuff'
  const evasionText = formatStat(character.evasion, effective.evasion)
  const primaryDamageDice = stripWeaponTraitPrefix(character.primaryWeaponDamage)
  const secondaryDamageDice = stripWeaponTraitPrefix(character.secondaryWeaponDamage)
  const hopeSlots = Array.from({ length: character.resources.hopeMax || 6 }, (_, i) => i < character.resources.hope)
  const indicators = character.resources.indicators ?? []

  return <article
    className={[
      'character-card',
      targetingActive ? 'is-targetable' : '',
      isSelectedTarget ? 'is-target-selected' : '',
    ].filter(Boolean).join(' ')}
    data-target-card={targetingActive ? 'true' : undefined}
    data-character-key={`${character.name}:${character.generation}`}
    aria-labelledby={`character-${character.generation}`}
    onClickCapture={event => {
      if (!targetingActive || !onSelectTarget) return
      event.preventDefault()
      event.stopPropagation()
      onSelectTarget()
    }}
  >
    {targetingActive && (
      <div className="character-target-banner" aria-hidden="true">
        {isSelectedTarget ? `已锁定 · 闪避 ${evasionText}` : `点击锁定 · 闪避 ${evasionText}`}
      </div>
    )}
    {indicators.length > 0 && <div className="character-indicators" aria-label={`${character.name}的指示物`}>
      {indicators.map((indicator, index) => <span key={indicator.id} className="character-indicator-anchor">
        <button type="button" className={`character-indicator character-indicator--${index % 6}`} aria-label={`${indicator.name} ${indicator.value}，左键增加，右键减少`} aria-describedby={`indicator-tip-${character.generation}-${indicator.id}`} disabled={!ready || !canOperate} onClick={() => onAdjustIndicator(indicator.id, 1)} onContextMenu={event => { event.preventDefault(); if (ready && canOperate) onAdjustIndicator(indicator.id, -1) }}>{indicator.value}</button>
        <span id={`indicator-tip-${character.generation}-${indicator.id}`} className="character-indicator-tooltip" role="tooltip">
          <strong>{indicator.name} · {indicator.value}</strong>
          <span>左键增加 · 右键减少</span>
        </span>
      </span>)}
    </div>}
    <header className="character-card__identity">
      <div className="player-title-row">
        <h2 id={`character-${character.generation}`} className="player-name">{character.name}</h2>
        <span className="player-sub">
          {[character.profession, character.level && `${character.level}级`].filter(Boolean).join(' · ')}
          {effective.proficiency.modified && effective.proficiency.effective !== null && (
            <span className={`stat-tooltip-anchor ${statClass(effective.proficiency)}`} style={{ marginLeft: 6 }}>
              熟练 {effective.proficiency.effective}
              <span className="stat-mod-tooltip" role="tooltip">{formatStatBreakdownTooltip(effective.proficiency)}</span>
            </span>
          )}
        </span>
      </div>
      <div className="character-card__actions">
        {canOperate && <button type="button" className="btn-indicator-add" disabled={!ready || indicators.length >= 6} onClick={() => setAddingIndicator(open => !open)}>指示物</button>}
        {binding && <button type="button" className={`btn-character-bind ${binding.own ? 'is-bound' : ''}`} title={binding.title} disabled={!ready || binding.disabled} onClick={binding.onClick}>{binding.label}</button>}
        {canOperate && <button type="button" className="btn-remove-player" disabled={!ready} onClick={onDelete}>移除</button>}
      </div>
    </header>
    {(statuses.length > 0 || onApplyStatus) && (
      <div className="character-card__statuses" aria-label={`${character.name}的状态`}>
        {statuses.map(status => {
          const clearOn = effectiveStatusClearOn(status)
          const clearText = status.clearOn ? `${STATUS_CLEAR_ON_ZH[clearOn]}${status.remainingCount ? `（剩 ${status.remainingCount} 次）` : ''}` : ACTION_EXPIRY_ZH[status.expiresOn]
          const tip = [
            `${status.label}${status.stacks > 1 ? ` ×${status.stacks}` : ''}（${clearText}）`,
            status.reminderText,
          ].filter(Boolean).join(' · ')
          return (
            <span
              key={status.id}
              className={`character-status-tag character-status-tag--${status.polarity} ${status.visibility === 'gm_only' ? 'is-gm-only' : ''}`}
              title={tip}
            >
              <span className="character-status-tag__label">{status.label}{status.stacks > 1 ? ` ×${status.stacks}` : ''}{status.remainingCount && status.remainingCount > 1 ? ` · ${status.remainingCount}` : ''}</span>
              {onRemoveStatus && <button type="button" className="character-status-tag__remove" aria-label={`移除状态 ${status.label}`} disabled={!ready} onClick={() => onRemoveStatus(status)}>×</button>}
            </span>
          )
        })}
        {onApplyStatus && <StatusAddPopover actorKey={`pc:${character.name}`} statusDefs={statusDefs} onApplyStatus={onApplyStatus} disabled={!ready} />}
      </div>
    )}
    {canOperate && addingIndicator && <form className="indicator-popover" onSubmit={event => { event.preventDefault(); const number = Number(indicatorValue); if (!indicatorName.trim() || !Number.isSafeInteger(number) || number < 1 || number > 999) return; onAddIndicator(indicatorName.trim(), number); setIndicatorName(''); setIndicatorValue('1'); setAddingIndicator(false) }}>
      <label>名字<input autoFocus maxLength={32} value={indicatorName} onChange={event => setIndicatorName(event.target.value)} required /></label>
      <label>初始数值<input type="number" min="1" max="999" step="1" value={indicatorValue} onChange={event => setIndicatorValue(event.target.value)} required /></label>
      <div><button type="button" onClick={() => setAddingIndicator(false)}>取消</button><button type="submit" className="button--primary">添加</button></div>
    </form>}
    <section className="character-card__resources" aria-label="四项资源">
      <div className="hope-control">
        <div className="hope-control__label">
          <strong className="track-title--blue">希望</strong>
          <span>{character.resources.hope} / {character.resources.hopeMax}</span>
        </div>
        <div className="hope-wrap">
          <div className="hope-diamonds">
            {hopeSlots.map((active, i) => <span key={i} className={`hope-diamond ${active ? 'active' : ''}`} />)}
          </div>
          <b className="hope-number">{character.resources.hope}</b>
        </div>
        {canOperate && <div className="track-steppers">
          <button type="button" disabled={!ready || character.resources.hope === 0} onClick={() => onHope(-1)} aria-label="减少一点希望">−</button>
          <button type="button" disabled={!ready || character.resources.hope === character.resources.hopeMax} onClick={() => onHope(1)} aria-label="增加一点希望">+</button>
        </div>}
      </div>
      <ResourceTrack resource="hp" marks={character.resources.hp} disabled={!ready || !canOperate} onChange={(index, marked) => onMark('hp', index, marked)} />
      <ResourceTrack resource="stress" marks={character.resources.stress} disabled={!ready || !canOperate} onChange={(index, marked) => onMark('stress', index, marked)} />
      <ResourceTrack resource="armor" marks={character.resources.armor} disabled={!ready || !canOperate} onChange={(index, marked) => onMark('armor', index, marked)} />
    </section>
    <dl className="character-card__combat">
      <div className={effective.evasion.modified ? `stat-tooltip-anchor ${statClass(effective.evasion)}` : undefined}>
        <dt>闪避</dt>
        <dd>{evasionText}</dd>
        {effective.evasion.modified && <span className="stat-mod-tooltip" role="tooltip">{formatStatBreakdownTooltip(effective.evasion)}</span>}
      </div>
      <div className={effective.armorScore.modified ? `stat-tooltip-anchor ${statClass(effective.armorScore)}` : undefined}>
        <dt>护甲值</dt>
        <dd>{formatStat(character.armorValue, effective.armorScore)}</dd>
        {effective.armorScore.modified && <span className="stat-mod-tooltip" role="tooltip">{formatStatBreakdownTooltip(effective.armorScore)}</span>}
      </div>
      <div className={effective.majorThreshold.modified ? `stat-tooltip-anchor ${statClass(effective.majorThreshold)}` : undefined}>
        <dt>轻伤阈值</dt>
        <dd>{formatStat(character.minorThreshold, effective.majorThreshold)}</dd>
        {effective.majorThreshold.modified && <span className="stat-mod-tooltip" role="tooltip">{formatStatBreakdownTooltip(effective.majorThreshold)}</span>}
      </div>
      <div className={effective.severeThreshold.modified ? `stat-tooltip-anchor ${statClass(effective.severeThreshold)}` : undefined}>
        <dt>重伤阈值</dt>
        <dd>{formatStat(character.majorThreshold, effective.severeThreshold)}</dd>
        {effective.severeThreshold.modified && <span className="stat-mod-tooltip" role="tooltip">{formatStatBreakdownTooltip(effective.severeThreshold)}</span>}
      </div>
    </dl>
    <dl className="character-card__attributes">
      {attributes.map(([key, label]) => {
        const detail = effective.attributes[key]
        const val = formatStat(character.attributes[key], detail, true)
        const rollVal = detail.effective !== null ? String(detail.effective) : val
        return <div key={key} className={`attr-cell ${detail.modified ? `stat-tooltip-anchor ${statClass(detail)}` : ''}`}>
          <button type="button" disabled={!ready || !canOperate || character.attributes[key] === null}
            aria-label={`${character.name} ${label}${val}，掷二元骰`} onClick={() => onQuickRollStat(character, label, rollVal)}>
            <span>{label}</span><strong>{val}</strong>
          </button>
          {detail.modified && <span className="stat-mod-tooltip" role="tooltip">{formatStatBreakdownTooltip(detail, true)}</span>}
        </div>
      })}
    </dl>
    <div className="character-card__weapons">
      <div className="weapon-info"><small>主武器</small><strong>{value(character.primaryWeaponName)}</strong><span className="weapon-info__stats">{primaryDamageDice && <span className="weapon-info__damage">{primaryDamageDice}</span>}<span className="weapon-info__details">{[character.primaryWeaponTrait, character.primaryWeaponRange].filter(Boolean).join(' · ') || '属性 / 攻击距离未填写'}</span></span></div>
      {character.experiences?.map((experience, index) => <div className="experience-info" key={`${experience.kind}-${index}`}>
        <small>{experience.kind === 'ancestry' ? '种族经历' : '经历'}</small>
        <strong>{experience.name}</strong>
        <span>{experience.bonus ?? '—'}</span>
      </div>)}
      {character.secondaryWeaponName && <div className="weapon-info"><small>副武器</small><strong>{character.secondaryWeaponName}</strong><span className="weapon-info__stats">{secondaryDamageDice && <span className="weapon-info__damage">{secondaryDamageDice}</span>}<span className="weapon-info__details">{[character.secondaryWeaponTrait, character.secondaryWeaponRange].filter(Boolean).join(' · ') || '属性 / 攻击距离未填写'}</span></span></div>}
    </div>
    <footer className={actionEditorEnabled && onActions ? 'character-card__footer--3col' : undefined}>
      <button type="button" className="button button--primary btn-detail" onClick={onDetail}>完整信息</button>
      {actionEditorEnabled && onActions && (
        <button type="button" className="btn-actions" onClick={onActions}>
          行动{equippedActionCount > 0 && <span className="btn-actions__count">{equippedActionCount}</span>}
        </button>
      )}
      <button type="button" className="btn-notes" onClick={onNotes}>笔记</button>
    </footer>
  </article>
}

export default memo(CharacterSummaryCard)
