import { useMemo, useState } from 'react'
import {
  BUILTIN_ROOM_STATUS_DEFS,
  BUILTIN_STATUS_ID_SET,
  MAX_ROOM_STATUS_DEFS,
  MAX_STATUS_MODIFIERS,
  MAX_STATUS_TRIGGERS,
  MAX_STATUS_TRIGGER_BLOCKS,
  STATUS_BOOLEAN_MODIFIER_KINDS,
  STATUS_CLEAR_ON_VALUES,
  STATUS_CLEAR_ON_ZH,
  STATUS_MODIFIER_ZH,
  STATUS_NUMERIC_MODIFIER_KINDS,
  STATUS_ROLL_SCOPES,
  STATUS_ROLL_SCOPE_ZH,
  STATUS_TRIGGER_WHEN_VALUES,
  STATUS_TRIGGER_WHEN_ZH,
  renderStatusSummaryZh,
  statusDefToActorStatus,
  validateRoomStatusDef,
  type MapToken,
  type RoomStatusDef,
  type StatusClearOn,
  type StatusModifier,
  type StatusPolarity,
  type StatusRollScope,
  type StatusTrigger,
  type StatusTriggerBlock,
  type StatusTriggerWhen,
} from '@dhgc/shared/desktop'
import { createDefaultBlock } from '../actions/action-editor-helpers'
import { TriggerLeafBlockFields } from '../actions/ActionBlockEditor'
import { useModalDialog } from '../components/useModalDialog'
import TokenIcon from '../map/token-icons'
import TokenStatusBadges from '../map/TokenStatusBadges'
import '../actions/action-editor.css'
import './status-editor.css'

const PREVIEW_TOKEN: MapToken = {
  id: 'status-preview-token',
  image: 'guardian',
  name: '示例角色',
  labelColor: '#243B53',
  x: 0,
  y: 0,
}

const TRIGGER_BLOCK_LABELS: Record<StatusTriggerBlock['kind'], string> = {
  deal_damage: '造成伤害',
  modify_resource: '增减资源',
  adjust_clock: '调整倒计时',
}

