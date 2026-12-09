import { useEffect, useRef } from 'react'

export default function ActionChoiceModal({
  title,
  options,
  onSelect,
  onCancel,
}: {
  title: string
  options: Array<{ id: string; label: string }>
  onSelect: (id: string) => void
  onCancel: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialogRef.current
    if (!node || typeof node.showModal !== 'function') return
    if (!node.open) node.showModal()
    return () => { if (node.open) node.close() }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="ae-runtime-modal"
      aria-labelledby="ae-choice-title"
      onCancel={e => { e.preventDefault(); onCancel() }}
    >
      <div className="ae-runtime-modal__head">
        <strong id="ae-choice-title">{title}</strong>
        <button type="button" onClick={onCancel}>取消</button>
      </div>
      <div className="ae-runtime-modal__options">
        {options.map(option => (
          <button
            key={option.id}
            type="button"
            className="ae-runtime-modal__opt-btn"
            onClick={() => onSelect(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </dialog>
  )
}
