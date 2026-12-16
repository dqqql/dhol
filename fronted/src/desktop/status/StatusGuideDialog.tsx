import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import {
  BUILTIN_ROOM_STATUS_DEFS,
  MAX_STATUS_MODIFIERS,
  MAX_STATUS_TRIGGERS,
  MAX_STATUS_TRIGGER_BLOCKS,
  STATUS_BOOLEAN_MODIFIER_KINDS,
  STATUS_CLEAR_ON_VALUES,
  STATUS_NUMERIC_MODIFIER_KINDS,
  STATUS_ROLL_SCOPES,
  STATUS_TRIGGER_WHEN_VALUES,
  VFX_CATALOG,
  isStatusVfxId,
} from '@dhgc/shared/desktop'
import { useModalDialog } from '../components/useModalDialog'
import '../actions/action-guide.css'

function buildStatusAiPrompt(): string {
  const statusVfxList = VFX_CATALOG
    .filter(entry => isStatusVfxId(entry.id))
    .map(entry => `${entry.id}（${entry.nameZh}）`)
    .join('、')
  const builtinIds = BUILTIN_ROOM_STATUS_DEFS.map(def => def.id).join(' / ')

  const examples = [
    {
      id: 'burning_flame',
      name: '烈焰灼烧',
      polarity: 'debuff',
      reminderText: '每次聚焦结束受到 1d6 魔法火焰伤害，持续 2 次聚焦结束。',
      clearOn: 'spotlight_end',
      clearCount: 2,
      vfx: { fxId: 'burn', color: '#E6332A', scale: 1, speed: 1 },
      modifiers: [],
      triggers: [
        {
          id: 'trg_burn_tick',
          when: 'spotlight_end',
          blocks: [
            {
              id: 'blk_burn_dmg',
              kind: 'deal_damage',
              formula: '1d6',
              damageType: 'magic',
            },
          ],
        },
      ],
    },
    {
      id: 'arcane_ward',
      name: '奥术护盾',
      polarity: 'buff',
      reminderText: '闪避 +2，施法检定 +1；场景结束自动消散。',
      clearOn: 'scene_end',
      clearCount: 1,
      vfx: { fxId: 'ward', color: '#004BD6', scale: 1, speed: 1 },
      modifiers: [
        { id: 'mod_evasion', kind: 'evasion', value: 2 },
        { id: 'mod_spell', kind: 'rollBonus', value: 1, rollScope: 'spellcast' },
      ],
      triggers: [],
    },
  ]

  return [
    '你是匕首之心（Daggerheart）桌面 VTT「房间状态编辑器」的 JSON 生成助手。',
    '请严格按下方 Schema 将我描述的状态/Buff/Debuff 转为可直接导入的纯 JSON。',
    '【重要输出要求】只输出纯 JSON（单条状态对象 `{...}` 或状态数组 `[...]` 均可），不要输出任何解释文字或多余说明。',
    '',
    '### 一、顶层字段（RoomStatusDef）',
    `- id: string，必填，1~64 位仅限字母/数字/下划线/短横线（/^[\\w-]{1,64}$/），不能与内置状态重名（${builtinIds}）`,
    '- name: string，必填，1~32 字状态展示名',
    '- polarity: "buff" | "debuff" | "neutral"，必填',
    '- reminderText: string，可选，最多 160 字备注提醒',
    `- clearOn: ${STATUS_CLEAR_ON_VALUES.map(v => `"${v}"`).join(' | ')}，必填（自动解除时机；"manual" 表示手动解除）`,
    '- clearCount: integer (1~20)，当 clearOn != "manual" 时表示触发几次后自动清除（默认 1）',
    '- 说明：是否「仅 GM 可见（gmOnly / visibility: "gm_only"）」属于施加状态实例时的选项，不需要写入状态定义 JSON。',
    `- modifiers: StatusModifier[]，必填（无修正填 []，最多 ${MAX_STATUS_MODIFIERS} 条，每条 id 唯一且符合 /^[\\w-]{1,128}$/）`,
    `- triggers: StatusTrigger[]，必填（无触发器填 []，最多 ${MAX_STATUS_TRIGGERS} 条，每条 id 唯一）`,
    '- vfx: { fxId, color?: "#RRGGBB", scale?: 0.25~3, speed?: 0.25~3 }，可选，仅支持下方 20 个自身持续特效',
    '',
    '### 二、永久修正项（modifiers）',
    `- 数值修正（{ id, kind, value: -20~20 整数 }）：${STATUS_NUMERIC_MODIFIER_KINDS.join('、')}`,
    `- 检定加值（{ id, kind: "rollBonus", value: -20~20 整数, rollScope }）：rollScope 可选 ${STATUS_ROLL_SCOPES.map(v => `"${v}"`).join(' | ')}`,
    `- 布尔标记（{ id, kind }，无 value 字段）：${STATUS_BOOLEAN_MODIFIER_KINDS.join('、')}`,
    '',
    '### 三、触发器（triggers）',
    `- 触发时机 when: ${STATUS_TRIGGER_WHEN_VALUES.map(v => `"${v}"`).join(' | ')}`,
    `- 触发积木 blocks（最多 ${MAX_STATUS_TRIGGER_BLOCKS} 个，每项 id 唯一），仅支持以下 3 种：`,
    '  1. deal_damage: { id, kind: "deal_damage", formula: "1d6+2" | "2", damageType: "physical" | "magic", mode?: "damage" | "direct_hp_marks", halfDamage?: boolean, bypassArmor?: boolean }',
    '  2. modify_resource: { id, kind: "modify_resource", target: "self" | "targets", resource: "hp" | "stress" | "armor" | "hope" | "fear" | "indicator", mode: "heal" | "mark" | "add" | "subtract", amount: 1~99 整数, indicatorName?: string }',
    '  3. adjust_clock: { id, kind: "adjust_clock", clockName: string, mode: "create" | "tick" | "reset" | "delete", delta?: -12~12 整数, max?: 2~12 整数 }',
    '',
    '### 四、20 个合法持续状态特效（vfx.fxId）',
    statusVfxList,
    '',
    '### 五、可直接导入的合法 JSON 示例',
    JSON.stringify(examples, null, 2),
    '',
    '现在请根据我接下来提供的效果描述，仅输出合法的纯 JSON：',
  ].join('\n')
}

