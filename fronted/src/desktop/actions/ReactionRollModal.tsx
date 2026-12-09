import { useEffect, useRef, useState } from 'react'
import type { ActionInteractionPrompt, CharacterAttribute } from '@dhgc/shared/desktop'

const TRAIT_LABELS: Record<CharacterAttribute, string> = {
  agility: '敏捷',
  strength: '力量',
  finesse: '灵巧',
  instinct: '本能',
  presence: '风度',
  knowledge: '知识',
}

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
  const dialogRef = useRef<HTMLDialogElement>(null)
  const ignoreRef = useRef(onIgnore)
  const expiredRef = useRef(false)
  const [remaining, setRemaining] = useState(20)
  const [busy, setBusy] = useState(false)

  useEffect(() => { ignoreRef.current = onIgnore }, [onIgnore])

  useEffect(() => {
    const node = dialogRef.current
    if (!node || typeof node.showModal !== 'function') return
    if (!node.open) node.showModal()
    return () => { if (node.open) node.close() }
  }, [])

  useEffect(() => {
    if (!mapOpen) return
    const frame = requestAnimationFrame(() => {
      const node = dialogRef.current
      if (!node || typeof node.showModal !== 'function') return
      if (node.open) node.close()
      if (!node.open) node.showModal()
    })
    return () => cancelAnimationFrame(frame)
  }, [mapOpen])

  useEffect(() => {
    const deadline = Date.parse(prompt.createdAt) + 20_000
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setRemaining(seconds)
      if (seconds === 0 && !expiredRef.current) {
        expiredRef.current = true
        ignoreRef.current()
      }
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [prompt.id, prompt.createdAt])

  return (
    <dialog
      ref={dialogRef}
      className="combat-damage-prompt"
      aria-label="反应掷骰请求"
      onCancel={e => { e.preventDefault(); onIgnore() }}
    >
      <div className="combat-damage-prompt__head">
        <strong>反应掷骰 · {TRAIT_LABELS[prompt.trait]}</strong>
        <span>{remaining} 秒</span>
      </div>
      <p>{prompt.attackerName} 使用「{prompt.actionName}」→ {prompt.targetCharacterName}</p>
      <p>需要 {TRAIT_LABELS[prompt.trait]} 反应掷骰 · 难度 {prompt.difficulty}</p>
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
