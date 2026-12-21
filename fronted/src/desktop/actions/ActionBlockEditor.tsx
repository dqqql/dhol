import { lazy, memo, Suspense, useState, type DragEvent as ReactDragEvent } from 'react'
import {
  ACTION_TRAIT_ZH,
  BUILTIN_STATUS_PRESETS,
  CHARACTER_ATTRIBUTES,
  clearOnToLegacyExpiry,
  diceFormulaValid,
  effectiveDamageScaleStat,
  MAX_DEPTH,
  VFX_BY_ID,
  type ActionBlock,
  type ActionCondition,
  type ActionRange,
  type ActionResourceKind,
  type CharacterAttribute,
  type CharacterSummary,
  type DynamicInt,
  type DynamicStatRef,
  type MoveRangeBand,
  type RoomStatusDef,
  type StatusExpiry,
  type StatusPolarity,
  type StatusTriggerBlock,
} from '@dhgc/shared/desktop'
import { parseWeaponFormula } from '../combat/damage-formula'
import {
  BLOCK_CATALOG,
  BLOCK_META_MAP,
  cloneBlockDeep,
  containerTargetKey,
  createDefaultBlock,
  defaultCondition,
  defaultRangeForBlock,
  EXPIRY_OPTIONS,
  newId,
  POLARITY_OPTIONS,
  RANGE_OPTIONS,
  RESOURCE_OPTIONS,
  ROLL_TRAIT_OPTIONS,
  TRAIT_OPTIONS,
  type BlockContainerTarget,
} from './action-editor-helpers'
import type { VfxSelection } from '../vfx/VfxPickerDialog'

const VfxPickerDialog = lazy(() => import('../vfx/VfxPickerDialog'))

const DYNAMIC_STATS: Array<{ value: DynamicStatRef; label: string }> = [
  ...CHARACTER_ATTRIBUTES.map(value => ({ value, label: ACTION_TRAIT_ZH[value] })),
  { value: 'proficiency', label: '熟练度' },
  { value: 'spellcast', label: ACTION_TRAIT_ZH.spellcast },
]

function currentDynamicStatValue(character: CharacterSummary, stat: DynamicStatRef): number {
  return stat === 'proficiency'
    ? (Number(character.proficiency) || 0)
    : Number(character.attributes[(stat === 'spellcast' ? character.spellcastTrait : stat) as keyof CharacterSummary['attributes']]) || 0
}

function DynamicIntInput({label,value,onChange,character,min,max,positive=false}: {label:string;value:DynamicInt;onChange:(value:DynamicInt)=>void;character:CharacterSummary;min:number;max:number;positive?:boolean}) {
  const [lastFixed,setLastFixed]=useState(typeof value==='number'?value:positive?1:0)
  const dynamic=typeof value!=='number'
  return <div className={`ae-field ae-dynamic ${dynamic?'is-dynamic':''}`}>
    <span>{label}</span>
    <div className="ae-dynamic__control">
      {dynamic ? <>
        <select aria-label={`${label}引用属性`} value={value.stat} onChange={e=>onChange({...value,stat:e.target.value as DynamicStatRef})}>
          {DYNAMIC_STATS.map(stat=>{const v=currentDynamicStatValue(character,stat.value);return <option key={stat.value} value={stat.value}>{stat.label}{stat.value==='spellcast'&&character.spellcastTrait?`·${DYNAMIC_STATS.find(item=>item.value===character.spellcastTrait)?.label??''}`:''}（当前 {v>=0?'+':''}{v}）</option>})}
        </select>
        <select
          aria-label={`${label}保底`}
          className="ae-dynamic__minimum"
          value={value.min === undefined ? '' : String(value.min)}
          onChange={e => {
            const nextMin = e.target.value === '' ? undefined : Number(e.target.value)
            onChange({ ...value, min: nextMin })
          }}
        >
          <option value="1">至少 1</option>
          <option value="2">至少 2</option>
          <option value="">不设保底</option>
          {value.min !== undefined && value.min !== 1 && value.min !== 2 && (
            <option value={String(value.min)}>至少 {value.min}</option>
          )}
        </select>
      </> : <input aria-label={label} type="number" min={min} max={max} value={value} onChange={e=>{const next=Math.max(min,Math.min(max,Number(e.target.value)||0));setLastFixed(next);onChange(next)}} />}
      <button type="button" className="ae-dynamic__toggle" aria-label={dynamic?`${label}改为固定数字`:`${label}改为引用属性`} onClick={()=>{if(dynamic)onChange(lastFixed);else{setLastFixed(value);onChange({kind:'stat',stat:'agility',...(positive?{min:1}:{})})}}}>{dynamic?'属':'数'}</button>
    </div>
  </div>
}

export interface DropIndicatorState {
  containerKey: string
  index: number
  valid: boolean
  message?: string
}

export interface BlockDragHandlers {
  onStartExistingDrag: (blockId: string, event: ReactDragEvent<HTMLElement>) => void
  onStartPaletteDrag: (blockKind: ActionBlock['kind'], event: ReactDragEvent<HTMLElement>) => void
  onDragOverBlock: (container: BlockContainerTarget, index: number, event: ReactDragEvent<HTMLElement>) => void
  onDropOnBlock: (container: BlockContainerTarget, index: number, event: ReactDragEvent<HTMLElement>) => void
  onDragOverContainer: (container: BlockContainerTarget, count: number, event: ReactDragEvent<HTMLElement>) => void
  onDragLeaveContainer: (container: BlockContainerTarget, event: ReactDragEvent<HTMLElement>) => void
  onDropOnContainer: (container: BlockContainerTarget, count: number, event: ReactDragEvent<HTMLElement>) => void
  onEndDrag: () => void
}

function DropPreviewLine({ lineKey, label }: { lineKey: string; label: string }) {
  return (
    <div className="ae-drop-line" aria-hidden="true" data-drop-line={lineKey}>
      <span className="ae-drop-line__anchor" />
      <span className="ae-drop-line__label">放入「{label}」</span>
    </div>
  )
}

