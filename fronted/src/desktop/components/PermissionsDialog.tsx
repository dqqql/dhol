import { useEffect, useRef } from 'react'
import type { RoomPermissions, RoomPermissionsPatch } from '@dhgc/shared/desktop'

const PERMISSION_OPTIONS: Array<{ key: keyof RoomPermissions; title: string }> = [
  { key: 'playerCountdown', title: '允许玩家操控倒计时' },
  { key: 'playerFear', title: '允许玩家操控恐惧点' },
  { key: 'playerUnboundCharacter', title: '允许玩家操控其他席位的角色卡' },
  { key: 'playerStatusEditor', title: '允许玩家进入状态编辑器' },
  { key: 'playerActionEditor', title: '允许玩家进入行动编辑器' },
  { key: 'playerMapOverlay', title: '允许玩家覆盖地图' },
]

export default function PermissionsDialog({ permissions, ready, onChange, onClose }: {
  permissions: RoomPermissions
  ready: boolean
  onChange: (patch: RoomPermissionsPatch) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { const node = dialog.current; node?.showModal(); return () => node?.close() }, [])

  return <dialog ref={dialog} className="automation-dialog" onCancel={onClose} aria-labelledby="permissions-title">
    <header className="automation-dialog__header">
      <div><h2 id="permissions-title">权限设置</h2><p>玩家入座后自动掌控所选角色；主持人可操作全部角色。以下设置控制玩家的额外权限。</p></div>
      <button type="button" className="automation-dialog__close" aria-label="关闭权限设置" onClick={onClose}>✕</button>
    </header>
    <div className="automation-dialog__body">
      <section className="automation-section" aria-labelledby="permissions-player-title">
        <div className="automation-section__head">
          <h3 id="permissions-player-title">01 / 玩家权限</h3>
        </div>
        {PERMISSION_OPTIONS.map(option => <div className="automation-row" key={option.key}>
          <div><strong>{option.title}</strong></div>
          <button
            type="button"
            className={`automation-switch ${permissions[option.key] ? 'is-on' : ''}`}
            role="switch"
            aria-checked={permissions[option.key]}
            aria-label={option.title}
            disabled={!ready}
            onClick={() => onChange({ [option.key]: !permissions[option.key] })}
          ><span /></button>
        </div>)}
      </section>
    </div>
  </dialog>
}
