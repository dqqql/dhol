import { useEffect, useRef } from 'react'
import { DEFAULT_ROOM_AUTOMATION, TOKEN_STATUS_SIDES, type RoomAutomationPatch, type RoomAutomationSettings, type TokenStatusSide } from '@dhgc/shared/desktop'

const OPTIONS: Array<{ key: 'reactionRollToggle' | 'autoFearOnFearRoll' | 'autoHopeOnHopeRoll'; title: string; description: string }> = [
  { key: 'reactionRollToggle', title: '开启反应掷骰按钮', description: '在二元骰面板显示「反应掷骰」可选开关；反应掷骰不产生希望/恐惧点，也不会触发自动结算。' },
  { key: 'autoFearOnFearRoll', title: '恐惧结果自动增加恐惧点', description: '常规二元骰掷出恐惧结果时，房间恐惧点自动 +1（上限 12，反应掷骰不触发）。' },
  { key: 'autoHopeOnHopeRoll', title: '希望结果自动增加希望点', description: '从角色卡快捷掷出的常规二元骰出现希望结果或关键成功时，对应角色希望点自动 +1（上限为希望槽最大值，反应掷骰不触发）。' },
]
const MAP_OPTIONS: Array<{ key: 'mapCombatBinding' | 'damagePromptOnHit'; title: string; description: string }> = [
  { key: 'mapCombatBinding', title: '地图 Token 绑定与攻击', description: '主持人可将地图 Token 绑定至怪物手牌并右键发起攻击；玩家可在角色卡点绑定，放置 Token 时自动关联角色卡。' },
  { key: 'damagePromptOnHit', title: '命中受伤弹窗提醒', description: '主持人攻击命中并结算伤害后，自动向对应角色卡的绑定玩家弹出扣血/扣甲确认窗（20 秒未操作自动忽略）。' },
]
const PRESETS: Array<{ label: string; color: string; settings: RoomAutomationSettings }> = [
  { label: '完全手动', color: '#64748B', settings: DEFAULT_ROOM_AUTOMATION },
  { label: '半自动', color: '#004BD6', settings: { ...DEFAULT_ROOM_AUTOMATION, enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true, mapCombatBinding: true, playerTokenStatus: { ...DEFAULT_ROOM_AUTOMATION.playerTokenStatus, enabled: true } } },
  { label: '全自动', color: '#0A0A0A', settings: { ...DEFAULT_ROOM_AUTOMATION, enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true, mapCombatBinding: true, damagePromptOnHit: true, playerTokenStatus: { ...DEFAULT_ROOM_AUTOMATION.playerTokenStatus, enabled: true }, enemyTokenStatus: { ...DEFAULT_ROOM_AUTOMATION.enemyTokenStatus, enabled: true } } },
]

