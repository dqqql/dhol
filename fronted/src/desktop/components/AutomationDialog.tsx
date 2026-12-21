import { useEffect, useRef } from 'react'
import { TOKEN_STATUS_SIDES, type CharacterSummary, type MapToken, type RoomAutomationPatch, type RoomAutomationSettings, type TokenStatusSide } from '@dhgc/shared/desktop'
import TokenIcon from '../map/token-icons'
import TokenStatusBars from '../map/TokenStatusBars'
import { automationPresetPatch } from './automation-presets'

const previewCharacter = { name: '守护者', resources: { hope: 4, hopeMax: 6, armor: [true, true, false, false, false], stress: [true, true, false, false, false, false], hp: [true, true, false, false, false, false] } } as CharacterSummary
const playerPreviewToken: MapToken = { id: 'preview-player', image: 'guardian', name: '守护者', labelColor: '#243B53', x: 0, y: 0, binding: { kind: 'character', characterName: '守护者' } }
const enemyPreviewToken: MapToken = { id: 'preview-enemy', image: 'dragon', name: '怪物', labelColor: '#7F1D1D', x: 0, y: 0, binding: { kind: 'enemy', enemyId: 'preview-enemy', enemyName: '怪物' }, enemyStatus: { hpMax: 6, hpMarked: 2, stressMax: 4, stressMarked: 2 } }

function StatusPreview({ kind, automation }: { kind: 'playerTokenStatus' | 'enemyTokenStatus'; automation: RoomAutomationSettings }) {
  const isEnemy = kind === 'enemyTokenStatus'
  const token = isEnemy ? enemyPreviewToken : playerPreviewToken
  return <div className={`automation-preview-box ${isEnemy ? 'automation-preview-box--enemy' : ''}`}>
    <svg viewBox="-0.95 -0.95 2.9 3.05" role="img" aria-label={`${isEnemy ? '敌人' : '玩家'} Token 状态栏预览`}>
      <rect x="-0.95" y="-0.95" width="2.9" height="3.05" fill="var(--theme-mapBg)" />
      {[-1, 0, 1, 2].map(position => <g key={position} stroke="var(--theme-mapGrid)" strokeWidth="0.012"><line x1={position} y1="-0.95" x2={position} y2="2.1" /><line x1="-0.95" y1={position} x2="1.95" y2={position} /></g>)}
      <TokenIcon image={token.image} x={0.06} y={0.06} size={0.88} />
      <TokenStatusBars token={token} automation={{ ...automation, enabled: true }} isGm characters={isEnemy ? [] : [previewCharacter]} enemyHand={[]} geometry={{ centerX: 0.5, centerY: 0.5, size: 0.88, labelY: 0.76 }} />
      <rect x="0.02" y="0.76" width="0.96" height="0.31" fill={token.labelColor} stroke="var(--theme-line)" strokeWidth="0.02" />
      <text x="0.5" y="0.98" fill="#FFFFFF" textAnchor="middle" fontSize="0.23" fontWeight="800">{token.name}</text>
    </svg>
  </div>
}

