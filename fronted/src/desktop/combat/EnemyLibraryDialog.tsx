import { useEffect, useRef, useState } from 'react'
import type { EnemyFeature } from '@dhgc/shared/desktop'
import { parseDamageFormula } from './damage-formula'
import EnemyFeatureCard from './EnemyFeatureCard'
import type { EnemyTemplate } from './enemy-types'

interface EnemyFormFeature {
  name: string
  originalName: string
  kind: string
  description: string
}

interface EnemyFormState {
  name: string
  subtitle: string
  tier: string
  enemyType: string
  hpMax: string
  stressMax: string
  majorThreshold: string
  severeThreshold: string
  difficulty: string
  attackModifier: string
  attackWeapon: string
  attackRange: string
  damageFormula: string
  attackDamageType: string
  experiences: string
  description: string
  motives: string
  features: EnemyFormFeature[]
}

const DEFAULT_FORM: EnemyFormState = {
  name: '',
  subtitle: '',
  tier: '',
  enemyType: '',
  hpMax: '6',
  stressMax: '3',
  majorThreshold: '6',
  severeThreshold: '12',
  difficulty: '12',
  attackModifier: '2',
  attackWeapon: '',
  attackRange: '',
  damageFormula: '1d8+2',
  attackDamageType: '',
  experiences: '',
  description: '',
  motives: '',
  features: [],
}

function formFromTemplate(item: EnemyTemplate): EnemyFormState {
  return {
    name: item.name,
    subtitle: item.subtitle ?? '',
    tier: item.tier === undefined || item.tier === null ? '' : String(item.tier),
    enemyType: item.enemyType ?? '',
    hpMax: String(item.hpMax),
    stressMax: String(item.stressMax),
    majorThreshold: String(item.majorThreshold),
    severeThreshold: String(item.severeThreshold),
    difficulty: String(item.difficulty),
    attackModifier: String(item.attackModifier),
    attackWeapon: item.attackWeapon ?? '',
    attackRange: item.attackRange ?? '',
    damageFormula: item.damageFormula,
    attackDamageType: item.attackDamageType ?? '',
    experiences: item.experiences ?? '',
    description: item.description ?? '',
    motives: item.motives ?? '',
    features: (item.features ?? []).map(f => ({
      name: f.name,
      originalName: f.originalName ?? '',
      kind: f.kind || '特性',
      description: f.description,
    })),
  }
}

