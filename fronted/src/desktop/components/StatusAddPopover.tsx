import { useState } from 'react'
import { BUILTIN_STATUS_PRESETS, statusDefToActorStatus, type ActorStatus, type RoomStatusDef, type StatusPolarity } from '@dhgc/shared/desktop'

type StatusInput = Pick<ActorStatus, 'statusId' | 'label' | 'polarity' | 'effects'>

export default function StatusAddPopover({ actorKey, statusDefs = [], onApplyStatus, map = false, disabled = false }: {
  actorKey: ActorStatus['actorKey']
  statusDefs?: readonly RoomStatusDef[]
  onApplyStatus: (status: Omit<ActorStatus, 'createdAt'>) => void
  map?: boolean
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('')
  const [polarity, setPolarity] = useState<StatusPolarity>('debuff')
  const prefix = map ? 'room-map-status' : 'character-status'
  const apply = (status: StatusInput) => {
    onApplyStatus({ ...status, id: crypto.randomUUID(), actorKey, stacks: 1, visibility: 'public', expiresOn: 'manual' })
    setOpen(false)
  }
  const applyDef = (def: RoomStatusDef) => {
    onApplyStatus(statusDefToActorStatus(def, actorKey))
    setOpen(false)
  }

  return (
    <div className={`${prefix}-add-wrap`}>
      <button type="button" className={map ? 'room-map-btn-sm' : 'character-status-add-btn'} disabled={disabled} aria-expanded={open} onClick={() => setOpen(value => !value)}>+ 状态</button>
      {open && (
        <div className={`${prefix}-popover`} role="group" aria-label={map ? '施加 Token 状态' : '添加角色状态'}>
          <div className={`${prefix}-presets`}>
            {BUILTIN_STATUS_PRESETS.map(({ statusId, label, polarity, effects }) => (
              <button
                key={statusId}
                type="button"
                className={map ? undefined : `character-status-preset character-status-preset--${polarity}`}
                disabled={disabled}
                onClick={() => apply({ statusId, label, polarity, effects: effects.map(effect => ({ ...effect })) })}
              >{label}</button>
            ))}
            {statusDefs.map(def => (
              <button
                key={def.id}
                type="button"
                className={map ? undefined : `character-status-preset character-status-preset--${def.polarity}`}
                disabled={disabled}
                onClick={() => applyDef(def)}
              >{def.name}</button>
            ))}
          </div>
          <form className={`${prefix}-custom`} onSubmit={event => {
            event.preventDefault()
            const trimmed = label.trim()
            if (disabled || !trimmed) return
            apply({ statusId: `custom_${Date.now().toString(36)}`, label: trimmed, polarity })
            setLabel('')
          }}>
            <input maxLength={24} placeholder={map ? '自定义标签' : '自定义状态'} value={label} onChange={event => setLabel(event.target.value)} />
            {!map && (
              <select aria-label="状态性质" value={polarity} onChange={event => setPolarity(event.target.value as StatusPolarity)}>
                <option value="debuff">负面</option>
                <option value="buff">增益</option>
                <option value="neutral">中性</option>
              </select>
            )}
            <button type="submit" disabled={disabled} className={map ? 'room-map-btn-sm button--primary' : 'button--primary'}>{map ? '加' : '添加'}</button>
          </form>
        </div>
      )}
    </div>
  )
}
