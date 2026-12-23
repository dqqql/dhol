import { useEffect, useId, useRef, useState } from 'react'
import { mapTokenSize, type ActorStatus, type CharacterSummary, type MapToken, type MapTokenBinding, type MapTokenSize, type RoomEnemyTemplate, type RoomStatusDef } from '@dhgc/shared/desktop'
import type { EnemyHandCard } from '../combat/enemy-types'
import StatusAddPopover from '../components/StatusAddPopover'
import { tokenActorKey } from './map-geometry'
import RangeControl from './RangeControl'
import TokenIcon from './token-icons'

const LABEL_COLORS = ['#263950', '#004BD6', '#E6332A', '#16A34A', '#E5A000', '#7C3AED', '#111111']

export default function MapTokenEditor({
  token,
  resolvedImage,
  save,
  remove,
  rangeIndex,
  onRangeChange,
  actionEditorEnabled,
  isGm,
  enemyHand,
  enemies = [],
  characters = [],
  tokenStatuses,
  statusDefs = [],
  onApplyStatus,
  onRemoveStatus,
}: {
  token: MapToken
  resolvedImage?: string
  save(patch: { name?: string; labelColor?: string; size?: MapTokenSize; binding?: MapTokenBinding | null; enemyStatus?: MapToken['enemyStatus'] }): boolean
  remove(): void
  rangeIndex: number
  onRangeChange(index: number): void
  bindingEnabled?: boolean
  enemyEnabled?: boolean
  actionEditorEnabled: boolean
  isGm: boolean
  canUnbind?: boolean
  enemyHand: EnemyHandCard[]
  enemies?: readonly RoomEnemyTemplate[]
  characters?: readonly CharacterSummary[]
  tokenStatuses: ActorStatus[]
  statusDefs?: readonly RoomStatusDef[]
  onApplyStatus?: (status: Omit<ActorStatus, 'createdAt'>) => void
  onRemoveStatus?: (status: ActorStatus) => void
}) {
  const [name, setName] = useState(token.name)
  const [color, setColor] = useState(token.labelColor)
  const [bindingMenuOpen, setBindingMenuOpen] = useState(false)
  const [bindingTab, setBindingTab] = useState<'enemy' | 'player'>('enemy')
  const [colorPopoverOpen, setColorPopoverOpen] = useState(false)
  const editFormId = useId()
  const colorPopoverRef = useRef<HTMLDivElement>(null)
  const bindingMenuRef = useRef<HTMLSpanElement>(null)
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
  useEffect(() => {
    if (!bindingMenuOpen) return
    const dismiss = (event: PointerEvent) => {
      if (!bindingMenuRef.current?.contains(event.target as Node)) setBindingMenuOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setBindingMenuOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [bindingMenuOpen])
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
        <TokenIcon image={resolvedImage ?? token.image} size={24} />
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
        {token.binding && (
          <span className="room-map-binding-pill">
            <span title={token.binding.kind === 'enemy' ? token.binding.enemyName : token.binding.characterName}>
              {token.binding.kind === 'enemy' ? '敌人' : '玩家'}: {token.binding.kind === 'enemy' ? token.binding.enemyName : token.binding.characterName}
            </span>
          </span>
        )}
        {isGm && (
          <span className="room-map-binding-menu-wrap" ref={bindingMenuRef}>
            <button
              type="button"
              className="room-map-btn-sm"
              aria-expanded={bindingMenuOpen}
              onClick={() => setBindingMenuOpen(open => !open)}
            >
              绑定
            </button>
            {token.binding && (
              <button
                type="button"
                className="room-map-btn-sm"
                title="仅解绑此棋子并转为纯图片 NPC，不影响房间席位"
                onClick={() => {
                  save({ binding: null, enemyStatus: null })
                  setBindingMenuOpen(false)
                }}
              >
                解绑
              </button>
            )}
            {bindingMenuOpen && (
              <span className="room-map-binding-menu room-map-binding-menu--two-level" role="group" aria-label="绑定目标">
                <span className="room-map-binding-tabs" role="tablist" aria-label="绑定类型">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={bindingTab === 'enemy'}
                    className={bindingTab === 'enemy' ? 'is-active' : ''}
                    onClick={() => setBindingTab('enemy')}
                  >
                    敌人
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={bindingTab === 'player'}
                    className={bindingTab === 'player' ? 'is-active' : ''}
                    onClick={() => setBindingTab('player')}
                  >
                    玩家
                  </button>
                </span>
                <span className="room-map-binding-list">
                  {bindingTab === 'enemy' ? (
                    enemies.length > 0 ? (
                      enemies.map(enemy => (
                        <button
                          type="button"
                          key={enemy.id}
                          onClick={() => {
                            save({
                              binding: { kind: 'enemy', enemyId: enemy.id, enemyName: enemy.name },
                              enemyStatus: {
                                hpMarked: 0,
                                hpMax: enemy.hpMax,
                                stressMarked: 0,
                                stressMax: enemy.stressMax,
                                difficulty: enemy.difficulty,
                                majorThreshold: enemy.majorThreshold,
                                severeThreshold: enemy.severeThreshold,
                                attackModifier: enemy.attackModifier,
                              },
                            })
                            setBindingMenuOpen(false)
                          }}
                        >
                          {enemy.name}
                        </button>
                      ))
                    ) : enemyHand.length > 0 ? (
                      enemyHand.map(card => (
                        <button
                          type="button"
                          key={card.instanceId}
                          onClick={() => {
                            save({
                              binding: { kind: 'enemy', enemyId: card.instanceId, enemyName: card.name },
                              enemyStatus: {
                                hpMarked: card.hpMarked,
                                hpMax: card.hpMax,
                                stressMarked: card.stressMarked,
                                stressMax: card.stressMax,
                                difficulty: card.difficulty,
                                majorThreshold: card.majorThreshold,
                                severeThreshold: card.severeThreshold,
                                attackModifier: card.attackModifier,
                              },
                            })
                            setBindingMenuOpen(false)
                          }}
                        >
                          {card.name}
                        </button>
                      ))
                    ) : (
                      <span className="room-map-binding-empty">房间敌人库暂无敌人</span>
                    )
                  ) : characters.length > 0 ? (
                    characters.map(character => (
                      <button
                        type="button"
                        key={character.name}
                        onClick={() => {
                          save({
                            binding: { kind: 'character', characterName: character.name },
                            enemyStatus: null,
                          })
                          setBindingMenuOpen(false)
                        }}
                      >
                        {character.name}
                      </button>
                    ))
                  ) : (
                    <span className="room-map-binding-empty">房间暂无角色卡</span>
                  )}
                </span>
              </span>
            )}
          </span>
        )}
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
