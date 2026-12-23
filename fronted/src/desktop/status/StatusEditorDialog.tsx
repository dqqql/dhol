import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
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
  STATUS_TARGET_SCOPES,
  STATUS_TARGET_SCOPE_ZH,
  STATUS_THRESHOLD_METRIC_ZH,
  STATUS_THRESHOLD_OPS,
  STATUS_THRESHOLD_OP_ZH,
  STATUS_TRIGGER_WHEN_VALUES,
  STATUS_TRIGGER_WHEN_ZH,
  VFX_BY_ID,
  collectStatusTargetIncompatibilities,
  effectiveStatusTargetScope,
  renderStatusSummaryZh,
  statusDefToActorStatus,
  statusModifierKindsForTarget,
  thresholdMetricsForTarget,
  validateRoomStatusDef,
  type MapToken,
  type RoomStatusDef,
  type StatusClearOn,
  type StatusModifier,
  type StatusPolarity,
  type StatusRollScope,
  type StatusTargetScope,
  type StatusThresholdMetric,
  type StatusThresholdOp,
  type StatusTrigger,
  type StatusTriggerBlock,
  type StatusTriggerWhen,
} from '@dhgc/shared/desktop'
import { createDefaultBlock } from '../actions/action-editor-helpers'
import { TriggerLeafBlockFields } from '../actions/ActionBlockEditor'
import { useModalDialog } from '../components/useModalDialog'
import TokenIcon from '../map/token-icons'
import TokenStatusBadges from '../map/TokenStatusBadges'
import type { VfxSelection } from '../vfx/VfxPickerDialog'
import ActionFeedbackDialog from '../actions/ActionFeedbackDialog'
import { StatusGuideDialog } from './StatusGuideDialog'
import '../actions/action-editor.css'
import './status-editor.css'

function stripMarkdownCodeFence(raw: string): string {
  const trimmed = raw.trim()
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)
  return match ? match[1].trim() : trimmed
}

function parseStatusImportText(raw: string, existingIds: ReadonlySet<string>): RoomStatusDef[] {
  const cleaned = stripMarkdownCodeFence(raw)
  if (!cleaned) throw new Error('请输入或选择状态 JSON 内容')
  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    throw new Error('JSON 语法解析失败，请检查括号、引号与逗号')
  }
  const rawList: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { statuses?: unknown }).statuses)
      ? (parsed as { statuses: unknown[] }).statuses
      : parsed && typeof parsed === 'object'
        ? [parsed]
        : []
  if (rawList.length === 0) throw new Error('JSON 中不包含任何状态定义')

  const usedIds = new Set<string>([...existingIds, ...BUILTIN_STATUS_ID_SET])
  const stamp = Date.now().toString(36)
  return rawList.map((entry, idx) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`第 ${idx + 1} 条状态格式无效：必须为 JSON 对象`)
    }
    const item = entry as Record<string, unknown>
    const rawId = typeof item.id === 'string' && /^[\w-]{1,64}$/.test(item.id.trim()) ? item.id.trim() : `status_${stamp}_${idx + 1}`
    let nextId = rawId
    let suffix = 2
    while (usedIds.has(nextId)) {
      const tail = `_${suffix++}`
      nextId = `${rawId.slice(0, Math.max(1, 64 - tail.length))}${tail}`
    }
    usedIds.add(nextId)
    try {
      return validateRoomStatusDef({ ...item, id: nextId })
    } catch {
      const label = typeof item.name === 'string' && item.name.trim() ? `「${item.name.trim()}」` : `第 ${idx + 1} 条`
      throw new Error(`状态${label}校验失败，请检查名称、极性、解除时机、修正项、触发器或特效 ID`)
    }
  })
}

const VfxPickerDialog = lazy(() => import('../vfx/VfxPickerDialog'))

const PREVIEW_TOKEN: MapToken = {
  id: 'status-preview-token',
  image: 'guardian',
  name: '示例角色',
  labelColor: '#243B53',
  x: 0,
  y: 0,
}

const TRIGGER_BLOCK_META: Record<StatusTriggerBlock['kind'], { label: string; category: 'red' | 'blue' | 'slate' }> = {
  deal_damage: { label: '造成伤害', category: 'red' },
  modify_resource: { label: '增减资源', category: 'blue' },
  adjust_clock: { label: '调整倒计时', category: 'slate' },
}

