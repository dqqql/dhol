import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import {
  contrastRatio,
  defaultColor,
  isHexColor,
  presets,
  resolveColor,
  THEME_ZONES,
  computePillPositions,
  computePopoverPosition,
  zoneDisplayLabel,
  type CustomKey,
  type MeasuredZone,
  type PresetId,
  type RectBox,
  type ThemeSettings,
  type ThemeZoneSpec,
} from '../theme'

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

function clipVisibleRect(node: Element, stickyTop: number, vw: number, vh: number): { rect: MeasuredZone['rect']; clippedTop: boolean } | null {
  const rect = node.getBoundingClientRect()
  if (rect.width < 16 || rect.height < 16) return null
  const inTopbar = Boolean(node.closest('.room-topbar'))
  const minTop = inTopbar ? 4 : stickyTop
  if (rect.bottom <= minTop || rect.top >= vh || rect.right <= 0 || rect.left >= vw) return null
  const left = Math.max(4, rect.left)
  const top = Math.max(minTop, rect.top)
  const right = Math.min(vw - 4, rect.right)
  const bottom = Math.min(vh - 4, rect.bottom)
  if (right - left < 16 || bottom - top < 16) return null
  return {
    rect: { left, top, width: right - left, height: bottom - top },
    clippedTop: !inTopbar && rect.top < minTop,
  }
}

function findVisibleRect(selectors: string[], stickyTop = 4): { rect: MeasuredZone['rect']; clippedTop: boolean; isLanding: boolean; pillAnchorRect?: RectBox } | null {
  const vw = window.innerWidth || 1280
  const vh = window.innerHeight || 800
  for (const selector of selectors) {
    const nodes = document.querySelectorAll<Element>(selector)
    for (const node of nodes) {
      if (node.closest('[data-theme-editor-ui="true"]')) continue
      const style = window.getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue
      const clipped = clipVisibleRect(node, stickyTop, vw, vh)
      if (!clipped) continue
      const isLanding = Boolean(node.closest('.desktop-landing'))
      let pillAnchorRect: RectBox | undefined
      if (isLanding && selector === '.landing-window__head h1') {
        const head = node.closest('.landing-window__head')
        const headClipped = head ? clipVisibleRect(head, stickyTop, vw, vh) : null
        if (headClipped) pillAnchorRect = headClipped.rect
      }
      return {
        rect: clipped.rect,
        clippedTop: clipped.clippedTop,
        isLanding,
        pillAnchorRect,
      }
    }
  }
  return null
}

function measureVisibleZones(): MeasuredZone[] {
  const toolbar = document.querySelector('.room-topbar')
  const toolbarRect = toolbar?.getBoundingClientRect()
  const stickyTop = toolbarRect && toolbarRect.height > 0 && toolbarRect.top <= 4 ? Math.max(4, toolbarRect.bottom + 4) : 4
  const measured: MeasuredZone[] = []
  for (const spec of THEME_ZONES) {
    if (spec.isPage) continue
    const found = findVisibleRect(spec.selectors, stickyTop)
    if (found) {
      measured.push({
        spec,
        rect: found.rect,
        clippedTop: found.clippedTop,
        isLanding: found.isLanding,
        pillAnchorRect: found.pillAnchorRect,
      })
    }
  }
  return measured
}