export const BlockListEditor = memo(function BlockListEditor({
  blocks,
  container,
  depth,
  character,
  statusDefs,
  betaEnabled = true,
  actionRange,
  draggingBlockId,
  dropIndicator,
  dragHandlers,
  onManualRangeEdit,
  onChange,
}: {
  blocks: ActionBlock[]
  container: BlockContainerTarget
  depth: number
  character: CharacterSummary
  statusDefs?: readonly RoomStatusDef[]
  betaEnabled?: boolean
  actionRange?: ActionRange
  draggingBlockId: string | null
  dropIndicator: DropIndicatorState | null
  dragHandlers: BlockDragHandlers
  onManualRangeEdit?: (blockId: string) => void
  onChange: (next: ActionBlock[]) => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const containerKey = containerTargetKey(container)
  const containerLabel = container.kind === 'if_then' ? '满足条件' : container.kind === 'if_else' ? '否则' : container.kind === 'choice_option' ? '当前选项' : '顶层'
  const isContainerTarget = dropIndicator?.containerKey === containerKey
  const isEmptyDropOk = blocks.length === 0 && isContainerTarget && Boolean(dropIndicator?.valid)
  const isEmptyDropInvalid = blocks.length === 0 && isContainerTarget && dropIndicator?.valid === false
  const isListDropInvalid = blocks.length > 0 && isContainerTarget && dropIndicator?.valid === false
  const isBranchTailTarget =
    depth > 0 &&
    blocks.length > 0 &&
    isContainerTarget &&
    Boolean(dropIndicator?.valid) &&
    dropIndicator?.index === blocks.length

  const draggedIndexInList = draggingBlockId ? blocks.findIndex(b => b.id === draggingBlockId) : -1
  const showLineAt = (lineIndex: number) =>
    Boolean(
      isContainerTarget &&
      dropIndicator?.valid &&
      blocks.length > 0 &&
      dropIndicator.index === lineIndex &&
      (draggedIndexInList === -1 || (lineIndex !== draggedIndexInList && lineIndex !== draggedIndexInList + 1))
    )

  const updateAt = (index: number, patch: ActionBlock) => {
    const next = [...blocks]
    next[index] = patch
    onChange(next)
  }

  const move = (from: number, to: number) => {
    if (to < 0 || to >= blocks.length || from === to) return
    const next = [...blocks]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    onChange(next)
  }

  const duplicate = (index: number) => {
    const next = [...blocks]
    next.splice(index + 1, 0, cloneBlockDeep(blocks[index]))
    onChange(next)
  }

  const remove = (index: number) => {
    onChange(blocks.filter((_, i) => i !== index))
  }

  const append = (kind: ActionBlock['kind']) => {
    onChange([...blocks, createDefaultBlock(kind, actionRange)])
    setPickerOpen(false)
  }

  return (
    <div
      className={`ae-block-list ae-block-list--depth-${depth} ${isBranchTailTarget ? 'is-branch-drop-active' : ''} ${isListDropInvalid ? 'is-drop-invalid' : ''}`}
      data-block-container={containerKey}
      onDragOver={e => dragHandlers.onDragOverContainer(container, blocks.length, e)}
      onDragLeave={e => dragHandlers.onDragLeaveContainer(container, e)}
      onDrop={e => dragHandlers.onDropOnContainer(container, blocks.length, e)}
    >
      {blocks.length === 0 && (
        <div
          className={`ae-block-empty ${isEmptyDropOk ? 'is-drop-target' : ''} ${isEmptyDropInvalid ? 'is-drop-invalid' : ''}`}
          data-empty-drop={containerKey}
        >
          {isEmptyDropOk
            ? '松手放入此处'
            : isEmptyDropInvalid
              ? (dropIndicator?.message ?? '无法放入此处')
              : '暂无积木 — 点击下方或上方积木面板添加，或直接拖入此处'}
        </div>
      )}
      {blocks.map((block, index) => {
        const meta = BLOCK_META_MAP[block.kind]
        const isDragging = draggingBlockId === block.id
        return (
          <div key={block.id} className="ae-block-slot">
            {showLineAt(index) && <DropPreviewLine lineKey={`${containerKey}:${index}`} label={containerLabel} />}
            <div
              className={`ae-block ae-block--${meta.category} ${isDragging ? 'is-dragging' : ''}`}
              data-block-id={block.id}
              draggable
              onDragStart={e => dragHandlers.onStartExistingDrag(block.id, e)}
              onDragOver={e => dragHandlers.onDragOverBlock(container, index, e)}
              onDrop={e => dragHandlers.onDropOnBlock(container, index, e)}
              onDragEnd={dragHandlers.onEndDrag}
            >
              <div className="ae-block__head">
                <span className="ae-block__drag" title="拖拽排序或拖入分支" aria-hidden="true">⋮⋮</span>
                <strong className="ae-block__title">{meta.label}</strong>
                <span className="ae-block__cat">{meta.categoryLabel}</span>
                <div className="ae-block__controls">
                  <button type="button" aria-label="上移积木" disabled={index === 0} onClick={() => move(index, index - 1)}>↑</button>
                  <button type="button" aria-label="下移积木" disabled={index === blocks.length - 1} onClick={() => move(index, index + 1)}>↓</button>
                  <button type="button" aria-label="复制积木" onClick={() => duplicate(index)}>复制</button>
                  <button type="button" className="is-danger" aria-label="删除积木" onClick={() => remove(index)}>×</button>
                </div>
              </div>
              <div className="ae-block__body">
                <BlockFields
                  block={block}
                  depth={depth}
                  character={character}
                  statusDefs={statusDefs}
                  betaEnabled={betaEnabled}
                  actionRange={actionRange}
                  draggingBlockId={draggingBlockId}
                  dropIndicator={dropIndicator}
                  dragHandlers={dragHandlers}
                  onManualRangeEdit={onManualRangeEdit}
                  onChange={updated => updateAt(index, updated)}
                />
              </div>
            </div>
          </div>
        )
      })}
      {showLineAt(blocks.length) && <DropPreviewLine lineKey={`${containerKey}:${blocks.length}`} label={containerLabel} />}
      {isListDropInvalid && (
        <div className="ae-drop-invalid-tip" role="status">
          {dropIndicator?.message ?? '无法放入此处'}
        </div>
      )}
      {depth > 0 && (
        <div className="ae-inline-add">
          <button type="button" className="ae-inline-add__btn" onClick={() => setPickerOpen(o => !o)}>
            + 添加积木
          </button>
          {pickerOpen && (
            <div className="ae-inline-picker">
              {(betaEnabled ? BLOCK_CATALOG : BLOCK_CATALOG.filter(item => item.kind !== 'play_vfx')).map(item => (
                <button
                  key={item.kind}
                  type="button"
                  draggable
                  className={`ae-palette-chip ae-palette-chip--${item.category}`}
                  disabled={depth >= MAX_DEPTH && (item.kind === 'if_else' || item.kind === 'prompt_choice')}
                  onClick={() => append(item.kind)}
                  onDragStart={e => dragHandlers.onStartPaletteDrag(item.kind, e)}
                  onDragEnd={dragHandlers.onEndDrag}
                >
                  {item.label}
                </button>
              ))}
              {depth >= MAX_DEPTH && <small>已达最深第 3 层，此处仅可添加普通积木</small>}
            </div>
          )}
        </div>
      )}
    </div>
  )
})

function ConditionEditor({
  condition,
  statusDefs,
  onChange,
}: {
  condition: ActionCondition
  statusDefs?: readonly RoomStatusDef[]
  onChange: (next: ActionCondition) => void
}) {
  return (
    <div className="ae-field-row">
      <label className="ae-field">
        <span>条件类型</span>
        <select
          value={condition.kind}
          onChange={e => onChange(defaultCondition(e.target.value as ActionCondition['kind']))}
        >
          <option value="last_roll">上次检定结果</option>
          <option value="has_status">具有状态</option>
          <option value="hp_check">生命值检查</option>
          <option value="resource_check">资源数量检查</option>
        </select>
      </label>
      {condition.kind === 'last_roll' && (
        <label className="ae-field">
          <span>结果</span>
          <select
            value={condition.outcome}
            onChange={e => onChange({ kind: 'last_roll', outcome: e.target.value as typeof condition.outcome })}
          >
            <option value="hit">命中 (含暴击)</option>
            <option value="miss">未命中</option>
            <option value="critical">关键成功 (暴击)</option>
            <option value="hope">希望结果</option>
            <option value="fear">恐惧结果</option>
            <option value="reaction_fail">反应掷骰失败</option>
            <option value="reaction_success">反应掷骰成功</option>
          </select>
        </label>
      )}
      {condition.kind === 'has_status' && (
        <>
          <label className="ae-field">
            <span>对象</span>
            <select value={condition.target} onChange={e => onChange({ ...condition, target: e.target.value as 'self' | 'target' })}>
              <option value="target">目标</option>
              <option value="self">自身</option>
            </select>
          </label>
          <label className="ae-field">
            <span>状态</span>
            <select
              value={BUILTIN_STATUS_PRESETS.some(p => p.statusId === condition.statusId) || statusDefs?.some(d => d.id === condition.statusId) ? condition.statusId : 'custom'}
              onChange={e => onChange({ ...condition, statusId: e.target.value === 'custom' ? 'custom_status' : e.target.value })}
            >
              {statusDefs && statusDefs.length > 0 && (
                <optgroup label="房间自定义状态">
                  {statusDefs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </optgroup>
              )}
              <optgroup label="内置标准状态">
                {BUILTIN_STATUS_PRESETS.map(p => <option key={p.statusId} value={p.statusId}>{p.label}</option>)}
              </optgroup>
              <option value="custom">自定义状态</option>
            </select>
          </label>
          {!BUILTIN_STATUS_PRESETS.some(p => p.statusId === condition.statusId) && !statusDefs?.some(d => d.id === condition.statusId) && (
            <label className="ae-field"><span>自定义状态</span><input value={condition.statusId} maxLength={64} onChange={e=>onChange({...condition,statusId:e.target.value})} /></label>
          )}
          <label className="ae-check">
            <input type="checkbox" checked={Boolean(condition.negated)} onChange={e => onChange({ ...condition, negated: e.target.checked })} />
            <span>取反(不具有)</span>
          </label>
        </>
      )}
      {condition.kind === 'hp_check' && (
        <>
          <label className="ae-field">
            <span>对象</span>
            <select value={condition.target} onChange={e => onChange({ ...condition, target: e.target.value as 'self' | 'target' })}>
              <option value="self">自身</option>
              <option value="target">目标</option>
            </select>
          </label>
          <label className="ae-field">
            <span>判定</span>
            <select value={condition.op} onChange={e => onChange({ ...condition, op: e.target.value as 'gte_half' | 'full' | 'not_full' | 'gte', value: e.target.value === 'gte' ? (condition.value ?? 1) : undefined })}>
              <option value="gte_half">剩余 ≥ 一半</option>
              <option value="full">满生命</option>
              <option value="not_full">生命未满</option>
              <option value="gte">剩余 ≥ 数值</option>
            </select>
          </label>
          {condition.op === 'gte' && (
            <label className="ae-field ae-field--num">
              <span>数值</span>
              <input type="number" min={0} max={99} value={condition.value ?? 1} onChange={e => onChange({ ...condition, value: Math.max(0, Number(e.target.value) || 0) })} />
            </label>
          )}
        </>
      )}
      {condition.kind === 'resource_check' && (
        <>
          <label className="ae-field">
            <span>资源</span>
            <select
              value={condition.resource}
              onChange={e => {
                const res = e.target.value as 'hope' | 'fear' | 'indicator'
                onChange({ ...condition, target: res === 'fear' ? 'room' : 'self', resource: res, indicatorName: res === 'indicator' ? (condition.indicatorName ?? '指示物') : undefined })
              }}
            >
              <option value="hope">希望</option>
              <option value="fear">恐惧</option>
              <option value="indicator">指示物</option>
            </select>
          </label>
          {condition.resource === 'indicator' && (
            <label className="ae-field">
              <span>指示物名</span>
              <input value={condition.indicatorName ?? ''} maxLength={32} onChange={e => onChange({ ...condition, indicatorName: e.target.value })} />
            </label>
          )}
          <label className="ae-field">
            <span>比较</span>
            <select value={condition.op} onChange={e => onChange({ ...condition, op: e.target.value as 'gte' | 'lte' })}>
              <option value="gte">≥</option>
              <option value="lte">≤</option>
            </select>
          </label>
          <label className="ae-field ae-field--num">
            <span>数值</span>
            <input type="number" min={0} max={999} value={condition.value} onChange={e => onChange({ ...condition, value: Math.max(0, Number(e.target.value) || 0) })} />
          </label>
        </>
      )}
    </div>
  )
}

function BlockFields({
  block,
  depth,
  character,
  statusDefs,
  betaEnabled = true,
  actionRange,
  draggingBlockId,
  dropIndicator,
  dragHandlers,
  onManualRangeEdit,
  onChange,
}: {
  block: ActionBlock
  depth: number
  character: CharacterSummary
  statusDefs?: readonly RoomStatusDef[]
  betaEnabled?: boolean
  actionRange?: ActionRange
  draggingBlockId: string | null
  dropIndicator: DropIndicatorState | null
  dragHandlers: BlockDragHandlers
  onManualRangeEdit?: (blockId: string) => void
  onChange: (next: ActionBlock) => void
}) {
  const [collapsedBranches,setCollapsedBranches]=useState<string[]>([])
  const [showEmptyElse,setShowEmptyElse]=useState(false)
  const [vfxPickerOpen,setVfxPickerOpen]=useState(false)
  const toggleBranch=(key:string)=>setCollapsedBranches(items=>items.includes(key)?items.filter(item=>item!==key):[...items,key])
  switch (block.kind) {
    case 'pay_resource':
      return (
        <div className="ae-field-row">
          <label className="ae-field">
            <span>资源</span>
            <select
              value={block.resource}
              onChange={e => {
                const res = e.target.value as ActionResourceKind
                onChange({
                  ...block,
                  actor: res === 'fear' ? 'room' : 'self',
                  resource: res,
                  indicatorName: res === 'indicator' ? (block.indicatorName ?? '指示物') : undefined,
                })
              }}
            >
              {RESOURCE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          {block.resource === 'indicator' && (
            <label className="ae-field">
              <span>指示物名称</span>
              <input value={block.indicatorName ?? ''} maxLength={32} onChange={e => onChange({ ...block, indicatorName: e.target.value })} />
            </label>
          )}
          <DynamicIntInput label="数量" value={block.amount} onChange={amount=>onChange({...block,amount})} character={character} min={1} max={99} positive />
          <label className="ae-field">
            <span>不足时</span>
            <select value={block.onInsufficient ?? 'abort'} onChange={e => onChange({ ...block, onInsufficient: e.target.value as 'warn' | 'abort' })}>
              <option value="abort">中止行动</option>
              <option value="warn">仅提示并继续</option>
            </select>
          </label>
        </div>
      )
    case 'select_targets':
      return (
        <div className="ae-field-row">
          <label className="ae-field">
            <span>模式</span>
            <select
              value={block.mode}
              onChange={e => {
                const mode = e.target.value as typeof block.mode
                onChange({
                  ...block,
                  mode,
                  aoeRadius: mode === 'area_around_target' ? (block.aoeRadius ?? 'very_close') : undefined,
                })
              }}
            >
              <option value="single">单体目标</option>
              <option value="multi">多个目标</option>
              <option value="area_around_self">自身周围区域</option>
              <option value="area_around_target">目标及其周围</option>
              <option value="self">仅自身</option>
            </select>
          </label>
          <label className="ae-field">
            <span>阵营</span>
            <select value={block.faction} onChange={e => onChange({ ...block, faction: e.target.value as typeof block.faction })}>
              <option value="enemy">敌方</option>
              <option value="ally">友方</option>
              <option value="any">任意</option>
            </select>
          </label>
          <label className="ae-field">
            <span>射程</span>
            <select
              value={block.range}
              onChange={e => {
                onManualRangeEdit?.(block.id)
                onChange({ ...block, range: e.target.value as ActionRange })
              }}
            >
              {RANGE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          {block.mode === 'area_around_target' && (
            <label className="ae-field">
              <span>波及范围</span>
              <select
                value={block.aoeRadius ?? 'very_close'}
                onChange={e => onChange({ ...block, aoeRadius: e.target.value as ActionRange })}
              >
                {RANGE_OPTIONS.filter(o => o.value !== 'self').map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>
          )}
          {block.mode === 'multi' && (
            <DynamicIntInput label="上限" value={block.maxCount ?? 3} onChange={maxCount=>onChange({...block,maxCount})} character={character} min={1} max={12} positive />
          )}
        </div>
      )
    case 'roll_action_check':
      return (
        <div className="ae-field-row">
          <label className="ae-field">
            <span>检定属性</span>
            <select value={block.trait} onChange={e => onChange({ ...block, trait: e.target.value as typeof block.trait })}>
              {ROLL_TRAIT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <DynamicIntInput label="额外加值" value={block.modifier ?? 0} onChange={modifier=>onChange({...block,modifier})} character={character} min={-99} max={99} />
          <label className="ae-field">
            <span>优劣势</span>
            <select value={block.advantage} onChange={e => onChange({ ...block, advantage: e.target.value as typeof block.advantage })}>
              <option value="auto">自动(依状态)</option>
              <option value="normal">正常</option>
              <option value="advantage">优势 (+1d6)</option>
              <option value="disadvantage">劣势 (-1d6)</option>
            </select>
          </label>
          <label className="ae-field">
            <span>难度</span>
            <select
              value={block.difficulty === 'target_defense' ? 'target_defense' : block.difficulty === undefined ? 'none' : 'fixed'}
              onChange={e => {
                const v = e.target.value
                onChange({ ...block, difficulty: v === 'target_defense' ? 'target_defense' : v === 'none' ? undefined : 12 })
              }}
            >
              <option value="target_defense">目标难度</option>
              <option value="fixed">固定数值</option>
              <option value="none">无难度</option>
            </select>
          </label>
          {typeof block.difficulty === 'number' && (
            <label className="ae-field ae-field--num">
              <span>难度值</span>
              <input type="number" min={0} max={99} value={block.difficulty} onChange={e => onChange({ ...block, difficulty: Math.max(0, Math.min(99, Number(e.target.value) || 0)) })} />
            </label>
          )}
        </div>
      )
    case 'request_reaction_roll':
      return (
        <div className="ae-field-row">
          <label className="ae-field">
            <span>目标反应属性</span>
            <select value={block.trait} onChange={e => onChange({ ...block, trait: e.target.value as CharacterAttribute })}>
              {TRAIT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label className="ae-field">
            <span>难度来源</span>
            <select
              value={block.difficulty === 'last_roll_total' ? 'last_roll_total' : 'fixed'}
              onChange={e => onChange({ ...block, difficulty: e.target.value === 'last_roll_total' ? 'last_roll_total' : 12 })}
            >
              <option value="last_roll_total">上次检定总值</option>
              <option value="fixed">固定难度</option>
            </select>
          </label>
          {typeof block.difficulty === 'number' && (
            <label className="ae-field ae-field--num">
              <span>难度值</span>
              <input type="number" min={0} max={99} value={block.difficulty} onChange={e => onChange({ ...block, difficulty: Math.max(0, Math.min(99, Number(e.target.value) || 0)) })} />
            </label>
          )}
        </div>
      )
    case 'deal_damage':
      return (
        <>
          <div className="ae-field-row">
            <label className="ae-field">
              <span>武器引用</span>
              <select
                value={block.useWeapon ?? ''}
                onChange={e => {
                  const nextWeapon = (e.target.value || null) as 'primary' | 'secondary' | null
                  const weaponDamage = nextWeapon === 'primary' ? character.primaryWeaponDamage : character.secondaryWeaponDamage
                  const parsed = nextWeapon ? parseWeaponFormula(weaponDamage) : null
                  const formula = parsed && parsed.kind !== 'error' ? parsed.normalized.replace(/\s+/g, '') : null
                  onChange({
                    ...block,
                    useWeapon: nextWeapon,
                    formula: diceFormulaValid(formula) ? formula : block.formula,
                  })
                }}
              >
                <option value="">自定义公式</option>
                <option value="primary">主手武器</option>
                <option value="secondary">副手武器</option>
              </select>
            </label>
            <label className="ae-field">
              <span>伤害公式</span>
              <input aria-label="伤害公式" value={block.formula} maxLength={80} placeholder="如 2d8+1d10+2（合并为一次伤害）" onChange={e => onChange({ ...block, formula: e.target.value })} />
            </label>
            <label className="ae-field">
              <span>伤害类型</span>
              <select value={block.damageType} onChange={e => onChange({ ...block, damageType: e.target.value as 'physical' | 'magic' })}>
                <option value="physical">物理</option>
                <option value="magic">魔法</option>
              </select>
            </label>
            <label className="ae-field">
              <span>骰数缩放</span>
              <select
                aria-label="骰数缩放"
                value={effectiveDamageScaleStat(block) ?? ''}
                onChange={e => {
                  const nextStat = (e.target.value || null) as DynamicStatRef | null
                  onChange({
                    ...block,
                    scaleByStat: nextStat ?? undefined,
                    scaleByProficiency: undefined,
                  })
                }}
              >
                <option value="">不缩放</option>
                <option value="proficiency">按熟练度（当前 {currentDynamicStatValue(character, 'proficiency')}）</option>
                <option value="spellcast">按施法属性{character.spellcastTrait ? `·${DYNAMIC_STATS.find(item => item.value === character.spellcastTrait)?.label ?? ''}` : ''}（当前 {currentDynamicStatValue(character, 'spellcast') >= 0 ? '+' : ''}{currentDynamicStatValue(character, 'spellcast')}）</option>
                {DYNAMIC_STATS.filter(s => s.value !== 'proficiency' && s.value !== 'spellcast').map(stat => {
                  const v = currentDynamicStatValue(character, stat.value)
                  return <option key={stat.value} value={stat.value}>按{stat.label}（当前 {v >= 0 ? '+' : ''}{v}）</option>
                })}
              </select>
            </label>
          </div>
          <div className="ae-check-row">
            <label className="ae-check">
              <input type="checkbox" checked={Boolean(block.bypassArmor)} onChange={e => onChange({ ...block, bypassArmor: e.target.checked })} />
              <span>直接伤害(无视护甲)</span>
            </label>
            <label className="ae-check">
              <input type="checkbox" checked={Boolean(block.halfDamage)} onChange={e => onChange({ ...block, halfDamage: e.target.checked })} />
              <span>半伤</span>
            </label>
            <label className="ae-check" title="多掷 1 枚伤害骰并去掉最小的一枚，例如 2d8 改为掷 3d8 去最小；混合骰按每种骰型分别应用">
              <input type="checkbox" checked={Boolean(block.dropLowest)} onChange={e => onChange({ ...block, dropLowest: e.target.checked || undefined })} />
              <span>额外掷1弃最小</span>
            </label>
            {betaEnabled && <><label className="ae-check" title="伤害骰自然掷出 1 时，该骰按 8 点伤害计算">
              <input type="checkbox" checked={Boolean(block.serrated)} onChange={e => onChange({ ...block, serrated: e.target.checked || undefined })} />
              <span>锯齿</span>
            </label>
            <label className="ae-check" title="伤害骰自然掷出最大值时，额外掷一枚同面数伤害骰；追加骰仍可触发">
              <input type="checkbox" checked={Boolean(block.brutal)} onChange={e => onChange({ ...block, brutal: e.target.checked || undefined })} />
              <span>残暴</span>
            </label></>}
          </div>
          {(block.conditionalBonuses?.length ?? 0) > 0 && <div className="ae-bonus-list">
            <strong>条件增伤（合并为同一次伤害，按每个目标单独判定）</strong>
            {block.conditionalBonuses!.map((bonus,index)=>{
              const condition=bonus.condition
              const mode=condition?.kind==='hp_check' ? condition.op==='not_full'?'not_full':'full' : condition?.kind==='has_status' ? condition.target==='self'?'self':condition.negated?'not_has_status':'has_status' : 'always'
              const update=(patch:typeof bonus)=>onChange({...block,conditionalBonuses:block.conditionalBonuses!.map((item,i)=>i===index?patch:item)})
              return <div className="ae-bonus-row" key={bonus.id}>
                <span>当</span>
                <select aria-label="增伤条件" value={mode} onChange={e=>{const selected=e.target.value;update({...bonus,condition:selected==='always'?undefined:selected==='full'||selected==='not_full'?{kind:'hp_check',target:'target',op:selected}:{kind:'has_status',target:selected==='self'?'self':'target',statusId:'vulnerable',negated:selected==='not_has_status'}})}}>
                  <option value="has_status">目标具有状态</option><option value="not_has_status">目标不具有状态</option><option value="self">自身具有状态</option><option value="full">目标生命已满</option><option value="not_full">目标生命未满</option><option value="always">总是</option>
                </select>
                {condition?.kind==='has_status' && <><select aria-label="增伤状态" value={['vulnerable','restrained','hidden'].includes(condition.statusId)?condition.statusId:'custom'} onChange={e=>update({...bonus,condition:{...condition,statusId:e.target.value==='custom'?'custom_status':e.target.value}})}><option value="vulnerable">脆弱</option><option value="restrained">束缚</option><option value="hidden">隐匿</option><option value="custom">自定义状态</option></select>{!['vulnerable','restrained','hidden'].includes(condition.statusId)&&<input aria-label="自定义状态" value={condition.statusId} onChange={e=>update({...bonus,condition:{...condition,statusId:e.target.value}})} />}</>}
                <span>额外</span><input aria-label="增伤公式" value={bonus.formula} onChange={e=>update({...bonus,formula:e.target.value})} />
                <label className="ae-check"><input type="checkbox" checked={effectiveDamageScaleStat(bonus) === 'proficiency'} onChange={e=>update({...bonus,scaleByStat:e.target.checked?'proficiency':undefined,scaleByProficiency:undefined})} />按熟练度</label>
                <button type="button" aria-label="删除条件增伤" onClick={()=>onChange({...block,conditionalBonuses:block.conditionalBonuses!.filter((_,i)=>i!==index)})}>×</button>
              </div>
            })}
          </div>}
          {(block.conditionalBonuses?.length ?? 0)<4 && <button type="button" className="ae-inline-add__btn" onClick={()=>onChange({...block,conditionalBonuses:[...(block.conditionalBonuses??[]),{id:newId('bonus'),condition:{kind:'has_status',target:'target',statusId:'vulnerable'},formula:'1d8'}]})}>{block.conditionalBonuses?.length?'+ 再添一条条件增伤':'+ 添加条件增伤'}</button>}
        </>
      )
    case 'modify_resource': {
      const isSlotResource = block.resource === 'hp' || block.resource === 'stress' || block.resource === 'armor'
      const normalizedMode: typeof block.mode = isSlotResource
        ? (block.mode === 'add' ? 'heal' : block.mode === 'subtract' ? 'mark' : block.mode)
        : (block.mode === 'heal' ? 'add' : block.mode === 'mark' ? 'subtract' : block.mode)
      return (
        <div className="ae-field-row">
          <label className="ae-field">
            <span>对象</span>
            <select value={block.target} onChange={e => onChange({ ...block, target: e.target.value as 'self' | 'targets' })}>
              <option value="self">自身</option>
              <option value="targets">已选目标</option>
            </select>
          </label>
          <label className="ae-field">
            <span>资源</span>
            <select
              value={block.resource}
              onChange={e => {
                const nextResource = e.target.value as typeof block.resource
                const nextIsSlot = nextResource === 'hp' || nextResource === 'stress' || nextResource === 'armor'
                const nextMode: typeof block.mode = nextIsSlot
                  ? (block.mode === 'add' ? 'heal' : block.mode === 'subtract' ? 'mark' : block.mode)
                  : (block.mode === 'heal' ? 'add' : block.mode === 'mark' ? 'subtract' : block.mode)
                onChange({
                  ...block,
                  resource: nextResource,
                  mode: nextMode,
                  indicatorName: nextResource === 'indicator' ? (block.indicatorName ?? '指示物') : undefined,
                })
              }}
            >
              <option value="hp">生命</option>
              <option value="stress">压力</option>
              <option value="armor">护甲</option>
              <option value="hope">希望</option>
              <option value="fear">恐惧</option>
              <option value="indicator">指示物</option>
            </select>
          </label>
          <label className="ae-field">
            <span>操作</span>
            <select value={normalizedMode} onChange={e => onChange({ ...block, mode: e.target.value as typeof block.mode })}>
              {isSlotResource ? (
                <>
                  <option value="mark">标记</option>
                  <option value="heal">恢复</option>
                </>
              ) : (
                <>
                  <option value="add">增加</option>
                  <option value="subtract">减少</option>
                </>
              )}
            </select>
          </label>
          {block.resource === 'indicator' && (
            <label className="ae-field">
              <span>指示物名</span>
              <input value={block.indicatorName ?? ''} maxLength={32} onChange={e => onChange({ ...block, indicatorName: e.target.value })} />
            </label>
          )}
          <DynamicIntInput label="数量" value={block.amount} onChange={amount=>onChange({...block,amount})} character={character} min={1} max={99} positive />
        </div>
      )
    }
    case 'apply_status': {
      const isPreset = BUILTIN_STATUS_PRESETS.some(p => p.statusId === block.statusId)
      const matchedDef = statusDefs?.find(d => d.id === block.statusId)
      const selectValue = isPreset || matchedDef ? block.statusId : '__custom__'
      return (
        <div className="ae-field-row">
          <label className="ae-field">
            <span>对象</span>
            <select value={block.target} onChange={e => onChange({ ...block, target: e.target.value as 'self' | 'targets' })}>
              <option value="targets">目标</option>
              <option value="self">自身</option>
            </select>
          </label>
          <label className="ae-field">
            <span>预设状态</span>
            <select
              value={selectValue}
              onChange={e => {
                const v = e.target.value
                if (v === '__custom__') {
                  onChange({ ...block, statusId: `custom_${Date.now().toString(36)}`, label: '自定义状态', effects: undefined })
                } else {
                  const preset = BUILTIN_STATUS_PRESETS.find(p => p.statusId === v)
                  if (preset) {
                    onChange({ ...block, statusId: preset.statusId, label: preset.label, polarity: preset.polarity, effects: preset.effects.map(ef => ({ ...ef })) })
                    return
                  }
                  const customDef = statusDefs?.find(d => d.id === v)
                  if (customDef) {
                    onChange({ ...block, statusId: customDef.id, label: customDef.name, polarity: customDef.polarity, expiresOn: clearOnToLegacyExpiry(customDef.clearOn), effects: undefined })
                  }
                }
              }}
            >
              {statusDefs && statusDefs.length > 0 && (
                <optgroup label="房间自定义状态">
                  {statusDefs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </optgroup>
              )}
              <optgroup label="内置标准状态">
                {BUILTIN_STATUS_PRESETS.map(p => <option key={p.statusId} value={p.statusId}>{p.label}</option>)}
              </optgroup>
              <option value="__custom__">+ 自定义标签</option>
            </select>
          </label>
          {!isPreset && !matchedDef && (
            <>
              <label className="ae-field">
                <span>标签名</span>
                <input value={block.label} maxLength={64} onChange={e => onChange({ ...block, label: e.target.value })} />
              </label>
              <label className="ae-field">
                <span>性质</span>
                <select value={block.polarity} onChange={e => onChange({ ...block, polarity: e.target.value as StatusPolarity })}>
                  {POLARITY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
            </>
          )}
          <DynamicIntInput label="层数" value={block.stacks ?? 1} onChange={stacks=>onChange({...block,stacks})} character={character} min={1} max={99} positive />
          {!matchedDef && (
            <label className="ae-field">
              <span>持续至</span>
              <select value={block.expiresOn} onChange={e => onChange({ ...block, expiresOn: e.target.value as StatusExpiry })}>
                {EXPIRY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          )}
          <label className="ae-field">
            <span>可见性</span>
            <select value={block.visibility ?? 'public'} onChange={e => onChange({ ...block, visibility: e.target.value as 'public' | 'gm_only' })}>
              <option value="public">公开</option>
              <option value="gm_only">仅 GM 可见</option>
            </select>
          </label>
        </div>
      )
    }
    case 'remove_status':
      return (
        <div className="ae-field-row">
          <label className="ae-field">
            <span>对象</span>
            <select value={block.target} onChange={e => onChange({ ...block, target: e.target.value as 'self' | 'targets' })}>
              <option value="targets">目标</option>
              <option value="self">自身</option>
            </select>
          </label>
          <label className="ae-field">
            <span>移除方式</span>
            <select
              value={block.clearPolarity ? `pol:${block.clearPolarity}` : block.statusId ?? 'vulnerable'}
              onChange={e => {
                const v = e.target.value
                if (v.startsWith('pol:')) onChange({ ...block, statusId: undefined, clearPolarity: v.slice(4) as StatusPolarity })
                else onChange({ ...block, clearPolarity: undefined, statusId: v })
              }}
            >
              {statusDefs && statusDefs.length > 0 && (
                <optgroup label="房间自定义状态">
                  {statusDefs.map(d => <option key={d.id} value={d.id}>指定：{d.name}</option>)}
                </optgroup>
              )}
              <optgroup label="内置标准状态">
                {BUILTIN_STATUS_PRESETS.map(p => <option key={p.statusId} value={p.statusId}>指定：{p.label}</option>)}
              </optgroup>
              <option value="pol:debuff">净化全部负面状态</option>
              <option value="pol:buff">驱散全部增益状态</option>
            </select>
          </label>
        </div>
      )
    case 'if_else':
      return (
        <div className="ae-cblock">
          <ConditionEditor condition={block.condition} statusDefs={statusDefs} onChange={condition => onChange({ ...block, condition })} />
          <div className={`ae-cblock__branch ae-cblock__branch--depth-${depth+1}`}>
            <button type="button" className="ae-cblock__label" aria-label={collapsedBranches.includes('then')?'展开分支':'收起分支'} onClick={()=>toggleBranch('then')}>{collapsedBranches.includes('then')?'▸':'▾'} 满足条件时执行 <small>{depth+1}层{depth+1===MAX_DEPTH?'·最深':''}</small></button>
            {collapsedBranches.includes('then') ? <div className="ae-branch-summary">{block.thenBlocks.length} 步：{block.thenBlocks.slice(0,2).map(item=>BLOCK_META_MAP[item.kind].label).join(' → ')}</div> :
            <BlockListEditor
              blocks={block.thenBlocks}
              container={{ kind: 'if_then', blockId: block.id }}
              depth={depth + 1}
              character={character}
              statusDefs={statusDefs}
              betaEnabled={betaEnabled}
              actionRange={actionRange}
              draggingBlockId={draggingBlockId}
              dropIndicator={dropIndicator}
              dragHandlers={dragHandlers}
              onManualRangeEdit={onManualRangeEdit}
              onChange={thenBlocks => onChange({ ...block, thenBlocks })}
            />}
          </div>
          {(block.elseBlocks?.length || showEmptyElse) ? <div className={`ae-cblock__branch ae-cblock__branch--depth-${depth+1} ae-cblock__branch--else`}>
            <button type="button" className="ae-cblock__label" aria-label={collapsedBranches.includes('else')?'展开分支':'收起分支'} onClick={()=>toggleBranch('else')}>{collapsedBranches.includes('else')?'▸':'▾'} 否则执行 <small>{depth+1}层{depth+1===MAX_DEPTH?'·最深':''}</small></button>
            {collapsedBranches.includes('else') ? <div className="ae-branch-summary">{block.elseBlocks?.length??0} 步：{(block.elseBlocks??[]).slice(0,2).map(item=>BLOCK_META_MAP[item.kind].label).join(' → ')}</div> :
            <BlockListEditor
              blocks={block.elseBlocks ?? []}
              container={{ kind: 'if_else', blockId: block.id }}
              depth={depth + 1}
              character={character}
              statusDefs={statusDefs}
              betaEnabled={betaEnabled}
              actionRange={actionRange}
              draggingBlockId={draggingBlockId}
              dropIndicator={dropIndicator}
              dragHandlers={dragHandlers}
              onManualRangeEdit={onManualRangeEdit}
              onChange={elseBlocks => onChange({ ...block, elseBlocks })}
            />}
          </div> : <button type="button" className="ae-inline-add__btn" onClick={()=>setShowEmptyElse(true)}>+ 添加否则分支</button>}
        </div>
      )
    case 'prompt_choice':
      return (
        <div className="ae-cblock">
          <div className="ae-field-row">
            <label className="ae-field ae-field--grow">
              <span>选择弹窗标题</span>
              <input value={block.title} maxLength={80} onChange={e => onChange({ ...block, title: e.target.value })} />
            </label>
            {block.options.length < 4 && (
              <button
                type="button"
                className="ae-btn-sm"
                onClick={() => onChange({ ...block, options: [...block.options, { id: newId('opt'), label: `选项 ${block.options.length + 1}`, blocks: [] }] })}
              >
                + 新增选项
              </button>
            )}
            <label className="ae-check"><input type="checkbox" checked={Boolean(block.skippable)} onChange={e=>onChange({...block,skippable:e.target.checked})} />允许跳过</label>
            {block.skippable && <label className="ae-field"><span>跳过按钮文案</span><input value={block.skipLabel??''} maxLength={32} placeholder="跳过" onChange={e=>onChange({...block,skipLabel:e.target.value||undefined})} /></label>}
          </div>
          {block.options.map((opt, idx) => (
            <div key={opt.id} className={`ae-cblock__branch ae-cblock__branch--depth-${depth+1}`}>
              <div className="ae-cblock__option-head">
                <button type="button" aria-label={collapsedBranches.includes(opt.id)?'展开分支':'收起分支'} onClick={()=>toggleBranch(opt.id)}>{collapsedBranches.includes(opt.id)?'▸':'▾'}</button>
                <input
                  value={opt.label}
                  maxLength={64}
                  aria-label={`选项 ${idx + 1} 名称`}
                  onChange={e => {
                    const next = [...block.options]
                    next[idx] = { ...opt, label: e.target.value }
                    onChange({ ...block, options: next })
                  }}
                />
                {block.options.length > (block.skippable ? 1 : 2) && (
                  <button
                    type="button"
                    className="ae-btn-sm is-danger"
                    onClick={() => onChange({ ...block, options: block.options.filter((_, i) => i !== idx) })}
                  >
                    删选项
                  </button>
                )}
              </div>
              {collapsedBranches.includes(opt.id) ? <div className="ae-branch-summary">{opt.blocks.length} 步：{opt.blocks.slice(0,2).map(item=>BLOCK_META_MAP[item.kind].label).join(' → ')}</div> :
              <BlockListEditor
                blocks={opt.blocks}
                container={{ kind: 'choice_option', blockId: block.id, optionId: opt.id }}
                depth={depth + 1}
                character={character}
                statusDefs={statusDefs}
                betaEnabled={betaEnabled}
                actionRange={actionRange}
                draggingBlockId={draggingBlockId}
                dropIndicator={dropIndicator}
                dragHandlers={dragHandlers}
                onManualRangeEdit={onManualRangeEdit}
                onChange={optBlocks => {
                  const next = [...block.options]
                  next[idx] = { ...opt, blocks: optBlocks }
                  onChange({ ...block, options: next })
                }}
              />}
            </div>
          ))}
        </div>
      )
    case 'move_token':
      return (
        <div className="ae-move-fields"><div className="ae-field-row">
          <label className="ae-field">
            <span>对象</span>
            <select value={block.target} onChange={e => {
              const nextTarget = e.target.value as 'self' | 'targets' | 'area'
              if (nextTarget === 'area') {
                onChange({ kind: 'move_token', id: block.id, target: 'area', direction: block.direction, range: defaultRangeForBlock('move_token_area', actionRange) as MoveRangeBand, faction: 'all', collision: block.collision, distanceMode: block.distanceMode, ...(block.distanceMode === 'to_range' ? { targetRange: block.targetRange ?? 'close' } : { cells: block.cells }) })
              } else if (nextTarget === 'self') {
                onChange({ kind: 'move_token', id: block.id, target: 'self', direction: 'pull', distanceMode: 'to_range', targetRange: 'melee', collision: block.collision })
              } else {
                onChange({ kind: 'move_token', id: block.id, target: 'targets', direction: block.direction, collision: block.collision, distanceMode: block.distanceMode, ...(block.distanceMode === 'to_range' ? { targetRange: block.targetRange ?? 'close' } : { cells: block.cells ?? 2 }) })
              }
            }}>
              <option value="targets">已选目标</option>
              <option value="area">范围内目标</option>
              <option value="self">自身</option>
            </select>
          </label>
          {block.target === 'area' && <label className="ae-field"><span>筛选范围</span><select value={block.range} onChange={e=>{onManualRangeEdit?.(block.id);onChange({...block,range:e.target.value as MoveRangeBand})}}>{RANGE_OPTIONS.filter(o=>['melee','very_close','close','far'].includes(o.value)).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>}
          <label className="ae-field">
            <span>方向</span>
            <select value={block.direction} onChange={e => onChange({ ...block, direction: e.target.value as 'knockback' | 'pull' })}>
              <option value="knockback">{block.target === 'self' ? '远离目标' : '击退 (远离)'}</option>
              <option value="pull">{block.target === 'self' ? '靠近目标' : '拉近'}</option>
            </select>
          </label>
          <div className="ae-field"><span>距离 <span className="ae-move-switch"><button type="button" className={block.distanceMode!=='to_range'?'is-active':''} onClick={()=>onChange({...block,distanceMode:'cells',cells:block.cells??2,targetRange:undefined})}>按格数</button><button type="button" className={block.distanceMode==='to_range'?'is-active':''} onClick={()=>onChange({...block,distanceMode:'to_range',cells:undefined,targetRange:block.direction==='pull'?'melee':block.target==='area'&&block.range==='close'?'far':'close'})}>至射程</button></span></span>{block.distanceMode==='to_range'?<select aria-label="移至射程" value={block.targetRange??'close'} onChange={e=>onChange({...block,targetRange:e.target.value as MoveRangeBand})}>{RANGE_OPTIONS.filter(o=>['melee','very_close','close','far'].includes(o.value)).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:<input aria-label="移动格数" type="number" min={1} max={30} value={block.cells??(block.target==='area'?'':2)} placeholder={block.target==='area'?'自动':''} onChange={e=>onChange({...block,cells:e.target.value?Math.max(1,Math.min(30,Number(e.target.value))):undefined})} />}</div>
        </div><div className="ae-field-row ae-move-fields__secondary">{block.target === 'area' && <label className="ae-field">
            <span>筛选阵营</span>
            <select value={block.faction ?? 'all'} onChange={e => onChange({ ...block, faction: e.target.value as 'all' | 'ally' | 'enemy' })}>
              <option value="all">所有</option>
              <option value="ally">盟友</option>
              <option value="enemy">敌人</option>
            </select>
          </label>}
          <label className="ae-field">
            <span>碰撞处理</span>
            <select value={block.collision ?? 'pass_through'} onChange={e => onChange({ ...block, collision: e.target.value as 'pass_through' | 'stop' })}>
              <option value="pass_through">穿过</option>
              <option value="stop">停止</option>
            </select>
          </label></div>{block.target==='area'&&block.distanceMode==='to_range'&&block.direction==='knockback'&&block.targetRange&&(['melee','very_close','close','far'].indexOf(block.targetRange)<=['melee','very_close','close','far'].indexOf(block.range))&&<small className="ae-move-hint">提示：已处于目标射程外的棋子不会被拉回</small>}</div>
      )
    case 'adjust_clock':
      return (
        <div className="ae-field-row">
          <label className="ae-field">
            <span>倒计时名称</span>
            <input value={block.clockName} maxLength={60} onChange={e => onChange({ ...block, clockName: e.target.value })} />
          </label>
          <label className="ae-field">
            <span>操作</span>
            <select value={block.mode} onChange={e => onChange({ ...block, mode: e.target.value as typeof block.mode })}>
              <option value="tick">推进/回退</option>
              <option value="create">创建倒计时</option>
              <option value="reset">重置倒计时</option>
              <option value="delete">删除倒计时</option>
            </select>
          </label>
          {block.mode === 'tick' && (
            <DynamicIntInput label="变化量" value={block.delta ?? 1} onChange={delta=>onChange({...block,delta})} character={character} min={-12} max={12} />
          )}
          {block.mode === 'create' && (
            <DynamicIntInput label="最大格数" value={block.max ?? 4} onChange={max=>onChange({...block,max})} character={character} min={2} max={12} positive />
          )}
        </div>
      )
    case 'broadcast_log':
      return (
        <div className="ae-field-row">
          <label className="ae-field">
            <span>标题 (可选)</span>
            <input value={block.title ?? ''} maxLength={80} placeholder="如 领域卡效果" onChange={e => onChange({ ...block, title: e.target.value || undefined })} />
          </label>
          <label className="ae-field ae-field--grow">
            <span>播报内容</span>
            <input value={block.text} maxLength={1000} onChange={e => onChange({ ...block, text: e.target.value })} />
          </label>
        </div>
      )
    case 'play_vfx': {
      const effect = VFX_BY_ID[block.fxId]
      const isDirectional = effect.spatial === 'line' || effect.spatial === 'cone'
      return <div className="ae-field-row">
        <label className="ae-field">
          <span>特效</span>
          <button type="button" className="ae-vfx-pick-btn" onClick={() => setVfxPickerOpen(true)}>
            <span className="ae-vfx-swatch" style={{ backgroundColor: block.color ?? effect.color }} aria-hidden="true" />
            <span>{effect.nameZh}</span>
          </button>
        </label>
        {isDirectional ? (
          <div className="ae-field">
            <span>播放方式</span>
            <span className="ae-vfx-direction">连线（自身 → 目标）</span>
          </div>
        ) : (
          <label className="ae-field">
            <span>播放方式</span>
            <select
              value={block.anchor === 'self' ? 'self' : 'selected_target'}
              onChange={event => {
                const anchor = event.target.value as 'self' | 'selected_target'
                onChange({ ...block, anchor, point: undefined, targetMode: undefined })
              }}
            >
              <option value="selected_target">目标</option>
              <option value="self">自身</option>
            </select>
          </label>
        )}
        {vfxPickerOpen && <Suspense fallback={null}><VfxPickerDialog mode="one_shot" value={{ fxId: block.fxId, color: block.color, scale: block.scale, speed: block.speed }} onChoose={(choice: VfxSelection) => {
          const spatial = VFX_BY_ID[choice.fxId].spatial
          const anchor = (spatial === 'line' || spatial === 'cone') ? 'line' : spatial === 'self' ? 'self' : 'selected_target'
          onChange({ ...block, ...choice, anchor, point: undefined, targetMode: undefined })
          setVfxPickerOpen(false)
        }} onClose={() => setVfxPickerOpen(false)} /></Suspense>}
      </div>
    }
  }
}

const NOOP_DRAG_HANDLERS: BlockDragHandlers = {
  onStartExistingDrag: () => undefined,
  onStartPaletteDrag: () => undefined,
  onDragOverBlock: () => undefined,
  onDropOnBlock: () => undefined,
  onDragOverContainer: () => undefined,
  onDragLeaveContainer: () => undefined,
  onDropOnContainer: () => undefined,
  onEndDrag: () => undefined,
}

const DUMMY_TRIGGER_CHARACTER: CharacterSummary = {
  name: '状态宿主',
  ruleSetId: 'daggerheart',
  generation: 1,
  position: 0,
  resources: { hope: 2, hopeMax: 6, hp: [false, false, false, false, false, false], stress: [false, false, false, false, false, false], armor: [false, false, false] },
  proficiency: 1,
  spellcastTrait: 'instinct',
  level: '1',
  profession: null,
  evasion: '10',
  armorValue: '3',
  minorThreshold: '7',
  majorThreshold: '14',
  attributes: { agility: '0', strength: '0', finesse: '0', instinct: '0', presence: '0', knowledge: '0' },
  primaryWeaponName: null,
  primaryWeaponTrait: null,
  primaryWeaponRange: null,
  primaryWeaponDamage: null,
  secondaryWeaponName: null,
  secondaryWeaponTrait: null,
  secondaryWeaponRange: null,
  secondaryWeaponDamage: null,
}

export function TriggerLeafBlockFields({
  block,
  onChange,
}: {
  block: StatusTriggerBlock
  onChange: (next: StatusTriggerBlock) => void
}) {
  return (
    <BlockFields
      block={block}
      depth={0}
      character={DUMMY_TRIGGER_CHARACTER}
      draggingBlockId={null}
      dropIndicator={null}
      dragHandlers={NOOP_DRAG_HANDLERS}
      onChange={next => onChange(next as StatusTriggerBlock)}
    />
  )
}
