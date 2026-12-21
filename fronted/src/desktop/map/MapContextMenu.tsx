import { useEffect, useRef } from 'react'
import type { ActionScript } from '@dhgc/shared/desktop'
import { actionCostBadge, actionPrimaryRange, RANGE_LABELS } from '../actions/action-editor-helpers'

export type ContextMenuTarget = { tokenId: string; x: number; y: number } & (
  | { kind: 'enemy' }
  | { kind: 'character'; characterName: string }
  | { kind: 'token'; tokenName: string }
)

export default function MapContextMenu({ menu, actions, isSpotlighted = false, onToggleSpotlight, onAttack, onInspectEnemyFeatures, onAction, onEdit, onDismiss }: {
  menu: ContextMenuTarget & { closing: boolean }
  actions?: ActionScript[]
  isSpotlighted?: boolean
  onToggleSpotlight?: () => void
  onAttack: () => void
  onInspectEnemyFeatures?: () => void
  onAction: (action: ActionScript) => void
  onEdit?: () => void
  onDismiss: () => void
}) {
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (menu.closing) return
    const closeOutside = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onDismiss()
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [menu.closing, onDismiss])

  const equipped = actions?.filter(action => action.equipped) ?? []
  return (
    <div
      ref={menuRef}
      className={`room-map-context-menu ${menu.kind === 'enemy' ? 'room-map-enemy-context' : 'room-map-player-context'} ${menu.closing ? 'is-closing' : ''}`}
      onContextMenu={event => event.preventDefault()}
      style={{ left: menu.x, top: menu.y }}
    >
      {menu.kind === 'enemy' ? (
        <>
          <button type="button" onClick={onAttack}>攻击</button>
          {onInspectEnemyFeatures && (
            <button type="button" onClick={onInspectEnemyFeatures}>查看特性</button>
          )}
        </>
      ) : menu.kind === 'character' ? (
        <>
          <div className="room-map-context-menu__head">{menu.characterName} · 装配区行动</div>
          {equipped.length === 0 ? (
            <div className="room-map-context-menu__empty">装配区暂无行动</div>
          ) : (
            equipped.map(action => {
              const range = actionPrimaryRange(action)
              const cost = actionCostBadge(action)
              return (
                <button key={action.id} type="button" onClick={() => onAction(action)}>
                  <span>{action.name}</span>
                  <span className="room-map-context-menu__meta">
                    {range && <span className="room-map-context-menu__pill">{RANGE_LABELS[range]}</span>}
                    {cost && <span className="room-map-context-menu__pill">{cost}</span>}
                  </span>
                </button>
              )
            })
          )}
          {onEdit && (
            <button type="button" className="room-map-context-menu__footer" onClick={onEdit}>
              {equipped.length === 0 ? '⚙ 打开行动编辑器…' : '⚙ 编辑行动…'}
            </button>
          )}
        </>
      ) : (
        <div className="room-map-context-menu__head">{menu.tokenName}</div>
      )}
      {onToggleSpotlight && (
        <button type="button" className="room-map-context-menu__footer" onClick={onToggleSpotlight}>
          {isSpotlighted ? '◎ 取消聚焦' : '◎ 聚焦'}
        </button>
      )}
    </div>
  )
}
