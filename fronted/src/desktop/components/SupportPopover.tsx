const SUPPORT_COPY =
  '万分感谢！您的支持是我最大的动力。不过无论是否有人支持，我都会持续免费更新下去。所以支持也不会获得额外的权益。只是会让我干活更快（赛博挥鞭QaQ）。下方是爱发电链接'

export default function SupportPopover({ onClose }: { onClose: () => void }) {
  return (
    <div
      id="landing-support-popover"
      className="support-popover"
      role="region"
      aria-label="支持我"
    >
      <div className="support-popover__head">
        <strong>支持我❤️</strong>
        <button
          type="button"
          className="support-popover__close"
          onClick={onClose}
          aria-label="关闭支持弹窗"
        >
          ✕
        </button>
      </div>
      <div className="support-popover__body">
        <p className="support-popover__copy">{SUPPORT_COPY}</p>
      </div>
      <div className="support-popover__actions">
        <a
          className="support-popover__link"
          href="https://afdian.com/a/imbdg"
          target="_blank"
          rel="noopener noreferrer"
        >
          前往爱发电 ↗
        </a>
      </div>
    </div>
  )
}