export function StatusGuideDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useModalDialog()
  const promptPreRef = useRef<HTMLPreElement>(null)
  const copyTimerRef = useRef<number | null>(null)
  const [copyStatus, setCopyStatus] = useState<{ kind: 'ok' | 'fallback'; text: string } | null>(null)
  const [closing, setClosing] = useState(false)
  const promptText = useMemo(() => buildStatusAiPrompt(), [])

  const close = useEffectEvent(onClose)
  const requestClose = () => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? onClose() : setClosing(true))
  useEffect(() => {
    if (!closing) return
    const timer = window.setTimeout(() => close(), 150)
    return () => window.clearTimeout(timer)
  }, [closing])
  useEffect(() => () => { if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current) }, [])

  const handleCopyPrompt = async () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error('CLIPBOARD_UNAVAILABLE')
      await navigator.clipboard.writeText(promptText)
      setCopyStatus({ kind: 'ok', text: '已复制到剪贴板' })
      copyTimerRef.current = window.setTimeout(() => setCopyStatus(null), 2600)
    } catch {
      const pre = promptPreRef.current
      if (pre && typeof window.getSelection === 'function') {
        const selection = window.getSelection()
        if (selection) {
          const range = document.createRange()
          range.selectNodeContents(pre)
          selection.removeAllRanges()
          selection.addRange(range)
        }
      }
      setCopyStatus({ kind: 'fallback', text: '无法自动写入剪贴板，请按 Ctrl+C 手动复制下方提示词' })
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={`ae-guide-dialog${closing ? ' is-closing' : ''}`}
      onCancel={e => {
        e.preventDefault()
        requestClose()
      }}
      aria-labelledby="se-guide-title"
    >
      <div className="ae-guide-bar">
        <h2 id="se-guide-title">AI提示词</h2>
        <div className="ae-guide-bar__actions">
          {copyStatus && (
            <span className={`ae-save-msg ae-save-msg--${copyStatus.kind === 'ok' ? 'ok' : 'error'}`} role="status">
              {copyStatus.text}
            </span>
          )}
          <button type="button" className="ae-btn ae-btn--primary" onClick={() => void handleCopyPrompt()}>
            复制提示词
          </button>
          <button type="button" className="ae-btn" onClick={requestClose}>
            关闭
          </button>
        </div>
      </div>

      <div className="ae-guide-content" style={{ flex: 1, overflow: 'auto', padding: '18px 22px' }}>
        <pre ref={promptPreRef} className="ae-guide-prompt__pre" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
          {promptText}
        </pre>
      </div>
    </dialog>
  )
}
