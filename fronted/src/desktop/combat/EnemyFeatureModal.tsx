import { useModalDialog } from '../components/useModalDialog'
import EnemyFeatureCard, { type EnemyCardDisplayData } from './EnemyFeatureCard'

export default function EnemyFeatureModal({
  enemy,
  mapOpen = false,
  onClose,
}: {
  enemy: EnemyCardDisplayData
  mapOpen?: boolean
  onClose: () => void
}) {
  const dialogRef = useModalDialog(mapOpen)

  return (
    <dialog
      ref={dialogRef}
      className="enemy-feature-dialog"
      aria-labelledby="enemy-feature-dialog-title"
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
      onClick={event => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="enemy-feature-dialog__bar">
        <h2 id="enemy-feature-dialog-title">{enemy.name} · 特性卡面</h2>
        <button type="button" onClick={onClose} aria-label="关闭敌人特性">关闭</button>
      </div>
      <div className="enemy-feature-dialog__body">
        <EnemyFeatureCard enemy={enemy} variant="modal" showTracks />
      </div>
    </dialog>
  )
}