function createBlankStatusDef(existingCount: number): RoomStatusDef {
  return {
    id: `status_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: `新状态 ${existingCount + 1}`,
    polarity: 'buff',
    targetScope: 'player',
    clearOn: 'manual',
    modifiers: [],
    triggers: [],
  }
}

function createModifierByKind(
  kind: StatusModifier['kind'],
  id = `mod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
): StatusModifier {
  if (kind === 'rollBonus') return { id, kind: 'rollBonus', value: 1, rollScope: 'all' }
  if ((STATUS_NUMERIC_MODIFIER_KINDS as readonly string[]).includes(kind)) {
    return { id, kind: kind as (typeof STATUS_NUMERIC_MODIFIER_KINDS)[number], value: 1 }
  }
  return { id, kind: kind as (typeof STATUS_BOOLEAN_MODIFIER_KINDS)[number] }
}

function cloneStatusDefCopy(source: RoomStatusDef): RoomStatusDef {
  const stamp = Date.now().toString(36)
  const rand = Math.random().toString(36).slice(2, 6)
  return {
    ...structuredClone(source),
    id: `status_${stamp}_${rand}`,
    name: `${source.name} 副本`.slice(0, 32),
    modifiers: source.modifiers.map((m, idx) => ({ ...m, id: `mod_${stamp}_${idx}` })),
    triggers: source.triggers.map((t, tIdx) => ({
      ...t,
      id: `trg_${stamp}_${tIdx}`,
      blocks: t.blocks.map((b, bIdx) => ({ ...b, id: `blk_${stamp}_${tIdx}_${bIdx}` })),
    })),
  }
}

export default function StatusEditorDialog({
  statusDefs,
  statusAutomationEnabled,
  authorName = '',
  roomCode,
  ready,
  onSaveDef,
  onDeleteDef,
  onClose,
}: {
  statusDefs: readonly RoomStatusDef[]
  statusAutomationEnabled: boolean
  authorName?: string
  roomCode?: string
  ready: boolean
  onSaveDef: (def: RoomStatusDef) => Promise<void> | void
  onDeleteDef: (id: string) => Promise<void> | void
  onClose: () => void
}) {
  const dialogRef = useModalDialog()
  const [selectedId, setSelectedId] = useState<string | null>(() => statusDefs[0]?.id ?? null)
  const [draft, setDraft] = useState<RoomStatusDef | null>(() => (statusDefs[0] ? structuredClone(statusDefs[0]) : null))
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [mobileTab, setMobileTab] = useState<'editor' | 'preview'>('editor')
  const [vfxPickerOpen, setVfxPickerOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [jsonModalOpen, setJsonModalOpen] = useState(false)
  const [jsonModalMode, setJsonModalMode] = useState<'import' | 'export'>('import')
  const [exportScope, setExportScope] = useState<'current' | 'all'>('all')
  const [jsonText, setJsonText] = useState('')
  const [jsonError, setJsonError] = useState('')
  const [jsonCopied, setJsonCopied] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const selectedIdRef = useRef(selectedId)
  const draftVersionRef = useRef(0)
  useEffect(() => { selectedIdRef.current = selectedId }, [selectedId])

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

  function confirmDiscardIfDirty(): boolean {
    if (!isDirty) return true
    return typeof window.confirm !== 'function' ? true : window.confirm('当前状态有未保存的修改，确定放弃并切换吗？')
  }

  function selectCustom(def: RoomStatusDef) {
    if (selectedId === def.id) return
    if (!confirmDiscardIfDirty()) return
    draftVersionRef.current++
    selectedIdRef.current = def.id
    setSelectedId(def.id)
    setDraft(structuredClone(def))
    setFeedback(null)
  }

  function selectBuiltin(id: string) {
    if (selectedId === id) return
    if (!confirmDiscardIfDirty()) return
    draftVersionRef.current++
    selectedIdRef.current = id
    setSelectedId(id)
    setFeedback(null)
  }

  function handleCreate() {
    if (statusDefs.length >= MAX_ROOM_STATUS_DEFS) {
      setFeedback({ kind: 'error', text: `房间状态库最多保存 ${MAX_ROOM_STATUS_DEFS} 条自定义状态` })
      return
    }
    if (!confirmDiscardIfDirty()) return
    const blank = createBlankStatusDef(statusDefs.length)
    draftVersionRef.current++
    selectedIdRef.current = blank.id
    setSelectedId(blank.id)
    setDraft(blank)
    setFeedback(null)
  }

  function handleDuplicate(source: RoomStatusDef) {
    if (statusDefs.length >= MAX_ROOM_STATUS_DEFS) {
      setFeedback({ kind: 'error', text: `房间状态库最多保存 ${MAX_ROOM_STATUS_DEFS} 条自定义状态` })
      return
    }
    if (!confirmDiscardIfDirty()) return
    const copy = cloneStatusDefCopy(source)
    draftVersionRef.current++
    selectedIdRef.current = copy.id
    setSelectedId(copy.id)
    setDraft(copy)
    setFeedback({ kind: 'ok', text: '已创建副本，点击「保存状态」同步至房间' })
  }

  async function handleDelete(id: string) {
    if (!ready || saving) return
    if (selectedId === id && isDirty && typeof window.confirm === 'function' && !window.confirm('当前状态有未保存的修改，确定直接删除吗？')) return
    setSaving(true)
    setFeedback(null)
    try {
      await onDeleteDef(id)
      const remaining = statusDefs.filter(item => item.id !== id)
      if (selectedIdRef.current === id) {
        const next = remaining[0] ?? null
        draftVersionRef.current++
        selectedIdRef.current = next?.id ?? null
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
    const savedId = validated.id
    const savedVersion = draftVersionRef.current
    setSaving(true)
    setFeedback(null)
    try {
      await onSaveDef(validated)
      if (selectedIdRef.current === savedId && draftVersionRef.current === savedVersion) {
        setDraft(validated)
      }
      setFeedback({ kind: 'ok', text: '已保存并同步到房间状态库' })
    } catch (error) {
      setFeedback({ kind: 'error', text: error instanceof Error ? error.message : '保存失败' })
    } finally {
      setSaving(false)
    }
  }

  const updateDraft = (updater: (current: RoomStatusDef) => RoomStatusDef) => {
    draftVersionRef.current++
    setDraft(current => (current ? updater(current) : current))
    setFeedback(null)
  }

  const addModifier = (kind: StatusModifier['kind'] = 'evasion') => {
    if (isBuiltinSelected || !activeDef || activeDef.modifiers.length >= MAX_STATUS_MODIFIERS) return
    updateDraft(curr => ({
      ...curr,
      modifiers: [...curr.modifiers, createModifierByKind(kind)],
    }))
  }

  const duplicateModifier = (mod: StatusModifier) => {
    if (isBuiltinSelected || !activeDef || activeDef.modifiers.length >= MAX_STATUS_MODIFIERS) return
    updateDraft(curr => {
      const idx = curr.modifiers.findIndex(item => item.id === mod.id)
      if (idx < 0) return curr
      const copy: StatusModifier = {
        ...mod,
        id: `mod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      }
      const next = [...curr.modifiers]
      next.splice(idx + 1, 0, copy)
      return { ...curr, modifiers: next }
    })
  }

  const addTrigger = () => {
    if (isBuiltinSelected || !activeDef || activeDef.triggers.length >= MAX_STATUS_TRIGGERS) return
    updateDraft(curr => ({
      ...curr,
      triggers: [
        ...curr.triggers,
        {
          id: `trg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          when: 'spotlight_start',
          blocks: [],
        },
      ],
    }))
  }

  const duplicateTrigger = (trigger: StatusTrigger) => {
    if (isBuiltinSelected || !activeDef || activeDef.triggers.length >= MAX_STATUS_TRIGGERS) return
    updateDraft(curr => {
      const idx = curr.triggers.findIndex(item => item.id === trigger.id)
      if (idx < 0) return curr
      const stamp = Date.now().toString(36)
      const copy: StatusTrigger = {
        ...structuredClone(trigger),
        id: `trg_${stamp}_${Math.random().toString(36).slice(2, 6)}`,
        blocks: trigger.blocks.map((block, bIdx) => ({ ...structuredClone(block), id: `blk_${stamp}_${bIdx}_${Math.random().toString(36).slice(2, 5)}` })),
      }
      const next = [...curr.triggers]
      next.splice(idx + 1, 0, copy)
      return { ...curr, triggers: next }
    })
  }

  const buildExportJson = (scope: 'current' | 'all'): string => {
    const clean = (def: RoomStatusDef) => {
      try { return validateRoomStatusDef(def) } catch { return def }
    }
    if (scope === 'current' && draft && !isBuiltinSelected) {
      return JSON.stringify(clean(draft), null, 2)
    }
    return JSON.stringify(statusDefs.map(clean), null, 2)
  }

  const openJsonModal = (mode: 'import' | 'export') => {
    setJsonModalMode(mode)
    setJsonError('')
    setJsonCopied(false)
    if (mode === 'export') {
      const scope: 'current' | 'all' = draft && !isBuiltinSelected ? 'current' : 'all'
      setExportScope(scope)
      setJsonText(buildExportJson(scope))
    } else {
      setJsonText('')
    }
    setJsonModalOpen(true)
  }

  const handleExportScopeChange = (scope: 'current' | 'all') => {
    setExportScope(scope)
    setJsonCopied(false)
    setJsonText(buildExportJson(scope))
  }

  const handleDownloadJson = () => {
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = exportScope === 'current' && draft ? `status-${draft.id}.json` : 'room-statuses.json'
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const content = await file.text()
      setJsonText(content)
      setJsonError('')
    } catch {
      setJsonError('无法读取所选 JSON 文件')
    }
  }

  const handleImportJson = async () => {
    if (!ready || saving) return
    let validated: RoomStatusDef[]
    try {
      validated = parseStatusImportText(jsonText, new Set(statusDefs.map(item => item.id)))
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : 'JSON 校验失败')
      return
    }
    if (statusDefs.length + validated.length > MAX_ROOM_STATUS_DEFS) {
      setJsonError(`导入后将超过房间状态库上限（最多 ${MAX_ROOM_STATUS_DEFS} 条，当前 ${statusDefs.length} 条）`)
      return
    }
    setSaving(true)
    setJsonError('')
    try {
      for (const def of validated) {
        await onSaveDef(def)
      }
      const first = validated[0]
      if (first) {
        draftVersionRef.current++
        selectedIdRef.current = first.id
        setSelectedId(first.id)
        setDraft(structuredClone(first))
      }
      setJsonModalOpen(false)
      setFeedback({ kind: 'ok', text: `已导入 ${validated.length} 条状态并同步到房间状态库` })
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : '导入保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="ae-dialog"
      data-mobile-tab={mobileTab}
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
          <button type="button" className="ae-btn" aria-label="关闭状态编辑器" onClick={onClose}>
            ✕
          </button>
        </div>
      </header>

      <div className="ae-mobile-tabs" role="tablist" aria-label="状态编辑器视图切换">
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'editor'}
          className={mobileTab === 'editor' ? 'is-active' : ''}
          onClick={() => setMobileTab('editor')}
        >
          积木编辑
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'preview'}
          className={mobileTab === 'preview' ? 'is-active' : ''}
          onClick={() => setMobileTab('preview')}
        >
          中文转译与预览
        </button>
      </div>

      <div className="ae-body">
        {/* 左栏：房间状态库（与行动编辑器完全一致的 .ae-sidebar / .ae-zone 结构） */}
        <aside className="ae-sidebar" aria-label="房间状态库">
          <div className="ae-sidebar__tools">
            <div className="ae-sidebar__tools-row ae-sidebar__tools-row--primary">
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
            <div className="ae-sidebar__tools-row ae-sidebar__tools-row--secondary">
              <button
                type="button"
                className="ae-btn ae-btn--tool"
                disabled={!ready || statusDefs.length >= MAX_ROOM_STATUS_DEFS}
                onClick={() => openJsonModal('import')}
              >
                导入 JSON
              </button>
              <button
                type="button"
                className="ae-btn ae-btn--tool"
                disabled={statusDefs.length === 0 && (!draft || isBuiltinSelected)}
                onClick={() => openJsonModal('export')}
              >
                导出 JSON
              </button>
            </div>
            <div className="ae-sidebar__tools-row ae-sidebar__tools-row--secondary">
              <button type="button" className="ae-btn ae-btn--tool ae-btn--guide" onClick={() => setGuideOpen(true)}>
                AI提示词
              </button>
              <button type="button" className="ae-btn ae-btn--tool ae-btn--guide" onClick={() => setFeedbackOpen(true)}>
                建议/反馈
              </button>
            </div>
          </div>

          <section className="ae-zone" aria-label="房间自定义状态">
            <div className="ae-zone__head">
              <h3>房间自定义状态 ({statusDefs.length})</h3>
              <p>房间共享，可在角色卡、地图与行动中选用</p>
            </div>
            {statusDefs.length === 0 ? (
              <div className="ae-zone__empty">暂无自定义状态，点击上方「+ 新建状态」创建</div>
            ) : (
              <ul className="ae-action-list">
                {statusDefs.map(def => (
                  <li
                    key={def.id}
                    className={`ae-action-item se-item--${def.polarity} ${selectedId === def.id ? 'is-selected' : ''}`}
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
          </section>

          <section className="ae-zone" aria-label="内置标准状态">
            <div className="ae-zone__head">
              <h3>内置标准状态 ({BUILTIN_ROOM_STATUS_DEFS.length})</h3>
            </div>
            <ul className="ae-action-list">
              {BUILTIN_ROOM_STATUS_DEFS.map(def => (
                <li
                  key={def.id}
                  className={`ae-action-item se-item--${def.polarity} ${selectedId === def.id ? 'is-selected' : ''}`}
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
                    <span className="ae-action-item__tags">
                      <span className="ae-tag">内置</span>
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
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </aside>

        {/* 中栏：行动编辑器同款 .ae-center + 顶部彩色快捷积木条 .ae-palette + .ae-block 积木栈 */}
        <section className="ae-center" aria-label="状态积木编辑区">
          {!activeDef ? (
            <div className="ae-empty-canvas">
              <div className="se-empty-guide">
                <h3>创建你的第一条房间状态</h3>
                <p>
                  状态由「主积木 + 常驻修正 + 触发器」构成。开启「状态自动化」后，状态会自动派生角色卡数值、响应检定/命中/受伤/聚焦/场景触发。
                </p>
                <button type="button" className="ae-btn ae-btn--primary" onClick={handleCreate}>
                  + 新建状态
                </button>
              </div>
            </div>
          ) : (
            <>
              {!isBuiltinSelected && (
                <div className="ae-palette" aria-label="状态积木面板">
                  <div className="ae-palette__group">
                    <button
                      type="button"
                      className="ae-palette-chip ae-palette-chip--blue"
                      disabled={activeDef.modifiers.length >= MAX_STATUS_MODIFIERS}
                      onClick={() => addModifier(effectiveStatusTargetScope(activeDef) === 'enemy' ? 'difficulty' : 'evasion')}
                    >
                      + 添加常驻修正
                    </button>
                  </div>
                  <div className="ae-palette__group">
                    <button
                      type="button"
                      className="ae-palette-chip ae-palette-chip--yellow"
                      disabled={activeDef.triggers.length >= MAX_STATUS_TRIGGERS}
                      onClick={addTrigger}
                    >
                      + 添加触发器
                    </button>
                    <button
                      type="button"
                      className="ae-palette-chip ae-palette-chip--slate"
                      onClick={() => {
                        if (!activeDef.vfx) {
                          updateDraft(curr => ({ ...curr, vfx: { fxId: 'shield', color: VFX_BY_ID.shield.color, scale: 1, speed: 1 } }))
                        }
                        setVfxPickerOpen(true)
                      }}
                    >
                      + 播放特效
                    </button>
                  </div>
                  <span className="se-palette-hint">
                    修正 {activeDef.modifiers.length}/{MAX_STATUS_MODIFIERS} · 触发器 {activeDef.triggers.length}/{MAX_STATUS_TRIGGERS}
                  </span>
                </div>
              )}

              <div className="ae-canvas-scroll">
                <div className="ae-block-list">
                  {/* 1. 主积木（固定、不可删） */}
                  <div className={`ae-block se-block--${activeDef.polarity}`}>
                    <div className="ae-block__head">
                      <span className="ae-block__title">主积木 · 基础信息</span>
                      <span className="ae-block__cat">
                        {isBuiltinSelected ? '内置标准状态' : '固定 · 不可删除'}
                      </span>
                    </div>
                    <div className="ae-block__body">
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
                          <span>适用目标</span>
                          <div className="se-segmented" role="group" aria-label="适用目标">
                            {STATUS_TARGET_SCOPES.map(scope => {
                              const active = effectiveStatusTargetScope(activeDef) === scope
                              return (
                                <button
                                  key={scope}
                                  type="button"
                                  data-target-scope={scope}
                                  className={active ? 'is-active' : ''}
                                  aria-pressed={active}
                                  disabled={isBuiltinSelected}
                                  onClick={() => updateDraft(curr => ({ ...curr, targetScope: scope as StatusTargetScope }))}
                                >
                                  {STATUS_TARGET_SCOPE_ZH[scope]}
                                </button>
                              )
                            })}
                          </div>
                        </div>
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
                      <div className="ae-field-row">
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
                          <label className="ae-field ae-field--num">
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
                  </div>

                  {(() => {
                    const warnings = isBuiltinSelected ? [] : collectStatusTargetIncompatibilities(activeDef, effectiveStatusTargetScope(activeDef))
                    if (warnings.length === 0) return null
                    return (
                      <div className="se-compat-warning" role="alert">
                        <strong>当前配置与适用目标「{STATUS_TARGET_SCOPE_ZH[effectiveStatusTargetScope(activeDef)]}」存在不兼容项：</strong>
                        <ul>
                          {warnings.map(reason => <li key={reason}>{reason}</li>)}
                        </ul>
                      </div>
                    )
                  })()}

                  {/* 1.5 持续特效积木（可选，最多 1 块） */}
                  {activeDef.vfx && (() => {
                    const effect = VFX_BY_ID[activeDef.vfx.fxId]
                    return (
                      <div className="ae-block ae-block--slate">
                        <div className="ae-block__head">
                          <span className="ae-block__title">播放特效</span>
                          <span className="ae-block__cat">持续视觉特效 · 跟随目标自身</span>
                          {!isBuiltinSelected && (
                            <div className="ae-block__controls">
                              <button
                                type="button"
                                className="is-danger"
                                aria-label="删除持续特效"
                                onClick={() => updateDraft(curr => {
                                  const next = { ...curr }
                                  delete next.vfx
                                  return next
                                })}
                              >
                                ×
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="ae-block__body">
                          <div className="ae-field-row">
                            <label className="ae-field">
                              <span>特效</span>
                              <button
                                type="button"
                                className="ae-vfx-pick-btn"
                                disabled={isBuiltinSelected}
                                onClick={() => setVfxPickerOpen(true)}
                              >
                                <span className="ae-vfx-swatch" style={{ backgroundColor: activeDef.vfx.color ?? effect.color }} aria-hidden="true" />
                                <span>{effect.nameZh}</span>
                              </button>
                            </label>
                            <div className="ae-field">
                              <span>附着方式</span>
                              <span className="ae-vfx-direction">跟随目标自身</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  })()}

                  {/* 2. 常驻修正积木卡片（蓝条，同款 .ae-block ae-block--blue） */}
                  {activeDef.modifiers.map((mod, index) => (
                    <div key={mod.id} className="ae-block ae-block--blue">
                      <div className="ae-block__head">
                        <span className="ae-block__title">常驻修正</span>
                        <span className="ae-block__cat">#{index + 1} · 挂上即生效</span>
                        {!isBuiltinSelected && (
                          <div className="ae-block__controls">
                            <button
                              type="button"
                              title="复制修正"
                              disabled={activeDef.modifiers.length >= MAX_STATUS_MODIFIERS}
                              onClick={() => duplicateModifier(mod)}
                            >
                              复制
                            </button>
                            <button
                              type="button"
                              className="is-danger"
                              aria-label={`删除常驻修正 ${index + 1}`}
                              onClick={() => updateDraft(curr => ({
                                ...curr,
                                modifiers: curr.modifiers.filter(item => item.id !== mod.id),
                              }))}
                            >
                              ×
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="ae-block__body">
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
                                  modifiers: curr.modifiers.map(item => (item.id === mod.id ? createModifierByKind(nextKind, mod.id) : item)),
                                }))
                              }}
                            >
                                <optgroup label="数值加减">
                                  {statusModifierKindsForTarget(effectiveStatusTargetScope(activeDef)).numeric.map(kind => (
                                    <option key={kind} value={kind}>{STATUS_MODIFIER_ZH[kind]}</option>
                                  ))}
                                  <option value="rollBonus">{STATUS_MODIFIER_ZH.rollBonus}</option>
                                </optgroup>
                                <optgroup label="布尔开关">
                                  {statusModifierKindsForTarget(effectiveStatusTargetScope(activeDef)).boolean.map(kind => (
                                    <option key={kind} value={kind}>{STATUS_MODIFIER_ZH[kind]}</option>
                                  ))}
                                </optgroup>
                                {mod.kind !== 'rollBonus'
                                  && !statusModifierKindsForTarget(effectiveStatusTargetScope(activeDef)).numeric.includes(mod.kind as never)
                                  && !statusModifierKindsForTarget(effectiveStatusTargetScope(activeDef)).boolean.includes(mod.kind as never) && (
                                    <option value={mod.kind}>{STATUS_MODIFIER_ZH[mod.kind]}（不兼容）</option>
                                )}
                            </select>
                          </label>
                          {'value' in mod && (
                            <label className="ae-field ae-field--num">
                              <span>修正值</span>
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
                                    modifiers: curr.modifiers.map(item => (item.id === mod.id && 'value' in item ? { ...item, value: clamped } : item)),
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
                                    modifiers: curr.modifiers.map(item => (item.id === mod.id && item.kind === 'rollBonus' ? { ...item, rollScope } : item)),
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
                    </div>
                  ))}

                  {/* 3. 触发器积木卡片（黄条 + 同款 .ae-cblock__branch 内嵌积木） */}
                  {activeDef.triggers.map((trigger: StatusTrigger, tIndex) => {
                    const isThreshold = trigger.triggerMode === 'threshold' && Boolean(trigger.threshold)
                    const currentScope = effectiveStatusTargetScope(activeDef)
                    const allowedMetrics = thresholdMetricsForTarget(currentScope)
                    const threshold = trigger.threshold ?? { metric: allowedMetrics[0], op: '<=' as StatusThresholdOp, value: 1 }
                    const headSummary = isThreshold
                      ? `当${STATUS_THRESHOLD_METRIC_ZH[threshold.metric]} ${threshold.op} ${threshold.value} 时`
                      : STATUS_TRIGGER_WHEN_ZH[trigger.when]
                    return (
                    <div key={trigger.id} className="ae-block ae-block--yellow">
                      <div className="ae-block__head">
                        <span className="ae-block__title">触发器</span>
                        <span className="ae-block__cat">#{tIndex + 1} · {headSummary}</span>
                        {!isBuiltinSelected && (
                          <div className="ae-block__controls">
                            <button
                              type="button"
                              title="复制触发器"
                              disabled={activeDef.triggers.length >= MAX_STATUS_TRIGGERS}
                              onClick={() => duplicateTrigger(trigger)}
                            >
                              复制
                            </button>
                            <button
                              type="button"
                              className="is-danger"
                              aria-label={`删除触发器 ${tIndex + 1}`}
                              onClick={() => updateDraft(curr => ({
                                ...curr,
                                triggers: curr.triggers.filter(item => item.id !== trigger.id),
                              }))}
                            >
                              ×
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="ae-block__body">
                        <div className="ae-field-row se-trigger-timing-row">
                          {isThreshold ? (
                            <>
                              <label className="ae-field">
                                <span>资源 / 属性</span>
                                <select
                                  aria-label={`触发属性 ${tIndex + 1}`}
                                  value={threshold.metric}
                                  disabled={isBuiltinSelected}
                                  onChange={e => {
                                    const metric = e.target.value as StatusThresholdMetric
                                    updateDraft(curr => ({
                                      ...curr,
                                      triggers: curr.triggers.map(item => (item.id === trigger.id
                                        ? { ...item, triggerMode: 'threshold', threshold: { ...threshold, metric } }
                                        : item)),
                                    }))
                                  }}
                                >
                                  {allowedMetrics.map(metric => (
                                    <option key={metric} value={metric}>{STATUS_THRESHOLD_METRIC_ZH[metric]}</option>
                                  ))}
                                  {!allowedMetrics.includes(threshold.metric) && (
                                    <option value={threshold.metric}>{STATUS_THRESHOLD_METRIC_ZH[threshold.metric]}（不兼容）</option>
                                  )}
                                </select>
                              </label>
                              <label className="ae-field">
                                <span>条件</span>
                                <select
                                  aria-label={`触发条件 ${tIndex + 1}`}
                                  value={threshold.op}
                                  disabled={isBuiltinSelected}
                                  onChange={e => {
                                    const op = e.target.value as StatusThresholdOp
                                    updateDraft(curr => ({
                                      ...curr,
                                      triggers: curr.triggers.map(item => (item.id === trigger.id
                                        ? { ...item, triggerMode: 'threshold', threshold: { ...threshold, op } }
                                        : item)),
                                    }))
                                  }}
                                >
                                  {STATUS_THRESHOLD_OPS.map(op => (
                                    <option key={op} value={op}>{STATUS_THRESHOLD_OP_ZH[op]}</option>
                                  ))}
                                </select>
                              </label>
                              <label className="ae-field ae-field--num">
                                <span>阈值</span>
                                <input
                                  type="number"
                                  aria-label={`触发阈值 ${tIndex + 1}`}
                                  min={-50}
                                  max={999}
                                  step={1}
                                  disabled={isBuiltinSelected}
                                  value={threshold.value}
                                  onChange={e => {
                                    const parsed = Number.parseInt(e.target.value, 10)
                                    const clamped = Number.isFinite(parsed) ? Math.max(-50, Math.min(999, parsed)) : 0
                                    updateDraft(curr => ({
                                      ...curr,
                                      triggers: curr.triggers.map(item => (item.id === trigger.id
                                        ? { ...item, triggerMode: 'threshold', threshold: { ...threshold, value: clamped } }
                                        : item)),
                                    }))
                                  }}
                                />
                              </label>
                            </>
                          ) : (
                            <label className="ae-field">
                              <span>触发时机</span>
                              <select
                                aria-label={`触发时机 ${tIndex + 1}`}
                                value={trigger.when}
                                disabled={isBuiltinSelected}
                                onChange={e => {
                                  const when = e.target.value as StatusTriggerWhen
                                  updateDraft(curr => ({
                                    ...curr,
                                    triggers: curr.triggers.map(item => (item.id === trigger.id ? { ...item, when } : item)),
                                  }))
                                }}
                              >
                                {STATUS_TRIGGER_WHEN_VALUES.map(when => (
                                  <option key={when} value={when}>{STATUS_TRIGGER_WHEN_ZH[when]}</option>
                                ))}
                              </select>
                            </label>
                          )}
                          <div className="ae-field se-trigger-mode-field">
                            <span>模式</span>
                            <div className="ae-dynamic__control">
                              <button
                                type="button"
                                className={`ae-dynamic__toggle ${isThreshold ? 'is-active' : ''}`}
                                aria-label={isThreshold ? `触发器 ${tIndex + 1} 切换为时点触发` : `触发器 ${tIndex + 1} 切换为属性阈值触发`}
                                disabled={isBuiltinSelected}
                                onClick={() => updateDraft(curr => ({
                                  ...curr,
                                  triggers: curr.triggers.map(item => {
                                    if (item.id !== trigger.id) return item
                                    if (isThreshold) {
                                      return { id: item.id, when: item.when, triggerMode: 'event', blocks: item.blocks }
                                    }
                                    const nextMetric = item.threshold?.metric && allowedMetrics.includes(item.threshold.metric)
                                      ? item.threshold.metric
                                      : 'hpRemaining'
                                    return {
                                      ...item,
                                      triggerMode: 'threshold',
                                      threshold: { metric: nextMetric, op: item.threshold?.op ?? '<=', value: item.threshold?.value ?? 1 },
                                    }
                                  }),
                                }))}
                              >
                                {isThreshold ? '属' : '时'}
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="ae-cblock__branch">
                          {trigger.blocks.length === 0 ? (
                            <div className="ae-block-empty">尚未添加触发效果积木，点击下方按钮添加</div>
                          ) : (
                            <div className="ae-block-list">
                              {trigger.blocks.map((block, bIndex) => {
                                const meta = TRIGGER_BLOCK_META[block.kind]
                                return (
                                  <div key={block.id} className={`ae-block ae-block--${meta.category}`}>
                                    <div className="ae-block__head">
                                      <span className="ae-block__title">{meta.label}</span>
                                      <span className="ae-block__cat">效果 #{bIndex + 1}</span>
                                      {!isBuiltinSelected && (
                                        <div className="ae-block__controls">
                                          <button
                                            type="button"
                                            className="is-danger"
                                            aria-label={`移除${meta.label}`}
                                            onClick={() => updateDraft(curr => ({
                                              ...curr,
                                              triggers: curr.triggers.map(item => (item.id === trigger.id
                                                ? { ...item, blocks: item.blocks.filter(b => b.id !== block.id) }
                                                : item)),
                                            }))}
                                          >
                                            ×
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                    <div className="ae-block__body">
                                      <TriggerLeafBlockFields
                                        block={block}
                                        onChange={updated => {
                                          if (isBuiltinSelected) return
                                          updateDraft(curr => ({
                                            ...curr,
                                            triggers: curr.triggers.map(item => (item.id === trigger.id
                                              ? { ...item, blocks: item.blocks.map((b, idx) => (idx === bIndex ? updated : b)) }
                                              : item)),
                                          }))
                                        }}
                                      />
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          )}

                          {!isBuiltinSelected && (
                            <div className="se-trigger-add-row">
                              {(['deal_damage', 'modify_resource', 'adjust_clock'] as const).map(kind => {
                                const meta = TRIGGER_BLOCK_META[kind]
                                return (
                                  <button
                                    key={kind}
                                    type="button"
                                    className={`ae-palette-chip ae-palette-chip--${meta.category}`}
                                    disabled={trigger.blocks.length >= MAX_STATUS_TRIGGER_BLOCKS}
                                    onClick={() => {
                                      const newBlock = createDefaultBlock(kind) as StatusTriggerBlock
                                      updateDraft(curr => ({
                                        ...curr,
                                        triggers: curr.triggers.map(item => (item.id === trigger.id
                                          ? { ...item, blocks: [...item.blocks, newBlock] }
                                          : item)),
                                      }))
                                    }}
                                  >
                                    + {meta.label}
                                  </button>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )})}
                </div>
              </div>
            </>
          )}
        </section>

        {/* 右栏：行动编辑器同款 .ae-right + .ae-card（实时中文转译 + Token 徽章预览） */}
        <aside className="ae-right" aria-label="中文转译与预览">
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
      {jsonModalOpen && (
        <div className="ae-json-overlay" role="dialog" aria-modal="true" aria-label={jsonModalMode === 'export' ? '导出状态 JSON' : '导入状态 JSON'}>
          <div className="ae-json-box">
            <div className="ae-json-box__head">
              <h3>{jsonModalMode === 'export' ? '导出状态 JSON' : '导入状态 JSON'}</h3>
              <button type="button" className="ae-btn-sm" onClick={() => setJsonModalOpen(false)}>关闭</button>
            </div>
            {jsonModalMode === 'export' && (
              <div style={{ display: 'flex', gap: '6px', padding: '0 14px 8px' }}>
                {draft && !isBuiltinSelected && (
                  <button
                    type="button"
                    className={`ae-btn ${exportScope === 'current' ? 'ae-btn--primary' : ''}`}
                    onClick={() => handleExportScopeChange('current')}
                  >
                    当前状态
                  </button>
                )}
                <button
                  type="button"
                  className={`ae-btn ${exportScope === 'all' ? 'ae-btn--primary' : ''}`}
                  disabled={statusDefs.length === 0}
                  onClick={() => handleExportScopeChange('all')}
                >
                  全部自定义状态 ({statusDefs.length})
                </button>
              </div>
            )}
            <textarea
              className="ae-json-textarea"
              aria-label="状态 JSON"
              readOnly={jsonModalMode === 'export'}
              placeholder={jsonModalMode === 'import' ? '请粘贴单条状态 JSON（{...}）、状态数组（[...]）或 { "statuses": [...] }，支持自动去除 Markdown 代码块' : undefined}
              value={jsonText}
              onChange={e => {
                if (jsonModalMode === 'export') return
                setJsonText(e.target.value)
                setJsonError('')
              }}
            />
            {jsonError && <p className="ae-error-box" role="alert">{jsonError}</p>}
            <div className="ae-json-box__actions">
              {jsonModalMode === 'export' ? (
                <>
                  <button type="button" className="ae-btn" onClick={handleDownloadJson}>
                    下载 .json
                  </button>
                  <button
                    type="button"
                    className="ae-btn ae-btn--primary"
                    onClick={() => {
                      void navigator.clipboard?.writeText(jsonText).then(() => setJsonCopied(true)).catch(() => undefined)
                    }}
                  >
                    {jsonCopied ? '已复制到剪贴板' : '复制到剪贴板'}
                  </button>
                </>
              ) : (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    style={{ display: 'none' }}
                    onChange={e => void handleImportFile(e)}
                  />
                  <button type="button" className="ae-btn" onClick={() => fileInputRef.current?.click()}>
                    选择 .json 文件
                  </button>
                  <button type="button" className="ae-btn ae-btn--primary" disabled={!ready || saving} onClick={() => void handleImportJson()}>
                    {saving ? '导入中…' : '校验并导入'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {guideOpen && <StatusGuideDialog onClose={() => setGuideOpen(false)} />}
      {feedbackOpen && <ActionFeedbackDialog onClose={() => setFeedbackOpen(false)} authorName={authorName} roomCode={roomCode ?? ''} />}
      {vfxPickerOpen && !isBuiltinSelected && activeDef && (
        <Suspense fallback={null}>
          <VfxPickerDialog
            mode="status"
            value={activeDef.vfx}
            onChoose={(choice: VfxSelection) => {
              updateDraft(curr => ({ ...curr, vfx: choice }))
              setVfxPickerOpen(false)
            }}
            onClose={() => setVfxPickerOpen(false)}
          />
        </Suspense>
      )}
    </dialog>
  )
}
