import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent } from 'react'
import {
  BUILTIN_STATUS_PRESETS,
  MAX_DEPTH,
  PLAYER_ACTION_PRESETS,
  renderActionSummaryZh,
  validateActionPackJson,
  validateActionScript,
  type ActionBlock,
  type ActionCondition,
  type ActionRange,
  type ActionResourceKind,
  type ActionScript,
  type ActorStatus,
  type CharacterAttribute,
  type CharacterSummary,
  type RoomV2Model,
  type StatusExpiry,
  type StatusPolarity,
} from '@dhgc/shared/desktop'
import { runActionScript, type DryRunStep } from './action-runner'
import ActionDryRunMap from './ActionDryRunMap'
import {
  BLOCK_CATALOG,
  BLOCK_META_MAP,
  canDropBlock,
  cloneBlockDeep,
  computeDryRunPreview,
  containerTargetKey,
  createBlankAction,
  createDefaultBlock,
  createInitialSimTokens,
  createNextSimToken,
  defaultCondition,
  defaultRangeForBlock,
  DRY_RUN_GRID_SIZE,
  dryRunPreviewConfigKey,
  EXPIRY_OPTIONS,
  insertBlockInTree,
  instantiatePreset,
  moveBlockInTree,
  newId,
  parseDryRunPreviewConfigKey,
  POLARITY_OPTIONS,
  RANGE_LABELS,
  RANGE_OPTIONS,
  RESOURCE_OPTIONS,
  ROLL_TRAIT_OPTIONS,
  ROOT_CONTAINER_TARGET,
  simTokenActorKey,
  syncActionBlocksRange,
  TRAIT_OPTIONS,
  actionPrimaryRange,
  type BlockContainerTarget,
  type DragBlockSource,
  type SimToken,
} from './action-editor-helpers'
import './action-editor.css'

const MAX_EQUIPPED = 6
const MAX_ACTIONS = 24
const DRAFT_SAVE_DEBOUNCE_MS = 300
const EMPTY_STATUSES: ActorStatus[] = []
const PALETTE_GROUPS = (['blue', 'red', 'yellow', 'slate'] as const).map(cat => ({
  cat,
  items: BLOCK_CATALOG.filter(item => item.category === cat),
}))
const INLINE_PICKER_LEAF = BLOCK_CATALOG.filter(item => item.kind !== 'if_else' && item.kind !== 'prompt_choice')

function actionDraftStorageKey(roomCode: string, characterName: string): string {
  return `dhol-action-draft-${roomCode}-${encodeURIComponent(characterName)}`
}

function loadLocalActionDraft(key: string): ActionScript[] | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { actions?: unknown } | null
    if (!parsed || !Array.isArray(parsed.actions)) return null
    const validShape = parsed.actions.every(
      item =>
        item &&
        typeof item === 'object' &&
        typeof (item as ActionScript).id === 'string' &&
        typeof (item as ActionScript).name === 'string' &&
        Array.isArray((item as ActionScript).body)
    )
    return validShape ? (parsed.actions as ActionScript[]) : null
  } catch {
    return null
  }
}

const MOCK_TARGET_STATUS_OPTIONS: Array<{ statusId: 'vulnerable' | 'hidden'; label: string }> = [
  { statusId: 'vulnerable', label: '脆弱（打他优势）' },
  { statusId: 'hidden', label: '隐匿（打他劣势）' },
]

function extractWeaponFormula(raw: string | null | undefined): string | null {
  if (!raw) return null
  const cleaned = raw.replace(/^(?:敏捷|力量|灵巧|本能|风度|知识)\s*[：:]\s*/, '').trim()
  if (!cleaned) return null
  const match = /(\d*d(?:4|6|8|10|12|20|100)|\d{1,4})(?:\s*([+-])\s*(\d{1,3}))?/i.exec(cleaned)
  if (!match) return cleaned
  const diceOrNum = match[1].toLowerCase().startsWith('d') ? `1${match[1].toLowerCase()}` : match[1].toLowerCase()
  return match[2] && match[3] ? `${diceOrNum}${match[2]}${match[3]}` : diceOrNum
}

interface DropIndicatorState {
  containerKey: string
  index: number
  valid: boolean
  message?: string
}

interface BlockDragHandlers {
  onStartExistingDrag: (blockId: string, event: ReactDragEvent<HTMLElement>) => void
  onStartPaletteDrag: (blockKind: ActionBlock['kind'], event: ReactDragEvent<HTMLElement>) => void
  onDragOverBlock: (container: BlockContainerTarget, index: number, event: ReactDragEvent<HTMLElement>) => void
  onDropOnBlock: (container: BlockContainerTarget, index: number, event: ReactDragEvent<HTMLElement>) => void
  onDragOverContainer: (container: BlockContainerTarget, count: number, event: ReactDragEvent<HTMLElement>) => void
  onDragLeaveContainer: (container: BlockContainerTarget, event: ReactDragEvent<HTMLElement>) => void
  onDropOnContainer: (container: BlockContainerTarget, count: number, event: ReactDragEvent<HTMLElement>) => void
  onEndDrag: () => void
}

function DropPreviewLine({ lineKey }: { lineKey: string }) {
  return (
    <div className="ae-drop-line" aria-hidden="true" data-drop-line={lineKey}>
      <span className="ae-drop-line__anchor" />
    </div>
  )
}