export default function EnemyLibraryDialog({
  library,
  handCount,
  onClose,
  onSaveTemplate,
  onDuplicateTemplate,
  onDeleteTemplate,
  onAddToHand,
  onClearHand,
}: {
  library: EnemyTemplate[]
  handCount: number
  onClose: () => void
  onSaveTemplate: (draft: Omit<EnemyTemplate, 'id' | 'createdAt'>, editingId: string | null, alsoAddToHand: boolean) => void
  onDuplicateTemplate: (id: string) => void
  onDeleteTemplate: (id: string) => void
  onAddToHand: (template: EnemyTemplate) => void
  onClearHand: () => void
}) {
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<EnemyFormState>(DEFAULT_FORM)
  const [error, setError] = useState('')
  const [hint, setHint] = useState('')

  const editorRef = useRef<HTMLDivElement>(null)
  const createButtonRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!formOpen) return
    editorRef.current?.querySelector('input')?.focus()
    const close = () => { setFormOpen(false); setError('') }
    const outside = (event: PointerEvent) => {
      if (!editorRef.current?.contains(event.target as Node)) close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close()
        createButtonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [formOpen, editingId])

  function openCreate() {
    setEditingId(null)
    setForm(DEFAULT_FORM)
    setError('')
    setFormOpen(true)
  }

  function openEdit(item: EnemyTemplate) {
    setEditingId(item.id)
    setForm(formFromTemplate(item))
    setError('')
    setFormOpen(true)
  }

  function submitForm(alsoAddToHand: boolean) {
    const name = form.name.trim()
    if (!name) {
      setError('请填写敌人名字。')
      return
    }

    const hpMax = Number(form.hpMax)
    const stressMax = Number(form.stressMax)
    const majorThreshold = Number(form.majorThreshold)
    const severeThreshold = Number(form.severeThreshold)
    const difficulty = Number(form.difficulty)
    const attackModifier = Number(form.attackModifier)

    if (!Number.isInteger(hpMax) || hpMax < 1 || hpMax > 30) {
      setError('生命点需为 1 ~ 30 的整数。')
      return
    }
    if (!Number.isInteger(stressMax) || stressMax < 0 || stressMax > 20) {
      setError('压力点需为 0 ~ 20 的整数。')
      return
    }
    if (!Number.isInteger(majorThreshold) || majorThreshold < 0 || !Number.isInteger(severeThreshold) || severeThreshold < 0) {
      setError('伤害阈值需为非负整数。')
      return
    }
    if (!Number.isInteger(difficulty) || difficulty < 1 || difficulty > 99) {
      setError('难度需为 1 ~ 99 的整数。')
      return
    }
    if (!Number.isInteger(attackModifier) || attackModifier < -50 || attackModifier > 100) {
      setError('攻击加值需为整数（例如 2 或 -1）。')
      return
    }

    const parsedDamage = parseDamageFormula(form.damageFormula)
    if (parsedDamage.kind === 'error') {
      setError(parsedDamage.message)
      return
    }

    const existing = editingId ? library.find(item => item.id === editingId) : undefined
    const features: EnemyFeature[] = []
    for (const entry of form.features) {
      const fName = entry.name.trim()
      const fDesc = entry.description.trim()
      if (!fName && !fDesc) continue
      features.push({
        name: (fName || '未命名特性').slice(0, 120),
        ...(entry.originalName.trim() ? { originalName: entry.originalName.trim().slice(0, 120) } : {}),
        kind: (entry.kind.trim() || '特性').slice(0, 48),
        description: fDesc.slice(0, 2000),
      })
    }

    const opt = (val: string, max: number) => {
      const trimmed = val.trim()
      return trimmed ? trimmed.slice(0, max) : undefined
    }

    onSaveTemplate(
      {
        name: name.slice(0, 80),
        hpMax,
        stressMax,
        majorThreshold,
        severeThreshold,
        difficulty,
        attackModifier,
        damageFormula: parsedDamage.normalized.replace(/\s+/g, ''),
        source: existing?.source ?? 'manual',
        ...(existing?.sourceId ? { sourceId: existing.sourceId } : {}),
        ...(opt(form.subtitle, 120) ? { subtitle: opt(form.subtitle, 120) } : {}),
        ...(opt(form.tier, 32) ? { tier: opt(form.tier, 32) } : {}),
        ...(opt(form.enemyType, 48) ? { enemyType: opt(form.enemyType, 48) } : {}),
        ...(opt(form.attackWeapon, 80) ? { attackWeapon: opt(form.attackWeapon, 80) } : {}),
        ...(opt(form.attackRange, 48) ? { attackRange: opt(form.attackRange, 48) } : {}),
        ...(opt(form.attackDamageType, 32) ? { attackDamageType: opt(form.attackDamageType, 32) } : {}),
        ...(opt(form.experiences, 600) ? { experiences: opt(form.experiences, 600) } : {}),
        ...(opt(form.description, 2000) ? { description: opt(form.description, 2000) } : {}),
        ...(opt(form.motives, 1000) ? { motives: opt(form.motives, 1000) } : {}),
        ...(features.length > 0 ? { features } : {}),
      },
      editingId,
      alsoAddToHand
    )

    setFormOpen(false)
    setEditingId(null)
    setForm(DEFAULT_FORM)
    setError('')
    setHint(alsoAddToHand ? `已保存【${name}】并加入底部手牌。` : `已保存【${name}】到敌人库。`)
  }

  function addFeatureRow() {
    setForm(prev => ({
      ...prev,
      features: [...prev.features, { name: '', originalName: '', kind: '被动', description: '' }],
    }))
  }

  function updateFeatureRow(index: number, patch: Partial<EnemyFormFeature>) {
    setForm(prev => ({
      ...prev,
      features: prev.features.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    }))
  }

  function removeFeatureRow(index: number) {
    setForm(prev => ({
      ...prev,
      features: prev.features.filter((_, idx) => idx !== index),
    }))
  }

  function field(
    key: Exclude<keyof EnemyFormState, 'features' | 'description' | 'motives'>,
    label: string,
    options?: { min?: number; max?: number; placeholder?: string; maxLength?: number },
  ) {
    const { min, max, placeholder, maxLength } = options ?? {}
    return (
      <label className="enemy-field">
        <span>{label}</span>
        <input
          type={min === undefined ? 'text' : 'number'}
          min={min}
          max={max}
          step={min === undefined ? undefined : 1}
          maxLength={maxLength ?? (key === 'name' ? 80 : undefined)}
          value={form[key]}
          placeholder={placeholder ?? (key === 'name' ? '例如：蛮力丧尸' : key === 'damageFormula' ? '1d8+2' : undefined)}
          onChange={event => setForm(prev => ({ ...prev, [key]: event.target.value }))}
        />
      </label>
    )
  }

  return (
    <div className="modal-overlay show" role="dialog" aria-modal="true" aria-labelledby="enemy-library-title"
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className="modal-box enemy-library-modal">
        <div className="modal-bar">
          <div className="enemy-library-bar-title">
            <h2 id="enemy-library-title">敌人库</h2>
          </div>
          <div className="enemy-library-bar-actions">
            <div className="enemy-editor-anchor" ref={editorRef}>
              <button ref={createButtonRef} type="button" className="button--primary" aria-expanded={formOpen}
                aria-controls="enemy-editor" onClick={() => formOpen ? setFormOpen(false) : openCreate()}>+ 添加敌人</button>
              {formOpen && (
                <form id="enemy-editor" className="enemy-form-popover enemy-card-face" aria-label={editingId ? '编辑敌人' : '添加敌人'}
                  onSubmit={event => { event.preventDefault(); submitForm(false) }}>
                  <div className="enemy-editor-heading">
                    <strong>{editingId ? '编辑敌人' : '添加敌人'}</strong>
                    <button type="button" aria-label="关闭敌人编辑" onClick={() => setFormOpen(false)}>×</button>
                  </div>
                  <header className="enemy-card-head">
                    {field('name', '名字')}
                    <div className="enemy-editor-meta-grid">
                      {field('subtitle', '原文（可选）', { placeholder: '如 Acid Burrower', maxLength: 120 })}
                      {field('tier', '位阶（可选）', { placeholder: '如 1', maxLength: 32 })}
                      {field('enemyType', '类型（可选）', { placeholder: '如 斗士 / 集群', maxLength: 48 })}
                    </div>
                    <div className="enemy-card-hp-strip" aria-hidden="true"><span style={{ width: '100%' }} /></div>
                  </header>
                  <div className="enemy-card-combat-stats">
                    {field('attackModifier', '命中加值', { min: -50, max: 100 })}
                    {field('damageFormula', '伤害骰')}
                    <div className="enemy-threshold-fields">
                      {field('majorThreshold', '重度阈值', { min: 0, max: 999 })}
                      {field('severeThreshold', '严重阈值', { min: 0, max: 999 })}
                    </div>
                    {field('difficulty', '难度', { min: 1, max: 99 })}
                  </div>
                  <div className="enemy-card-tracks">
                    {(['hpMax', 'stressMax'] as const).map(key => (
                      <div key={key} className="enemy-editor-track">
                        {field(key, key === 'hpMax' ? '生命点' : '压力点', { min: key === 'hpMax' ? 1 : 0, max: key === 'hpMax' ? 30 : 20 })}
                        <div className="enemy-track-pips" aria-hidden="true">
                          {Array.from({ length: Math.min(key === 'hpMax' ? 30 : 20, Math.max(0, Number(form[key]) || 0)) }, (_, i) =>
                            <span key={i} className={`enemy-pip enemy-pip--${key === 'hpMax' ? 'hp' : 'stress'}`} />)}
                        </div>
                      </div>
                    ))}
                    <div className="enemy-editor-details">
                      <div className="enemy-editor-meta-grid">
                        {field('attackWeapon', '攻击武器', { placeholder: '如 利爪', maxLength: 80 })}
                        {field('attackRange', '攻击范围', { placeholder: '如 近战', maxLength: 48 })}
                        {field('attackDamageType', '攻击属性', { placeholder: '如 物理 / 魔法', maxLength: 32 })}
                      </div>
                      {field('experiences', '经历（可选）', { placeholder: '如 掘地 +2、潜行 +1', maxLength: 600 })}
                      <label className="enemy-field">
                        <span>简介（可选）</span>
                        <textarea rows={2} maxLength={2000} value={form.description}
                          placeholder="外形或生态简述"
                          onChange={event => setForm(prev => ({ ...prev, description: event.target.value }))} />
                      </label>
                      <label className="enemy-field">
                        <span>动机与战术（可选）</span>
                        <textarea rows={2} maxLength={1000} value={form.motives}
                          placeholder="战斗行为倾向"
                          onChange={event => setForm(prev => ({ ...prev, motives: event.target.value }))} />
                      </label>
                    </div>
                    <div className="enemy-editor-features">
                      <div className="enemy-editor-features__head">
                        <span>特性条目</span>
                        <button type="button" className="enemy-editor-add-feature" onClick={addFeatureRow}>+ 添加特性</button>
                      </div>
                      {form.features.map((feat, idx) => (
                        <div key={idx} className="enemy-editor-feature-row">
                          <div className="enemy-editor-feature-row__top">
                            <input
                              type="text"
                              aria-label={`特性 ${idx + 1} 名称`}
                              placeholder="特性名称"
                              maxLength={120}
                              value={feat.name}
                              onChange={event => updateFeatureRow(idx, { name: event.target.value })}
                            />
                            <input
                              type="text"
                              aria-label={`特性 ${idx + 1} 类型`}
                              placeholder="类型（被动/动作/反应）"
                              maxLength={48}
                              value={feat.kind}
                              onChange={event => updateFeatureRow(idx, { kind: event.target.value })}
                            />
                            <button
                              type="button"
                              className="button--danger enemy-editor-feature-del"
                              aria-label={`删除特性 ${idx + 1}`}
                              onClick={() => removeFeatureRow(idx)}
                            >
                              删
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            aria-label={`特性 ${idx + 1} 描述`}
                            placeholder="特性完整描述"
                            maxLength={2000}
                            value={feat.description}
                            onChange={event => updateFeatureRow(idx, { description: event.target.value })}
                          />
                        </div>
                      ))}
                    </div>
                    {error && <p className="enemy-form-error" role="alert">{error}</p>}
                    <div className="enemy-form-actions">
                      <button type="submit">保存到库</button>
                      <button type="button" className="btn-enemy-primary" onClick={() => submitForm(true)}>保存并加入手牌</button>
                    </div>
                  </div>
                </form>
              )}
            </div>
            {handCount > 0 && <button type="button" onClick={() => { onClearHand(); setHint('已清空当前手牌。') }}>清空手牌</button>}
            <button type="button" onClick={onClose}>关闭</button>
          </div>
        </div>
        <div className="modal-content enemy-library-body">
          {hint && <div className="enemy-library-hint" role="status"><span>{hint}</span><button type="button" onClick={() => setHint('')}>关闭提示</button></div>}
          {library.length === 0 ? <div className="enemy-library-empty"><p>敌人库暂无敌人，点击「+ 添加敌人」创建第一张敌人卡。</p></div> : (
            <div className="enemy-library-list">
              {library.map(item => (
                <article key={item.id} className="enemy-lib-row">
                  <EnemyFeatureCard enemy={item} variant="library" showTracks />
                  <div className="enemy-lib-actions">
                    <button type="button" className="btn-enemy-primary" onClick={() => { onAddToHand(item); setHint(`已将【${item.name}】加入底部手牌。`) }}>加入手牌</button>
                    <button type="button" onClick={() => onDuplicateTemplate(item.id)}>复制</button>
                    <button type="button" onClick={() => openEdit(item)}>编辑</button>
                    <button type="button" className="button--danger" onClick={() => onDeleteTemplate(item.id)}>删除</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
