import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  contrastRatio,
  defaultColor,
  isHexColor,
  presets,
  resolveColor,
  type CustomKey,
  type PresetId,
  type ThemeSettings,
} from '../theme'

interface ThemeZoneSlot {
  key: CustomKey
  label: string
}

interface ThemeZoneSpec {
  id: string
  label: string
  selectors: string[]
  slots: ThemeZoneSlot[]
  isPage?: boolean
}

const THEME_ZONES: ThemeZoneSpec[] = [
  {
    id: 'topbar',
    label: '顶部导航栏',
    selectors: ['.room-toolbar', '.landing-window__head'],
    slots: [
      { key: 'topbarBg', label: '底色' },
      { key: 'topbarBorder', label: '边框' },
      { key: 'topbarText', label: '文字' },
      { key: 'topbarStatus', label: '状态角标' },
    ],
  },
  {
    id: 'status',
    label: '状态面板',
    selectors: ['.status-grid', '.landing-identity-bar'],
    slots: [
      { key: 'sidebarBg', label: '面板底色' },
      { key: 'sidebarBorder', label: '边框线' },
      { key: 'sidebarText', label: '文字' },
      { key: 'fear', label: '恐惧/警示' },
    ],
  },
  {
    id: 'characters',
    label: '角色与卡片区',
    selectors: ['.character-grid', '.character-panel', '.landing-grid'],
    slots: [
      { key: 'sidebarCard', label: '卡片底色' },
      { key: 'sidebarBorder', label: '分割线' },
      { key: 'sidebarText', label: '文字' },
      { key: 'hope', label: '希望强调' },
    ],
  },
  {
    id: 'map',
    label: '地图画布',
    selectors: ['.room-map-board'],
    slots: [
      { key: 'mapBg', label: '画布底色' },
      { key: 'mapGrid', label: '网格线' },
      { key: 'mapHighlight', label: 'Token 高亮' },
    ],
  },
  {
    id: 'dice',
    label: '骰子与日志区',
    selectors: ['.dice-panel', '.dice-box', '.landing-announcements'],
    slots: [
      { key: 'diceBg', label: '面板底色' },
      { key: 'diceCard', label: '日志卡片' },
      { key: 'diceAccent', label: '强调边线' },
      { key: 'hope', label: '希望色' },
      { key: 'fear', label: '恐惧色' },
    ],
  },
  {
    id: 'primaryBtn',
    label: '主按钮与强调色',
    selectors: ['.button--primary', '.landing-btn-submit:not(.landing-btn-submit--outline)', '.btn-roll-main', '.btn-combat-entry'],
    slots: [
      { key: 'buttonBg', label: '主按钮底色' },
      { key: 'accent', label: '全局强调' },
    ],
  },
  {
    id: 'page',
    label: '页面背景与全局',
    selectors: [],
    isPage: true,
    slots: [
      { key: 'pageBg', label: '页面底色' },
      { key: 'text', label: '正文文字' },
      { key: 'line', label: '全局边框' },
      { key: 'accent', label: '全局强调' },
      { key: 'hope', label: '希望色' },
      { key: 'fear', label: '恐惧色' },
    ],
  },
]

interface MeasuredZone {
  spec: ThemeZoneSpec
  rect: { left: number; top: number; width: number; height: number }
}

function quickSwatches(presetId: PresetId): string[] {
  const p = presets[presetId]
  const raw = [
    p.bg,
    p.panel,
    p.card,
    p.line,
    p.text,
    p.accent,
    p.hope,
    p.fear,
    p.stress,
    p.ally,
  ]
  return Array.from(new Set(raw.map(c => c.toUpperCase()))).slice(0, 8)
}

function findVisibleRect(selectors: string[]): MeasuredZone['rect'] | null {
  const vw = window.innerWidth || 1280
  const vh = window.innerHeight || 800
  for (const selector of selectors) {
    const nodes = document.querySelectorAll<HTMLElement>(selector)
    for (const node of nodes) {
      if (node.closest('[data-theme-editor-ui="true"]')) continue
      const style = window.getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue
      const rect = node.getBoundingClientRect()
      if (rect.width < 16 || rect.height < 16) continue
      if (rect.bottom <= 0 || rect.top >= vh || rect.right <= 0 || rect.left >= vw) continue
      const left = Math.max(4, rect.left)
      const top = Math.max(4, rect.top)
      const right = Math.min(vw - 4, rect.right)
      const bottom = Math.min(vh - 4, rect.bottom)
      if (right - left < 16 || bottom - top < 16) continue
      return { left, top, width: right - left, height: bottom - top }
    }
  }
  return null
}

