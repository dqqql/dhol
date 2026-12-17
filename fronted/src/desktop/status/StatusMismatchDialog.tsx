import { useModalDialog } from '../components/useModalDialog'

export interface StatusMismatchInfo {
  statusName: string
  targetName: string
  reason: string
}

export default function StatusMismatchDialog({
  info,
  mapOpen,
  onClose,
}: {
  info: StatusMismatchInfo
  mapOpen: boolean
  onClose: () => void
}) {
  const dialogRef = useModalDialog(mapOpen)

  return (
    <dialog
      ref={dialogRef}
      className="combat-damage-prompt"
      aria-labelledby="status-mismatch-title"
      onCancel={e => { e.preventDefault(); onClose() }}
    >
      <div className="combat-damage-prompt__head">
        <strong id="status-mismatch-title">状态类型不匹配</strong>
        <button type="button" className="button button--ghost" onClick={onClose}>关闭</button>
      </div>
      <p><strong>状态：</strong>{info.statusName}</p>
      <p><strong>目标：</strong>{info.targetName}</p>
      <p>{info.reason}</p>
      <div className="combat-damage-prompt__actions">
        <button type="button" className="button--primary" onClick={onClose}>知道了</button>
      </div>
    </dialog>
  )
}