export default function AutomationDialog({ automation, ready, onChange, onClose }: {
  automation: RoomAutomationSettings
  ready: boolean
  onChange: (patch: RoomAutomationPatch) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { const node = dialog.current; node?.showModal(); return () => node?.close() }, [])
  const toggle = (checked: boolean, onClick: () => void, label: string, disabled = false) => <button type="button" className={`automation-switch ${checked ? 'is-on' : ''}`} role="switch" aria-checked={checked} aria-label={label} disabled={!ready || disabled} onClick={onClick}><span /></button>
  const allSectionOptions = automation.enabled && OPTIONS.every(option => automation[option.key])
  const allMapOptions = automation.enabled && MAP_OPTIONS.every(option => automation[option.key]) && automation.playerTokenStatus.enabled && automation.enemyTokenStatus.enabled
  const noOptions = [...OPTIONS, ...MAP_OPTIONS].every(option => !automation[option.key]) && !automation.playerTokenStatus.enabled && !automation.enemyTokenStatus.enabled
  const presetIndex = !automation.enabled || noOptions ? 0 : allSectionOptions && allMapOptions ? 2 : 1
  const selectedPreset = PRESETS[presetIndex]
  const sideLabels: Record<TokenStatusSide, string> = { top: '上', bottom: '下', left: '左', right: '右' }
  const resourceRows = (kind: 'playerTokenStatus' | 'enemyTokenStatus') => {
    const keys = kind === 'playerTokenStatus' ? ['hope', 'armor', 'stress', 'hp'] as const : ['hp', 'stress'] as const
    const names = { hope: '希望', armor: '护甲', stress: '压力', hp: '血量' }
    const colors = { hope: '#E5A000', armor: '#004BD6', stress: '#7C3AED', hp: '#E6332A' }
    return <div className="automation-subpanel">
      {keys.map(resource => {
        const config = kind === 'playerTokenStatus' ? automation.playerTokenStatus[resource] : automation.enemyTokenStatus[resource as 'hp' | 'stress']
        return <div className="automation-resource-row" key={resource}>
          <span className="automation-resource-label"><span className="automation-resource-swatch" style={{ backgroundColor: colors[resource] }} />{names[resource]}</span>
          {toggle(config.enabled, () => onChange({ [kind]: { [resource]: { enabled: !config.enabled } } }), `${kind === 'playerTokenStatus' ? '玩家' : '敌人'} ${names[resource]}`, !automation.enabled)}
          <div className="automation-side-selector" role="group" aria-label={`${names[resource]}位置`}>{TOKEN_STATUS_SIDES.map(side => <button key={side} type="button" className={config.side === side ? 'is-active' : ''} aria-pressed={config.side === side} disabled={!ready || !automation.enabled || !config.enabled} onClick={() => onChange({ [kind]: { [resource]: { side } } })}>{sideLabels[side]}</button>)}</div>
        </div>
      })}
      {kind === 'enemyTokenStatus' && <div className="automation-resource-row automation-resource-row--visibility"><span><strong>向玩家展示</strong><small>开启后玩家端也可看到敌人血量与压力槽</small></span>{toggle(automation.enemyTokenStatus.visibleToPlayers, () => onChange({ enemyTokenStatus: { visibleToPlayers: !automation.enemyTokenStatus.visibleToPlayers } }), '向玩家展示敌人状态', !automation.enabled)}</div>}
    </div>
  }

  return <dialog ref={dialog} className="automation-dialog" onCancel={onClose} aria-labelledby="automation-title">
    <header className="automation-dialog__header">
      <div><h2 id="automation-title">自动化设置</h2><p>所有规则自动化均默认关闭，可随时单独启停。</p></div>
      <button type="button" className="automation-dialog__close" aria-label="关闭自动化设置" onClick={onClose}>✕</button>
    </header>
    <div className="automation-dialog__body">
      <div className="automation-master">
        <div className="automation-master__control">{toggle(automation.enabled, () => onChange({ enabled: !automation.enabled }), '启用规则自动化')}<strong>启用规则自动化</strong></div>
        <div className="automation-slider">
          <div className="automation-slider__track" aria-hidden="true">
            <span className="automation-slider__rail" />
            <span className="automation-slider__fill" style={{ width: `calc((100% - 16px) * ${presetIndex / 2})`, backgroundColor: selectedPreset.color }} />
            {PRESETS.map((preset, index) => <span key={preset.label} className={`automation-slider__node ${index === presetIndex ? 'is-active' : ''}`} style={{ left: `calc(8px + (100% - 16px) * ${index / 2})`, borderColor: preset.color, backgroundColor: index === presetIndex ? preset.color : '#fff' }} />)}
            <input type="range" min="0" max="2" step="1" value={presetIndex} disabled={!ready} aria-label="自动化预设" aria-valuetext={selectedPreset.label} onChange={event => onChange(PRESETS[Number(event.target.value)].settings)} />
          </div>
          <div className="automation-slider__labels" aria-hidden="true">{PRESETS.map((preset, index) => <span key={preset.label} className={index === presetIndex ? 'is-active' : ''} style={{ left: `calc(8px + (100% - 16px) * ${index / 2})`, color: index === presetIndex ? preset.color : undefined }}>{preset.label}</span>)}</div>
        </div>
      </div>
      <section className="automation-section" aria-labelledby="automation-dice-title">
        <div className="automation-section__head">
          <h3 id="automation-dice-title">01 / 主界面与二元骰</h3>
          {toggle(allSectionOptions, () => onChange(allSectionOptions
            ? { reactionRollToggle: false, autoFearOnFearRoll: false, autoHopeOnHopeRoll: false }
            : { enabled: true, reactionRollToggle: true, autoFearOnFearRoll: true, autoHopeOnHopeRoll: true }), '启用主界面与二元骰全部选项')}
        </div>
        {!automation.enabled && <p className="automation-hint">需先开启总开关</p>}
        {OPTIONS.map(option => <div className={`automation-row ${!automation.enabled ? 'is-disabled' : ''}`} key={option.key}>
          <div><strong>{option.title}</strong><p>{option.description}</p></div>
          <button type="button" className={`automation-switch ${automation[option.key] ? 'is-on' : ''}`} role="switch" aria-checked={automation[option.key]} aria-label={option.title} disabled={!ready || !automation.enabled} onClick={() => onChange({ [option.key]: !automation[option.key] })}><span /></button>
        </div>)}
      </section>
      <section className="automation-section" aria-labelledby="automation-map-title">
        <div className="automation-section__head">
          <h3 id="automation-map-title">02 / 地图与战斗联动</h3>
          {toggle(allMapOptions, () => onChange(allMapOptions
            ? { mapCombatBinding: false, damagePromptOnHit: false, playerTokenStatus: { enabled: false }, enemyTokenStatus: { enabled: false } }
            : { enabled: true, mapCombatBinding: true, damagePromptOnHit: true, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } }), '启用地图与战斗联动全部选项')}
        </div>
        {!automation.enabled && <p className="automation-hint">需先开启总开关</p>}
        {MAP_OPTIONS.map(option => <div className={`automation-row ${!automation.enabled ? 'is-disabled' : ''}`} key={option.key}>
          <div><strong>{option.title}</strong><p>{option.description}</p></div>
          <button type="button" className={`automation-switch ${automation[option.key] ? 'is-on' : ''}`} role="switch" aria-checked={automation[option.key]} aria-label={option.title} disabled={!ready || !automation.enabled} onClick={() => onChange({ [option.key]: !automation[option.key] })}><span /></button>
        </div>)}
        <div className={`automation-row ${!automation.enabled ? 'is-disabled' : ''}`}><div><strong>玩家 Token 旁边展示状态</strong></div>{toggle(automation.playerTokenStatus.enabled, () => onChange({ playerTokenStatus: { enabled: !automation.playerTokenStatus.enabled } }), '玩家 Token 旁边展示状态', !automation.enabled)}</div>
        {automation.enabled && automation.playerTokenStatus.enabled && resourceRows('playerTokenStatus')}
        <div className={`automation-row ${!automation.enabled ? 'is-disabled' : ''}`}><div><strong>敌人 Token 旁边展示状态</strong></div>{toggle(automation.enemyTokenStatus.enabled, () => onChange({ enemyTokenStatus: { enabled: !automation.enemyTokenStatus.enabled } }), '敌人 Token 旁边展示状态', !automation.enabled)}</div>
        {automation.enabled && automation.enemyTokenStatus.enabled && resourceRows('enemyTokenStatus')}
      </section>
    </div>
  </dialog>
}