function measureVisibleZones(): MeasuredZone[] {
  const measured: MeasuredZone[] = []
  for (const spec of THEME_ZONES) {
    if (spec.isPage) continue
    const rect = findVisibleRect(spec.selectors)
    if (rect) measured.push({ spec, rect })
  }
  return measured
}

function computePopoverPosition(anchor: { left: number; top: number; width: number; height: number } | null) {
  const vw = window.innerWidth || 1280
  const vh = window.innerHeight || 800
  const popW = Math.min(312, vw - 24)
  const popH = 292
  const pad = 12
  const topBarSafe = 68

  if (!anchor) {
    return {
      left: Math.max(pad, Math.min(20, vw - popW - pad)),
      top: Math.max(topBarSafe, vh - popH - 64),
    }
  }

  let left = anchor.left + anchor.width + pad
  if (left + popW > vw - pad) {
    left = anchor.left - popW - pad
  }
  if (left < pad) {
    left = Math.max(pad, Math.min(anchor.left, vw - popW - pad))
  }

  let top = anchor.top
  if (top + popH > vh - pad) {
    top = Math.max(topBarSafe, vh - popH - pad)
  }
  if (top < topBarSafe) {
    top = topBarSafe
  }

  return { left, top }
}

function getContrastWarning(settings: ThemeSettings, key: CustomKey): string | null {
  const c = (k: CustomKey) => resolveColor(settings, k)
  const p = presets[settings.preset]
  const checks: Partial<Record<CustomKey, [string, string, string]>> = {
    topbarBg: ['顶部栏文字与底色', c('topbarText'), c('topbarBg')],
    topbarText: ['顶部栏文字与底色', c('topbarText'), c('topbarBg')],
    sidebarBg: ['面板文字与底色', c('sidebarText'), c('sidebarBg')],
    sidebarCard: ['卡片文字与底色', c('sidebarText'), c('sidebarCard')],
    sidebarText: ['面板文字与底色', c('sidebarText'), c('sidebarBg')],
    pageBg: ['正文与页面底色', c('text'), c('pageBg')],
    text: ['正文与页面底色', c('text'), c('pageBg')],
    buttonBg: ['主按钮文字与底色', p.card, c('buttonBg')],
    mapHighlight: ['Token 高亮与画布底色', c('mapHighlight'), c('mapBg')],
    hope: ['希望色与卡片底色', c('hope'), p.card],
    fear: ['恐惧色与卡片底色', c('fear'), p.card],
    accent: ['强调色与卡片底色', c('accent'), p.card],
  }
  const pair = checks[key]
  if (!pair) return null
  const ratio = contrastRatio(pair[1], pair[2])
  return ratio < 4.5 ? `${pair[0]}对比度偏低 (${ratio.toFixed(1)}:1)` : null
}

export interface ThemeEditOverlayProps {
  draft: ThemeSettings
  onChangeColor: (key: CustomKey, value: string | undefined) => void
  onResetPreset: () => void
  onCancel: () => void
  onSave: () => void
}

