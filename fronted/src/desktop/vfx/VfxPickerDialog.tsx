import { useEffect, useMemo, useRef, useState } from 'react'
import { VFX_CATALOG, VFX_CATEGORY_ZH, isValidHexColor, type VfxId } from '@dhgc/shared/desktop'
import type { VfxEngine } from './types'
import './vfx.css'

export interface VfxSelection { fxId: VfxId; color?: string; scale?: number }
export default function VfxPickerDialog({ mode, value, onChoose, onClose }: {
  mode: 'one_shot' | 'ground'
  value?: VfxSelection
  onChoose(value: VfxSelection): void
  onClose(): void
}) {
  const choices = useMemo(() => VFX_CATALOG.filter(item => mode === 'ground' ? item.groundPlaceable : !item.persistent), [mode])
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
  const filtered = choices.filter(item => (category === 'all' || item.category === category) && (!query || `${item.nameZh} ${item.id}`.toLowerCase().includes(query.trim().toLowerCase())))

  useEffect(() => {
    let mounted = true
    void import('./index').then(module => module.loadVfxEngine()).then(create => { if (mounted) setFactory(() => create) })
    return () => { mounted = false }
  }, [])
  useEffect(() => {
    engine.current?.destroy()
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !factory) return
    const next = factory(ctx, (anchors, key) => anchors[key], 50)
    engine.current = next
    next.resize(220, 160, window.devicePixelRatio || 1)
    next.playPreset(previewId, { self: { x: 110, y: 80 }, start: { x: 35, y: 80 }, end: { x: 175, y: 80 } }, { color: isValidHexColor(color) ? color : undefined, scale })
    return () => { next.destroy(); if (engine.current === next) engine.current = null }
  }, [factory, previewId, color, scale])

  const selected = choices.find(item => item.id === selectedId) ?? choices[0]
  return <div className="vfx-picker-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="vfx-picker" role="dialog" aria-modal="true" aria-label="选择法术特效">
      <header className="vfx-picker__header"><div><small>VFX / CATALOG</small><h2>选择法术特效</h2></div><button type="button" onClick={onClose} aria-label="关闭选特效弹窗">×</button></header>
      <div className="vfx-picker__search"><input aria-label="搜索特效" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索中文名或 ID" /></div>
      <div className="vfx-picker__tabs" role="tablist" aria-label="特效分类">
        <button type="button" role="tab" aria-selected={category === 'all'} onClick={() => setCategory('all')}>全部</button>
        {Object.entries(VFX_CATEGORY_ZH).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={category === id} onClick={() => setCategory(id)}>{label}</button>)}
      </div>
      <div className="vfx-picker__body">
        <div className="vfx-picker__list" role="listbox" aria-label="特效清单">
          {filtered.map(item => <button key={item.id} type="button" role="option" aria-selected={selectedId === item.id} onMouseEnter={() => setHoveredId(item.id)} onMouseLeave={() => setHoveredId(null)} onClick={() => { setSelectedId(item.id); setColor(item.color) }}>
            <strong>{item.nameZh}</strong><span>{item.id} · {item.spatial}</span>
          </button>)}
          {!filtered.length && <p>没有匹配的特效</p>}
        </div>
        <aside className="vfx-picker__preview"><canvas ref={canvas} width="220" height="160" aria-label="特效实时预览" /><strong>{VFX_CATALOG.find(item => item.id === previewId)?.nameZh}</strong>
          <label>主色 <input type="color" value={isValidHexColor(color) ? color : selected.color} onChange={event => setColor(event.target.value)} /></label>
          <label>缩放 {scale.toFixed(2)} × <input type="range" min="0.25" max="3" step="0.05" value={scale} onChange={event => setScale(Number(event.target.value))} /></label>
          <button type="button" className="vfx-picker__choose" onClick={() => onChoose({ fxId: selected.id, color: isValidHexColor(color) ? color : selected.color, scale })}>使用特效</button>
        </aside>
      </div>
    </div>
  </div>
}
