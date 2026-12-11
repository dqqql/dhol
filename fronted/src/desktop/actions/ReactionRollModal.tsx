import { useState } from 'react'
import { useTimedModalDialog } from '../components/useModalDialog'
import { ACTION_TRAIT_ZH, type ActionInteractionPrompt } from '@dhgc/shared/desktop'

export default function ReactionRollModal({
  prompt,
  ready,
  mapOpen,
  onRoll,
  onIgnore,
}: {
  prompt: ActionInteractionPrompt
  ready: boolean
  mapOpen: boolean
  onRoll: () => Promise<void>
  onIgnore: () => void
}) {
  const { dialogRef, remaining } = useTimedModalDialog(prompt.createdAt, mapOpen, onIgnore)
  const [busy, setBusy] = useState(false)

  return (
    <dialog
      ref={dialogRef}
      className="combat-damage-prompt"
      aria-label="反应掷骰请求"
      onCancel={e => { e.preventDefault(); onIgnore() }}
    >
      <div className="combat-damage-prompt__head">
        <strong>反应掷骰 · {ACTION_TRAIT_ZH[prompt.trait]}</strong>
        <span>{remaining} 秒</span>
      </div>
      <p>{prompt.attackerName} 使用「{prompt.actionName}」→ {prompt.targetCharacterName}</p>
      <p>需要 {ACTION_TRAIT_ZH[prompt.trait]} 反应掷骰 · 难度 {prompt.difficulty}</p>
      <div className="combat-damage-prompt__progress"><span style={{ width: `${remaining * 5}%` }} /></div>
      <div className="combat-damage-prompt__actions">
        <button
          type="button"
          className="button--primary"
          disabled={!ready || busy}
          onClick={() => {
            setBusy(true)
            void onRoll().finally(() => setBusy(false))
          }}
        >
          {busy ? '掷骰中…' : '掷反应骰'}
        </button>
        <button type="button" disabled={!ready || busy} onClick={onIgnore}>忽略</button>
      </div>
    </dialog>
  )
}
