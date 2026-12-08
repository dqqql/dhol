import { useEffect, useRef } from 'react'
import { DEFAULT_ROOM_AUTOMATION, type RoomAutomationSettings } from '@dhgc/shared/desktop'

const OPTIONS: Array<{ key: keyof Omit<RoomAutomationSettings, 'enabled'>; title: string; description: string }> = [
  { key: 'reactionRollToggle', title: '开启反应掷骰按钮', description: '在二元骰面板显示「反应掷骰」可选开关；反应掷骰不产生希望/恐惧点，也不会触发自动结算。' },
  { key: 'autoFearOnFearRoll', title: '恐惧结果自动增加恐惧点', description: '常规二元骰掷出恐惧结果时，房间恐惧点自动 +1（上限 12，反应掷骰不触发）。' },
  { key: 'autoHopeOnHopeRoll', title: '希望结果自动增加希望点', description: '从角色卡快捷掷出的常规二元骰出现希望结果或关键成功时，对应角色希望点自动 +1（上限为希望槽最大值，反应掷骰不触发）。' },
]

export default function AutomationDialog({ automation, ready, onChange, onClose }: {
  automation: RoomAutomationSettings
  ready: boolean
  onChange: (patch: Partial<RoomAutomationSettings>) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { const node = dialog.current; node?.showModal(); return () => node?.close() }, [])
  const toggle = (checked: boolean, onClick: () => void, label: string) => <button type="button" className={`automation-switch ${checked ? 'is-on' : ''}`} role="switch" aria-checked={checked} aria-label={label} disabled={!ready} onClick={onClick}><span /></button>

  return <dialog ref={dialog} className="automation-dialog" onCancel={onClose} aria-labelledby="automation-title">
    <header className="automation-dialog__header">
      <div><h2 id="automation-title">自动化设置</h2><p>所有规则自动化均默认关闭，可随时单独启停或手动覆写，保留桌面即兴空间。</p></div>
      <button type="button" className="automation-dialog__close" aria-label="关闭自动化设置" onClick={onClose}>✕</button>
    </header>
    <div className="automation-dialog__body">
      <div className="automation-master">
        <div className="automation-master__control">{toggle(automation.enabled, () => onChange({ enabled: !automation.enabled }), '启用规则自动化')}<strong>启用规则自动化</strong></div>
        <div className="automation-presets">
          <button type="button" disabled={!ready} onClick={() => onChange(DEFAULT_ROOM_AUTOMATION)}>纯手动</button>
          <button type="button" disabled={!ready} onClick={() => onChange({ enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true })}>基础辅助</button>
        </div>
      </div>
      <section className="automation-section" aria-labelledby="automation-dice-title">
        <h3 id="automation-dice-title">01 / 主界面与二元骰</h3>
        {!automation.enabled && <p className="automation-hint">需先开启总开关</p>}
        {OPTIONS.map(option => <div className={`automation-row ${!automation.enabled ? 'is-disabled' : ''}`} key={option.key}>
          <div><strong>{option.title}</strong><p>{option.description}</p></div>
          <button type="button" className={`automation-switch ${automation[option.key] ? 'is-on' : ''}`} role="switch" aria-checked={automation[option.key]} aria-label={option.title} disabled={!ready || !automation.enabled} onClick={() => onChange({ [option.key]: !automation[option.key] })}><span /></button>
        </div>)}
      </section>
      <section className="automation-section automation-roadmap" aria-labelledby="automation-roadmap-title">
        <h3 id="automation-roadmap-title">02 / 地图与战斗联动 <small>即将推出</small></h3>
        <ul><li>Token 绑定角色卡 / 怪物手牌</li><li>地图内调用怪物攻击与射程提示</li><li>伤害阈值与护甲减伤建议</li></ul>
      </section>
    </div>
  </dialog>
}