export default function ThemeEditOverlay({
  draft,
  onChangeColor,
  onResetPreset,
  onCancel,
  onSave,
}: ThemeEditOverlayProps) {
  const [zones, setZones] = useState<MeasuredZone[]>(() => measureVisibleZones())
  const [activeZoneId, setActiveZoneId] = useState<string | null>(null)
  const [activeSlotKey, setActiveSlotKey] = useState<CustomKey | null>(null)
  const [hexEdit, setHexEdit] = useState<{ slot: CustomKey; value: string } | null>(null)
  const rafRef = useRef<number | null>(null)

  const refreshZones = useCallback(() => {
    setZones(measureVisibleZones())
  }, [])

  useEffect(() => {
    const schedule = () => {
      if (rafRef.current !== null) return
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null
        refreshZones()
      })
    }
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule)
      ro.observe(document.body)
    }

    return () => {
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      if (ro) ro.disconnect()
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current)
    }
  }, [refreshZones])

  const activeZone = useMemo(
    () => THEME_ZONES.find(z => z.id === activeZoneId) ?? null,
    [activeZoneId],
  )

  const currentSlot = useMemo(() => {
    if (!activeZone) return null
    return activeZone.slots.find(s => s.key === activeSlotKey) ?? activeZone.slots[0] ?? null
  }, [activeZone, activeSlotKey])

  const currentColor = currentSlot ? resolveColor(draft, currentSlot.key).toUpperCase() : '#000000'
  const displayedHex = currentSlot && hexEdit?.slot === currentSlot.key ? hexEdit.value : currentColor

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (activeZoneId) {
        setActiveZoneId(null)
        setActiveSlotKey(null)
        setHexEdit(null)
      } else {
        onCancel()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [activeZoneId, onCancel])

  function selectZone(spec: ThemeZoneSpec) {
    setActiveZoneId(spec.id)
    setActiveSlotKey(spec.slots[0].key)
    setHexEdit(null)
  }

  function applyColor(key: CustomKey, value: string | undefined) {
    setHexEdit(null)
    onChangeColor(key, value)
  }

  function handleHexInput(raw: string) {
    if (!currentSlot) return
    const upper = raw.toUpperCase()
    setHexEdit({ slot: currentSlot.key, value: upper })
    const cleaned = upper.trim()
    const normalized = cleaned.startsWith('#') ? cleaned : `#${cleaned}`
    if (isHexColor(normalized)) {
      onChangeColor(currentSlot.key, normalized)
    }
  }

  const activeMeasured = zones.find(z => z.spec.id === activeZoneId) ?? null
  const popoverPos = computePopoverPosition(activeMeasured?.rect ?? null)
  const swatches = useMemo(() => quickSwatches(draft.preset), [draft.preset])
  const contrastWarning = currentSlot ? getContrastWarning(draft, currentSlot.key) : null
  const isCustomSlot = currentSlot ? isHexColor(draft.custom[currentSlot.key]) : false
  const pageZone = THEME_ZONES.find(z => z.isPage)!

  const content = (
    <div
      className="theme-edit-layer"
      data-theme-editor-ui="true"
      role="region"
      aria-label="可视化调色编辑模式"
    >
      <div
        className="theme-edit-backdrop"
        aria-hidden="true"
        onClick={() => {
          if (activeZoneId) {
            setActiveZoneId(null)
            setActiveSlotKey(null)
            setHexEdit(null)
          } else {
            selectZone(pageZone)
          }
        }}
      />

      <div className="theme-edit-bar" role="toolbar" aria-label="调色编辑控制条">
        <div className="theme-edit-bar__status">
          <span className="theme-edit-bar__dot" aria-hidden="true" />
          <strong>调色编辑模式</strong>
          <span className="theme-edit-bar__hint">
            {activeZone ? `正在编辑：${activeZone.label}` : '点击任意高亮区域修改颜色'}
          </span>
        </div>
        <div className="theme-edit-bar__actions">
          <button
            type="button"
            className="theme-edit-bar__btn"
            onClick={() => {
              setHexEdit(null)
              onResetPreset()
            }}
          >
            恢复当前预设
          </button>
          <button type="button" className="theme-edit-bar__btn" onClick={onCancel}>
            不保存退出
          </button>
          <button type="button" className="theme-edit-bar__btn theme-edit-bar__btn--primary" onClick={onSave}>
            保存并退出
          </button>
        </div>
      </div>

      {zones.map(({ spec, rect }) => {
        const isActive = activeZoneId === spec.id
        const previewColor = resolveColor(draft, spec.slots[0].key)
        return (
          <button
            key={spec.id}
            type="button"
            data-theme-zone={spec.id}
            className={`theme-edit-zone${isActive ? ' is-active' : ''}`}
            style={{
              left: `${rect.left}px`,
              top: `${rect.top}px`,
              width: `${rect.width}px`,
              height: `${rect.height}px`,
            }}
            aria-label={`编辑${spec.label}颜色`}
            aria-pressed={isActive}
            onClick={event => {
              event.stopPropagation()
              selectZone(spec)
            }}
          >
            <span className="theme-edit-zone__pill">
              <i className="theme-edit-zone__swatch" style={{ background: previewColor }} aria-hidden="true" />
              <span>{spec.label}</span>
            </span>
          </button>
        )
      })}

      <button
        type="button"
        data-theme-zone="page"
        className={`theme-edit-page-pill${activeZoneId === 'page' ? ' is-active' : ''}`}
        aria-label="编辑页面背景与全局颜色"
        aria-pressed={activeZoneId === 'page'}
        onClick={event => {
          event.stopPropagation()
          selectZone(pageZone)
        }}
      >
        <i
          className="theme-edit-zone__swatch"
          style={{ background: resolveColor(draft, 'pageBg') }}
          aria-hidden="true"
        />
        <span>页面背景与全局</span>
      </button>

      {activeZone && currentSlot && (
        <div
          className="theme-edit-popover"
          role="dialog"
          aria-label={`调整${activeZone.label}颜色`}
          style={{ left: `${popoverPos.left}px`, top: `${popoverPos.top}px` }}
          onClick={event => event.stopPropagation()}
        >
          <div className="theme-edit-popover__head">
            <div>
              <small>{presets[draft.preset].name}</small>
              <strong>{activeZone.label}</strong>
            </div>
            <button
              type="button"
              className="theme-edit-popover__close"
              aria-label="关闭取色浮窗"
              onClick={() => {
                setActiveZoneId(null)
                setActiveSlotKey(null)
                setHexEdit(null)
              }}
            >
              ✕
            </button>
          </div>

          {activeZone.slots.length > 1 && (
            <div className="theme-edit-popover__tabs" role="tablist" aria-label="可调颜色项">
              {activeZone.slots.map(slot => {
                const selected = slot.key === currentSlot.key
                const slotColor = resolveColor(draft, slot.key)
                return (
                  <button
                    key={slot.key}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className={`theme-edit-popover__tab${selected ? ' is-active' : ''}`}
                    onClick={() => {
                      setActiveSlotKey(slot.key)
                      setHexEdit(null)
                    }}
                  >
                    <i style={{ background: slotColor }} aria-hidden="true" />
                    <span>{slot.label}</span>
                  </button>
                )
              })}
            </div>
          )}

          <div className="theme-edit-popover__picker">
            <label className="theme-edit-popover__color-label">
              <span>{currentSlot.label}</span>
              <input
                type="color"
                aria-label={`${activeZone.label} ${currentSlot.label} 取色器`}
                value={currentColor}
                onChange={event => applyColor(currentSlot.key, event.target.value.toUpperCase())}
              />
            </label>
            <input
              type="text"
              className="theme-edit-popover__hex"
              aria-label="HEX 色值"
              value={displayedHex}
              maxLength={7}
              spellCheck={false}
              onChange={event => handleHexInput(event.target.value)}
            />
          </div>

          <div className="theme-edit-popover__swatches" aria-label="快捷协调色块">
            {swatches.map(swatch => (
              <button
                key={swatch}
                type="button"
                className={`theme-edit-popover__swatch${currentColor === swatch ? ' is-active' : ''}`}
                style={{ background: swatch }}
                title={swatch}
                aria-label={`选择颜色 ${swatch}`}
                onClick={() => applyColor(currentSlot.key, swatch)}
              />
            ))}
          </div>

          {contrastWarning && (
            <p className="theme-edit-popover__warn" role="alert">
              {contrastWarning}
            </p>
          )}

          <div className="theme-edit-popover__foot">
            <button
              type="button"
              className="theme-edit-popover__reset"
              disabled={!isCustomSlot}
              onClick={() => applyColor(currentSlot.key, undefined)}
            >
              恢复默认 ({defaultColor(draft.preset, currentSlot.key).toUpperCase()})
            </button>
          </div>
        </div>
      )}
    </div>
  )

  return createPortal(content, document.body)
}
