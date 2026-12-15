import { useEffect, useMemo, useRef, useState } from 'react'
import { VFX_CATALOG, VFX_CATEGORY_ZH, isValidHexColor, type VfxId, type VfxSpatial } from '@dhgc/shared/desktop'
import type { VfxEngine } from './types'
import { PREVIEW_DEFAULT_HEIGHT, PREVIEW_DEFAULT_WIDTH, previewLayoutFor } from './preview-layout'
import './vfx.css'

const VFX_SPATIAL_ZH: Record<VfxSpatial, string> = {
  point: '定点',
  line: '直线',
  cone: '扇形',
  self: '自身',
}

export interface VfxSelection { fxId: VfxId; color?: string; scale?: number }
export default function VfxPickerDialog({ mode, value, onChoose, onClose }: {
  mode: 'one_shot' | 'ground'
  value?: VfxSelection
  onChoose(value: VfxSelection): void
  onClose(): void
}) {
  const choices = useMemo(() => VFX_CATALOG.filter(item => mode === 'ground' ? item.groundPlaceable : !item.persistent), [mode])
  const showFilters = mode !== 'ground'
  const [category, setCategory] = useState<string>('all')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<VfxId>(choices.some(item => item.id === value?.fxId) ? value!.fxId : choices[0].id)
  const [hoveredId, setHoveredId] = useState<VfxId | null>(null)
  const [color, setColor] = useState(value?.color ?? VFX_CATALOG.find(item => item.id === selectedId)?.color ?? '#004BD6')
  const [scale, setScale] = useState(value?.scale ?? 1)
  const [factory, setFactory] = useState<Awaited<ReturnType<typeof import('./index')['loadVfxEngine']>> | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const engine = useRef<VfxEngine | null>(null)
  const previewId = hoveredId ?? selectedId
  const selected = choices.find(item => item.id === selectedId) ?? choices[0]
  const previewItem = choices.find(item => item.id === previewId) ?? selected
  const isHoveringOther = hoveredId !== null && hoveredId !== selectedId
  const previewColor = isHoveringOther ? previewItem.color : (isValidHexColor(color) ? color : selected.color)
  const trimmedQuery = query.trim().toLowerCase()
  const filtered = showFilters
    ? choices.filter(item =>
      (category === 'all' || item.category === category)
      && (!trimmedQuery || `${item.nameZh} ${VFX_CATEGORY_ZH[item.category]} ${VFX_SPATIAL_ZH[item.spatial]}`.toLowerCase().includes(trimmedQuery))
    )
    : choices

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  useEffect(() => {
    let mounted = true
    void import('./index').then(module => module.loadVfxEngine()).then(create => { if (mounted) setFactory(() => create) })
    return () => { mounted = false }
  }, [])
  useEffect(() => {
    engine.current?.destroy()
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx || !factory) return
    const item = choices.find(entry => entry.id === previewId) ?? choices[0]
    const rect = el.getBoundingClientRect()
    const cssWidth = rect.width > 0 ? Math.round(rect.width) : PREVIEW_DEFAULT_WIDTH
    const cssHeight = rect.height > 0 ? Math.round(rect.height) : PREVIEW_DEFAULT_HEIGHT
    const { cellSize, anchors } = previewLayoutFor(item, cssWidth, cssHeight)
    const next = factory(ctx, (map, key) => map[key], cellSize)
    engine.current = next
    next.resize(cssWidth, cssHeight, window.devicePixelRatio || 1)
    next.setCellSize(cellSize)
    next.playPreset(previewId, anchors, { color: previewColor, scale })
    return () => { next.destroy(); if (engine.current === next) engine.current = null }
  }, [choices, factory, previewId, previewColor, scale])

  const heading = mode === 'ground' ? '选择地面特效' : '选择法术特效'
  const subtitle = mode === 'ground' ? '地图地面特效' : '法术特效目录'

  return <div className="vfx-picker-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="vfx-picker" role="dialog" aria-modal="true" aria-label={heading}>
      <header className="vfx-picker__header"><div><small>{subtitle}</small><h2>{heading}</h2></div><button type="button" onClick={onClose} aria-label="关闭选特效弹窗">×</button></header>
      {showFilters && (
        <>
          <div className="vfx-picker__search"><input aria-label="搜索特效" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索特效名称或分类" /></div>
          <div className="vfx-picker__tabs" role="tablist" aria-label="特效分类">
            <button type="button" role="tab" aria-selected={category === 'all'} onClick={() => setCategory('all')}>全部</button>
            {Object.entries(VFX_CATEGORY_ZH).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={category === id} onClick={() => setCategory(id)}>{label}</button>)}
          </div>
        </>
      )}
      <div className="vfx-picker__body">
        <div className="vfx-picker__list" role="listbox" aria-label="特效清单">
          {filtered.map(item => <button key={item.id} type="button" role="option" aria-selected={selectedId === item.id} onMouseEnter={() => setHoveredId(item.id)} onMouseLeave={() => setHoveredId(null)} onClick={() => { if (item.id !== selectedId) { setSelectedId(item.id); setColor(item.color) } }}>
            <strong>{item.nameZh}</strong>
          </button>)}
          {!filtered.length && <p>没有匹配的特效</p>}
        </div>
        <aside className="vfx-picker__preview">
          <canvas ref={canvas} width={PREVIEW_DEFAULT_WIDTH} height={PREVIEW_DEFAULT_HEIGHT} aria-label="特效实时预览" />
          <div className="vfx-picker__preview-title">
            <strong>{previewItem.nameZh}</strong>
            <span className="vfx-picker__preview-meta">{VFX_CATEGORY_ZH[previewItem.category]} · {VFX_SPATIAL_ZH[previewItem.spatial]}</span>
          </div>
          <label className="vfx-picker__field">
            <span>颜色</span>
            <span className="vfx-picker__color-row">
              <input type="color" aria-label="选择颜色" value={isValidHexColor(color) ? color : selected.color} onChange={event => setColor(event.target.value)} />
              <input type="text" aria-label="颜色色值" value={color} onChange={event => setColor(event.target.value)} placeholder={selected.color} maxLength={7} spellCheck={false} />
            </span>
          </label>
          <label className="vfx-picker__field">
            <span>缩放 {scale.toFixed(2)} 倍</span>
            <input type="range" min="0.25" max="3" step="0.05" value={scale} onChange={event => setScale(Number(event.target.value))} />
          </label>
          <button type="button" className="vfx-picker__choose" onClick={() => onChoose({ fxId: selected.id, color: isValidHexColor(color) ? color : selected.color, scale })}>使用特效</button>
        </aside>
      </div>
    </div>
  </div>
}