const BASE_MODULE_OPTIONS: Array<{ key: 'mapEnabled' | 'enemyEnabled'; title: string; description: string }> = [
  { key: 'mapEnabled', title: '启用地图', description: '开启后可使用房间地图、Token 放置与角色棋子关联功能；关闭后顶栏隐藏「地图」入口。' },
  { key: 'enemyEnabled', title: '启用敌人', description: '开启后可使用敌人库、底部敌人手牌与攻击掷骰功能；关闭后顶栏隐藏「敌人」入口。' },
]
const OPTIONS: Array<{ key: 'reactionRollToggle' | 'autoFearOnFearRoll' | 'autoHopeOnHopeRoll'; title: string; description: string }> = [
  { key: 'reactionRollToggle', title: '开启反应掷骰按钮', description: '在二元骰面板显示「反应掷骰」可选开关；反应掷骰不产生希望/恐惧点，也不会触发自动结算。' },
  { key: 'autoFearOnFearRoll', title: '恐惧结果自动增加恐惧点', description: '常规二元骰掷出恐惧结果时，房间恐惧点自动 +1（上限 12，反应掷骰不触发）。' },
  { key: 'autoHopeOnHopeRoll', title: '希望结果自动增加希望点', description: '从角色卡快捷掷出的常规二元骰出现希望结果或关键成功时，对应角色希望点自动 +1（上限为希望槽最大值，反应掷骰不触发）。' },
]
const MAP_OPTIONS: Array<{ key: 'mapCombatBinding' | 'damagePromptOnHit'; title: string; description: string }> = [
  { key: 'mapCombatBinding', title: '地图 Token 关联与攻击', description: '主持人可将地图 Token 关联至怪物手牌并右键发起攻击；玩家入座即掌控所选角色，放置 Token 时自动关联该角色卡。此开关不影响席位归属。' },
  { key: 'damagePromptOnHit', title: '命中受伤弹窗提醒', description: '主持人攻击命中并结算伤害后，自动向当前占据对应角色席位的玩家弹出扣血/扣甲确认窗（20 秒未操作自动忽略）。' },
]
const PRESETS: Array<{ label: string; color: string }> = [
  { label: '完全手动', color: 'var(--preset-manual)' },
  { label: '自定义', color: 'var(--blue)' },
  { label: '全自动', color: 'var(--ink)' },
]