const BlockListEditor = memo(function BlockListEditor({
  blocks,
  container,
  depth,
  character,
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
  actionRange?: ActionRange
  draggingBlockId: string | null
  dropIndicator: DropIndicatorState | null
  dragHandlers: BlockDragHandlers
  onManualRangeEdit?: (blockId: string) => void
  onChange: (next: ActionBlock[]) => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const containerKey = containerTargetKey(container)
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
            {showLineAt(index) && <DropPreviewLine lineKey={`${containerKey}:${index}`} />}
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
      {showLineAt(blocks.length) && <DropPreviewLine lineKey={`${containerKey}:${blocks.length}`} />}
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
              {(depth < MAX_DEPTH ? BLOCK_CATALOG : INLINE_PICKER_LEAF).map(item => (
                <button
                  key={item.kind}
                  type="button"
                  draggable
                  className={`ae-palette-chip ae-palette-chip--${item.category}`}
                  onClick={() => append(item.kind)}
                  onDragStart={e => dragHandlers.onStartPaletteDrag(item.kind, e)}
                  onDragEnd={dragHandlers.onEndDrag}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
})

const ActionSidebarCard = memo(function ActionSidebarCard({
  action,
  isSelected,
  equipped,
  equipDisabled,
  equipDisabledTitle,
  onSelect,
  onToggleEquip,
  onDuplicate,
  onDelete,
}: {
  action: ActionScript
  isSelected: boolean
  equipped: boolean
  equipDisabled: boolean
  equipDisabledTitle?: string
  onSelect: (id: string) => void
  onToggleEquip: (id: string, nextEquipped: boolean) => void
  onDuplicate: (id: string) => void
  onDelete: (id: string) => void
}) {
  const range = actionPrimaryRange(action)
  return (
    <li className={`ae-action-item ${isSelected ? 'is-selected' : ''}`} onClick={() => onSelect(action.id)}>
      <button
        type="button"
        className="ae-action-item__main"
        onClick={e => {
          e.stopPropagation()
          onSelect(action.id)
        }}
      >
        <span className="ae-action-item__name">{action.name}</span>
      </button>
      <div className="ae-action-item__meta">
        <span className="ae-action-item__tags">
          {action.groupName && <span className="ae-tag ae-tag--group">{action.groupName}</span>}
          {range && <span className="ae-tag">{RANGE_LABELS[range]}</span>}
        </span>
        <div className="ae-action-item__ops">
          {equipped ? (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation()
                onToggleEquip(action.id, false)
              }}
            >
              移回草稿
            </button>
          ) : (
            <button
              type="button"
              disabled={equipDisabled}
              title={equipDisabledTitle}
              onClick={e => {
                e.stopPropagation()
                onToggleEquip(action.id, true)
              }}
            >
              装配
            </button>
          )}
          <button
            type="button"
            onClick={e => {
              e.stopPropagation()
              onDuplicate(action.id)
            }}
          >
            复制
          </button>
          <button
            type="button"
            className="is-danger"
            onClick={e => {
              e.stopPropagation()
              onDelete(action.id)
            }}
          >
            删除
          </button>
        </div>
      </div>
    </li>
  )
})

const ActionSummaryCard = memo(function ActionSummaryCard({
  hasSelectedAction,
  validationError,
  summaryLines,
}: {
  hasSelectedAction: boolean
  validationError: string | null
  summaryLines: string[]
}) {
  return (
    <div className="ae-card">
      <div className="ae-card__head">
        <h3>中文转译</h3>
        {hasSelectedAction && (
          <span className={`ae-valid-pill ${validationError ? 'is-error' : 'is-ok'}`}>
            {validationError ? '校验异常' : '格式有效'}
          </span>
        )}
      </div>
      <div className="ae-card__body">
        {!hasSelectedAction ? (
          <p className="ae-muted">未选择行动</p>
        ) : (
          <>
            {validationError && <p className="ae-error-box" role="alert">{validationError}</p>}
            {summaryLines.length === 0 ? (
              <p className="ae-muted">当前行动尚未添加积木步骤。</p>
            ) : (
              <ol className="ae-summary-list">
                {summaryLines.map((line, idx) => <li key={idx}>{line}</li>)}
              </ol>
            )}
          </>
        )}
      </div>
    </div>
  )
})

function ConditionEditor({
  condition,
  onChange,
}: {
  condition: ActionCondition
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
            <span>状态 ID</span>
            <input value={condition.statusId} maxLength={64} onChange={e => onChange({ ...condition, statusId: e.target.value })} />
          </label>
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
            <select value={condition.op} onChange={e => onChange({ ...condition, op: e.target.value as 'gte_half' | 'full' | 'gte', value: e.target.value === 'gte' ? (condition.value ?? 1) : undefined })}>
              <option value="gte_half">剩余 ≥ 一半</option>
              <option value="full">满生命</option>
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
  actionRange?: ActionRange
  draggingBlockId: string | null
  dropIndicator: DropIndicatorState | null
  dragHandlers: BlockDragHandlers
  onManualRangeEdit?: (blockId: string) => void
  onChange: (next: ActionBlock) => void
}) {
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
          <label className="ae-field ae-field--num">
            <span>数量</span>
            <input type="number" min={1} max={99} value={block.amount} onChange={e => onChange({ ...block, amount: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })} />
          </label>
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
            <label className="ae-field ae-field--num">
              <span>上限</span>
              <input type="number" min={1} max={12} value={block.maxCount ?? 3} onChange={e => onChange({ ...block, maxCount: Math.max(1, Math.min(12, Number(e.target.value) || 1)) })} />
            </label>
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
          <label className="ae-field ae-field--num">
            <span>额外加值</span>
            <input type="number" min={-99} max={99} value={block.modifier ?? 0} onChange={e => onChange({ ...block, modifier: Math.max(-99, Math.min(99, Number(e.target.value) || 0)) })} />
          </label>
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
                  const weaponFormula =
                    nextWeapon === 'primary'
                      ? extractWeaponFormula(character.primaryWeaponDamage)
                      : nextWeapon === 'secondary'
                        ? extractWeaponFormula(character.secondaryWeaponDamage)
                        : null
                  onChange({
                    ...block,
                    useWeapon: nextWeapon,
                    formula: weaponFormula ?? block.formula,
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
              <input value={block.formula} maxLength={80} placeholder="如 1d8+2" onChange={e => onChange({ ...block, formula: e.target.value })} />
            </label>
            <label className="ae-field">
              <span>伤害类型</span>
              <select value={block.damageType} onChange={e => onChange({ ...block, damageType: e.target.value as 'physical' | 'magic' })}>
                <option value="physical">物理</option>
                <option value="magic">魔法</option>
              </select>
            </label>
          </div>
          <div className="ae-check-row">
            <label className="ae-check">
              <input type="checkbox" checked={Boolean(block.scaleByProficiency)} onChange={e => onChange({ ...block, scaleByProficiency: e.target.checked })} />
              <span>按熟练度缩放</span>
            </label>
            <label className="ae-check">
              <input type="checkbox" checked={Boolean(block.bypassArmor)} onChange={e => onChange({ ...block, bypassArmor: e.target.checked })} />
              <span>直接伤害(无视护甲)</span>
            </label>
            <label className="ae-check">
              <input type="checkbox" checked={Boolean(block.halfDamage)} onChange={e => onChange({ ...block, halfDamage: e.target.checked })} />
              <span>半伤</span>
            </label>
          </div>
        </>
      )
    case 'modify_resource':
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
            <span>操作</span>
            <select value={block.mode} onChange={e => onChange({ ...block, mode: e.target.value as typeof block.mode })}>
              <option value="heal">恢复 / 清除标记</option>
              <option value="mark">标记 / 消耗</option>
              <option value="add">增加</option>
              <option value="subtract">减少</option>
            </select>
          </label>
          <label className="ae-field">
            <span>资源</span>
            <select value={block.resource} onChange={e => onChange({ ...block, resource: e.target.value as typeof block.resource, indicatorName: e.target.value === 'indicator' ? (block.indicatorName ?? '指示物') : undefined })}>
              <option value="hp">生命</option>
              <option value="stress">压力</option>
              <option value="armor">护甲</option>
              <option value="hope">希望</option>
              <option value="fear">恐惧</option>
              <option value="indicator">指示物</option>
            </select>
          </label>
          {block.resource === 'indicator' && (
            <label className="ae-field">
              <span>指示物名</span>
              <input value={block.indicatorName ?? ''} maxLength={32} onChange={e => onChange({ ...block, indicatorName: e.target.value })} />
            </label>
          )}
          <label className="ae-field ae-field--num">
            <span>数量</span>
            <input type="number" min={1} max={99} value={block.amount} onChange={e => onChange({ ...block, amount: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })} />
          </label>
        </div>
      )
    case 'apply_status': {
      const isPreset = BUILTIN_STATUS_PRESETS.some(p => p.statusId === block.statusId)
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
              value={isPreset ? block.statusId : '__custom__'}
              onChange={e => {
                const v = e.target.value
                if (v === '__custom__') {
                  onChange({ ...block, statusId: `custom_${Date.now().toString(36)}`, label: '自定义状态', effects: undefined })
                } else {
                  const preset = BUILTIN_STATUS_PRESETS.find(p => p.statusId === v)
                  if (preset) onChange({ ...block, statusId: preset.statusId, label: preset.label, polarity: preset.polarity, effects: preset.effects.map(ef => ({ ...ef })) })
                }
              }}
            >
              {BUILTIN_STATUS_PRESETS.map(p => <option key={p.statusId} value={p.statusId}>{p.label}</option>)}
              <option value="__custom__">+ 自定义标签</option>
            </select>
          </label>
          {!isPreset && (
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
          <label className="ae-field ae-field--num">
            <span>层数</span>
            <input type="number" min={1} max={99} value={block.stacks ?? 1} onChange={e => onChange({ ...block, stacks: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })} />
          </label>
          <label className="ae-field">
            <span>持续至</span>
            <select value={block.expiresOn} onChange={e => onChange({ ...block, expiresOn: e.target.value as StatusExpiry })}>
              {EXPIRY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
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
              {BUILTIN_STATUS_PRESETS.map(p => <option key={p.statusId} value={p.statusId}>指定：{p.label}</option>)}
              <option value="pol:debuff">净化全部负面状态</option>
              <option value="pol:buff">驱散全部增益状态</option>
            </select>
          </label>
        </div>
      )
    case 'if_else':
      return (
        <div className="ae-cblock">
          <ConditionEditor condition={block.condition} onChange={condition => onChange({ ...block, condition })} />
          <div className="ae-cblock__branch">
            <div className="ae-cblock__label">满足条件时执行</div>
            <BlockListEditor
              blocks={block.thenBlocks}
              container={{ kind: 'if_then', blockId: block.id }}
              depth={depth + 1}
              character={character}
              actionRange={actionRange}
              draggingBlockId={draggingBlockId}
              dropIndicator={dropIndicator}
              dragHandlers={dragHandlers}
              onManualRangeEdit={onManualRangeEdit}
              onChange={thenBlocks => onChange({ ...block, thenBlocks })}
            />
          </div>
          <div className="ae-cblock__branch">
            <div className="ae-cblock__label">否则执行（可选）</div>
            <BlockListEditor
              blocks={block.elseBlocks ?? []}
              container={{ kind: 'if_else', blockId: block.id }}
              depth={depth + 1}
              character={character}
              actionRange={actionRange}
              draggingBlockId={draggingBlockId}
              dropIndicator={dropIndicator}
              dragHandlers={dragHandlers}
              onManualRangeEdit={onManualRangeEdit}
              onChange={elseBlocks => onChange({ ...block, elseBlocks })}
            />
          </div>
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
          </div>
          {block.options.map((opt, idx) => (
            <div key={opt.id} className="ae-cblock__branch">
              <div className="ae-cblock__option-head">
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
                {block.options.length > 2 && (
                  <button
                    type="button"
                    className="ae-btn-sm is-danger"
                    onClick={() => onChange({ ...block, options: block.options.filter((_, i) => i !== idx) })}
                  >
                    删选项
                  </button>
                )}
              </div>
              <BlockListEditor
                blocks={opt.blocks}
                container={{ kind: 'choice_option', blockId: block.id, optionId: opt.id }}
                depth={depth + 1}
                character={character}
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
              />
            </div>
          ))}
        </div>
      )
    case 'move_token':
      return (
        <div className="ae-field-row">
          <label className="ae-field">
            <span>目标对象</span>
            <select value={block.target} onChange={e => onChange(e.target.value === 'area'
              ? { kind: 'move_token', id: block.id, target: 'area', direction: block.direction, range: defaultRangeForBlock('move_token_area', actionRange), faction: 'all', collision: 'pass_through' }
              : { kind: 'move_token', id: block.id, target: 'targets', direction: block.direction, cells: block.cells ?? 2 })}>
              <option value="targets">已选目标</option>
              <option value="area">范围内目标</option>
            </select>
          </label>
          <label className="ae-field">
            <span>方向</span>
            <select value={block.direction} onChange={e => onChange({ ...block, direction: e.target.value as 'knockback' | 'pull' })}>
              <option value="knockback">击退 (远离)</option>
              <option value="pull">拉近</option>
            </select>
          </label>
          {block.target === 'targets' && <label className="ae-field ae-field--num">
            <span>格数</span>
            <input type="number" min={1} max={30} value={block.cells} onChange={e => onChange({ ...block, cells: Math.max(1, Math.min(30, Number(e.target.value) || 1)) })} />
          </label>}
          {block.target === 'area' && <label className="ae-field">
            <span>范围</span>
            <select
              value={block.range}
              onChange={e => {
                onManualRangeEdit?.(block.id)
                onChange({ ...block, range: e.target.value as typeof block.range })
              }}
            >
              {RANGE_OPTIONS.filter(o => o.value !== 'self').map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>}
          {block.target === 'area' && <label className="ae-field">
            <span>目标类型</span>
            <select value={block.faction ?? 'all'} onChange={e => onChange({ ...block, faction: e.target.value as 'all' | 'ally' | 'enemy' })}>
              <option value="all">所有</option>
              <option value="ally">盟友</option>
              <option value="enemy">敌人</option>
            </select>
          </label>}
          {block.target === 'area' && <label className="ae-field">
            <span>碰撞</span>
            <select value={block.collision ?? 'pass_through'} onChange={e => onChange({ ...block, collision: e.target.value as 'pass_through' | 'stop' })}>
              <option value="pass_through">穿过</option>
              <option value="stop">停止</option>
            </select>
          </label>}
        </div>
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
            <label className="ae-field ae-field--num">
              <span>变化量</span>
              <input type="number" min={-12} max={12} value={block.delta ?? 1} onChange={e => onChange({ ...block, delta: Math.max(-12, Math.min(12, Number(e.target.value) || 0)) })} />
            </label>
          )}
          {block.mode === 'create' && (
            <label className="ae-field ae-field--num">
              <span>最大格数</span>
              <input type="number" min={2} max={12} value={block.max ?? 4} onChange={e => onChange({ ...block, max: Math.max(2, Math.min(12, Number(e.target.value) || 4)) })} />
            </label>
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
  }
}

export default function ActionEditorDialog({
  character,
  initialActions,
  room,
  ready,
  onSave,
  onClose,
}: {
  character: CharacterSummary
  initialActions: ActionScript[]
  room: RoomV2Model
  ready: boolean
  onSave: (actions: ActionScript[]) => void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialogRef.current
    if (node && typeof node.showModal === 'function' && !node.open) node.showModal()
    return () => { if (node?.open) node.close() }
  }, [])

  const roomCode = room.inviteCode || room.roomId
  const draftKey = useMemo(() => actionDraftStorageKey(roomCode, character.name), [roomCode, character.name])
  const initialSerialized = useMemo(() => JSON.stringify(initialActions), [initialActions])
  const [initialRecovery] = useState(() => {
    const local = loadLocalActionDraft(draftKey)
    if (local && JSON.stringify(local) !== initialSerialized) {
      return { actions: local, restored: true }
    }
    try { localStorage.removeItem(draftKey) } catch { /* storage may be unavailable */ }
    return { actions: structuredClone(initialActions), restored: false }
  })

  const [actions, setActions] = useState<ActionScript[]>(initialRecovery.actions)
  const [selectedId, setSelectedId] = useState<string | null>(() => initialRecovery.actions[0]?.id ?? null)
  const [presetOpen, setPresetOpen] = useState(false)
  const [jsonModalOpen, setJsonModalOpen] = useState(false)
  const [jsonText, setJsonText] = useState('')
  const [jsonError, setJsonError] = useState('')
  const [saveMessage, setSaveMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    initialRecovery.restored ? { kind: 'ok', text: '已自动恢复本地未同步草稿' } : null
  )
  const [mobileTab, setMobileTab] = useState<'editor' | 'preview'>('editor')
  const [manualRangeBlocks, setManualRangeBlocks] = useState<Set<string>>(() => new Set())

  const latestActionsRef = useRef(actions)
  const selectedIdRef = useRef(selectedId)
  const draftKeyRef = useRef(draftKey)
  const initialSerializedRef = useRef(initialSerialized)
  const lastSyncedActionsRef = useRef<ActionScript[]>(initialRecovery.actions)
  const draftTimerRef = useRef<number | null>(null)
  const hasPendingDraftWriteRef = useRef(false)
  const skipUnmountFlushRef = useRef(false)
  const equippedCountRef = useRef(0)

  useEffect(() => {
    latestActionsRef.current = actions
    selectedIdRef.current = selectedId
    draftKeyRef.current = draftKey
    initialSerializedRef.current = initialSerialized
  }, [actions, selectedId, draftKey, initialSerialized])

  const clearDraftTimer = useCallback(() => {
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current)
      draftTimerRef.current = null
    }
  }, [])

  const writeDraftNow = useCallback((targetActions: ActionScript[], key: string, baselineSerialized: string) => {
    try {
      if (JSON.stringify(targetActions) === baselineSerialized) {
        localStorage.removeItem(key)
      } else {
        localStorage.setItem(key, JSON.stringify({ actions: targetActions, updatedAt: Date.now() }))
      }
    } catch { /* storage may be unavailable */ }
  }, [])

  const flushDraftNow = useCallback(() => {
    if (!hasPendingDraftWriteRef.current) return
    clearDraftTimer()
    hasPendingDraftWriteRef.current = false
    writeDraftNow(latestActionsRef.current, draftKeyRef.current, initialSerializedRef.current)
  }, [clearDraftTimer, writeDraftNow])

  useEffect(() => {
    if (actions === lastSyncedActionsRef.current) return
    lastSyncedActionsRef.current = actions
    hasPendingDraftWriteRef.current = true
    clearDraftTimer()
    draftTimerRef.current = window.setTimeout(() => {
      draftTimerRef.current = null
      hasPendingDraftWriteRef.current = false
      writeDraftNow(latestActionsRef.current, draftKeyRef.current, initialSerializedRef.current)
    }, DRAFT_SAVE_DEBOUNCE_MS)
  }, [actions, clearDraftTimer, writeDraftNow])

  useEffect(() => () => {
    clearDraftTimer()
    if (!skipUnmountFlushRef.current && hasPendingDraftWriteRef.current) {
      hasPendingDraftWriteRef.current = false
      writeDraftNow(latestActionsRef.current, draftKeyRef.current, initialSerializedRef.current)
    }
  }, [clearDraftTimer, writeDraftNow])

  // Dry-run mock target & 7x7 minimap state
  const [mockDefense, setMockDefense] = useState(12)
  const [mockMajor, setMockMajor] = useState(7)
  const [mockSevere, setMockSevere] = useState(14)
  const [mockStatusIds, setMockStatusIds] = useState<string[]>([])
  const [dryTrace, setDryTrace] = useState<DryRunStep[] | null>(null)
  const [dryError, setDryError] = useState<string | null>(null)
  const [dryRunning, setDryRunning] = useState(false)
  const [simTokens, setSimTokens] = useState<SimToken[]>(() => createInitialSimTokens(character.name))
  const [primaryTargetId, setPrimaryTargetId] = useState('sim-enemy-1')
  const [simStatuses, setSimStatuses] = useState<ActorStatus[]>([])
  const [hasRunSim, setHasRunSim] = useState(false)
  const [sandboxOpen, setSandboxOpen] = useState(false)

  const markManualRange = useCallback((blockId: string) => {
    setManualRangeBlocks(prev => {
      if (prev.has(blockId)) return prev
      const next = new Set(prev)
      next.add(blockId)
      return next
    })
  }, [])

  const equippedActions = useMemo(() => actions.filter(a => a.equipped), [actions])
  const draftActions = useMemo(() => actions.filter(a => !a.equipped), [actions])
  const selectedAction = useMemo(() => actions.find(a => a.id === selectedId) ?? null, [actions, selectedId])

  const [dragSource, setDragSource] = useState<DragBlockSource | null>(null)
  const [dropIndicator, setDropIndicator] = useState<DropIndicatorState | null>(null)
  const dragSourceRef = useRef<DragBlockSource | null>(null)
  const dropIndicatorRef = useRef<DropIndicatorState | null>(null)
  const selectedBodyRef = useRef<ActionBlock[]>([])
  const simTokensRef = useRef(simTokens)

  useEffect(() => {
    equippedCountRef.current = equippedActions.length
    selectedBodyRef.current = selectedAction?.body ?? []
    simTokensRef.current = simTokens
  }, [equippedActions.length, selectedAction, simTokens])

  const updateSelected = useCallback((updater: (current: ActionScript) => ActionScript) => {
    const id = selectedIdRef.current
    if (!id) return
    setActions(prev => prev.map(a => (a.id === id ? updater(a) : a)))
    setSaveMessage(null)
  }, [])

  const updateDropIndicator = useCallback((next: DropIndicatorState | null) => {
    const prev = dropIndicatorRef.current
    if (
      prev?.containerKey === next?.containerKey &&
      prev?.index === next?.index &&
      prev?.valid === next?.valid &&
      prev?.message === next?.message
    ) {
      return
    }
    dropIndicatorRef.current = next
    setDropIndicator(next)
  }, [])

  const clearDragState = useCallback(() => {
    dragSourceRef.current = null
    dropIndicatorRef.current = null
    setDragSource(null)
    setDropIndicator(null)
  }, [])

  const resolveDragSource = useCallback((event?: ReactDragEvent<HTMLElement>): DragBlockSource | null => {
    if (dragSourceRef.current) return dragSourceRef.current
    const raw = event?.dataTransfer?.getData('application/x-dhol-block')
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as DragBlockSource
        if (parsed && (parsed.kind === 'existing' || parsed.kind === 'palette')) return parsed
      } catch { /* ignore invalid payload */ }
    }
    return null
  }, [])

  const computeDropIndicator = useCallback((
    container: BlockContainerTarget,
    insertIndex: number,
    source: DragBlockSource
  ): DropIndicatorState => {
    const containerKey = containerTargetKey(container)
    const check = canDropBlock(selectedBodyRef.current, source, container)
    if (!check.ok) {
      return { containerKey, index: insertIndex, valid: false, message: check.message }
    }
    return { containerKey, index: insertIndex, valid: true }
  }, [])

  const commitDrop = useCallback((
    container: BlockContainerTarget,
    insertIndex: number,
    event: ReactDragEvent<HTMLElement>
  ) => {
    event.preventDefault()
    event.stopPropagation()
    const source = resolveDragSource(event)
    clearDragState()
    if (!source) return
    const check = canDropBlock(selectedBodyRef.current, source, container)
    if (!check.ok) {
      setSaveMessage({ kind: 'error', text: check.message })
      return
    }
    if (source.kind === 'existing') {
      updateSelected(a => ({ ...a, body: moveBlockInTree(a.body, source.blockId, container, insertIndex) }))
    } else {
      updateSelected(a => ({
        ...a,
        body: insertBlockInTree(a.body, createDefaultBlock(source.blockKind, a.range), container, insertIndex),
      }))
    }
  }, [clearDragState, resolveDragSource, updateSelected])

  const dragHandlers = useMemo<BlockDragHandlers>(() => ({
    onStartExistingDrag(blockId, event) {
      event.stopPropagation()
      const source: DragBlockSource = { kind: 'existing', blockId }
      dragSourceRef.current = source
      setDragSource(source)
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('application/x-dhol-block', JSON.stringify(source))
        event.dataTransfer.setData('text/plain', blockId)
      }
    },
    onStartPaletteDrag(blockKind, event) {
      event.stopPropagation()
      const source: DragBlockSource = { kind: 'palette', blockKind }
      dragSourceRef.current = source
      setDragSource(source)
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'copyMove'
        event.dataTransfer.setData('application/x-dhol-block', JSON.stringify(source))
        event.dataTransfer.setData('text/plain', blockKind)
      }
    },
    onDragOverBlock(container, index, event) {
      event.preventDefault()
      event.stopPropagation()
      const source = resolveDragSource(event)
      if (!source) return
      const rect = event.currentTarget.getBoundingClientRect()
      const insertIndex = rect.height > 0 && event.clientY < rect.top + rect.height / 2 ? index : index + 1
      const next = computeDropIndicator(container, insertIndex, source)
      if (event.dataTransfer) event.dataTransfer.dropEffect = next.valid ? 'move' : 'none'
      updateDropIndicator(next)
    },
    onDropOnBlock(container, index, event) {
      const rect = event.currentTarget.getBoundingClientRect()
      const containerKey = containerTargetKey(container)
      const insertIndex = rect.height > 0
        ? (event.clientY < rect.top + rect.height / 2 ? index : index + 1)
        : (dropIndicatorRef.current?.containerKey === containerKey ? dropIndicatorRef.current.index : index + 1)
      commitDrop(container, insertIndex, event)
    },
    onDragOverContainer(container, count, event) {
      event.preventDefault()
      event.stopPropagation()
      const source = resolveDragSource(event)
      if (!source) return
      const next = computeDropIndicator(container, count, source)
      if (event.dataTransfer) event.dataTransfer.dropEffect = next.valid ? 'move' : 'none'
      updateDropIndicator(next)
    },
    onDragLeaveContainer(container, event) {
      const related = event.relatedTarget as Node | null
      if (related && event.currentTarget.contains(related)) return
      if (dropIndicatorRef.current?.containerKey === containerTargetKey(container)) {
        updateDropIndicator(null)
      }
    },
    onDropOnContainer(container, count, event) {
      const containerKey = containerTargetKey(container)
      const insertIndex = dropIndicatorRef.current?.containerKey === containerKey
        ? dropIndicatorRef.current.index
        : count
      commitDrop(container, insertIndex, event)
    },
    onEndDrag() {
      clearDragState()
    },
  }), [clearDragState, commitDrop, computeDropIndicator, resolveDragSource, updateDropIndicator])

  const handleBodyChange = useCallback((body: ActionBlock[]) => {
    updateSelected(a => ({ ...a, body }))
  }, [updateSelected])

  const handleSelectAction = useCallback((id: string) => {
    setSelectedId(id)
  }, [])

  const addBlank = () => {
    if (actions.length >= MAX_ACTIONS) {
      setSaveMessage({ kind: 'error', text: `最多只能保存 ${MAX_ACTIONS} 个行动` })
      return
    }
    const created = createBlankAction(false)
    setActions(prev => [...prev, created])
    setSelectedId(created.id)
    setSaveMessage(null)
  }

  const addFromPreset = (preset: ActionScript) => {
    if (actions.length >= MAX_ACTIONS) {
      setSaveMessage({ kind: 'error', text: `最多只能保存 ${MAX_ACTIONS} 个行动` })
      return
    }
    const created = instantiatePreset(preset, false)
    setActions(prev => [...prev, created])
    setSelectedId(created.id)
    setPresetOpen(false)
    setSaveMessage(null)
  }

  const toggleEquip = useCallback((id: string, nextEquipped: boolean) => {
    if (nextEquipped && equippedCountRef.current >= MAX_EQUIPPED) {
      setSaveMessage({ kind: 'error', text: `装配区最多可装配 ${MAX_EQUIPPED} 个行动` })
      return
    }
    setActions(prev => prev.map(a => (a.id === id ? { ...a, equipped: nextEquipped } : a)))
    setSaveMessage(null)
  }, [])

  const duplicateAction = useCallback((id: string) => {
    const currentActions = latestActionsRef.current
    if (currentActions.length >= MAX_ACTIONS) {
      setSaveMessage({ kind: 'error', text: `最多只能保存 ${MAX_ACTIONS} 个行动` })
      return
    }
    const target = currentActions.find(a => a.id === id)
    if (!target) return
    const copy = instantiatePreset(target, false)
    copy.name = `${target.name} 副本`.slice(0, 48)
    setActions(prev => [...prev, copy])
    setSelectedId(copy.id)
    setSaveMessage(null)
  }, [])

  const deleteAction = useCallback((id: string) => {
    setActions(prev => {
      const next = prev.filter(a => a.id !== id)
      if (selectedIdRef.current === id) setSelectedId(next[0]?.id ?? null)
      return next
    })
    setSaveMessage(null)
  }, [])

  const validationError = useMemo(() => {
    if (!selectedAction) return null
    try {
      validateActionScript(selectedAction)
      return null
    } catch (err) {
      return err instanceof Error ? err.message : '行动配置校验未通过'
    }
  }, [selectedAction])

  const summaryLines = useMemo(() => {
    if (!selectedAction) return []
    return renderActionSummaryZh(selectedAction)
  }, [selectedAction])

  const hasUnsyncedChanges = useMemo(
    () => JSON.stringify(actions) !== initialSerialized,
    [actions, initialSerialized]
  )

  const handleSaveAndClose = () => {
    if (!hasUnsyncedChanges) {
      clearDraftTimer()
      hasPendingDraftWriteRef.current = false
      skipUnmountFlushRef.current = true
      try { localStorage.removeItem(draftKey) } catch { /* ignore */ }
      onClose()
      return
    }
    if (!ready) {
      flushDraftNow()
      onClose()
      return
    }
    try {
      const validated = validateActionPackJson(actions)
      if (validated.filter(a => a.equipped).length > MAX_EQUIPPED) {
        setSaveMessage({ kind: 'error', text: `装配区最多可装配 ${MAX_EQUIPPED} 个行动` })
        return
      }
      onSave(validated)
      clearDraftTimer()
      hasPendingDraftWriteRef.current = false
      skipUnmountFlushRef.current = true
      try { localStorage.removeItem(draftKey) } catch { /* ignore */ }
      onClose()
    } catch (err) {
      setSaveMessage({ kind: 'error', text: `校验失败：${err instanceof Error ? err.message : '请检查行动配置'}` })
    }
  }

  const mockTargetStatuses = useMemo<ActorStatus[]>(() => {
    if (mockStatusIds.length === 0) return EMPTY_STATUSES
    const primary = simTokens.find(t => t.id === primaryTargetId)
    const actorKey = primary?.binding?.kind === 'character'
      ? (`pc:${primary.binding.characterName}` as const)
      : (`enemy:${primary?.binding?.kind === 'enemy' ? primary.binding.enemyId : primaryTargetId}` as const)
    return mockStatusIds.flatMap(statusId => {
      const preset = BUILTIN_STATUS_PRESETS.find(p => p.statusId === statusId)
      if (!preset) return []
      return [{
        id: `mock-${statusId}`,
        actorKey,
        statusId: preset.statusId,
        label: preset.label,
        polarity: preset.polarity,
        stacks: 1,
        visibility: 'public' as const,
        expiresOn: 'manual' as const,
        effects: preset.effects.map(e => ({ ...e })),
      }]
    })
  }, [mockStatusIds, primaryTargetId, simTokens])

  const displayedSimStatuses = hasRunSim ? simStatuses : mockTargetStatuses
  const previewConfigKey = useMemo(() => dryRunPreviewConfigKey(selectedAction), [selectedAction])
  const previewConfig = useMemo(() => parseDryRunPreviewConfigKey(previewConfigKey), [previewConfigKey])

  const handleSelectSimToken = useCallback((tokenId: string) => {
    setPrimaryTargetId(prev => (prev === tokenId ? '' : tokenId))
  }, [])

  const handleMoveSimToken = useCallback((tokenId: string, x: number, y: number) => {
    setSimTokens(prev => prev.map(t => (t.id === tokenId ? { ...t, x, y } : t)))
  }, [])

  const handleAddSimEnemy = useCallback(() => {
    setSimTokens(prev => {
      const next = createNextSimToken(prev, 'enemy')
      return next ? [...prev, next] : prev
    })
  }, [])

  const handleAddSimAlly = useCallback(() => {
    setSimTokens(prev => {
      const next = createNextSimToken(prev, 'ally')
      return next ? [...prev, next] : prev
    })
  }, [])

  const handleRemoveSimToken = useCallback((tokenId: string) => {
    const target = simTokensRef.current.find(t => t.id === tokenId)
    if (!target || target.role === 'caster') return
    const removedKey = simTokenActorKey(target)
    setSimTokens(prev => prev.filter(t => t.id !== tokenId))
    setSimStatuses(prev => prev.filter(s => s.actorKey !== removedKey))
    setPrimaryTargetId(prev => (prev === tokenId ? '' : prev))
  }, [])

  const handleResetSim = useCallback(() => {
    setSimTokens(createInitialSimTokens(character.name))
    setPrimaryTargetId('sim-enemy-1')
    setSimStatuses(EMPTY_STATUSES)
    setHasRunSim(false)
  }, [character.name])

  const handleDryRun = async () => {
    if (!selectedAction) return
    setDryRunning(true)
    setDryError(null)
    try {
      const preview = computeDryRunPreview(selectedAction, simTokens, primaryTargetId)
      const simTargets = preview.resolvedTargets.map(token => ({
        name: token.name,
        actor: token.binding?.kind === 'character'
          ? { kind: 'character' as const, name: token.binding.characterName, generation: 1, tokenId: token.id }
          : { kind: 'enemy' as const, instanceId: token.binding?.kind === 'enemy' ? token.binding.enemyId : token.id, enemyName: token.name, tokenId: token.id },
        defense: mockDefense,
        thresholdMajor: mockMajor,
        thresholdSevere: mockSevere,
      }))
      const simRoom: RoomV2Model = {
        ...room,
        statuses: displayedSimStatuses,
        map: { tokens: simTokens.map(t => ({ ...t })), strokes: [] },
      }
      const result = await runActionScript({
        mode: 'dry_run',
        script: selectedAction,
        actor: { kind: 'character', name: character.name, generation: character.generation, tokenId: 'sim-caster' },
        room: simRoom,
        targets: simTargets,
        mockTarget: { name: '模拟目标', defense: mockDefense, thresholdMajor: mockMajor, thresholdSevere: mockSevere },
        mapSize: DRY_RUN_GRID_SIZE,
      })
      setDryTrace(result.trace)
      if (result.mapTokens) {
        setSimTokens(prev => prev.map(token => {
          const next = result.mapTokens!.find(item => item.id === token.id)
          return next ? { ...token, x: next.x, y: next.y } : token
        }))
      }
      setSimStatuses(result.statuses)
      setHasRunSim(true)
    } catch (err) {
      setDryTrace(null)
      setDryError(err instanceof Error ? err.message : '模拟运行失败')
    } finally {
      setDryRunning(false)
    }
  }

  const openJsonModal = () => {
    setJsonText(JSON.stringify(actions, null, 2))
    setJsonError('')
    setJsonModalOpen(true)
  }

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonText)
      const validated = validateActionPackJson(parsed)
      if (validated.filter(a => a.equipped).length > MAX_EQUIPPED) {
        setJsonError(`装配区行动超过上限（最多 ${MAX_EQUIPPED} 个）`)
        return
      }
      setActions(validated)
      setSelectedId(validated[0]?.id ?? null)
      setJsonModalOpen(false)
      setSaveMessage({ kind: 'ok', text: `已导入 ${validated.length} 个行动（关闭时将自动保存同步）` })
    } catch (err) {
      setJsonError(`JSON 校验失败：${err instanceof Error ? err.message : '格式无效'}`)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="ae-dialog"
      aria-labelledby="ae-dialog-title"
      onCancel={e => { e.preventDefault(); handleSaveAndClose() }}
    >
      <header className="ae-header">
        <div className="ae-header__title">
          <h2 id="ae-dialog-title">{character.name} · 行动编辑器</h2>
        </div>
        <div className="ae-header__actions">
          {saveMessage && (
            <span className={`ae-save-msg ae-save-msg--${saveMessage.kind}`} role="status">
              {saveMessage.text}
            </span>
          )}
          <button
            type="button"
            className="ae-btn ae-btn--primary"
            disabled={hasUnsyncedChanges && !ready}
            title={hasUnsyncedChanges && !ready ? '连接未就绪，改动已暂存本地' : undefined}
            onClick={handleSaveAndClose}
          >
            保存并关闭
          </button>
          <button type="button" className="ae-btn" aria-label="保存并关闭行动编辑器" onClick={handleSaveAndClose}>
            ✕
          </button>
        </div>
      </header>

      <div className="ae-mobile-tabs" role="tablist" aria-label="编辑器视图切换">
        <button type="button" role="tab" aria-selected={mobileTab === 'editor'} className={mobileTab === 'editor' ? 'is-active' : ''} onClick={() => setMobileTab('editor')}>
          编辑流程
        </button>
        <button type="button" role="tab" aria-selected={mobileTab === 'preview'} className={mobileTab === 'preview' ? 'is-active' : ''} onClick={() => setMobileTab('preview')}>
          中文转译与模拟运行
        </button>
      </div>

      <div className={`ae-body ae-body--tab-${mobileTab}`}>
        {/* 左侧栏：装配区 + 草稿区 */}
        <aside className="ae-sidebar">
          <div className="ae-sidebar__tools">
            <button type="button" className="ae-btn ae-btn--primary" onClick={addBlank}>+ 空白行动</button>
            <div className="ae-preset-wrap">
              <button type="button" className="ae-btn" aria-expanded={presetOpen} onClick={() => setPresetOpen(o => !o)}>
                从模板新建 ▾
              </button>
              {presetOpen && (
                <div className="ae-preset-menu" role="menu" aria-label="行动预设模板">
                  {PLAYER_ACTION_PRESETS.map(preset => (
                    <button key={preset.id} type="button" role="menuitem" onClick={() => addFromPreset(preset)}>
                      <strong>{preset.name}</strong>
                      {preset.groupName && <small>{preset.groupName}</small>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button type="button" className="ae-btn" onClick={openJsonModal}>导入 / 导出 JSON</button>
          </div>

          <section className="ae-zone" aria-label="装配区">
            <div className="ae-zone__head">
              <div>
                <h3>装配区 ({equippedActions.length}/{MAX_EQUIPPED})</h3>
                <p>可在地图对应 Token 右键直接使用</p>
              </div>
            </div>
            {equippedActions.length === 0 ? (
              <div className="ae-zone__empty">暂未装配行动</div>
            ) : (
              <ul className="ae-action-list">
                {equippedActions.map(action => (
                  <ActionSidebarCard
                    key={action.id}
                    action={action}
                    isSelected={selectedId === action.id}
                    equipped={true}
                    equipDisabled={false}
                    onSelect={handleSelectAction}
                    onToggleEquip={toggleEquip}
                    onDuplicate={duplicateAction}
                    onDelete={deleteAction}
                  />
                ))}
              </ul>
            )}
          </section>

          <section className="ae-zone" aria-label="草稿区">
            <div className="ae-zone__head">
              <div>
                <h3>草稿区 ({draftActions.length})</h3>
                <p>备选领域卡与自定义行动库</p>
              </div>
            </div>
            {draftActions.length === 0 ? (
              <div className="ae-zone__empty">草稿区为空</div>
            ) : (
              <ul className="ae-action-list">
                {draftActions.map(action => (
                  <ActionSidebarCard
                    key={action.id}
                    action={action}
                    isSelected={selectedId === action.id}
                    equipped={false}
                    equipDisabled={equippedActions.length >= MAX_EQUIPPED}
                    equipDisabledTitle={equippedActions.length >= MAX_EQUIPPED ? `装配区已满（最多 ${MAX_EQUIPPED} 个）` : '装配到地图快捷栏'}
                    onSelect={handleSelectAction}
                    onToggleEquip={toggleEquip}
                    onDuplicate={duplicateAction}
                    onDelete={deleteAction}
                  />
                ))}
              </ul>
            )}
          </section>
        </aside>

        {/* 中间栏：积木流程编辑器 */}
        <section className="ae-center" aria-label="积木流程编辑">
          {!selectedAction ? (
            <div className="ae-empty-canvas">
              <p>从左侧选择一个行动，或点击「+ 空白行动」/「从模板新建」开始编排。</p>
            </div>
          ) : (
            <>
              <div className="ae-meta-bar">
                <label className="ae-field ae-field--grow">
                  <span>行动名称</span>
                  <input
                    aria-label="行动名称"
                    maxLength={48}
                    value={selectedAction.name}
                    onChange={e => updateSelected(a => ({ ...a, name: e.target.value }))}
                  />
                </label>
                <label className="ae-field">
                  <span>射程</span>
                  <select
                    aria-label="行动射程"
                    value={selectedAction.range ?? ''}
                    onChange={e => {
                      const nextRange = (e.target.value || undefined) as ActionRange | undefined
                      updateSelected(a => ({
                        ...a,
                        range: nextRange,
                        body: syncActionBlocksRange(a.body, a.range, nextRange, manualRangeBlocks),
                      }))
                    }}
                  >
                    <option value="">不定</option>
                    {RANGE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
              </div>

              <div className="ae-palette" aria-label="积木面板">
                {PALETTE_GROUPS.map(({ cat, items }) => (
                  <div key={cat} className="ae-palette__group">
                    {items.map(item => (
                      <button
                        key={item.kind}
                        type="button"
                        draggable
                        className={`ae-palette-chip ae-palette-chip--${cat}`}
                        onClick={() => updateSelected(a => ({ ...a, body: [...a.body, createDefaultBlock(item.kind, a.range)] }))}
                        onDragStart={e => dragHandlers.onStartPaletteDrag(item.kind, e)}
                        onDragEnd={dragHandlers.onEndDrag}
                      >
                        + {item.label}
                      </button>
                    ))}
                  </div>
                ))}
              </div>

              <div className="ae-canvas-scroll">
                <BlockListEditor
                  blocks={selectedAction.body}
                  container={ROOT_CONTAINER_TARGET}
                  depth={0}
                  character={character}
                  actionRange={selectedAction.range}
                  draggingBlockId={dragSource?.kind === 'existing' ? dragSource.blockId : null}
                  dropIndicator={dropIndicator}
                  dragHandlers={dragHandlers}
                  onManualRangeEdit={markManualRange}
                  onChange={handleBodyChange}
                />
              </div>
            </>
          )}
        </section>

        {/* 右侧栏：中文转译 + 模拟运行 */}
        <aside className="ae-right" aria-label="中文转译与模拟运行">
          <ActionSummaryCard
            hasSelectedAction={Boolean(selectedAction)}
            validationError={validationError}
            summaryLines={summaryLines}
          />

          <div className="ae-card">
            <div className="ae-card__head">
              <h3>模拟运行</h3>
            </div>
            <div className="ae-card__body ae-dryrun">
              <div className="ae-dryrun__inputs">
                <label className="ae-field ae-field--num">
                  <span>目标闪避/难度</span>
                  <input type="number" min={0} max={99} value={mockDefense} onChange={e => setMockDefense(Number(e.target.value) || 0)} />
                </label>
                <label className="ae-field ae-field--num">
                  <span>重度阈值</span>
                  <input type="number" min={1} max={99} value={mockMajor} onChange={e => setMockMajor(Number(e.target.value) || 1)} />
                </label>
                <label className="ae-field ae-field--num">
                  <span>严重阈值</span>
                  <input type="number" min={1} max={99} value={mockSevere} onChange={e => setMockSevere(Number(e.target.value) || 1)} />
                </label>
              </div>
              <div className="ae-dryrun__statuses">
                <span className="ae-dryrun__label">模拟目标状态：</span>
                <div className="ae-check-row">
                  {MOCK_TARGET_STATUS_OPTIONS.map(p => (
                    <label key={p.statusId} className="ae-check">
                      <input
                        type="checkbox"
                        checked={mockStatusIds.includes(p.statusId)}
                        onChange={e => {
                          setHasRunSim(false)
                          setMockStatusIds(prev => e.target.checked ? [...prev, p.statusId] : prev.filter(id => id !== p.statusId))
                        }}
                      />
                      <span>{p.label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <button
                type="button"
                className="ae-btn ae-btn--primary ae-dryrun__run"
                disabled={!selectedAction || dryRunning}
                onClick={() => void handleDryRun()}
              >
                {dryRunning ? '运行中…' : '▶ 模拟运行'}
              </button>
              {dryError && <p className="ae-error-box" role="alert">{dryError}</p>}
              {dryTrace && (
                <ol className="ae-trace-list" aria-label="模拟运行步骤">
                  {dryTrace.length === 0 ? (
                    <li className="ae-muted">无执行步骤</li>
                  ) : dryTrace.map((step, idx) => (
                    <li key={`${step.blockId}-${idx}`}>
                      <span className="ae-trace-step__num">{String(idx + 1).padStart(2, '0')}</span>
                      <span className="ae-trace-step__text">{step.text}</span>
                    </li>
                  ))}
                </ol>
              )}
              <div className="ae-sandbox-toggle">
                <button
                  type="button"
                  className="ae-btn ae-sandbox-toggle__btn"
                  aria-expanded={sandboxOpen}
                  onClick={() => setSandboxOpen(prev => !prev)}
                >
                  {sandboxOpen ? '▾ 收起演练沙盘' : '▸ 展开演练沙盘'}
                </button>
                {!sandboxOpen && (
                  <span className="ae-sandbox-toggle__note">默认收起以保持切换流畅</span>
                )}
              </div>
              {sandboxOpen && (
                <ActionDryRunMap
                  previewConfig={previewConfig}
                  tokens={simTokens}
                  primaryTargetId={primaryTargetId}
                  statuses={displayedSimStatuses}
                  onSelectToken={handleSelectSimToken}
                  onMoveToken={handleMoveSimToken}
                  onAddEnemy={handleAddSimEnemy}
                  onAddAlly={handleAddSimAlly}
                  onRemoveToken={handleRemoveSimToken}
                  onReset={handleResetSim}
                />
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* 导入 / 导出 JSON 覆层 */}
      {jsonModalOpen && (
        <div className="ae-json-overlay" role="dialog" aria-modal="true" aria-label="导入或导出行动 JSON">
          <div className="ae-json-box">
            <div className="ae-json-box__head">
              <h3>导入 / 导出行动 JSON</h3>
              <button type="button" className="ae-btn-sm" onClick={() => setJsonModalOpen(false)}>关闭</button>
            </div>
            <textarea
              className="ae-json-textarea"
              aria-label="行动包 JSON"
              value={jsonText}
              onChange={e => { setJsonText(e.target.value); setJsonError('') }}
            />
            {jsonError && <p className="ae-error-box" role="alert">{jsonError}</p>}
            <div className="ae-json-box__actions">
              <button
                type="button"
                className="ae-btn"
                onClick={() => { void navigator.clipboard?.writeText(jsonText) }}
              >
                复制到剪贴板
              </button>
              <button type="button" className="ae-btn ae-btn--primary" onClick={handleImportJson}>
                校验并导入覆盖
              </button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  )
}
