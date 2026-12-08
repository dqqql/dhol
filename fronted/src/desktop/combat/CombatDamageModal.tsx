import { useEffect, useRef, useState } from 'react'
import type { CharacterResources, CombatDamagePrompt, DamagePromptAction } from '@dhgc/shared/desktop'

const SEVERITY = { minor: '轻伤', major: '重伤', severe: '致命' } as const

export default function CombatDamageModal({ prompt, resources, ready, mapOpen, onResolve }: {
  prompt: CombatDamagePrompt
  resources: CharacterResources
  ready: boolean
  mapOpen: boolean
  onResolve: (action: DamagePromptAction, hpMarks: number, armorMarks: number) => void
}) {
  const popover = useRef<HTMLDivElement>(null)
  const resolveRef = useRef(onResolve)
  const expired = useRef(false)
  useEffect(() => { resolveRef.current = onResolve }, [onResolve])
  const [remaining, setRemaining] = useState(20)
  useEffect(() => {
    const node = popover.current
    if (node?.matches(':popover-open')) node.hidePopover()
    node?.showPopover()
    return () => { if (node?.matches(':popover-open')) node.hidePopover() }
  }, [mapOpen])
  useEffect(() => {
    const deadline = Date.parse(prompt.createdAt) + 20_000
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setRemaining(seconds)
      if (seconds === 0 && !expired.current) { expired.current = true; resolveRef.current('ignore', 0, 0) }
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [prompt.id, prompt.createdAt])
  const armorAvailable = resources.armor.some(mark => !mark)
  return <div ref={popover} popover="manual" className="combat-damage-prompt" role="dialog" aria-label="受伤确认">
    <div className="combat-damage-prompt__head"><strong>受伤确认 · {SEVERITY[prompt.severity]}</strong><span>{remaining} 秒</span></div>
    <p>{prompt.attackerName} → {prompt.targetCharacterName}</p>
    <p>命中 {prompt.hitTotal} {prompt.evasion === null ? '· 未填闪避' : `vs 闪避 ${prompt.evasion}`} · 伤害 {prompt.damageTotal}</p>
    <p className="combat-damage-prompt__detail">{prompt.damageDetail}</p>
    <div className="combat-damage-prompt__progress"><span style={{ width: `${remaining * 5}%` }} /></div>
    <div className="combat-damage-prompt__actions">
      <button type="button" disabled={!ready} onClick={() => onResolve('mark_hp', prompt.suggestedHp, 0)}>标 {prompt.suggestedHp} 点生命</button>
      <button type="button" disabled={!ready || !armorAvailable} onClick={() => onResolve('armor_and_hp', Math.max(0, prompt.suggestedHp - 1), 1)}>{armorAvailable ? `耗 1 护甲 · 标 ${Math.max(0, prompt.suggestedHp - 1)} 点生命` : '护甲已空'}</button>
      <button type="button" disabled={!ready} onClick={() => onResolve('ignore', 0, 0)}>忽略</button>
    </div>
  </div>
}