function createBlankStatusDef(existingCount: number): RoomStatusDef {
  return {
    id: `status_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: `新状态 ${existingCount + 1}`,
    polarity: 'buff',
    clearOn: 'manual',
    modifiers: [],
    triggers: [],
  }
}

function createModifierByKind(kind: StatusModifier['kind'], id = `mod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`): StatusModifier {
  if (kind === 'rollBonus') return { id, kind: 'rollBonus', value: 1, rollScope: 'all' }
  if ((STATUS_NUMERIC_MODIFIER_KINDS as readonly string[]).includes(kind)) {
    return { id, kind: kind as (typeof STATUS_NUMERIC_MODIFIER_KINDS)[number], value: 1 }
  }
  return { id, kind: kind as (typeof STATUS_BOOLEAN_MODIFIER_KINDS)[number] }
}

export default function StatusEditorDialog({
  statusDefs,
  statusAutomationEnabled,
  ready,
  onSaveDef,
  onDeleteDef,
  onClose,
}: {
  statusDefs: readonly RoomStatusDef[]
  statusAutomationEnabled: boolean
  ready: boolean
  onSaveDef: (def: RoomStatusDef) => Promise<void> | void
  onDeleteDef: (id: string) => Promise<void> | void
  onClose: () => void
}) {
  const dialogRef = useModalDialog()
  const [selectedId, setSelectedId] = useState<string | null>(() => statusDefs[0]?.id ?? null)
  const [draft, setDraft] = useState<RoomStatusDef | null>(() => statusDefs[0] ? structuredClone(statusDefs[0]) : null)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [mobileTab, setMobileTab] = useState<'editor' | 'preview'>('editor')

  const isBuiltinSelected = selectedId !== null && BUILTIN_STATUS_ID_SET.has(selectedId)
  const activeDef: RoomStatusDef | null = useMemo(() => {
    if (isBuiltinSelected) {
      return BUILTIN_ROOM_STATUS_DEFS.find(item => item.id === selectedId) ?? null
    }
    return draft
  }, [isBuiltinSelected, selectedId, draft])

  const validationError = useMemo(() => {
    if (!activeDef || isBuiltinSelected) return null
    try {
      validateRoomStatusDef(activeDef)
      return null
    } catch {
      if (!activeDef.name.trim()) return '请填写状态名称（1~32 字）'
      return '状态配置存在无效字段，请检查数值范围或触发器积木'
    }
  }, [activeDef, isBuiltinSelected])

  const summaryLines = useMemo(() => (activeDef ? renderStatusSummaryZh(activeDef) : []), [activeDef])

  const previewStatuses = useMemo(() => {
    if (!activeDef) return []
    return [statusDefToActorStatus(activeDef, 'pc:示例角色', { id: 'preview-status-1' })]
  }, [activeDef])

  const isDirty = useMemo(() => {
    if (!draft || isBuiltinSelected) return false
    const saved = statusDefs.find(item => item.id === draft.id)
    if (!saved) return true
    return JSON.stringify(saved) !== JSON.stringify(draft)
  }, [draft, isBuiltinSelected, statusDefs])

  function selectCustom(def: RoomStatusDef) {
    setSelectedId(def.id)
    setDraft(structuredClone(def))
    setFeedback(null)
  }

  function selectBuiltin(id: string) {
    setSelectedId(id)
    setFeedback(null)
  }

  function handleCreate() {
    if (statusDefs.length >= MAX_ROOM_STATUS_DEFS) {
      setFeedback({ kind: 'error', text: `房间状态库最多保存 ${MAX_ROOM_STATUS_DEFS} 条自定义状态` })
      return
    }
    const blank = createBlankStatusDef(statusDefs.length)
    setSelectedId(blank.id)
    setDraft(blank)
    setFeedback(null)
  }

  function handleDuplicate(source: RoomStatusDef) {
    if (statusDefs.length >= MAX_ROOM_STATUS_DEFS) {
      setFeedback({ kind: 'error', text: `房间状态库最多保存 ${MAX_ROOM_STATUS_DEFS} 条自定义状态` })
      return
    }
    const copy: RoomStatusDef = {
      ...structuredClone(source),
      id: `status_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: Array.from(`${source.name} 副本`).slice(0, 32).join(''),
      modifiers: source.modifiers.map((m, idx) => ({ ...m, id: `mod_${Date.now().toString(36)}_${idx}` })),
      triggers: source.triggers.map((t, tIdx) => ({
        ...t,
        id: `trg_${Date.now().toString(36)}_${tIdx}`,
        blocks: t.blocks.map((b, bIdx) => ({ ...b, id: `blk_${Date.now().toString(36)}_${tIdx}_${bIdx}` })),
      })),
    }
    setSelectedId(copy.id)
    setDraft(copy)
    setFeedback({ kind: 'ok', text: '已创建副本，点击「保存状态」同步至房间' })
  }

  async function handleDelete(id: string) {
    if (!ready || saving) return
    setSaving(true)
    setFeedback(null)
    try {
      await onDeleteDef(id)
      const remaining = statusDefs.filter(item => item.id !== id)
      if (selectedId === id) {
        const next = remaining[0] ?? null
        setSelectedId(next?.id ?? null)
        setDraft(next ? structuredClone(next) : null)
      }
      setFeedback({ kind: 'ok', text: '已删除状态' })
    } catch (error) {
      setFeedback({ kind: 'error', text: error instanceof Error ? error.message : '删除失败' })
    } finally {
      setSaving(false)
    }
  }

  async function handleSave() {
    if (!draft || isBuiltinSelected || !ready || saving) return
    let validated: RoomStatusDef
    try {
      validated = validateRoomStatusDef(draft)
    } catch {
      setFeedback({ kind: 'error', text: validationError ?? '状态配置无效，无法保存' })
      return
    }
    setSaving(true)
    setFeedback(null)
    try {
      await onSaveDef(validated)
      setDraft(validated)
      setFeedback({ kind: 'ok', text: '已保存并同步到房间状态库' })
    } catch (error) {
      setFeedback({ kind: 'error', text: error instanceof Error ? error.message : '保存失败' })
    } finally {
      setSaving(false)
    }
  }

  const updateDraft = (updater: (current: RoomStatusDef) => RoomStatusDef) => {
    setDraft(current => (current ? updater(current) : current))
    setFeedback(null)
  }

  return (
    <dialog
      ref={dialogRef}
      className="ae-dialog"
      aria-labelledby="status-editor-title"
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
    >
      <header className="ae-header">
        <div className="ae-header__title">
          <h2 id="status-editor-title">房间状态编辑器</h2>
          <span className="ae-tag">
            自定义 {statusDefs.length} / {MAX_ROOM_STATUS_DEFS}
          </span>
          <span className="ae-tag">
            {statusAutomationEnabled ? '状态自动化：已开启' : '状态自动化：仅标签模式'}
          </span>
        </div>
        <div className="ae-header__actions">
          {feedback && (
            <span className={`ae-save-msg ae-save-msg--${feedback.kind}`} role="status">
              {feedback.text}
            </span>
          )}
          {!isBuiltinSelected && draft && (
            <button
              type="button"
              className="ae-btn ae-btn--primary"
              disabled={!ready || saving || Boolean(validationError)}
              onClick={() => void handleSave()}
            >
              {saving ? '保存中…' : isDirty ? '保存状态 *' : '保存状态'}
            </button>
          )}
          <button type="button" className="ae-btn" onClick={onClose}>关闭</button>
        </div>
      </header>

      <div className="ae-mobile-tabs">
        <button type="button" className={mobileTab === 'editor' ? 'is-active' : ''} onClick={() => setMobileTab('editor')}>
          状态编辑
        </button>
        <button type="button" className={mobileTab === 'preview' ? 'is-active' : ''} onClick={() => setMobileTab('preview')}>
          中文转译与预览
        </button>
      </div>

      <div className="ae-layout" data-mobile-tab={mobileTab}>
        {/* 左栏：状态库列表 */}
        <aside className="ae-sidebar" aria-label="房间状态库">
          <div className="ae-sidebar__top">
            <button
              type="button"
              className="ae-btn ae-btn--primary"
              style={{ width: '100%' }}
              disabled={statusDefs.length >= MAX_ROOM_STATUS_DEFS}
              onClick={handleCreate}
            >
              + 新建状态
            </button>
          </div>
          <div className="ae-sidebar__section">
            <div className="ae-sidebar__heading">房间自定义状态 ({statusDefs.length})</div>
            {statusDefs.length === 0 ? (
              <p className="ae-muted" style={{ padding: '8px 4px', margin: 0 }}>
                暂无自定义状态，点击上方「+ 新建状态」创建。
              </p>
            ) : (
              <ul className="ae-action-list">
                {statusDefs.map(def => (
                  <li
                    key={def.id}
                    className={`ae-action-item se-list-item se-list-item--${def.polarity} ${selectedId === def.id ? 'is-selected' : ''}`}
                    onClick={() => selectCustom(def)}
                  >
                    <button
                      type="button"
                      className="ae-action-item__main"
                      onClick={e => {
                        e.stopPropagation()
                        selectCustom(def)
                      }}
                    >
                      <span className="ae-action-item__name">{def.name}</span>
                    </button>
                    <div className="ae-action-item__meta">
                      <span className="ae-action-item__tags">
                        <span className="ae-tag">{STATUS_CLEAR_ON_ZH[def.clearOn]}</span>
                      </span>
                      <div className="ae-action-item__ops">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation()
                            handleDuplicate(def)
                          }}
                        >
                          复制
                        </button>
                        <button
                          type="button"
                          className="is-danger"
                          disabled={!ready || saving}
                          onClick={e => {
                            e.stopPropagation()
                            void handleDelete(def.id)
                          }}
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="ae-sidebar__section">
            <div className="ae-sidebar__heading">内置标准状态（只读）</div>
            <ul className="ae-action-list">
              {BUILTIN_ROOM_STATUS_DEFS.map(def => (
                <li
                  key={def.id}
                  className={`ae-action-item se-list-item se-list-item--${def.polarity} ${selectedId === def.id ? 'is-selected' : ''}`}
                  onClick={() => selectBuiltin(def.id)}
                >
                  <button
                    type="button"
                    className="ae-action-item__main"
                    onClick={e => {
                      e.stopPropagation()
                      selectBuiltin(def.id)
                    }}
                  >
                    <span className="ae-action-item__name">{def.name}</span>
                  </button>
                  <div className="ae-action-item__meta">
                    <span className="se-readonly-badge">内置只读</span>
                    <div className="ae-action-item__ops">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation()
                          handleDuplicate(def)
                        }}
                      >
                        复制为自定义
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        {/* 中栏：极简积木画布 */}
        <section className="ae-canvas" aria-label="状态积木编辑区">
          {!activeDef ? (
            <div className="se-empty-guide">
              <h3>创建你的第一条房间状态</h3>
              <p>
                状态由「基础信息 + 常驻修正 + 触发器」三块积木构成。在自动化设置中开启「状态自动化」后，状态会自动派生角色卡数值、响应检定/命中/受伤/聚焦/场景触发。
              </p>
              <button type="button" className="ae-btn ae-btn--primary" onClick={handleCreate}>
                + 新建状态
              </button>
            </div>
          ) : (
            <>
              {/* 1. 固定主积木（不可删） */}
              <div className={`se-main-block se-main-block--${activeDef.polarity}`}>
                <div className="se-main-block__head">
                  <strong>主积木 · 基础信息</strong>
                  <span className="se-main-block__pin">{isBuiltinSelected ? '内置标准状态（只读）' : '固定 · 不可删除'}</span>
                </div>
                <div className="ae-field-row">
                  <label className="ae-field ae-field--grow">
                    <span>状态名称</span>
                    <input
                      value={activeDef.name}
                      maxLength={32}
                      disabled={isBuiltinSelected}
                      placeholder="例如：奥术护盾、燃烧、祈祷"
                      onChange={e => updateDraft(curr => ({ ...curr, name: e.target.value }))}
                    />
                  </label>
                  <div className="ae-field">
                    <span>性质</span>
                    <div className="se-segmented" role="group" aria-label="状态性质">
                      {([
                        ['buff', '增益'],
                        ['debuff', '负面'],
                        ['neutral', '中性'],
                      ] as const).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          data-polarity={value}
                          className={activeDef.polarity === value ? 'is-active' : ''}
                          aria-pressed={activeDef.polarity === value}
                          disabled={isBuiltinSelected}
                          onClick={() => updateDraft(curr => ({ ...curr, polarity: value as StatusPolarity }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="ae-field-row" style={{ marginTop: 10 }}>
                  <label className="ae-field">
                    <span>解除方式</span>
                    <select
                      value={activeDef.clearOn}
                      disabled={isBuiltinSelected}
                      onChange={e => {
                        const clearOn = e.target.value as StatusClearOn
                        updateDraft(curr => ({
                          ...curr,
                          clearOn,
                          clearCount: clearOn === 'manual' ? undefined : (curr.clearCount ?? 1),
                        }))
                      }}
                    >
                      {STATUS_CLEAR_ON_VALUES.map(value => (
                        <option key={value} value={value}>{STATUS_CLEAR_ON_ZH[value]}</option>
                      ))}
                    </select>
                  </label>
                  {activeDef.clearOn !== 'manual' && (
                    <label className="ae-field">
                      <span>解除次数</span>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        step={1}
                        disabled={isBuiltinSelected}
                        value={activeDef.clearCount ?? 1}
                        onChange={e => {
                          const parsed = Number.parseInt(e.target.value, 10)
                          updateDraft(curr => ({
                            ...curr,
                            clearCount: Number.isFinite(parsed) ? Math.max(1, Math.min(20, parsed)) : 1,
                          }))
                        }}
                      />
                    </label>
                  )}
                  <label className="ae-field ae-field--grow">
                    <span>提醒文本（可选）</span>
                    <input
                      value={activeDef.reminderText ?? ''}
                      maxLength={160}
                      disabled={isBuiltinSelected}
                      placeholder="悬停或查看标签时的简短规则提示"
                      onChange={e => updateDraft(curr => ({ ...curr, reminderText: e.target.value }))}
                    />
                  </label>
                </div>
              </div>

              {/* 添加按钮栏 */}
              {!isBuiltinSelected && (
                <div className="se-add-bar">
                  <button
                    type="button"
                    className="se-add-btn se-add-btn--mod"
                    disabled={activeDef.modifiers.length >= MAX_STATUS_MODIFIERS}
                    onClick={() => updateDraft(curr => ({
                      ...curr,
                      modifiers: [...curr.modifiers, createModifierByKind('evasion')],
                    }))}
                  >
                    + 添加常驻修正
                  </button>
                  <button
                    type="button"
                    className="se-add-btn se-add-btn--trigger"
                    disabled={activeDef.triggers.length >= MAX_STATUS_TRIGGERS}
                    onClick={() => updateDraft(curr => ({
                      ...curr,
                      triggers: [
                        ...curr.triggers,
                        {
                          id: `trg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                          when: 'spotlight_start',
                          blocks: [],
                        },
                      ],
                    }))}
                  >
                    + 添加触发器
                  </button>
                </div>
              )}

              {/* 2. 常驻修正积木列表（蓝卡） */}
              <div className="se-card-stack">
                {activeDef.modifiers.map((mod, index) => (
                  <div key={mod.id} className="se-mod-card">
                    <div className="se-mod-card__head">
                      <span className="se-mod-card__badge">常驻修正 #{index + 1}</span>
                      {!isBuiltinSelected && (
                        <button
                          type="button"
                          className="ae-btn-sm is-danger"
                          onClick={() => updateDraft(curr => ({
                            ...curr,
                            modifiers: curr.modifiers.filter(item => item.id !== mod.id),
                          }))}
                        >
                          删除
                        </button>
                      )}
                    </div>
                    <div className="ae-field-row">
                      <label className="ae-field">
                        <span>修正项</span>
                        <select
                          aria-label={`修正项 ${index + 1}`}
                          value={mod.kind}
                          disabled={isBuiltinSelected}
                          onChange={e => {
                            const nextKind = e.target.value as StatusModifier['kind']
                            updateDraft(curr => ({
                              ...curr,
                              modifiers: curr.modifiers.map(item => item.id === mod.id ? createModifierByKind(nextKind, mod.id) : item),
                            }))
                          }}
                        >
                          <optgroup label="数值加减">
                            {STATUS_NUMERIC_MODIFIER_KINDS.map(kind => (
                              <option key={kind} value={kind}>{STATUS_MODIFIER_ZH[kind]}</option>
                            ))}
                            <option value="rollBonus">{STATUS_MODIFIER_ZH.rollBonus}</option>
                          </optgroup>
                          <optgroup label="布尔开关">
                            {STATUS_BOOLEAN_MODIFIER_KINDS.map(kind => (
                              <option key={kind} value={kind}>{STATUS_MODIFIER_ZH[kind]}</option>
                            ))}
                          </optgroup>
                        </select>
                      </label>
                      {'value' in mod && (
                        <label className="ae-field">
                          <span>修正值（-20 ~ +20）</span>
                          <input
                            type="number"
                            min={-20}
                            max={20}
                            step={1}
                            disabled={isBuiltinSelected}
                            value={mod.value}
                            onChange={e => {
                              const parsed = Number.parseInt(e.target.value, 10)
                              const clamped = Number.isFinite(parsed) ? Math.max(-20, Math.min(20, parsed)) : 0
                              updateDraft(curr => ({
                                ...curr,
                                modifiers: curr.modifiers.map(item => item.id === mod.id && 'value' in item ? { ...item, value: clamped } : item),
                              }))
                            }}
                          />
                        </label>
                      )}
                      {mod.kind === 'rollBonus' && (
                        <label className="ae-field">
                          <span>作用域</span>
                          <select
                            aria-label="检定作用域"
                            value={mod.rollScope}
                            disabled={isBuiltinSelected}
                            onChange={e => {
                              const rollScope = e.target.value as StatusRollScope
                              updateDraft(curr => ({
                                ...curr,
                                modifiers: curr.modifiers.map(item => item.id === mod.id && item.kind === 'rollBonus' ? { ...item, rollScope } : item),
                              }))
                            }}
                          >
                            {STATUS_ROLL_SCOPES.map(scope => (
                              <option key={scope} value={scope}>{STATUS_ROLL_SCOPE_ZH[scope]}</option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                  </div>
                ))}

                {/* 3. 触发器积木列表（黄卡） */}
                {activeDef.triggers.map((trigger: StatusTrigger, tIndex) => (
                  <div key={trigger.id} className="se-trigger-card">
                    <div className="se-trigger-card__head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="se-trigger-card__badge">触发器 #{tIndex + 1}</span>
                        <select
                          aria-label={`触发时机 ${tIndex + 1}`}
                          value={trigger.when}
                          disabled={isBuiltinSelected}
                          onChange={e => {
                            const when = e.target.value as StatusTriggerWhen
                            updateDraft(curr => ({
                              ...curr,
                              triggers: curr.triggers.map(item => item.id === trigger.id ? { ...item, when } : item),
                            }))
                          }}
                        >
                          {STATUS_TRIGGER_WHEN_VALUES.map(when => (
                            <option key={when} value={when}>{STATUS_TRIGGER_WHEN_ZH[when]}</option>
                          ))}
                        </select>
                      </div>
                      {!isBuiltinSelected && (
                        <button
                          type="button"
                          className="ae-btn-sm is-danger"
                          onClick={() => updateDraft(curr => ({
                            ...curr,
                            triggers: curr.triggers.filter(item => item.id !== trigger.id),
                          }))}
                        >
                          删除触发器
                        </button>
                      )}
                    </div>

                    <div className="se-trigger-blocks">
                      {trigger.blocks.map((block, bIndex) => (
                        <div key={block.id} className="se-trigger-block-item">
                          <div className="se-trigger-block-item__head">
                            <span>{TRIGGER_BLOCK_LABELS[block.kind]}</span>
                            {!isBuiltinSelected && (
                              <button
                                type="button"
                                className="ae-btn-sm is-danger"
                                onClick={() => updateDraft(curr => ({
                                  ...curr,
                                  triggers: curr.triggers.map(item => item.id === trigger.id
                                    ? { ...item, blocks: item.blocks.filter(b => b.id !== block.id) }
                                    : item),
                                }))}
                              >
                                移除
                              </button>
                            )}
                          </div>
                          <TriggerLeafBlockFields
                            block={block}
                            onChange={updated => {
                              if (isBuiltinSelected) return
                              updateDraft(curr => ({
                                ...curr,
                                triggers: curr.triggers.map(item => item.id === trigger.id
                                  ? { ...item, blocks: item.blocks.map((b, idx) => idx === bIndex ? updated : b) }
                                  : item),
                              }))
                            }}
                          />
                        </div>
                      ))}
                    </div>

                    {!isBuiltinSelected && (
                      <div className="se-trigger-add-row">
                        {(['deal_damage', 'modify_resource', 'adjust_clock'] as const).map(kind => (
                          <button
                            key={kind}
                            type="button"
                            className="ae-btn-sm"
                            disabled={trigger.blocks.length >= MAX_STATUS_TRIGGER_BLOCKS}
                            onClick={() => {
                              const newBlock = createDefaultBlock(kind) as StatusTriggerBlock
                              updateDraft(curr => ({
                                ...curr,
                                triggers: curr.triggers.map(item => item.id === trigger.id
                                  ? { ...item, blocks: [...item.blocks, newBlock] }
                                  : item),
                              }))
                            }}
                          >
                            + {TRIGGER_BLOCK_LABELS[kind]}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* 右栏：实时中文转译 + Token 徽章预览 */}
        <aside className="ae-preview" aria-label="中文转译与预览">
          <div className="ae-card">
            <div className="ae-card__head">
              <h3>中文转译</h3>
              {activeDef && (
                <span className={`ae-valid-pill ${validationError ? 'is-error' : 'is-ok'}`}>
                  {validationError ? '校验异常' : '格式有效'}
                </span>
              )}
            </div>
            <div className="ae-card__body">
              {!activeDef ? (
                <p className="ae-muted">未选择状态</p>
              ) : (
                <>
                  {validationError && <p className="ae-error-box" role="alert">{validationError}</p>}
                  <div className="ae-summary-list">
                    {summaryLines.map((line, idx) => {
                      const match = line.match(/^([│ ]*[├└]─ )(.*)$/)
                      return (
                        <div key={idx} className="ae-summary-line">
                          {match ? (
                            <>
                              <span className="ae-summary-line__prefix">{match[1]}</span>
                              <span className="ae-summary-line__text">{match[2]}</span>
                            </>
                          ) : (
                            <span className="ae-summary-line__text">{line}</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="ae-card">
            <div className="ae-card__head">
              <h3>Token 徽章预览</h3>
            </div>
            <div className="ae-card__body">
              {!activeDef ? (
                <p className="ae-muted">选择或新建状态后展示地图 Token 徽章效果。</p>
              ) : (
                <div className="se-token-preview">
                  <svg viewBox="0 0 1 1" role="img" aria-label="状态 Token 徽章预览">
                    <TokenIcon image={PREVIEW_TOKEN.image} x={0.06} y={0.06} size={0.88} />
                    <TokenStatusBadges token={PREVIEW_TOKEN} statuses={previewStatuses} />
                  </svg>
                  <div className="se-token-preview__meta">
                    <strong>{activeDef.name || '未命名状态'}</strong>
                    <small>{activeDef.reminderText?.trim() || '将展示在角色卡状态栏与地图 Token 右上角。'}</small>
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </dialog>
  )
}
