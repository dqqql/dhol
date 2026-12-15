import { useModalDialog } from './useModalDialog'

const SUPPORT_COPY =
  '万分感谢！您的支持是我最大的动力。不过无论是否有人支持，我都会持续免费更新下去。所以支持也不会获得额外的权益。只是会让我干活更快（赛博挥鞭QaQ）。下方是爱发电链接'

export default function SupportDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useModalDialog()

  return (
    <dialog
      ref={dialogRef}
      className="support-dialog"
      aria-labelledby="support-dialog-title"
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
      onClick={event => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="support-dialog__head">
        <h2 id="support-dialog-title">支持我❤️</h2>
        <button
          type="button"
          className="support-dialog__close"
          onClick={onClose}
          aria-label="关闭支持弹窗"
        >
          ✕
        </button>
      </div>
      <div className="support-dialog__body">
        <p className="support-dialog__copy">{SUPPORT_COPY}</p>
      </div>
      <div className="support-dialog__actions">
        <a
          className="support-dialog__link"
          href="https://afdian.com/a/imbdg"
          target="_blank"
          rel="noopener noreferrer"
        >
          前往爱发电 ↗
        </a>
      </div>
    </dialog>
  )
}
