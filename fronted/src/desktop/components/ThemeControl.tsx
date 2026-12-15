import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import {
  applyTheme,
  cloneThemeSettings,
  DARK_PRESET_IDS,
  hasCustomTheme,
  LIGHT_PRESET_IDS,
  presets,
  readTheme,
  saveTheme,
  type CustomKey,
  type PresetId,
  type ThemeSettings,
} from '../theme'
import ThemeEditOverlay from './ThemeEditOverlay'
import './theme-control.css'

export interface ThemeControlHandle {
  open: () => void
}

const ThemeControl = forwardRef<ThemeControlHandle, { variant?: 'toolbar' | 'landing'; hideTrigger?: boolean }>(function ThemeControl({ variant = 'toolbar', hideTrigger = false }, ref) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [enteringEdit, setEnteringEdit] = useState(false)
  const [settings, setSettings] = useState<ThemeSettings>(readTheme)
  const [draft, setDraft] = useState<ThemeSettings | null>(null)
  const snapshotRef = useRef<ThemeSettings | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const enterTimer = useRef<number | null>(null)

  const openDialog = useCallback(() => {
    const current = readTheme()
    setSettings(current)
    applyTheme(current)
    setOpen(true)
  }, [])

  useImperativeHandle(ref, () => ({ open: openDialog }), [openDialog])

  useEffect(() => () => {
    if (enterTimer.current !== null) window.clearTimeout(enterTimer.current)
  }, [])

  useEffect(() => {
    if (!open) return
    const node = dialog.current
    if (node && typeof node.showModal === 'function' && !node.open) {
      node.showModal()
    }
    return () => {
      if (node && typeof node.close === 'function' && node.open) {
        node.close()
      }
    }
  }, [open])

  function selectPreset(presetId: PresetId) {
    const next: ThemeSettings = { preset: presetId, custom: {} }
    setSettings(next)
    saveTheme(next)
  }

  function resetCurrentPreset() {
    const next: ThemeSettings = { preset: settings.preset, custom: {} }
    setSettings(next)
    saveTheme(next)
  }

  function enterEditMode() {
    if (enteringEdit) return
    const current = readTheme()
    const snapshot = cloneThemeSettings(current)
    snapshotRef.current = snapshot
    setSettings(current)
    setDraft(cloneThemeSettings(current))
    setEnteringEdit(true)
    enterTimer.current = window.setTimeout(() => {
      setOpen(false)
      setEnteringEdit(false)
      setEditing(true)
      enterTimer.current = null
    }, window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 180)
  }

  const handleDraftColorChange = useCallback((key: CustomKey, value: string | undefined) => {
    setDraft(prev => {
      if (!prev) return prev
      const nextCustom = { ...prev.custom }
      if (value) nextCustom[key] = value
      else delete nextCustom[key]
      const next: ThemeSettings = { preset: prev.preset, custom: nextCustom }
      applyTheme(next)
      return next
    })
  }, [])

  const handleDraftResetPreset = useCallback(() => {
    setDraft(prev => {
      if (!prev) return prev
      const next: ThemeSettings = { preset: prev.preset, custom: {} }
      applyTheme(next)
      return next
    })
  }, [])

  const handleCancelEdit = useCallback(() => {
    const snapshot = snapshotRef.current ?? readTheme()
    applyTheme(snapshot)
    setSettings(snapshot)
    setDraft(null)
    snapshotRef.current = null
    setEditing(false)
  }, [])

  const handleSaveEdit = useCallback(() => {
    if (draft) {
      saveTheme(draft)
      setSettings(draft)
    }
    setDraft(null)
    snapshotRef.current = null
    setEditing(false)
  }, [draft])

  const customized = hasCustomTheme(settings)

  function renderPresetCard(id: PresetId) {
    const preset = presets[id]
    const active = settings.preset === id
    return (
      <button
        key={id}
        type="button"
        className={`theme-card${active ? ' is-active' : ''}`}
        onClick={() => selectPreset(id)}
        aria-pressed={active}
      >
        <span
          className="theme-preset-swatch"
          style={{ background: preset.bg, borderColor: preset.line, color: preset.line }}
          aria-hidden="true"
        >
          <i className="theme-preset-swatch__panel" style={{ background: preset.panel }} />
          <i className="theme-preset-swatch__card" style={{ background: preset.card }} />
          <i className="theme-preset-swatch__dot" style={{ background: preset.hope }} />
          <i className="theme-preset-swatch__dot" style={{ background: preset.fear }} />
        </span>
        <span className="theme-card__title">
          <strong>{preset.name}</strong>
        </span>
      </button>
    )
  }

  return (
    <>
      {!hideTrigger && (
        <button
          type="button"
          className={variant === 'landing' ? 'landing-theme-btn theme-entry' : 'button button--ghost theme-entry'}
          onClick={openDialog}
        >
          主题
        </button>
      )}

      {open && (
        <dialog
          ref={dialog}
          className={`theme-dialog${enteringEdit ? ' is-entering-edit' : ''}`}
          aria-labelledby="theme-dialog-title"
          onCancel={event => { if (enteringEdit) event.preventDefault(); else setOpen(false) }}
        >
          <div className="theme-dialog__head">
            <div>
              <h2 id="theme-dialog-title">界面主题</h2>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="关闭主题设置">
              ✕
            </button>
          </div>

          <div className="theme-dialog__body">
            <p className="theme-dialog__intro">配色仅保存在本机浏览器，不会影响其他房间成员。</p>

            <fieldset className="theme-presets">
              <legend>亮色主题</legend>
              <div className="theme-presets__grid">{LIGHT_PRESET_IDS.map(renderPresetCard)}</div>
            </fieldset>

            <fieldset className="theme-presets">
              <legend>暗色主题</legend>
              <div className="theme-presets__grid">{DARK_PRESET_IDS.map(renderPresetCard)}</div>
            </fieldset>
          </div>

          <div className="theme-dialog__actions">
            <button type="button" className="theme-dialog__edit-btn" onClick={enterEditMode}>
              进入编辑模式
            </button>
            {customized && (
              <div className="theme-dialog__custom-meta">
                <span className="theme-dialog__custom-badge">已自定义</span>
                <button type="button" className="theme-dialog__reset-btn" onClick={resetCurrentPreset}>
                  恢复预设
                </button>
              </div>
            )}
          </div>
        </dialog>
      )}

      {editing && draft && (
        <ThemeEditOverlay
          draft={draft}
          onChangeColor={handleDraftColorChange}
          onResetPreset={handleDraftResetPreset}
          onCancel={handleCancelEdit}
          onSave={handleSaveEdit}
        />
      )}
    </>
  )
})

export default ThemeControl
