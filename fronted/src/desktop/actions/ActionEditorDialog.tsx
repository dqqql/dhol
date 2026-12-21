import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent } from 'react'
import {
  BUILTIN_STATUS_PRESETS,
  MAX_ACTION_PACK_BYTES,
  MAX_ACTIONS_PER_CHARACTER,
  PLAYER_ACTION_PRESETS,
  renderActionSummaryZh,
  validateActionPackJson,
  validateActionScript,
  type ActionBlock,
  type ActionRange,
  type ActionScript,
  type ActorStatus,
  type CharacterSummary,
  type RoomV2Model,
} from '@dhgc/shared/desktop'
import { resolveDynamicInt, runActionScript, type DryRunStep } from './action-runner'
import ActionDryRunMap from './ActionDryRunMap'
import { ActionGuideDialog } from './ActionGuideDialog'
import ActionFeedbackDialog from './ActionFeedbackDialog'
import {
  BLOCK_CATALOG,
  canDropBlock,
  computeDryRunPreview,
  containerTargetKey,
  createBlankAction,
  createDefaultBlock,
  createInitialSimTokens,
  createNextSimToken,
  DRY_RUN_GRID_SIZE,
  extractDryRunPreviewConfig,
  insertBlockInTree,
  instantiatePreset,
  moveBlockInTree,
  RANGE_LABELS,
  RANGE_OPTIONS,
  ROOT_CONTAINER_TARGET,
  simTokenActorKey,
  syncActionBlocksRange,
  actionPrimaryRange,
  type BlockContainerTarget,
  type DragBlockSource,
  type SimToken,
} from './action-editor-helpers'
import { BlockListEditor, type BlockDragHandlers, type DropIndicatorState } from './ActionBlockEditor'
import { useModalDialog } from '../components/useModalDialog'
import './action-editor.css'

const MAX_EQUIPPED = 6
const MAX_ACTIONS = MAX_ACTIONS_PER_CHARACTER
const DRAFT_SAVE_DEBOUNCE_MS = 300
const EMPTY_STATUSES: ActorStatus[] = []
const PALETTE_GROUPS = (['blue', 'red', 'yellow', 'slate'] as const).map(cat => ({
  cat,
  items: BLOCK_CATALOG.filter(item => item.category === cat),
}))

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
  onDuplicate: (action: ActionScript) => void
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
              onDuplicate(action)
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
            )}
          </>
        )}
      </div>
    </div>
  )
})

