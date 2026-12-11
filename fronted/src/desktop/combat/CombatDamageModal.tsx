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
  const dialog = useRef<HTMLDialogElement>(null)
  const resolveRef = useRef(onResolve)
  const expired = useRef(false)
  useEffect(() => { resolveRef.current = onResolve }, [onResolve])
  const [remaining, setRemaining] = useState(20)
  useEffect(() => {
    const node = dialog.current
    if (!node || typeof node.showModal !== 'function') return
    if (!node.open) node.showModal()
    return () => { if (node.open) node.close() }
  }, [])
  useEffect(() => {
    if (!mapOpen) return
    const frame = requestAnimationFrame(() => {
      const node = dialog.current
      if (!node) return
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
      if (seconds === 0 && !expired.current) { expired.current = true; resolveRef.current('ignore', 0, 0) }
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [prompt.id, prompt.createdAt])
  const armorAvailable = !prompt.bypassArmor && resources.armor.some(mark => !mark)
  const remainingHp = resources.hp.filter(mark => !mark).length
  const markHpMarks = Math.min(prompt.suggestedHp, remainingHp)
  const markHpLabel = remainingHp === 0 ? '生命已满' : markHpMarks < prompt.suggestedHp ? `标 ${remainingHp} 点生命（仅剩 ${remainingHp} 格）` : `标 ${prompt.suggestedHp} 点生命`
  const armorHpRequested = Math.max(0, prompt.suggestedHp - 1)
  const armorHpMarks = Math.min(armorHpRequested, remainingHp)
  const armorHpLabel = prompt.bypassArmor ? '直接伤害（无视护甲）' : !armorAvailable ? '护甲已空' : remainingHp === 0 && armorHpRequested > 0 ? '生命已满' : armorHpMarks < armorHpRequested ? `标记 1 护甲 · 标 ${remainingHp} 点生命（仅剩 ${remainingHp} 格）` : `标记 1 护甲 · 标 ${armorHpRequested} 点生命`
  return <dialog ref={dialog} className="combat-damage-prompt" aria-label="受伤确认" onCancel={event => { event.preventDefault(); onResolve('ignore', 0, 0) }}>
    <div className="combat-damage-prompt__head"><strong>受伤确认 · {SEVERITY[prompt.severity]}</strong><span>{remaining} 秒</span></div>
    <p>{prompt.attackerName} → {prompt.targetCharacterName}</p>
    <p>命中 {prompt.hitTotal} {prompt.evasion === null ? '· 未填闪避' : `vs 闪避 ${prompt.evasion}`} · 伤害 {prompt.damageTotal}{prompt.bypassArmor ? ' · 直接伤害（无视护甲）' : ''}</p>
    <p className="combat-damage-prompt__detail">{prompt.damageDetail}</p>
    <div className="combat-damage-prompt__progress"><span style={{ width: `${remaining * 5}%` }} /></div>
    <div className="combat-damage-prompt__actions">
      <button type="button" disabled={!ready || remainingHp === 0} onClick={() => onResolve('mark_hp', markHpMarks, 0)}>{markHpLabel}</button>
      {!prompt.bypassArmor && <button type="button" disabled={!ready || !armorAvailable || (armorHpRequested > 0 && remainingHp === 0)} onClick={() => onResolve('armor_and_hp', armorHpMarks, 1)}>{armorHpLabel}</button>}
      <button type="button" disabled={!ready} onClick={() => onResolve('ignore', 0, 0)}>忽略</button>
    </div>
  </dialog>
}
