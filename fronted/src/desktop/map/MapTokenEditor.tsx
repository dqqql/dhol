import { useEffect, useId, useRef, useState } from 'react'
import { mapTokenSize, type ActorStatus, type CharacterSummary, type MapToken, type MapTokenBinding, type MapTokenSize, type RoomStatusDef } from '@dhgc/shared/desktop'
import type { EnemyHandCard } from '../combat/enemy-types'
import StatusAddPopover from '../components/StatusAddPopover'
import { tokenActorKey } from './map-geometry'
import RangeControl from './RangeControl'
import TokenIcon from './token-icons'

const LABEL_COLORS = ['#263950', '#004BD6', '#E6332A', '#16A34A', '#E5A000', '#7C3AED', '#111111']

export default function MapTokenEditor({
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
  betaEnabled = false,
  characters = [],
  tokenStatuses,
  statusDefs = [],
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
  betaEnabled?: boolean
  characters?: CharacterSummary[]
  tokenStatuses: ActorStatus[]
  statusDefs?: readonly RoomStatusDef[]
  onApplyStatus?: (status: Omit<ActorStatus, 'createdAt'>) => void
  onRemoveStatus?: (status: ActorStatus) => void
}) {
  const [name, setName] = useState(token.name)
  const [color, setColor] = useState(token.labelColor)
  const [bindingMenuOpen, setBindingMenuOpen] = useState(false)
  const [bindingPage, setBindingPage] = useState<'character' | 'enemy' | null>(null)
  const [colorPopoverOpen, setColorPopoverOpen] = useState(false)
  const editFormId = useId()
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
    <div className="room-map-token-editor">
      <form id={editFormId} onSubmit={handleSubmit} hidden />
      <div className="room-map-editor-badge" title={token.name}>
        <TokenIcon image={token.image} size={24} />
      </div>
      <label className="room-map-editor-field">
        <span className="room-map-field-label">名称</span>
        <input
          form={editFormId}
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
        {actorKey && (tokenStatuses.length > 0 || onApplyStatus || actionEditorEnabled) && (
          <div className="room-map-token-statuses" aria-label="Token 状态">
            {tokenStatuses.map(status => (
              <span key={status.id} className={`room-map-status-pill room-map-status-pill--${status.polarity}`}>
                <span>{status.label}{status.stacks > 1 ? ` ×${status.stacks}` : ''}</span>
                {onRemoveStatus && <button type="button" aria-label={`移除 ${status.label}`} onClick={() => onRemoveStatus(status)}>×</button>}
              </span>
            ))}
            {onApplyStatus && <StatusAddPopover actorKey={actorKey} statusDefs={statusDefs} onApplyStatus={onApplyStatus} map />}
          </div>
        )}
        {bindingEnabled && (token.binding ? (
          <span className="room-map-binding-pill">
            <span title={token.binding.kind === 'enemy' ? token.binding.enemyName : token.binding.characterName}>已绑: {token.binding.kind === 'enemy' ? token.binding.enemyName : token.binding.characterName}</span>
            {canUnbind && <button type="button" aria-label="解绑 Token" title="解绑 Token" onClick={() => save({ binding: null, enemyStatus: null })}>×</button>}
          </span>
        ) : isGm && (betaEnabled || enemyEnabled && enemyHand.length > 0) ? (
          <span className="room-map-binding-menu-wrap">
            <button type="button" className="room-map-btn-sm" aria-expanded={bindingMenuOpen} onClick={() => { setBindingMenuOpen(open => !open); setBindingPage(null) }}>绑定</button>
            {bindingMenuOpen && <span className="room-map-binding-menu" role="group" aria-label="绑定角色卡">
              {betaEnabled && bindingPage === null ? <>
                <button type="button" onClick={() => setBindingPage('character')}>玩家 ›</button>
                <button type="button" onClick={() => setBindingPage('enemy')}>敌人 ›</button>
              </> : <>
                {betaEnabled && <button type="button" onClick={() => setBindingPage(null)}>‹ 返回</button>}
                {bindingPage === 'character' ? characters.length ? characters.map(character => (
                  <button type="button" key={character.name} onClick={() => {
                    if (save({ binding: { kind: 'character', characterName: character.name }, enemyStatus: null })) setBindingMenuOpen(false)
                  }}>{character.name}</button>
                )) : <span>暂无玩家角色卡</span> : !enemyEnabled || !enemyHand.length ? <span>暂无可绑定的敌人</span> : enemyHand.map(card => (
                  <button type="button" key={card.instanceId} onClick={() => {
                    if (save({ binding: { kind: 'enemy', enemyId: card.instanceId, enemyName: card.name }, enemyStatus: { hpMarked: card.hpMarked, hpMax: card.hpMax, stressMarked: card.stressMarked, stressMax: card.stressMax, difficulty: card.difficulty, majorThreshold: card.majorThreshold, severeThreshold: card.severeThreshold, attackModifier: card.attackModifier } })) setBindingMenuOpen(false)
                  }}>{card.name}</button>
                ))}
              </>}
            </span>}
          </span>
        ) : null)}
        <RangeControl value={rangeIndex} onChange={onRangeChange} />
        <button type="submit" form={editFormId} className="button--primary room-map-btn-sm" disabled={!hasChanges}>
          保存
        </button>
        <button type="button" className="button--danger room-map-btn-sm" onClick={remove}>
          删除
        </button>
      </div>
    </div>
  )
}