export default function AutomationDialog({ automation, betaEnabled = true, ready, onChange, onClose }: {
  automation: RoomAutomationSettings
  betaEnabled?: boolean
  ready: boolean
  onChange: (patch: RoomAutomationPatch) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { const node = dialog.current; node?.showModal(); return () => node?.close() }, [])
  const toggle = (checked: boolean, onClick: () => void, label: string, disabled = false) => <button type="button" className={`automation-switch ${checked ? 'is-on' : ''}`} role="switch" aria-checked={checked} aria-label={label} disabled={!ready || disabled} onClick={onClick}><span /></button>
  const allSectionOptions = automation.enabled && OPTIONS.every(option => automation[option.key])
  const allMapOptions = automation.enabled && automation.mapEnabled && automation.mapCombatBinding && automation.playerTokenStatus.enabled && (!automation.enemyEnabled || (automation.damagePromptOnHit && automation.enemyTokenStatus.enabled))
  const allActionOptions = automation.enabled && automation.actionEditor && automation.autoEnemyDamage
  const statusAutoActive = betaEnabled && automation.statusAutomationEnabled
  const noOptions = [...OPTIONS, ...MAP_OPTIONS].every(option => !automation[option.key]) && !automation.playerTokenStatus.enabled && !automation.enemyTokenStatus.enabled && !automation.actionEditor && !automation.autoEnemyDamage && !statusAutoActive
  const betaFullReady = !betaEnabled || (automation.mapVfxEnabled && automation.statusAutomationEnabled)
  const presetIndex = (!automation.enabled && !statusAutoActive) || noOptions ? 0 : allSectionOptions && allMapOptions && allActionOptions && betaFullReady ? 2 : 1
  const selectedPreset = PRESETS[presetIndex]
  const selectPreset = (index: number) => { const patch = automationPresetPatch(index, automation, betaEnabled); if (patch) onChange(patch) }
  const sideLabels: Record<TokenStatusSide, string> = { top: '上', bottom: '下', left: '左', right: '右' }
  const mapDepReason = !automation.mapEnabled ? '需先开启地图' : null
  const enemyDepReason = !automation.mapEnabled && !automation.enemyEnabled
    ? '需先开启地图与敌人'
    : !automation.mapEnabled
      ? '需先开启地图'
      : !automation.enemyEnabled
        ? '需先开启敌人'
        : null
  const resourceRows = (kind: 'playerTokenStatus' | 'enemyTokenStatus') => {
    const keys = kind === 'playerTokenStatus' ? ['hope', 'armor', 'stress', 'hp'] as const : ['hp', 'stress'] as const
    const names = { hope: '希望', armor: '护甲', stress: '压力', hp: '血量' }
    const colors = { hope: 'var(--semantic-hope)', armor: 'var(--status-armor)', stress: 'var(--semantic-stress)', hp: 'var(--semantic-hp)' }
    return <div className="automation-subpanel">
      <div className="automation-subpanel__controls">
      {keys.map(resource => {
        const config = kind === 'playerTokenStatus' ? automation.playerTokenStatus[resource] : automation.enemyTokenStatus[resource as 'hp' | 'stress']
        return <div className="automation-resource-row" key={resource}>
          <span className="automation-resource-label"><span className="automation-resource-swatch" style={{ backgroundColor: colors[resource] }} />{names[resource]}</span>
          {toggle(config.enabled, () => onChange({ [kind]: { [resource]: { enabled: !config.enabled } } }), `${kind === 'playerTokenStatus' ? '玩家' : '敌人'} ${names[resource]}`, !automation.enabled)}
          <div className="automation-side-selector" role="group" aria-label={`${names[resource]}位置`}>{TOKEN_STATUS_SIDES.map(side => <button key={side} type="button" className={config.side === side ? 'is-active' : ''} aria-pressed={config.side === side} disabled={!ready || !automation.enabled || !config.enabled} onClick={() => onChange({ [kind]: { [resource]: { side } } })}>{sideLabels[side]}</button>)}</div>
        </div>
      })}
      </div>
      <StatusPreview kind={kind} automation={automation} />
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
            {PRESETS.map((preset, index) => <span key={preset.label} className={`automation-slider__node ${index === presetIndex ? 'is-active' : ''}`} style={{ left: `calc(8px + (100% - 16px) * ${index / 2})`, borderColor: preset.color, backgroundColor: index === presetIndex ? preset.color : 'var(--surface)' }} />)}
            <input type="range" min="0" max="2" step="1" value={presetIndex} disabled={!ready} aria-label="自动化预设" aria-valuetext={selectedPreset.label} onChange={event => selectPreset(Number(event.target.value))} />
          </div>
          <div className="automation-slider__labels">{PRESETS.map((preset, index) => index === 1
            ? <span key={preset.label} className={index === presetIndex ? 'is-active' : ''} style={{ left: `calc(8px + (100% - 16px) * ${index / 2})`, color: index === presetIndex ? preset.color : undefined }}>{preset.label}</span>
            : <button key={preset.label} type="button" className={index === presetIndex ? 'is-active' : ''} style={{ left: `calc(8px + (100% - 16px) * ${index / 2})`, color: index === presetIndex ? preset.color : undefined }} disabled={!ready} onClick={() => selectPreset(index)}>{preset.label}</button>)}</div>
        </div>
      </div>
      <section className="automation-section" aria-labelledby="automation-base-title">
        <div className="automation-section__head">
          <h3 id="automation-base-title">00 / 基础桌面模块</h3>
        </div>
        {BASE_MODULE_OPTIONS.map(option => <div className="automation-row" key={option.key}>
          <div><strong>{option.title}</strong><p>{option.description}</p></div>
          {toggle(automation[option.key], () => onChange({ [option.key]: !automation[option.key] }), option.title)}
        </div>)}
        {betaEnabled && <>
          <div className="automation-row">
            <div><strong>特效</strong><p>特效分三种，一种是在地图上手动放的，持续类的。一种是一次性的，在动作编辑器里有积木。一种是在目标身上持续的，在状态编辑器里有积木</p></div>
            {toggle(automation.mapVfxEnabled, () => onChange({ mapVfxEnabled: !automation.mapVfxEnabled }), '特效')}
          </div>
          <div className="automation-row">
            <div><strong>状态自动化</strong><p>独立开关：开启后状态会自动结算编辑好的自动化效应；关闭时状态仅作视觉标签与提醒文本。</p></div>
            {toggle(automation.statusAutomationEnabled, () => onChange({ statusAutomationEnabled: !automation.statusAutomationEnabled }), '状态自动化')}
          </div>
        </>}
      </section>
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
            : automation.enemyEnabled
              ? { enabled: true, mapCombatBinding: true, damagePromptOnHit: true, playerTokenStatus: { enabled: true }, enemyTokenStatus: { enabled: true } }
              : { enabled: true, mapCombatBinding: true, playerTokenStatus: { enabled: true } }), '启用地图与战斗联动全部选项', !automation.mapEnabled)}
        </div>
        {!automation.enabled && <p className="automation-hint">需先开启总开关</p>}
        {mapDepReason && <p className="automation-hint">{mapDepReason}</p>}
        {MAP_OPTIONS.map(option => {
          const depReason = option.key === 'damagePromptOnHit' ? enemyDepReason : mapDepReason
          const disabled = !automation.enabled || Boolean(depReason)
          return <div className={`automation-row ${disabled ? 'is-disabled' : ''}`} key={option.key}>
            <div>
              <strong>{option.title}</strong>
              <p>{option.description}</p>
              {depReason && <p className="automation-dep-hint">{depReason}</p>}
            </div>
            <button type="button" className={`automation-switch ${automation[option.key] ? 'is-on' : ''}`} role="switch" aria-checked={automation[option.key]} aria-label={option.title} disabled={!ready || disabled} onClick={() => onChange({ [option.key]: !automation[option.key] })}><span /></button>
          </div>
        })}
        <div className={`automation-row ${!automation.enabled || Boolean(mapDepReason) ? 'is-disabled' : ''}`}>
          <div>
            <strong>玩家 Token 旁边展示状态</strong>
            {mapDepReason && <p className="automation-dep-hint">{mapDepReason}</p>}
          </div>
          {toggle(automation.playerTokenStatus.enabled, () => onChange({ playerTokenStatus: { enabled: !automation.playerTokenStatus.enabled } }), '玩家 Token 旁边展示状态', !automation.enabled || Boolean(mapDepReason))}
        </div>
        {automation.enabled && automation.mapEnabled && automation.playerTokenStatus.enabled && resourceRows('playerTokenStatus')}
        <div className={`automation-row ${!automation.enabled || Boolean(enemyDepReason) ? 'is-disabled' : ''}`}>
          <div>
            <strong>敌人 Token 旁边展示状态</strong>
            {enemyDepReason && <p className="automation-dep-hint">{enemyDepReason}</p>}
          </div>
          {toggle(automation.enemyTokenStatus.enabled, () => onChange({ enemyTokenStatus: { enabled: !automation.enemyTokenStatus.enabled } }), '敌人 Token 旁边展示状态', !automation.enabled || Boolean(enemyDepReason))}
        </div>
        {automation.enabled && automation.mapEnabled && automation.enemyEnabled && automation.enemyTokenStatus.enabled && resourceRows('enemyTokenStatus')}
      </section>
      <section className="automation-section" aria-labelledby="automation-action-title">
        <div className="automation-section__head">
          <h3 id="automation-action-title">03 / 行动编辑器</h3>
          {toggle(allActionOptions, () => onChange(allActionOptions
            ? { actionEditor: false, autoEnemyDamage: false }
            : { enabled: true, actionEditor: true, autoEnemyDamage: true }), '启用行动编辑器全部选项')}
        </div>
        {!automation.enabled && <p className="automation-hint">需先开启总开关</p>}
        <div className={`automation-row ${!automation.enabled ? 'is-disabled' : ''}`}>
          <div>
            <strong>启用行动编辑器</strong>
            <p>开启后角色卡底部新增「行动」入口，可通过积木编辑器配置领域卡与自定义行动，并在地图右键已关联角色卡的 Token 使用装配区行动。</p>
          </div>
          {toggle(automation.actionEditor, () => onChange({ actionEditor: !automation.actionEditor }), '启用行动编辑器', !automation.enabled)}
        </div>
        <div className={`automation-row ${!automation.enabled || !automation.actionEditor || !automation.mapEnabled || !automation.enemyEnabled ? 'is-disabled' : ''}`}>
          <div><strong>敌人自动扣血</strong><p>行动伤害命中已关联怪物手牌的敌人 Token 后，按伤害阈值自动标记生命，并同步怪物手牌。</p></div>
          {toggle(automation.autoEnemyDamage, () => onChange({ autoEnemyDamage: !automation.autoEnemyDamage }), '敌人自动扣血', !automation.enabled || !automation.actionEditor || !automation.mapEnabled || !automation.enemyEnabled)}
        </div>
      </section>
    </div>
  </dialog>
}