export default function ActionEditorDialog({
  character,
  initialActions,
  room,
  authorName = '',
  ready,
  readOnly = false,
  onSave,
  onOpenStatusEditor,
  onClose,
}: {
  character: CharacterSummary
  initialActions: ActionScript[]
  room: RoomV2Model
  authorName?: string
  ready: boolean
  readOnly?: boolean
  onSave: (actions: ActionScript[]) => Promise<void> | void
  onOpenStatusEditor?: () => void
  onClose: () => void
}) {
  const dialogRef = useModalDialog()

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
  const [guideOpen, setGuideOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [jsonModalOpen, setJsonModalOpen] = useState(false)
  const [jsonModalMode, setJsonModalMode] = useState<'import' | 'export'>('import')
  const [jsonText, setJsonText] = useState('')
  const [jsonError, setJsonError] = useState('')
  const [jsonCopied, setJsonCopied] = useState(false)
  const [saveMessage, setSaveMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    initialRecovery.restored ? { kind: 'ok', text: '已自动恢复本地未同步草稿' } : null
  )
  const [saving, setSaving] = useState(false)
  const [mobileTab, setMobileTab] = useState<'editor' | 'preview'>('editor')
  const [manualRangeBlocks, setManualRangeBlocks] = useState<Set<string>>(() => new Set())

  const pendingDraft = useRef<{ timer: number; write: () => void } | null>(null)
  const [comparedActions, setComparedActions] = useState(() => ({
    actions: initialRecovery.actions,
    changed: initialRecovery.restored,
  }))
  const hasUnsyncedChanges = actions !== comparedActions.actions || comparedActions.changed

  const finishDraft = useCallback((write: boolean) => {
    const pending = pendingDraft.current
    if (!pending) return
    pendingDraft.current = null
    window.clearTimeout(pending.timer)
    if (write) pending.write()
  }, [])

  useEffect(() => () => finishDraft(true), [finishDraft])

  useEffect(() => {
    if (actions === initialRecovery.actions) return
    finishDraft(false)
    const write = () => {
      const serialized = JSON.stringify(actions)
      const changed = serialized !== initialSerialized
      try {
        if (changed) localStorage.setItem(draftKey, `{"actions":${serialized},"updatedAt":${Date.now()}}`)
        else localStorage.removeItem(draftKey)
      } catch { /* storage may be unavailable */ }
      return changed
    }
    const timer = window.setTimeout(() => {
      pendingDraft.current = null
      setComparedActions({ actions, changed: write() })
    }, DRAFT_SAVE_DEBOUNCE_MS)
    pendingDraft.current = { timer, write }
  }, [actions, draftKey, initialRecovery.actions, initialSerialized, finishDraft])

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
  const selectedBody = selectedAction?.body

  const updateSelected = useCallback((updater: (current: ActionScript) => ActionScript) => {
    if (!selectedId) return
    setActions(prev => prev.map(a => (a.id === selectedId ? updater(a) : a)))
    setSaveMessage(null)
  }, [selectedId])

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
    const check = canDropBlock(selectedBody ?? [], source, container)
    if (!check.ok) {
      return { containerKey, index: insertIndex, valid: false, message: check.message }
    }
    return { containerKey, index: insertIndex, valid: true }
  }, [selectedBody])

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
    const check = canDropBlock(selectedBody ?? [], source, container)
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
  }, [clearDragState, resolveDragSource, selectedBody, updateSelected])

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
    if (nextEquipped && equippedActions.length >= MAX_EQUIPPED) {
      setSaveMessage({ kind: 'error', text: `装配区最多可装配 ${MAX_EQUIPPED} 个行动` })
      return
    }
    setActions(prev => prev.map(a => (a.id === id ? { ...a, equipped: nextEquipped } : a)))
    setSaveMessage(null)
  }, [equippedActions.length])

  const actionCount = actions.length
  const firstActionId = actions[0]?.id ?? null
  const secondActionId = actions[1]?.id ?? null

  const duplicateAction = useCallback((target: ActionScript) => {
    if (actionCount >= MAX_ACTIONS) {
      setSaveMessage({ kind: 'error', text: `最多只能保存 ${MAX_ACTIONS} 个行动` })
      return
    }
    const copy = instantiatePreset(target, false)
    copy.name = `${target.name} 副本`.slice(0, 48)
    setActions(prev => [...prev, copy])
    setSelectedId(copy.id)
    setSaveMessage(null)
  }, [actionCount])

  const deleteAction = useCallback((id: string) => {
    setActions(prev => prev.filter(a => a.id !== id))
    if (selectedId === id) setSelectedId(firstActionId === id ? secondActionId : firstActionId)
    setSaveMessage(null)
  }, [firstActionId, secondActionId, selectedId])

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

  const clearDraft = () => {
    finishDraft(false)
    try { localStorage.removeItem(draftKey) } catch { /* storage may be unavailable */ }
  }

  const [saveFailed, setSaveFailed] = useState(false)

  const handleSaveAndClose = async () => {
    if (saving) return
    if (readOnly) {
      onClose()
      return
    }
    if (!hasUnsyncedChanges || JSON.stringify(actions) === initialSerialized) {
      clearDraft()
      onClose()
      return
    }
    if (!ready) {
      finishDraft(true)
      onClose()
      return
    }
    try {
      const validated = validateActionPackJson(actions)
      if (validated.filter(a => a.equipped).length > MAX_EQUIPPED) {
        setSaveFailed(true)
        setSaveMessage({ kind: 'error', text: `装配区最多可装配 ${MAX_EQUIPPED} 个行动` })
        return
      }
      setSaving(true)
      setSaveFailed(false)
      await onSave(validated)
      clearDraft()
      onClose()
    } catch (err) {
      finishDraft(true)
      setSaveFailed(true)
      setSaveMessage({ kind: 'error', text: `保存失败，草稿已保留：${err instanceof Error ? err.message : '请检查网络或行动配置'}` })
    } finally {
      setSaving(false)
    }
  }

  const handleKeepDraftAndClose = () => {
    finishDraft(true)
    onClose()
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
  const previewConfig = useMemo(() => extractDryRunPreviewConfig(selectedAction), [selectedAction])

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
    const target = simTokens.find(t => t.id === tokenId)
    if (!target || target.role === 'caster') return
    const removedKey = simTokenActorKey(target)
    setSimTokens(prev => prev.filter(t => t.id !== tokenId))
    setSimStatuses(prev => prev.filter(s => s.actorKey !== removedKey))
    setPrimaryTargetId(prev => (prev === tokenId ? '' : prev))
  }, [simTokens])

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
      const preview = computeDryRunPreview(selectedAction, simTokens, primaryTargetId, value=>resolveDynamicInt(value, character, 1, 12).value)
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
          return next ? { ...token, x: next.x, y: next.y, ...(next.enemyStatus ? { enemyStatus: next.enemyStatus } : {}) } : token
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

  const openJsonModal = (mode: 'import' | 'export') => {
    setJsonModalMode(mode)
    setJsonText(mode === 'export' ? JSON.stringify(actions, null, 2) : '')
    setJsonError('')
    setJsonCopied(false)
    setJsonModalOpen(true)
  }

  const handleImportJson = (mode: 'replace' | 'append') => {
    try {
      const parsed = JSON.parse(jsonText)
      const incoming = Array.isArray(parsed)
        ? validateActionPackJson(parsed)
        : [validateActionScript(parsed)]
      if (incoming.length === 0) {
        setJsonError('JSON 中不包含任何行动')
        return
      }
      if (mode === 'replace') {
        if (incoming.filter(a => a.equipped).length > MAX_EQUIPPED) {
          setJsonError(`装配区行动超过上限（最多 ${MAX_EQUIPPED} 个）`)
          return
        }
        setActions(incoming)
        setSelectedId(incoming[0]?.id ?? null)
        setJsonModalOpen(false)
        setSaveMessage({ kind: 'ok', text: `已导入 ${incoming.length} 个行动（关闭时将自动保存同步）` })
        return
      }
      if (actions.length + incoming.length > MAX_ACTIONS) {
        setJsonError(`行动总数超过上限（最多 ${MAX_ACTIONS} 个）`)
        return
      }
      const usedIds = new Set(actions.map(a => a.id))
      const appended = incoming.map(item => {
        let nextId = item.id
        let suffix = 2
        while (usedIds.has(nextId)) {
          nextId = `${item.id}_${suffix++}`
        }
        usedIds.add(nextId)
        return { ...item, id: nextId, equipped: false }
      })
      const nextActions = [...actions, ...appended]
      if (new TextEncoder().encode(JSON.stringify(nextActions)).length > MAX_ACTION_PACK_BYTES) {
        setJsonError('导入后总大小超过 128KB 上限')
        return
      }
      setActions(nextActions)
      setSelectedId(appended[0]?.id ?? selectedId)
      setJsonModalOpen(false)
      setSaveMessage({ kind: 'ok', text: `已追加 ${appended.length} 个行动到草稿区（关闭时将自动保存同步）` })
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
          {onOpenStatusEditor && (
            <button type="button" className="ae-btn" onClick={onOpenStatusEditor}>
              状态编辑器
            </button>
          )}
        </div>
        <div className="ae-header__actions">
          {readOnly && (
            <span className="ae-save-msg" role="status">
              只读（仅主持人或该角色席位玩家可保存）
            </span>
          )}
          {saveMessage && (
            <span className={`ae-save-msg ae-save-msg--${saveMessage.kind}`} role="status">
              {saveMessage.text}
            </span>
          )}
          {!readOnly && saveFailed && (
            <button type="button" className="ae-btn" onClick={handleKeepDraftAndClose}>
              保留本地草稿并退出
            </button>
          )}
          {readOnly ? (
            <button type="button" className="ae-btn ae-btn--primary" onClick={onClose}>
              关闭
            </button>
          ) : (
            <button
              type="button"
              className="ae-btn ae-btn--primary"
              disabled={hasUnsyncedChanges && !ready}
              title={hasUnsyncedChanges && !ready ? '连接未就绪，改动已暂存本地' : undefined}
              onClick={handleSaveAndClose}
            >
              保存并关闭
            </button>
          )}
          <button type="button" className="ae-btn" aria-label={readOnly ? '关闭行动编辑器' : '保存并关闭行动编辑器'} onClick={handleSaveAndClose}>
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
            <div className="ae-sidebar__tools-row ae-sidebar__tools-row--primary">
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
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="ae-sidebar__tools-row ae-sidebar__tools-row--secondary">
              <button type="button" className="ae-btn ae-btn--tool" onClick={() => openJsonModal('import')}>导入 JSON</button>
              <button type="button" className="ae-btn ae-btn--tool" onClick={() => openJsonModal('export')}>导出 JSON</button>
            </div>
            <div className="ae-sidebar__tools-row ae-sidebar__tools-row--secondary">
              <button type="button" className="ae-btn ae-btn--tool ae-btn--guide" onClick={() => setGuideOpen(true)}>使用指南</button>
              <button type="button" className="ae-btn ae-btn--tool ae-btn--guide" onClick={() => setFeedbackOpen(true)}>反馈/建议</button>
            </div>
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
                {PALETTE_GROUPS.map(({ cat, items }) => {
                  const visibleItems = room.betaFeaturesEnabled === false ? items.filter(item => item.kind !== 'play_vfx') : items
                  if (visibleItems.length === 0) return null
                  return (
                  <div key={cat} className="ae-palette__group">
                    {visibleItems.map(item => (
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
                  )
                })}
              </div>

              <div className="ae-canvas-scroll">
                <BlockListEditor
                  blocks={selectedAction.body}
                  container={ROOT_CONTAINER_TARGET}
                  depth={0}
                  character={character}
                  statusDefs={room.statusDefs}
                  betaEnabled={room.betaFeaturesEnabled !== false}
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
        <div className="ae-json-overlay" role="dialog" aria-modal="true" aria-label={jsonModalMode === 'export' ? '导出行动 JSON' : '导入行动 JSON'}>
          <div className="ae-json-box">
            <div className="ae-json-box__head">
              <h3>{jsonModalMode === 'export' ? '导出行动 JSON' : '导入行动 JSON'}</h3>
              <button type="button" className="ae-btn-sm" onClick={() => setJsonModalOpen(false)}>关闭</button>
            </div>
            <textarea
              className="ae-json-textarea"
              aria-label="行动包 JSON"
              readOnly={jsonModalMode === 'export'}
              placeholder={jsonModalMode === 'import' ? '请粘贴单条行动 JSON（{...}）或行动包 JSON 数组（[...]）' : undefined}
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
                <button
                  type="button"
                  className="ae-btn ae-btn--primary"
                  onClick={() => {
                    void navigator.clipboard?.writeText(jsonText).then(() => setJsonCopied(true)).catch(() => undefined)
                  }}
                >
                  {jsonCopied ? '已复制到剪贴板' : '复制到剪贴板'}
                </button>
              ) : (
                <>
                  <button type="button" className="ae-btn" onClick={() => handleImportJson('append')}>
                    追加到草稿区
                  </button>
                  <button type="button" className="ae-btn ae-btn--primary" onClick={() => handleImportJson('replace')}>
                    校验并导入覆盖
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {guideOpen && <ActionGuideDialog onClose={() => setGuideOpen(false)} />}
      {feedbackOpen && <ActionFeedbackDialog onClose={() => setFeedbackOpen(false)} authorName={authorName} roomCode={room.inviteCode} />}
    </dialog>
  )
}
