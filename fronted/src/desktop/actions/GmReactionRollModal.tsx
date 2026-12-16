import { useState } from 'react'
import { useTimedModalDialog } from '../components/useModalDialog'
import { ACTION_TRAIT_ZH, type CharacterAttribute } from '@dhgc/shared/desktop'

export type GmReactionRollMode = 'individual' | 'group' | 'ignore'

export interface GmReactionRollPrompt {
  id: string
  createdAt: string
  attackerName: string
  actionName: string
  trait: CharacterAttribute
  difficulty: number
  targetNames: string[]
}

export default function GmReactionRollModal({
  prompt,
  ready,
  mapOpen,
  onChoice,
}: {
  prompt: GmReactionRollPrompt
  ready: boolean
  mapOpen: boolean
  onChoice: (mode: GmReactionRollMode) => void
}) {
  const { dialogRef, remaining } = useTimedModalDialog(prompt.createdAt, mapOpen, () => onChoice('ignore'))
  const [busy, setBusy] = useState(false)

  const pick = (mode: GmReactionRollMode) => {
    if (busy) return
    setBusy(true)
    onChoice(mode)
  }

  return (
    <dialog
      ref={dialogRef}
      className="combat-damage-prompt"
      aria-label="GM 反应掷骰请求"
      onCancel={e => { e.preventDefault(); pick('ignore') }}
    >
      <div className="combat-damage-prompt__head">
        <strong>GM 反应掷骰 · {ACTION_TRAIT_ZH[prompt.trait]}</strong>
        <span>{remaining} 秒</span>
      </div>
      <p>{prompt.attackerName} 使用「{prompt.actionName}」→ {prompt.targetNames.join('、')}</p>
      <p>需要 {ACTION_TRAIT_ZH[prompt.trait]} 反应掷骰 · 难度 {prompt.difficulty}（共 {prompt.targetNames.length} 个目标）</p>
      <div className="combat-damage-prompt__progress"><span style={{ width: `${remaining * 5}%` }} /></div>
      <div className="combat-damage-prompt__actions">
        <button type="button" className="button--primary" disabled={!ready || busy} onClick={() => pick('individual')}>
          分别掷骰
        </button>
        <button type="button" disabled={!ready || busy} onClick={() => pick('group')}>
          一起掷骰
        </button>
        <button type="button" disabled={busy} onClick={() => pick('ignore')}>
          忽略
        </button>
      </div>
    </dialog>
  )
}