function getContrastWarning(settings: ThemeSettings, key: CustomKey): string | null {
  const c = (k: CustomKey) => resolveColor(settings, k)
  const p = presets[settings.preset]
  if (key === 'sidebarText') {
    const bgRatio = contrastRatio(c('sidebarText'), c('sidebarBg'))
    const cardRatio = contrastRatio(c('sidebarText'), c('sidebarCard'))
    const [label, ratio] = cardRatio < bgRatio
      ? ['卡片文字与底色', cardRatio]
      : ['面板文字与底色', bgRatio]
    return ratio < 4.5 ? `${label}对比度偏低 (${ratio.toFixed(1)}:1)` : null
  }
  const checks: Partial<Record<CustomKey, [string, string, string]>> = {
    topbarBg: ['顶部栏文字与底色', c('topbarText'), c('topbarBg')],
    topbarText: ['顶部栏文字与底色', c('topbarText'), c('topbarBg')],
    sidebarBg: ['面板文字与底色', c('sidebarText'), c('sidebarBg')],
    sidebarCard: ['卡片文字与底色', c('sidebarText'), c('sidebarCard')],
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
  const [exiting, setExiting] = useState(false)
  const [popoverSize, setPopoverSize] = useState({ width: 312, height: 292 })
  const [barBottom, setBarBottom] = useState(68)
  const rafRef = useRef<number | null>(null)
  const exitTimer = useRef<number | null>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const pagePillRef = useRef<HTMLButtonElement>(null)
  const pillRefs = useRef<Record<string, HTMLSpanElement | null>>({})
  const popoverRef = useRef<HTMLDivElement>(null)

  useEffect(() => () => { if (exitTimer.current !== null) window.clearTimeout(exitTimer.current) }, [])

  const exitEdit = useCallback((action: () => void) => {
    if (exiting) return
    setExiting(true)
    exitTimer.current = window.setTimeout(action, window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 220)
  }, [exiting])

  useLayoutEffect(() => {
    const update = () => setBarBottom(Math.max(68, (barRef.current?.offsetHeight ?? 0) + 10))
    update()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    if (barRef.current) observer?.observe(barRef.current)
    window.addEventListener('resize', update)
    return () => { observer?.disconnect(); window.removeEventListener('resize', update) }
  }, [])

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

  useLayoutEffect(() => {
    const pillSizes: Record<string, { width: number; height: number }> = {}
    for (const { spec } of zones) {
      const el = pillRefs.current[spec.id]
      if (el) {
        const r = el.getBoundingClientRect()
        if (r.width > 0 && r.height > 0) {
          pillSizes[spec.id] = { width: Math.ceil(r.width), height: Math.ceil(r.height) }
        }
      }
    }
    const vw = window.innerWidth || 1280
    const vh = window.innerHeight || 800
    const obstacles: RectBox[] = []
    if (barRef.current) {
      const bw = barRef.current.offsetWidth
      const bh = barRef.current.offsetHeight
      if (bw > 0 && bh > 0) {
        obstacles.push({ left: Math.max(12, (vw - bw) / 2), top: 10, width: bw, height: bh })
      }
    }
    if (pagePillRef.current) {
      const pw = pagePillRef.current.offsetWidth
      const ph = pagePillRef.current.offsetHeight
      if (pw > 0 && ph > 0) {
        obstacles.push({ left: 14, top: Math.max(12, vh - 14 - ph), width: pw, height: ph })
      }
    }
    if (document.querySelector('.desktop-landing')) {
      for (const node of document.querySelectorAll(
        '.landing-window__head h1, .landing-window__notice, .landing-identity-bar label, .landing-identity-input, .landing-theme-btn, .landing-input, .landing-file-btn, .landing-action-cell__head h2, .landing-announcements__head h2',
      )) {
        const r = node.getBoundingClientRect()
        if (r.width > 0 && r.height > 0) {
          obstacles.push({ left: r.left, top: r.top, width: r.width, height: r.height })
        }
      }
    }
    const next = computePillPositions(
      zones,
      pillSizes,
      obstacles,
      { width: vw, height: vh },
    )
    for (const { spec } of zones) {
      const el = pillRefs.current[spec.id]
      const pos = next[spec.id]
      if (el && pos) {
        el.style.left = `${pos.left}px`
        el.style.top = `${pos.top}px`
      }
    }
  }, [zones, barBottom])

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
      if (event.key !== 'Escape' || exiting) return
      event.preventDefault()
      event.stopPropagation()
      if (activeZoneId) {
        setActiveZoneId(null)
        setActiveSlotKey(null)
        setHexEdit(null)
      } else {
        exitEdit(onCancel)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [activeZoneId, onCancel, exiting, exitEdit])

  useLayoutEffect(() => {
    const node = popoverRef.current
    if (!activeZoneId || !node) return
    const update = () => {
      const rect = node.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setPopoverSize(previous => previous.width === rect.width && previous.height === rect.height ? previous : { width: rect.width, height: rect.height })
      }
    }
    update()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    observer?.observe(node)
    return () => observer?.disconnect()
  }, [activeZoneId])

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
  const popoverPos = computePopoverPosition(activeMeasured?.rect ?? null, undefined, popoverSize, barBottom)
  const swatches = useMemo(() => quickSwatches(draft.preset), [draft.preset])
  const contrastWarning = currentSlot ? getContrastWarning(draft, currentSlot.key) : null
  const isCustomSlot = currentSlot ? isHexColor(draft.custom[currentSlot.key]) : false
  const pageZone = THEME_ZONES.find(z => z.isPage)!
  const isLanding = zones.some(z => z.isLanding) || Boolean(document.querySelector('.desktop-landing'))
  const activeLabel = activeZone ? zoneDisplayLabel(activeZone, isLanding) : ''
  const currentSlotLabel = currentSlot ? zoneDisplayLabel(currentSlot, isLanding) : ''

  const content = (
    <div
      className={`theme-edit-layer${activeZoneId ? ' has-selection' : ''}${exiting ? ' is-exiting' : ''}`}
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

      <div ref={barRef} className="theme-edit-bar" role="toolbar" aria-label="调色编辑控制条">
        <div className="theme-edit-bar__status">
          <span className="theme-edit-bar__dot" aria-hidden="true" />
          <strong>调色编辑模式</strong>
          <span className="theme-edit-bar__hint">
            {activeZone ? `正在编辑：${activeLabel}` : '点击任意高亮区域修改颜色'}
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
          <button type="button" className="theme-edit-bar__btn" onClick={() => exitEdit(onCancel)}>
            不保存退出
          </button>
          <button type="button" className="theme-edit-bar__btn theme-edit-bar__btn--primary" onClick={() => exitEdit(onSave)}>
            保存并退出
          </button>
        </div>
      </div>

      {zones.map(({ spec, rect, isLanding: zoneIsLanding }, index) => {
        const isActive = activeZoneId === spec.id
        const previewColor = resolveColor(draft, spec.slots[0].key)
        const label = zoneDisplayLabel(spec, zoneIsLanding ?? isLanding)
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
              '--zone-index': index,
            } as CSSProperties}
            aria-label={`编辑${label}颜色`}
            aria-pressed={isActive}
            onClick={event => {
              event.stopPropagation()
              selectZone(spec)
            }}
          >
            <span
              ref={el => { pillRefs.current[spec.id] = el }}
              className="theme-edit-zone__pill"
            >
              <i className="theme-edit-zone__swatch" style={{ background: previewColor }} aria-hidden="true" />
              <span>{label}</span>
            </span>
          </button>
        )
      })}

      <button
        ref={pagePillRef}
        type="button"
        data-theme-zone="page"
        className={`theme-edit-page-pill${activeZoneId === 'page' ? ' is-active' : ''}`}
        aria-label="编辑页面画布底色"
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
        <span>页面画布底色</span>
      </button>

      {activeZone && currentSlot && (
        <div
          ref={popoverRef}
          className="theme-edit-popover"
          role="dialog"
          aria-label={`调整${activeLabel}颜色`}
          style={{ left: `${popoverPos.left}px`, top: `${popoverPos.top}px`, maxHeight: `calc(100dvh - ${barBottom + 24}px)` }}
          onClick={event => event.stopPropagation()}
        >
          <div className="theme-edit-popover__head">
            <div>
              <small>{presets[draft.preset].name}</small>
              <strong>{activeLabel}</strong>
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
                    <span>{zoneDisplayLabel(slot, isLanding)}</span>
                  </button>
                )
              })}
            </div>
          )}

          <div className="theme-edit-popover__picker">
            <label className="theme-edit-popover__color-label">
              <span>{currentSlotLabel}</span>
              <input
                type="color"
                aria-label={`${activeLabel} ${currentSlotLabel} 取色器`}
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
