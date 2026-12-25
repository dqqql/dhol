import SeatPickerView from './SeatPickerView'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import MapPanel from './map/MapPanel'
import { computeEffectiveCharacter, deduplicateLogSubject, findStatusDef, isDualRollSuccess, normalizeRoomAutomation, normalizeRoomPermissions, resolveActorStatusModifiers, resolveTopToast, validateStatusTargetCompatibility, type ActionBlock, type ActionInteractionPrompt, type ActionScript, type ActorKey, type ActorStatus, type CharacterResources, type CharacterSheetJson, type CharacterSummary, type CombatDamagePrompt, type DiceModifierMode, type DiceRollRequest, type MapToken, type RoomAutomationPatch, type RoomEvent, type RoomNoticePayload, type RoomPermissionsPatch, type RoomStatusDef, type TrackResource } from '@dhgc/shared/desktop'
import { RoomSync } from './state/room-sync'
import type { DesktopSession } from './desktop-api'
import { apiBase } from './desktop-api'
import CharacterPanelBoard from './components/character-panel/CharacterPanelBoard'
import { pageCount } from './components/character-panel/pagination'
import CharacterDetailDialog, { type DetailState } from './components/character-panel/CharacterDetailDialog'
import FearTracker from './components/FearTracker'
import CountdownTracker from './components/CountdownTracker'
import XCard from './components/XCard'
import DicePanel, { type DicePanelTab } from './components/DicePanel'
import RoomToolbar from './components/RoomToolbar'
import RoomPollModal from './components/RoomPollModal'
import BackupDialog from './components/BackupDialog'
import AutomationDialog from './components/AutomationDialog'
import PermissionsDialog from './components/PermissionsDialog'
import EnemyLibraryDialog from './combat/EnemyLibraryDialog'
import EnemyHandDock from './combat/EnemyHandDock'
import EnemyFeatureModal from './combat/EnemyFeatureModal'
import type { EnemyCardDisplayData } from './combat/EnemyFeatureCard'
import AimingArrowOverlay, { type Point2D } from './combat/AimingArrowOverlay'
import { applyCriticalDamage, formatSignedModifier, parseDamageFormula, parseEvasionValue } from './combat/damage-formula'
import { damageSeverity } from './combat/damage-severity'
import CombatDamageModal from './combat/CombatDamageModal'
import ActionEditorDialog from './actions/ActionEditorDialog'
import ActionChoiceModal from './actions/ActionChoiceModal'
import ReactionRollModal from './actions/ReactionRollModal'
import GmReactionRollModal, { type GmReactionRollMode, type GmReactionRollPrompt } from './actions/GmReactionRollModal'
import StatusEditorDialog from './status/StatusEditorDialog'
import StatusMismatchDialog, { type StatusMismatchInfo } from './status/StatusMismatchDialog'
import { runCommittedTriggers, runStatusTriggers } from './status/status-triggers'
import { ActionInterruptedError, formatActionConciseSummary, formatActionNoticeSteps, formatActionRoomSummary, resolveEnemyUndoPatches, runActionScript, tokenToActionTarget, type ResourceUndoEntry } from './actions/action-runner'
import {
  createHandCardFromTemplate,
  hasMigratedEnemyLibrary,
  loadEnemyHand,
  loadEnemyLibrary,
  markMigratedEnemyLibrary,
  nextNumberedName,
  saveEnemyHand,
  saveEnemyLibrary,
} from './combat/enemy-storage'
import type { AttackRollAdvantage, CombatToastData, EnemyHandCard, EnemyTemplate, LightAbsorbFlight, TopToastData } from './combat/enemy-types'
import { clearRoomBrowserState } from './room-browser-state'
import { clearRoomOwnerKey, getRoomOwnerKey, getRoomOwnerKeyByCode, saveRoomHistoryItem } from './room-history'
import './components/character-panel/character-panel.css'
import './combat/combat.css'

function ConnectedRoom({ session, onLeave, onEntryResult }: {
  session: DesktopSession
  onLeave: () => void
  onSessionRefresh?: (next: DesktopSession) => void
  onEntryResult?: (error?: string) => void
}) {
  const sync = useMemo(() => new RoomSync({
    roomId: session.roomId,
    actorId: session.playerId,
    websocketUrl: session.websocketUrl,
    storage: localStorage,
    client: { visibilityTarget: document }
  }), [session])

  const lifecycle = useRef(0)
  const dicePanelRef = useRef<HTMLElement>(null)
  const [diceTab, setDiceTab] = useState<DicePanelTab>('dual')
  const [reactionMode, setReactionMode] = useState(false)
  const [automationOpen, setAutomationOpen] = useState(false)
  const [permissionsOpen, setPermissionsOpen] = useState(false)
  const [statusEditorOpen, setStatusEditorOpen] = useState(false)
  const [statusMismatch, setStatusMismatch] = useState<StatusMismatchInfo | null>(null)
  const [detail, setDetail] = useState<{ character: CharacterSummary; state: DetailState } | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const ownerKey = getRoomOwnerKey(session.roomId) ?? getRoomOwnerKeyByCode(session.inviteCode)

  // 本地轻量化战斗系统状态
  const combatTriggerRef = useRef<HTMLButtonElement>(null)
  const combatTimersRef = useRef<number[]>([])
  const cardRectsRef = useRef(new Map<string, DOMRect>())
  const [combatDialogOpen, setCombatDialogOpen] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  const [mapDialogEl, setMapDialogEl] = useState<HTMLDialogElement | null>(null)
  const [localEnemyLibrary, setLocalEnemyLibrary] = useState<EnemyTemplate[]>(() => loadEnemyLibrary(localStorage))
  const [enemyHand, setEnemyHand] = useState<EnemyHandCard[]>(() => loadEnemyHand(localStorage, session.roomId))
  const [inspectingEnemyId, setInspectingEnemyId] = useState<string | null>(null)
  const lastEnemyTokenStatus = useRef(new Map<string, MapToken['enemyStatus'] | null>())
  const [selectedEnemyId, setSelectedEnemyId] = useState<string | null>(null)
  const [selectedTargetKey, setSelectedTargetKey] = useState<string | null>(null)
  const [attackAdvantage, setAttackAdvantage] = useState<AttackRollAdvantage>('normal')
  const [attacking, setAttacking] = useState(false)
  const [pointerPos, setPointerPos] = useState<Point2D | null>(null)
  const [hoveringTargetCard, setHoveringTargetCard] = useState(false)
  const [selectedCardAnchor, setSelectedCardAnchor] = useState<Point2D | null>(null)
  const [lockedTargetAnchor, setLockedTargetAnchor] = useState<Point2D | null>(null)
  const [defeatingIds, setDefeatingIds] = useState<Set<string>>(() => new Set())
  const [flights, setFlights] = useState<LightAbsorbFlight[]>([])
  const [absorbingPulse, setAbsorbingPulse] = useState(false)
  const [combatToast, setCombatToast] = useState<CombatToastData | null>(null)
  const [topToast, setTopToast] = useState<TopToastData | null>(null)
  const localToastEnhancementsRef = useRef(new Map<string, { undoEntries?: ResourceUndoEntry[]; localResult?: string; expiresAt: number }>())
  const toastRef = useRef<HTMLDivElement>(null)
  const [damagePromptQueue, setDamagePromptQueue] = useState<CombatDamagePrompt[]>([])
  const damagePrompt = damagePromptQueue[0] ?? null
  const [actionEditorName, setActionEditorName] = useState<string | null>(null)
  const [tokenMoveModes, setTokenMoveModes] = useState<Record<string, 'knockback' | 'pull'>>({})
  const tokenMoveTimers = useRef<Record<string, number>>({})
  useEffect(() => () => { for (const timer of Object.values(tokenMoveTimers.current)) window.clearTimeout(timer) }, [])
  const [actionChoice, setActionChoice] = useState<{ title: string; options: Array<{ id: string; label: string }>; resolve: (id: string) => void; reject: (err: Error) => void } | null>(null)
  const [reactionPromptQueue, setReactionPromptQueue] = useState<ActionInteractionPrompt[]>([])
  const reactionPrompt = reactionPromptQueue[0] ?? null
  const [gmReactionPrompt, setGmReactionPrompt] = useState<{ prompt: GmReactionRollPrompt; resolve: (mode: GmReactionRollMode) => void } | null>(null)
  const [awaitingInteractionId, setAwaitingInteractionId] = useState<string | null>(null)

  const scheduleCombatTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      combatTimersRef.current = combatTimersRef.current.filter(item => item !== id)
      fn()
    }, ms)
    combatTimersRef.current.push(id)
    return id
  }, [])

  const showTopToast = useCallback((toast: TopToastData) => {
    setTopToast(toast)
    scheduleCombatTimer(() => {
      setTopToast(curr => (curr?.id === toast.id ? null : curr))
    }, 4500)
  }, [scheduleCombatTimer])

  useEffect(() => sync.subscribeEvent((event, previous) => {
    if (event.statusExecutor) void runCommittedTriggers(previous, event, sync).catch(() => { /* sync reports failures */ })
    if (event.type === 'combat.damagePrompted' && event.prompt.targetPlayerId === session.playerId) {
      setDamagePromptQueue(queue => queue.some(item => item.id === event.prompt.id) ? queue : [...queue, event.prompt])
    }
    if (event.type === 'combat.damageResolved') {
      setDamagePromptQueue(queue => queue.filter(item => item.id !== event.promptId))
    }
    if (event.type === 'action.interactionPrompted' && event.interaction.targetPlayerId === session.playerId) {
      setReactionPromptQueue(queue => queue.some(item => item.id === event.interaction.id) ? queue : [...queue, event.interaction])
    }
    if (event.type === 'action.interactionResolved') {
      setReactionPromptQueue(queue => queue.filter(item => item.id !== event.interactionId))
    }
    const betaActive = Boolean(sync.getConfirmed()?.betaFeaturesEnabled ?? previous.betaFeaturesEnabled)
    if (betaActive) {
      const logEntry = event.type === 'room.logAppended' ? event.entry : event.log
      if (logEntry) {
        const resolved = resolveTopToast(logEntry)
        if (resolved) {
          const now = Date.now()
          for (const [key, item] of localToastEnhancementsRef.current.entries()) {
            if (item.expiresAt <= now) localToastEnhancementsRef.current.delete(key)
          }
          const enhancement = event.requestId ? localToastEnhancementsRef.current.get(event.requestId) : undefined
          if (event.requestId && enhancement) localToastEnhancementsRef.current.delete(event.requestId)
          showTopToast({
            id: logEntry.id,
            actor: resolved.actor,
            action: resolved.action,
            result: enhancement?.localResult ?? resolved.result,
            tone: resolved.tone,
            ...(enhancement?.undoEntries?.length ? { undoEntries: enhancement.undoEntries } : {}),
            isLocalInitiator: Boolean(enhancement),
          })
        }
      }
    }
  }), [sync, session.playerId, showTopToast])

  useEffect(() => {
    setEnemyHand(loadEnemyHand(localStorage, session.roomId))
    setSelectedEnemyId(null)
    setSelectedTargetKey(null)
    try {
      const key = `dhol:restore-warnings:${session.roomId}`
      const raw = sessionStorage.getItem(key)
      if (raw) {
        sessionStorage.removeItem(key)
        const warnings = JSON.parse(raw) as string[]
        if (Array.isArray(warnings) && warnings.length > 0) {
          sync.ui.setNotice(`恢复提示：${warnings.slice(0, 3).join('；')}${warnings.length > 3 ? ` 等 ${warnings.length} 项` : ''}`)
        }
      }
    } catch { /* ignore */ }
  }, [session.roomId, sync])

  useEffect(() => {
    saveEnemyLibrary(localStorage, localEnemyLibrary)
  }, [localEnemyLibrary])

  useEffect(() => {
    saveEnemyHand(localStorage, session.roomId, enemyHand)
  }, [enemyHand, session.roomId])

  useEffect(() => {
    const timers = combatTimersRef.current
    return () => {
      for (const id of timers) window.clearTimeout(id)
    }
  }, [])

  // Combat details use the same durable, sequenced room stream as other actions.
  const addRoomLog = useCallback((text: string, tag?: string, notice?: RoomNoticePayload): string | null => {
    try {
      return sync.submit({ type: 'room.appendLog', text, ...(tag ? { tag } : {}), ...(notice ? { notice } : {}) })
    } catch {
      /* connection/save status explains the failure */
      return null
    }
  }, [sync])

  useEffect(() => {
    const epoch = lifecycle.current + 1
    lifecycle.current = epoch
    sync.start()
    return () => {
      queueMicrotask(() => { if (lifecycle.current === epoch) sync.destroy() })
    }
  }, [sync])

  const subscribe = useCallback((listener: () => void) => sync.subscribe(listener), [sync])
  const state = useSyncExternalStore(subscribe, () => sync.getState())
  const ui = useSyncExternalStore(sync.ui.subscribe, sync.ui.getState)
  const room = state.room
  const ready = state.connection === 'ready'
  useEffect(() => {
    if (!onEntryResult) return
    if (ready && room) onEntryResult()
    else if (state.connection === 'expired') onEntryResult(state.reason || '房间或会话已过期')
    else if (state.connection === 'reconnecting') onEntryResult(state.reason || '网络连接失败。')
  }, [onEntryResult, ready, room, state.connection, state.reason])
  const automation = useMemo(() => normalizeRoomAutomation(room?.automation), [room?.automation])
  const currentGmId = room?.gmId ?? room?.members[0]?.id ?? null
  const isGm = Boolean(currentGmId && currentGmId === session.playerId)
  const enemyLibrary = useMemo(
    () => (isGm ? (room?.enemies ?? []) : localEnemyLibrary),
    [isGm, room?.enemies, localEnemyLibrary],
  )
  useEffect(() => {
    if (!ready || !isGm || !room) return
    if (hasMigratedEnemyLibrary(localStorage, room.roomId)) return
    markMigratedEnemyLibrary(localStorage, room.roomId)
    const legacy = loadEnemyLibrary(localStorage)
    if (legacy.length === 0) return
    const existingIds = new Set((room.enemies ?? []).map(item => item.id))
    const existingNames = new Set((room.enemies ?? []).map(item => item.name.trim()))
    for (const item of legacy) {
      if (existingIds.has(item.id) || existingNames.has(item.name.trim())) continue
      try { sync.submit({ type: 'enemy.upsert', enemy: item }) } catch { /* sync reports failures */ }
    }
  }, [ready, isGm, room, sync])
  useEffect(() => { if (!isGm) setAutomationOpen(false) }, [isGm])
  const myBoundCharacterName = Object.entries(room?.characterBindings ?? {}).find(([, playerId]) => playerId === session.playerId)?.[0]
  useEffect(() => {
    if (!automation.enabled || !automation.reactionRollToggle) setReactionMode(false)
  }, [automation.enabled, automation.reactionRollToggle])
  useEffect(() => {
    if (!automation.mapEnabled) setMapOpen(false)
  }, [automation.mapEnabled])
  useEffect(() => {
    if (!automation.enemyEnabled) {
      setCombatDialogOpen(false)
      setSelectedEnemyId(null)
      setSelectedTargetKey(null)
      setInspectingEnemyId(null)
    }
  }, [automation.enemyEnabled])
  useEffect(() => {
    if (!damagePrompt) return
    const exists = room?.characters.some(character => character.name === damagePrompt.targetCharacterName && character.generation === damagePrompt.targetCharacterGeneration)
    if (!exists) setDamagePromptQueue(queue => queue.filter(item => item.id !== damagePrompt.id))
  }, [damagePrompt, room?.characters])
  const betaEnabled = Boolean(room?.betaFeaturesEnabled)
  const permissions = useMemo(() => normalizeRoomPermissions(room?.permissions), [room?.permissions])
  const canControlCountdown = isGm || permissions.playerCountdown
  const canControlFear = isGm || permissions.playerFear
  const canControlUnboundCharacter = isGm || permissions.playerUnboundCharacter
  const canOpenStatusEditor = isGm || permissions.playerStatusEditor
  const canOpenActionEditor = isGm || permissions.playerActionEditor
  const canEditMapOverlay = isGm || permissions.playerMapOverlay
  const showEnemyEntry = isGm && automation.enemyEnabled
  const showMapEntry = automation.mapEnabled
  const activeToastVisible = Boolean(betaEnabled ? topToast : combatToast)
  useEffect(() => {
    const node = toastRef.current
    if (!node || typeof node.showPopover !== 'function') return
    if (node.matches(':popover-open')) node.hidePopover()
    if (activeToastVisible && !mapOpen) node.showPopover()
  }, [activeToastVisible, mapOpen])

  const roomLog = (room?.roomLog ?? []).slice().reverse().map(entry => ({
    id: entry.id,
    text: deduplicateLogSubject(entry.actorName, entry.text),
    time: new Date(entry.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    tag: entry.tag,
    entry,
  }))
  const handleClearRoomLog = () => submit({ type: 'room.clearLog' })
  const submit = (command: Parameters<RoomSync['submit']>[0]) => { try { sync.submit(command) } catch { /* status explains the failure */ } }

  useEffect(() => {
    if (!ready || !isGm || !room?.map || !automation.mapEnabled || !automation.enemyEnabled) return
    const sameStatus = (a: MapToken['enemyStatus'] | null | undefined, b: MapToken['enemyStatus'] | null | undefined) =>
      (a ?? null) === (b ?? null) || (Boolean(a && b)
        && a!.hpMarked === b!.hpMarked && a!.hpMax === b!.hpMax
        && a!.stressMarked === b!.stressMarked && a!.stressMax === b!.stressMax
        && a!.difficulty === b!.difficulty && a!.majorThreshold === b!.majorThreshold
        && a!.severeThreshold === b!.severeThreshold && a!.attackModifier === b!.attackModifier)
    for (const token of room.map.tokens) {
      if (token.binding?.kind !== 'enemy') continue
      const enemyId = token.binding.enemyId
      const card = enemyHand.find(item => item.instanceId === enemyId)
      if (!card) continue
      const observed = token.enemyStatus ?? null
      const previous = lastEnemyTokenStatus.current.get(token.id)
      lastEnemyTokenStatus.current.set(token.id, observed)
      if (previous !== undefined && !sameStatus(previous, observed) && token.enemyStatus) {
        const { hpMarked, stressMarked } = token.enemyStatus
        setEnemyHand(current => current.map(item => item.instanceId === enemyId && (item.hpMarked !== hpMarked || item.stressMarked !== stressMarked) ? { ...item, hpMarked, stressMarked } : item))
        continue
      }
      const enemyStatus = {
        hpMarked: card.hpMarked,
        hpMax: card.hpMax,
        stressMarked: card.stressMarked,
        stressMax: card.stressMax,
        difficulty: card.difficulty,
        majorThreshold: card.majorThreshold,
        severeThreshold: card.severeThreshold,
        attackModifier: card.attackModifier,
      }
      if (!sameStatus(token.enemyStatus, enemyStatus)) {
        try { sync.submit({ type: 'map.token.update', id: token.id, patch: { enemyStatus } }) } catch { /* sync state reports the error */ }
      }
    }
  }, [ready, isGm, room?.map, enemyHand, automation.mapEnabled, automation.enemyEnabled, sync])

  useEffect(() => {
    if (room && ui.page >= pageCount(room.characters.length)) sync.ui.setPage(pageCount(room.characters.length) - 1)
  }, [room, ui.page, sync])

  useEffect(() => {
    if (room?.name && session.nickname && session.inviteCode) {
      saveRoomHistoryItem(session.nickname, session.inviteCode, room.name)
    }
  }, [room?.name, session.nickname, session.inviteCode])

  async function openDetail(character: CharacterSummary) {
    sync.ui.setDetail(character.name)
    setDetail({ character, state: { status: 'loading' } })
    try {
      const payload = await sync.detail(character.name, character.generation, async (name, generation) => {
        const response = await fetch(`${apiBase()}/api/v2/rooms/${session.inviteCode}/characters/${encodeURIComponent(name)}?generation=${generation}`, {
          headers: { Authorization: `Bearer ${session.token}` }
        })
        const result = await response.json() as { sheet?: CharacterSheetJson; resources?: CharacterResources; code?: string }
        if (!response.ok || !result.sheet || !result.resources) {
          throw new Error(result.code === 'CHARACTER_REPLACED' ? '角色已重新投递，请重新打开。' : '读取角色资料失败。')
        }
        return { sheet: result.sheet, resources: result.resources }
      }) as { sheet: CharacterSheetJson; resources: CharacterResources }
      setDetail(current => current?.character.name === character.name && current.character.generation === character.generation ? { character, state: { status: 'ready', ...payload } } : current)
    } catch (cause) {
      setDetail(current => current?.character.name === character.name && current.character.generation === character.generation ? { character, state: { status: 'error', message: cause instanceof Error ? cause.message : '读取角色资料失败。' } } : current)
    }
  }

  function closeDetail() { sync.ui.setDetail(null); setDetail(null) }

  useEffect(() => {
    if (!detail || !room) return
    const latest = room.characters.find(item => item.name === detail.character.name)
    if (latest && latest.generation !== detail.character.generation) void openDetail(latest)
    if (!latest) closeDetail()
  // The replacement generation is the only reason to reload the open sheet.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.characters, detail?.character.generation, detail?.character.name])

  function mark(character: CharacterSummary, resource: TrackResource, index: number, marked: boolean) {
    if (room && automation.statusAutomationEnabled && resource === 'armor' && marked) {
      const effective = computeEffectiveCharacter(character, room.statuses ?? [], true, room.statusDefs)
      if (effective.flags.preventArmorMark) {
        const sources = effective.flagSources.preventArmorMark
        sync.ui.setNotice(sources.length ? `「${sources.join('」「')}」禁止标记护甲槽` : '当前状态禁止标记护甲槽')
        return
      }
    }
    submit({ type: 'character.setMark', name: character.name, generation: character.generation, resource, index, marked })
  }

  function remove(character: CharacterSummary) {
    submit({ type: 'character.delete', name: character.name, generation: character.generation })
  }

  const handleFearChange = (delta: 1 | -1) => {
    submit({ type: 'room.adjustFear', delta })
  }

  const handleHopeChange = (character: CharacterSummary, delta: 1 | -1) => {
    submit({ type: 'character.adjustHope', name: character.name, generation: character.generation, delta })
  }

  const handleXCardChange = (active: boolean) => {
    submit({ type: 'xcard.set', active })
  }

  function applyStatusWithTriggers(status: Omit<ActorStatus, 'createdAt'>) {
    const matchedDef = findStatusDef(status.statusId, room?.statusDefs)
    if (matchedDef) {
      const targetKind = status.actorKey.startsWith('pc:') ? 'player' : 'enemy'
      const compat = validateStatusTargetCompatibility(matchedDef, targetKind)
      if (!compat.ok) {
        const targetName = status.actorKey.startsWith('pc:')
          ? status.actorKey.slice(3)
          : (() => {
              const id = status.actorKey.slice(6)
              const tok = room?.map?.tokens.find(t => (t.binding?.kind === 'enemy' && t.binding.enemyId === id) || t.id === id)
              return tok?.binding?.kind === 'enemy' ? tok.binding.enemyName : (tok?.name ?? id)
            })()
        setStatusMismatch({ statusName: matchedDef.name, targetName, reason: compat.reason })
        return
      }
    }
    submit({ type: 'status.apply', status })
  }

  function handleToggleScene() {
    if (room && ready && isGm) submit({ type: 'room.setScene', active: !room.sceneActive })
  }

  function handleSetSpotlight(tokenId: string | null) {
    if (room && ready && (room.spotlightTokenId ?? null) !== tokenId) submit({ type: 'map.setSpotlight', tokenId })
  }

  function executeDualRollWithStatuses(request: DiceRollRequest, characterName?: string): number {
    const isReaction = Boolean(request.reaction)
    if (!room || request.mode !== 'dual' || isReaction || !automation.statusAutomationEnabled || !characterName) {
      submit({ type: 'dice.roll', payload: request })
      return request.modifier
    }
    const actorKey: ActorKey = `pc:${characterName}`
    const preStatuses = [...(room.statuses ?? [])]
    const mods = resolveActorStatusModifiers(actorKey, preStatuses, true, room.statusDefs)
    const rollBonus = mods.rollBonus.forScope('all').total
    let modifierMode = request.modifier_mode
    if (modifierMode === 'normal') {
      if (mods.flags.rollAdvantage && !mods.flags.rollDisadvantage) modifierMode = 'advantage'
      else if (mods.flags.rollDisadvantage && !mods.flags.rollAdvantage) modifierMode = 'disadvantage'
    }
    const finalModifier = request.modifier + rollBonus
    const finalPayload: DiceRollRequest = {
      ...request,
      source_character_name: characterName,
      modifier: finalModifier,
      modifier_mode: modifierMode,
      ...(modifierMode !== 'normal' && !request.advantage_count ? { advantage_count: 1 } : {}),
    }
    try {
      const requestId = sync.submit({ type: 'dice.roll', payload: finalPayload })
      void sync.waitForCommit(requestId).then(event => {
        if (event?.type === 'dice.rolled' && event.statusActor === actorKey) {
          return runStatusTriggers({ when: 'on_roll', actorKeys: [actorKey], room: sync.getConfirmed() ?? room, sync, statusesOverride: preStatuses })
        }
      }).catch(() => { /* sync reports failures */ })
    } catch { /* sync reports failures */ }
    return finalModifier
  }

  function quickRollStat(character: CharacterSummary, statName: string, statVal: string) {
    const modifier = Number(statVal)
    if (!ready || !Number.isFinite(modifier)) return

    const isReaction = Boolean(automation.enabled && automation.reactionRollToggle && reactionMode)
    setDiceTab('dual')
    dicePanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    executeDualRollWithStatuses(
      { mode: 'dual', modifier_mode: 'normal', repeat: 1, modifier, dice: [], source_character_name: character.name, label: statName, ...(isReaction ? { reaction: true } : {}) },
      character.name,
    )
  }

  async function exportBackup() {
    const response = await fetch(`${apiBase()}/api/v2/rooms/${session.inviteCode}/export`, { headers: { Authorization: `Bearer ${session.token}` } })
    if (!response.ok) throw new Error('无法导出房间备份。')
    const blob = await response.blob()
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `dhol-${session.inviteCode}-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  function leaveDeletedRoom() {
    try { clearRoomBrowserState(localStorage, session.roomId) } catch { /* storage may be unavailable */ }
    clearRoomOwnerKey(session.roomId, session.inviteCode)
    onLeave()
  }

  async function deleteRoom() {
    setDeleting(true)
    setDeleteError('')
    try {
      const response = await fetch(`${apiBase()}/api/v2/rooms/${session.inviteCode}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.token}`, ...(ownerKey ? { 'X-Room-Owner-Key': ownerKey } : {}) }
      })
      await response.json()
      if (!response.ok) {
        throw new Error('删除失败，房间数据尚未清除，请稍后重试。')
      }
      leaveDeletedRoom()
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : '删除失败，房间数据尚未清除，请稍后重试。')
      setDeleting(false)
    }
  }

  useEffect(() => {
    if (state.connection === 'expired' && /deleted/i.test(state.reason ?? '')) leaveDeletedRoom()
  // Room deletion is terminal and should clear this browser's room data exactly once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.connection, state.reason])

  const liveDetail = detail && room ? room.characters.find(item => item.name === detail.character.name && item.generation === detail.character.generation) : null
  const detailState = detail?.state.status === 'ready' && liveDetail ? { ...detail.state, resources: liveDetail.resources } : detail?.state

  // 战斗系统：当前选中的手牌 & 目标玩家角色
  const selectedEnemy = selectedEnemyId ? enemyHand.find(item => item.instanceId === selectedEnemyId) ?? null : null
  const targetingActive = Boolean(selectedEnemy)
  const selectedTargetCharacter = targetingActive && room && selectedTargetKey
    ? room.characters.find(c => `${c.name}:${c.generation}` === selectedTargetKey) ?? null
    : null

  // 锁定目标角色卡后，固定箭头终点坐标并随滚动/缩放同步
  useEffect(() => {
    if (!targetingActive || !selectedTargetCharacter || !selectedTargetKey) {
      setLockedTargetAnchor(null)
      return
    }
    const measureTarget = () => {
      const targetEl = Array.from(document.querySelectorAll('[data-character-key]'))
        .find(el => el.getAttribute('data-character-key') === selectedTargetKey)
      if (!targetEl) {
        setLockedTargetAnchor(null)
        return
      }
      const rect = targetEl.getBoundingClientRect()
      setLockedTargetAnchor({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      })
    }
    measureTarget()
    window.addEventListener('resize', measureTarget)
    window.addEventListener('scroll', measureTarget, { capture: true, passive: true })
    return () => {
      window.removeEventListener('resize', measureTarget)
      window.removeEventListener('scroll', measureTarget, { capture: true })
    }
  }, [targetingActive, selectedTargetCharacter, selectedTargetKey, ui.page])

  // 瞄准状态下的全局鼠标位置（仅在鼠标位于角色卡内时显示箭头）与 Esc 取消
  useEffect(() => {
    if (!targetingActive) {
      setHoveringTargetCard(false)
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !attacking) {
        setSelectedEnemyId(null)
        setSelectedTargetKey(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    if (selectedTargetCharacter) {
      setHoveringTargetCard(false)
      return () => {
        window.removeEventListener('keydown', onKeyDown)
      }
    }
    const onPointerMove = (event: PointerEvent) => {
      const targetEl = event.target instanceof Element ? event.target.closest('[data-target-card="true"]') : null
      setHoveringTargetCard(Boolean(targetEl))
      if (targetEl) {
        setPointerPos({ x: event.clientX, y: event.clientY })
      }
    }
    const clearHover = () => setHoveringTargetCard(false)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('pointerleave', clearHover)
    window.addEventListener('blur', clearHover)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerleave', clearHover)
      window.removeEventListener('blur', clearHover)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [targetingActive, attacking, selectedTargetCharacter])

  function handleSaveEnemyTemplate(draft: Omit<EnemyTemplate, 'id' | 'createdAt'>, editingId: string | null, alsoAddToHand: boolean) {
    let savedTemplate: EnemyTemplate
    if (editingId) {
      savedTemplate = {
        ...draft,
        id: editingId,
        createdAt: enemyLibrary.find(item => item.id === editingId)?.createdAt ?? Date.now(),
      }
      if (isGm) submit({ type: 'enemy.upsert', enemy: savedTemplate })
      else setLocalEnemyLibrary(prev => prev.map(item => (item.id === editingId ? savedTemplate : item)))
    } else {
      savedTemplate = {
        ...draft,
        id: crypto.randomUUID(),
        createdAt: Date.now(),
      }
      if (isGm) submit({ type: 'enemy.upsert', enemy: savedTemplate })
      else setLocalEnemyLibrary(prev => [savedTemplate, ...prev])
    }
    if (alsoAddToHand) {
      handleAddTemplateToHand(savedTemplate)
    }
  }

  function handleDuplicateEnemyTemplate(id: string) {
    const target = enemyLibrary.find(item => item.id === id)
    if (!target) return
    const copy: EnemyTemplate = {
      ...target,
      id: crypto.randomUUID(),
      name: nextNumberedName(target.name, enemyLibrary.map(item => item.name), true),
      createdAt: Date.now(),
    }
    delete copy.sourceId
    if (isGm) {
      submit({ type: 'enemy.upsert', enemy: copy })
      return
    }
    setLocalEnemyLibrary(prev => {
      const idx = prev.findIndex(item => item.id === id)
      const next = [...prev]
      next.splice(idx + 1, 0, copy)
      return next
    })
  }

  function handleDeleteEnemyTemplate(id: string) {
    if (isGm) {
      submit({ type: 'enemy.delete', id })
      return
    }
    setLocalEnemyLibrary(prev => prev.filter(item => item.id !== id))
  }

  const inspectingEnemy: EnemyCardDisplayData | null = useMemo(() => {
    if (!inspectingEnemyId) return null
    const card = enemyHand.find(item => item.instanceId === inspectingEnemyId)
    if (!card) return null
    const tpl = enemyLibrary.find(item => item.id === card.templateId)
    return {
      ...tpl,
      ...card,
      subtitle: tpl?.subtitle ?? card.subtitle,
      tier: tpl?.tier ?? card.tier,
      enemyType: tpl?.enemyType ?? card.enemyType,
      description: tpl?.description ?? card.description,
      motives: tpl?.motives ?? card.motives,
      attackWeapon: tpl?.attackWeapon ?? card.attackWeapon,
      attackRange: tpl?.attackRange ?? card.attackRange,
      attackDamageType: tpl?.attackDamageType ?? card.attackDamageType,
      experiences: tpl?.experiences ?? card.experiences,
      features: tpl?.features ?? card.features,
      source: tpl?.source ?? card.source,
    }
  }, [inspectingEnemyId, enemyHand, enemyLibrary])

  function handleAddTemplateToHand(template: EnemyTemplate) {
    setEnemyHand(prev => [...prev, createHandCardFromTemplate(template, prev.map(item => item.name))])
  }

  const handleMeasureCardRect = useCallback((instanceId: string, rect: DOMRect | null) => {
    if (rect) cardRectsRef.current.set(instanceId, rect)
    else cardRectsRef.current.delete(instanceId)
  }, [])

  function triggerDefeatFlight(cardId: string) {
    const cardRect = cardRectsRef.current.get(cardId)
    const fromX = cardRect ? cardRect.left + cardRect.width / 2 : window.innerWidth / 2
    const fromY = cardRect ? cardRect.top + cardRect.height / 2 : window.innerHeight - 90

    const triggerRect = combatTriggerRef.current?.getBoundingClientRect()
    const toX = triggerRect ? triggerRect.left + triggerRect.width / 2 : 280
    let toY = triggerRect ? triggerRect.top + triggerRect.height / 2 : 24
    // 若页面已向下滚动使恐惧卡在视口上方，则光束飞向顶部边缘对应方位
    if (toY < 16) toY = 16
    if (toY > window.innerHeight - 16) toY = window.innerHeight - 16

    const flightId = crypto.randomUUID()
    setFlights(prev => [...prev, { id: flightId, fromX, fromY, toX, toY }])
    setEnemyHand(prev => prev.filter(item => item.instanceId !== cardId))
    setDefeatingIds(prev => {
      const next = new Set(prev)
      next.delete(cardId)
      return next
    })
    setSelectedEnemyId(curr => (curr === cardId ? null : curr))
    if (selectedEnemyId === cardId) setSelectedTargetKey(null)

    scheduleCombatTimer(() => {
      setFlights(prev => prev.filter(item => item.id !== flightId))
      setAbsorbingPulse(true)
      scheduleCombatTimer(() => setAbsorbingPulse(false), 550)
    }, 480)
  }

  function handleUpdateEnemyMark(instanceId: string, resource: 'hp' | 'stress', nextMarked: number) {
    const card = enemyHand.find(item => item.instanceId === instanceId)
    if (!card || defeatingIds.has(instanceId)) return
    const max = resource === 'hp' ? card.hpMax : card.stressMax
    const clamped = Math.max(0, Math.min(max, nextMarked))
    const becameDefeated = resource === 'hp' && card.hpMarked < card.hpMax && clamped === card.hpMax

    setEnemyHand(prev => prev.map(item => item.instanceId === instanceId
      ? { ...item, [resource === 'hp' ? 'hpMarked' : 'stressMarked']: clamped }
      : item))
    const updated = { ...card, [resource === 'hp' ? 'hpMarked' : 'stressMarked']: clamped }
    for (const token of room?.map?.tokens ?? []) {
      if (token.binding?.kind === 'enemy' && token.binding.enemyId === instanceId) submit({ type: 'map.token.update', id: token.id, patch: { enemyStatus: { hpMarked: updated.hpMarked, hpMax: updated.hpMax, stressMarked: updated.stressMarked, stressMax: updated.stressMax, difficulty: updated.difficulty, majorThreshold: updated.majorThreshold, severeThreshold: updated.severeThreshold, attackModifier: updated.attackModifier } } })
    }

    if (becameDefeated) {
      addRoomLog(`${card.name} 生命耗尽，已击败`, '战斗', {
        kind: 'combat.enemyDefeated',
        actor: card.name,
        action: '生命耗尽',
        result: '已击败',
        tone: 'warn',
        category: '战斗',
      })
      setDefeatingIds(prev => new Set(prev).add(instanceId))
      scheduleCombatTimer(() => triggerDefeatFlight(instanceId), 480)
    }
  }

  function handleRemoveHandCard(instanceId: string) {
    setEnemyHand(prev => prev.filter(item => item.instanceId !== instanceId))
    if (selectedEnemyId === instanceId) {
      setSelectedEnemyId(null)
      setSelectedTargetKey(null)
    }
  }

  function showToast(toast: CombatToastData) {
    setCombatToast(toast)
    scheduleCombatTimer(() => {
      setCombatToast(curr => (curr?.id === toast.id ? null : curr))
    }, 4500)
  }

  async function handleConfirmEnemyAttack(enemyOverride?: EnemyHandCard, targetOverride?: CharacterSummary, advantageOverride?: DiceModifierMode) {
    const enemy = enemyOverride ?? selectedEnemy
    const target = targetOverride ?? selectedTargetCharacter
    const advantage = advantageOverride ?? attackAdvantage
    if (!enemy || !target || !ready || attacking) return

    const baseDamage = parseDamageFormula(enemy.damageFormula)
    if (baseDamage.kind === 'error') {
      sync.ui.setNotice(`【${enemy.name}】伤害公式无效：${baseDamage.message}`)
      return
    }

    const currentRoom = sync.getState().room
    const targetEffective = currentRoom
      ? computeEffectiveCharacter(target, currentRoom.statuses ?? [], automation.statusAutomationEnabled, currentRoom.statusDefs)
      : null
    const enemyMods = currentRoom
      ? resolveActorStatusModifiers(`enemy:${enemy.instanceId}`, currentRoom.statuses ?? [], automation.statusAutomationEnabled, currentRoom.statusDefs)
      : null
    const effectiveAdvantage: DiceModifierMode = advantage !== 'normal'
      ? advantage
      : (() => {
          const hasAdv = Boolean(targetEffective?.flags.grantAdvantageAgainst || enemyMods?.flags.rollAdvantage)
          const hasDisadv = Boolean(targetEffective?.flags.imposeDisadvantageAgainst || enemyMods?.flags.rollDisadvantage)
          if (hasAdv && !hasDisadv) return 'advantage'
          if (hasDisadv && !hasAdv) return 'disadvantage'
          return 'normal'
        })()
    const attackBonus = enemy.attackModifier + (enemyMods?.numeric.attackModifier.total ?? 0) + (enemyMods?.rollBonus.forScope('weapon').total ?? 0)

    setAttacking(true)
    setDiceTab('standard')

    try {
      const hitRequestId = sync.submit({
        type: 'dice.roll', enemyId: enemy.instanceId,
        payload: {
          mode: 'standard',
          modifier_mode: effectiveAdvantage,
          repeat: 1,
          modifier: attackBonus,
          dice: [{ sides: 20, count: 1 }],
        },
      })

      const { roll: hitRecord } = await sync.waitForEvent(
        (event): event is Extract<RoomEvent, { type: 'dice.rolled' }> => event.type === 'dice.rolled' && event.requestId === hitRequestId,
        { requestId: hitRequestId, timeoutMs: 10_000, timeoutMessage: '等待服务器返回掷骰结果超时' },
      )
      const hitResult = hitRecord.results[0]
      const hitTotal = hitResult?.total ?? 0
      const naturalD20 = hitResult?.kept_primary ?? hitResult?.primary_rolls[0]
      const evasion = targetEffective?.evasion.effective ?? parseEvasionValue(target.evasion)
      const isCrit = naturalD20 === 20
      const parsedDamage = applyCriticalDamage(baseDamage, isCrit)
      if (parsedDamage.kind === 'error') throw new Error(parsedDamage.message)
      const isHit = evasion === null ? true : hitTotal >= evasion

      const advSuffix = effectiveAdvantage === 'advantage' ? '(优势)' : effectiveAdvantage === 'disadvantage' ? '(劣势)' : ''
      const hitFormulaText = `1d20${advSuffix}[${naturalD20 ?? '?'}] ${formatSignedModifier(attackBonus)} = ${hitTotal}`

      const enemyActorKey: ActorKey = `enemy:${enemy.instanceId}`
      const finishEnemyRollStatuses = async (hit: boolean) => {
        const latestRoom = sync.getState().room
        if (!latestRoom || !automation.statusAutomationEnabled) return
        const preEnemyStatuses = [...(currentRoom?.statuses ?? [])]
        await runStatusTriggers({
          when: 'on_roll',
          actorKeys: [enemyActorKey],
          room: latestRoom,
          sync,
          statusesOverride: preEnemyStatuses,
        })
        if (hit) {
          await runStatusTriggers({
            when: 'on_hit',
            actorKeys: [enemyActorKey],
            room: sync.getState().room ?? latestRoom,
            sync,
            statusesOverride: preEnemyStatuses,
            targetRefs: [{ kind: 'character', name: target.name, generation: target.generation }],
          })
        }
      }

      if (evasion !== null && !isHit) {
        addRoomLog(`${enemy.name} 攻击 ${target.name}：${hitFormulaText} < 闪避 ${evasion}（未命中）`, '战斗', {
          kind: 'combat.enemyAttack',
          actor: enemy.name,
          action: '攻击',
          target: target.name,
          result: `未命中 (${hitTotal} < ${evasion})`,
          tone: 'miss',
          category: '战斗',
          steps: [{ label: '命中', value: `${hitFormulaText} < 闪避 ${evasion}` }],
        })
        if (!betaEnabled) {
          showToast({
            id: crypto.randomUUID(),
            enemyName: enemy.name,
            targetName: target.name,
            hitFormula: hitFormulaText,
            hitTotal,
            naturalD20,
            evasion,
            outcome: 'miss',
          })
        }
        await finishEnemyRollStatuses(false)
        setSelectedEnemyId(null)
        setSelectedTargetKey(null)
        return
      }

      // 命中（或目标未填写闪避）：自动掷伤害骰或结算固定伤害
      let damageTotal = 0
      let damageDetail = ''
      if (parsedDamage.kind === 'flat') {
        damageTotal = parsedDamage.value
        damageDetail = `固定伤害 ${damageTotal}`
      } else {
        const dmgRequestId = sync.submit({
          type: 'dice.roll',
          payload: {
            mode: 'standard',
            modifier_mode: 'normal',
            repeat: 1,
            modifier: parsedDamage.modifier,
            dice: parsedDamage.dice,
          },
        })
        const { roll: dmgRecord } = await sync.waitForEvent(
          (event): event is Extract<RoomEvent, { type: 'dice.rolled' }> => event.type === 'dice.rolled' && event.requestId === dmgRequestId,
          { requestId: dmgRequestId, timeoutMs: 10_000, timeoutMessage: '等待服务器返回掷骰结果超时' },
        )
        const dmgResult = dmgRecord.results[0]
        damageTotal = dmgResult?.total ?? 0
        const termsText = (dmgResult?.terms ?? []).map(t => `${t.notation}[${t.rolls.join(',')}]`).join(' + ')
        const modText = parsedDamage.modifier !== 0 ? ` ${parsedDamage.modifier > 0 ? '+' : '-'} ${Math.abs(parsedDamage.modifier)}` : ''
        damageDetail = `${termsText}${modText} = ${damageTotal}`
      }

      const enemyDamageBonus = enemyMods?.numeric.damageBonus.total ?? 0
      if (enemyDamageBonus !== 0) {
        damageTotal = Math.max(0, damageTotal + enemyDamageBonus)
        damageDetail = `${damageDetail}（状态修正 ${enemyDamageBonus >= 0 ? `+${enemyDamageBonus}` : enemyDamageBonus} → ${damageTotal}）`
      }

      const outcome: CombatToastData['outcome'] = evasion === null ? 'unverified' : isCrit ? 'crit' : 'hit'
      const outcomeLabel = outcome === 'crit' ? '暴击命中' : outcome === 'hit' ? '命中' : '未填闪避·直接掷伤'
      const attackTone: RoomNoticePayload['tone'] = outcome === 'crit' ? 'crit' : outcome === 'hit' ? 'hit' : 'info'
      const attackResult = outcome === 'crit'
        ? `暴击命中 · 伤害 ${damageTotal}`
        : outcome === 'hit'
          ? `命中 · 伤害 ${damageTotal}`
          : `未填闪避 · 伤害 ${damageTotal}`
      addRoomLog(
        `${enemy.name} 攻击 ${target.name}：${hitFormulaText}${evasion !== null ? ` ≥ 闪避 ${evasion}` : ''}（${outcomeLabel}）→ 伤害 ${damageDetail}`,
        '战斗',
        {
          kind: 'combat.enemyAttack',
          actor: enemy.name,
          action: '攻击',
          target: target.name,
          result: attackResult,
          tone: attackTone,
          category: '战斗',
          steps: [
            { label: '命中', value: `${hitFormulaText}${evasion !== null ? ` ≥ 闪避 ${evasion}` : '（未填闪避）'}` },
            { label: '伤害', value: damageDetail },
          ],
        },
      )

      if (!betaEnabled) {
        showToast({
          id: crypto.randomUUID(),
          enemyName: enemy.name,
          targetName: target.name,
          hitFormula: hitFormulaText,
          hitTotal,
          naturalD20,
          evasion,
          outcome,
          damageFormula: parsedDamage.normalized,
          damageTotal,
          damageDetail,
        })
      }

      const boundPlayerId = sync.getState().room?.characterBindings?.[target.name]
      if (isGm && automation.enabled && automation.mapEnabled && automation.enemyEnabled && automation.damagePromptOnHit && damageTotal > 0 && boundPlayerId) {
        const majorThreshold = targetEffective?.majorThreshold.effective ?? target.minorThreshold
        const severeThreshold = targetEffective?.severeThreshold.effective ?? target.majorThreshold
        const severity = damageSeverity(damageTotal, majorThreshold, severeThreshold)
        sync.submit({ type: 'combat.sendDamagePrompt', prompt: {
          id: crypto.randomUUID(), targetCharacterName: target.name, targetCharacterGeneration: target.generation,
          targetPlayerId: boundPlayerId, attackerName: enemy.name, hitTotal, evasion, critical: isCrit,
          damageTotal, damageDetail, ...severity,
        } })
      }
      await finishEnemyRollStatuses(true)

      setSelectedEnemyId(null)
      setSelectedTargetKey(null)
    } catch (cause) {
      sync.ui.setNotice(cause instanceof Error ? cause.message : '自动攻击掷骰失败，请重试。')
    } finally {
      setAttacking(false)
    }
  }

  function handleUndoActionResources(entries: ResourceUndoEntry[]) {
    if (!room || !entries.length) return
    for (const entry of [...entries].reverse()) {
      if (entry.name === 'room' && entry.resource === 'fear') {
        const delta = entry.delta > 0 ? 1 : -1
        for (let i = 0; i < Math.abs(entry.delta); i++) submit({ type: 'room.adjustFear', delta })
        continue
      }
      if (entry.resource.startsWith('enemy:')) continue
      const character = room.characters.find(c => c.name === entry.name)
      if (!character || entry.generation !== undefined && entry.generation !== character.generation) continue
      if (entry.resource === 'hope') {
        const delta = entry.delta > 0 ? 1 : -1
        for (let i = 0; i < Math.abs(entry.delta); i++) submit({ type: 'character.adjustHope', name: character.name, generation: character.generation, delta })
      } else if ((entry.resource === 'hp' || entry.resource === 'stress' || entry.resource === 'armor') && typeof entry.index === 'number') {
        submit({ type: 'character.setMark', name: character.name, generation: character.generation, resource: entry.resource, index: entry.index, marked: entry.delta > 0 })
      } else if (entry.resource.startsWith('indicator:')) {
        const indName = entry.resource.slice('indicator:'.length)
        const indicator = character.resources.indicators?.find(i => i.name === indName)
        if (indicator) {
          const delta = entry.delta > 0 ? 1 : -1
          for (let i = 0; i < Math.abs(entry.delta); i++) submit({ type: 'character.adjustIndicator', name: character.name, generation: character.generation, id: indicator.id, delta })
        }
      }
    }
    for (const { tokenId, enemyId, enemyStatus } of resolveEnemyUndoPatches(room.map?.tokens, entries)) {
      submit({ type: 'map.token.update', id: tokenId, patch: { enemyStatus } })
      if (enemyId) {
        setEnemyHand(current => current.map(card => card.instanceId === enemyId
          ? { ...card, hpMarked: enemyStatus.hpMarked, stressMarked: enemyStatus.stressMarked }
          : card))
      }
    }
    setCombatToast(null)
    setTopToast(null)
  }

  async function handleExecutePlayerAction(character: CharacterSummary, sourceToken: MapToken, action: ActionScript, targetTokens: MapToken[], selectTargetTokens: (block: Extract<ActionBlock, { kind: 'select_targets' }>) => Promise<MapToken[] | null>, getImprovised: () => { advantageCount: number; experienceBonus: number; experienceCount: number }) {
    const currentRoom = sync.getState().room
    if (!currentRoom || !ready) return
    const resolveTargets = (tokens: MapToken[]) => tokens.map(token => tokenToActionTarget(token, currentRoom.characters, enemyHand))
    const targets = resolveTargets(targetTokens)

    const choose = (title: string, options: Array<{ id: string; label: string }>) =>
      new Promise<string>((resolve, reject) => {
        setActionChoice({ title, options, resolve, reject })
      })

    const awaitInteraction = async (interactionId: string): Promise<{ outcome: 'success' | 'fail' | 'ignore'; rollTotal?: number }> => {
      setAwaitingInteractionId(interactionId)
      try {
        const event = await sync.waitForEvent(
          (item): item is Extract<RoomEvent, { type: 'action.interactionResolved' }> => item.type === 'action.interactionResolved' && item.interactionId === interactionId,
          { timeoutMs: 20_000 },
        )
        return { outcome: event.outcome, rollTotal: event.rollTotal }
      } catch {
        submit({ type: 'action.resolveInteraction', interactionId, outcome: 'ignore' })
        return { outcome: 'ignore' }
      } finally {
        setAwaitingInteractionId(curr => (curr === interactionId ? null : curr))
      }
    }

    const promptGmReaction = isGm
      ? (request: { targets: Array<{ name: string }>; trait: ActionInteractionPrompt['trait']; difficulty: number; actionName: string; attackerName: string }) =>
          new Promise<GmReactionRollMode>(resolve => {
            setGmReactionPrompt({
              prompt: {
                id: crypto.randomUUID(),
                createdAt: new Date().toISOString(),
                attackerName: request.attackerName,
                actionName: request.actionName,
                trait: request.trait,
                difficulty: request.difficulty,
                targetNames: request.targets.map(t => t.name),
              },
              resolve: mode => {
                setGmReactionPrompt(null)
                resolve(mode)
              },
            })
          })
      : undefined

    try {
      const result = await runActionScript({
        mode: 'live',
        script: action,
        actor: { kind: 'character', name: character.name, generation: character.generation, tokenId: sourceToken.id },
        room: currentRoom,
        sync,
        targets,
        selectTargets: async block => {
          const selected = await selectTargetTokens(block)
          return selected === null ? null : resolveTargets(selected)
        },
        getImprovised,
        onTokenMove: (tokenId, direction) => {
          setTokenMoveModes(current => ({ ...current, [tokenId]: direction }))
          window.clearTimeout(tokenMoveTimers.current[tokenId])
          tokenMoveTimers.current[tokenId] = window.setTimeout(() => {
            setTokenMoveModes(current => {
              const next = { ...current }
              delete next[tokenId]
              return next
            })
            delete tokenMoveTimers.current[tokenId]
          }, 400)
        },
        choose,
        awaitInteraction,
        promptGmReaction,
        onNotice: msg => sync.ui.setNotice(msg),
        onStatusIncompatible: info => setStatusMismatch(info),
      })
      const publicSummary = formatActionRoomSummary(result.trace)
      const localSummary = formatActionRoomSummary(result.trace, { includeHidden: isGm })
      const concisePublic = formatActionConciseSummary(result.trace)
      const conciseLocal = formatActionConciseSummary(result.trace, { includeHidden: isGm })
      const publicSteps = formatActionNoticeSteps(result.trace)
      const targetLabel = targets.map(t => t.name).join('、') || undefined
      const hasPublicStep = result.trace.some(step => !step.hidden && step.kind !== 'select_targets' && step.kind !== 'if_else' && step.kind !== 'prompt_choice')
      const publicResult = (result.aborted ? `行动中止：${concisePublic}` : concisePublic).slice(0, 200)
      const localResult = (result.aborted ? `行动中止：${conciseLocal}` : conciseLocal).slice(0, 200)
      const undoEntries = result.undo.length > 0 ? result.undo : undefined
      let logRequestId: string | null = null
      if (hasPublicStep) {
        logRequestId = addRoomLog(`${character.name} 使用「${action.name}」：${publicSummary}`, '行动', {
          kind: 'action.executed',
          actor: character.name,
          action: action.name,
          ...(targetLabel ? { target: targetLabel } : {}),
          result: publicResult,
          tone: result.aborted ? 'miss' : 'hit',
          category: '行动',
          ...(publicSteps.length > 0 ? { steps: publicSteps } : {}),
        })
      }
      if (betaEnabled) {
        if (logRequestId) {
          if (undoEntries || (isGm && localResult !== publicResult)) {
            localToastEnhancementsRef.current.set(logRequestId, {
              ...(undoEntries ? { undoEntries } : {}),
              ...(isGm && localResult !== publicResult ? { localResult } : {}),
              expiresAt: Date.now() + 10_000,
            })
          }
        } else {
          showTopToast({
            id: crypto.randomUUID(),
            actor: character.name,
            action: targetLabel ? `${action.name} → ${targetLabel}` : action.name,
            result: localResult,
            tone: result.aborted ? 'miss' : 'hit',
            ...(undoEntries ? { undoEntries } : {}),
            isLocalInitiator: true,
          })
        }
      } else {
        showToast({
          id: crypto.randomUUID(),
          enemyName: character.name,
          targetName: targets.map(t => t.name).join('、') || action.name,
          hitFormula: action.name,
          hitTotal: 0,
          evasion: null,
          outcome: result.aborted ? 'miss' : 'hit',
          actionSummary: result.aborted ? `行动中止：${localSummary}` : localSummary,
          undoEntries,
        })
      }
    } catch (cause) {
      if (cause instanceof ActionInterruptedError) {
        const parts: string[] = []
        if (cause.confirmedBatches > 0) parts.push(`已确认 ${cause.confirmedBatches} 批变更`)
        if (cause.pendingBatches > 0) parts.push(`待核对 ${cause.pendingBatches} 批`)
        const note = `行动已取消（${parts.join('，')}）`
        sync.ui.setNotice(note)
        if (betaEnabled) {
          const cancelReqId = addRoomLog(`${character.name} 取消「${action.name}」：${note}`, '行动', {
            kind: 'action.cancelled',
            actor: character.name,
            action: action.name,
            result: note.slice(0, 200),
            tone: 'warn',
            category: '行动',
          })
          if (cancelReqId && cause.undo.length > 0) {
            localToastEnhancementsRef.current.set(cancelReqId, {
              undoEntries: cause.undo,
              expiresAt: Date.now() + 10_000,
            })
          }
        } else if (cause.undo.length > 0) {
          showToast({
            id: crypto.randomUUID(),
            enemyName: character.name,
            targetName: action.name,
            hitFormula: action.name,
            hitTotal: 0,
            evasion: null,
            outcome: 'miss',
            actionSummary: note,
            undoEntries: cause.undo,
          })
        }
        return
      }
      if (cause instanceof Error && cause.message === 'ACTION_CANCELLED') return
      sync.ui.setNotice(cause instanceof Error ? cause.message : '行动执行失败')
    }
  }

  async function handleReactionRoll(prompt: ActionInteractionPrompt) {
    const targetChar = room?.characters.find(c => c.name === prompt.targetCharacterName)
    const effectiveTarget = room && targetChar
      ? computeEffectiveCharacter(targetChar, room.statuses ?? [], automation.statusAutomationEnabled, room.statusDefs)
      : null
    const modifier = effectiveTarget?.attributes[prompt.trait]?.effective ?? (Number(targetChar?.attributes[prompt.trait]) || 0)
    const reqId = sync.submit({
      type: 'dice.roll',
      silentLog: true,
      payload: {
        mode: 'dual',
        reaction: true,
        source_character_name: prompt.targetCharacterName,
        modifier_mode: 'normal',
        repeat: 1,
        modifier,
        dice: [],
      },
    })
    try {
      const { roll: record } = await sync.waitForEvent(
        (event): event is Extract<RoomEvent, { type: 'dice.rolled' }> => event.type === 'dice.rolled' && event.requestId === reqId,
        { requestId: reqId, timeoutMs: 10_000, timeoutMessage: '等待服务器返回掷骰结果超时' },
      )
      const first = record.results[0]
      const total = first?.total ?? 0
      const outcome = first && isDualRollSuccess(first, prompt.difficulty) ? 'success' : 'fail'
      submit({ type: 'action.resolveInteraction', interactionId: prompt.id, outcome, rollTotal: total })
      setReactionPromptQueue(queue => queue.filter(item => item.id !== prompt.id))
    } catch {
      submit({ type: 'action.resolveInteraction', interactionId: prompt.id, outcome: 'ignore' })
      setReactionPromptQueue(queue => queue.filter(item => item.id !== prompt.id))
    }
  }

  const activeToastTone = betaEnabled ? topToast?.tone : combatToast?.outcome
  const toastContent = betaEnabled
    ? (topToast && <>
      <div className="top-toast__body">
        <div className="top-toast__headline">
          <span className="top-toast__actor">{topToast.actor}</span>
          <span className="top-toast__sep" aria-hidden="true">·</span>
          <span className="top-toast__action">{topToast.action}</span>
        </div>
        <div className="top-toast__result">{topToast.result}</div>
      </div>
      <div className="combat-toast__actions">
        {topToast.isLocalInitiator && topToast.undoEntries && topToast.undoEntries.length > 0 && (
          <button type="button" className="combat-toast__close" onClick={() => handleUndoActionResources(topToast.undoEntries!)}>撤销资源</button>
        )}
        <button type="button" className="combat-toast__close" onClick={() => setTopToast(null)}>关闭</button>
      </div>
    </>)
    : (combatToast && <>
      <div className="combat-toast__body">
        <div className="combat-toast__title">
          {combatToast.actionSummary ? (
            <>
              {combatToast.enemyName} · <b>{combatToast.hitFormula}</b>
              {combatToast.targetName && combatToast.targetName !== combatToast.hitFormula ? ` ➔ ${combatToast.targetName}` : ''}
            </>
          ) : (
            <>
              {combatToast.enemyName} ➔ <b>{combatToast.targetName}</b>
              {combatToast.outcome === 'crit' && ' · 自然20暴击！'}
              {combatToast.outcome === 'hit' && ' · 命中！'}
              {combatToast.outcome === 'miss' && ' · 未命中'}
              {combatToast.outcome === 'unverified' && ' · 目标未填闪避'}
            </>
          )}
        </div>
        {combatToast.actionSummary ? (
          <div className="combat-toast__line">{combatToast.actionSummary}</div>
        ) : (
          <>
            <div className="combat-toast__line">命中：{combatToast.hitFormula}{combatToast.evasion !== null ? ` vs 闪避 ${combatToast.evasion}` : ''}</div>
            {combatToast.damageDetail && <div className="combat-toast__line">伤害：{combatToast.damageDetail}</div>}
          </>
        )}
      </div>
      <div className="combat-toast__actions">
        {combatToast.undoEntries && combatToast.undoEntries.length > 0 && (
          <button type="button" className="combat-toast__close" onClick={() => handleUndoActionResources(combatToast.undoEntries!)}>撤销资源</button>
        )}
        <button type="button" className="combat-toast__close" onClick={() => setCombatToast(null)}>关闭</button>
      </div>
    </>)

  return <main className="desktop-app">
    {/* 攻击战报浮层 */}
    <div ref={toastRef} popover="manual" className={`combat-toast ${betaEnabled ? 'combat-toast--v2' : ''} ${activeToastTone ? `is-${activeToastTone}` : ''}`} role="status" aria-live="polite">
    {toastContent}
    </div>

    <div className="room-topbar">
      {/* X卡全局暂停横幅 */}
      {room?.xCard.active && (
        <div className="xcard-alert-bar show">
          暂停中 · X卡已触发
        </div>
      )}
      <RoomToolbar
        roomName={room?.name ?? '正在同步房间'}
        inviteCode={session.inviteCode}
        status={state.connection}
        activeCount={room?.members.filter(m => m.online).length}
        members={room?.members ?? []}
        currentPlayerId={session.playerId}
        gmId={currentGmId}
        onEvictMember={playerId => {
          const name = Object.entries(room?.characterBindings ?? {}).find(([, owner]) => owner === playerId)?.[0]
          if (name) submit({ type: 'room.evictSeat', seat: `character:${name}` })
        }}
        xCardNode={<XCard active={Boolean(room?.xCard.active)} ready={ready} onChange={handleXCardChange} />}
        activePoll={room?.activePoll}
        onPollStart={(title, options, anonymous, durationSeconds) => submit({ type: 'room.pollStart', title, options, anonymous, durationSeconds })}
        onPollClose={pollId => submit({ type: 'room.pollClose', pollId })}
        automation={automation}
        onStatusEditor={room && room.betaFeaturesEnabled && canOpenStatusEditor ? () => setStatusEditorOpen(true) : undefined}
        onAutomation={isGm ? () => setAutomationOpen(true) : undefined}
        onPermissions={isGm ? () => setPermissionsOpen(true) : undefined}
        onExport={() => sync.ui.setDialog('backup')}
        onLeave={onLeave}
        onDelete={isGm || (room?.members[0]?.nickname === session.nickname && Boolean(ownerKey)) ? () => { setDeleteError(''); setDeleteOpen(true) } : undefined}
      />
    </div>

    <div className="desktop-workspace">
      {ui.notice && (
        <div className="notice" role="alert">
          <span>{ui.notice}</span>
          <button type="button" onClick={() => sync.ui.setNotice(null)}>知道了</button>
        </div>
      )}

      {state.connection === 'expired' && (
        <div className="expired-state" role="alert">
          <h2>房间或会话已过期</h2>
          <p>请返回首页重新加入。</p>
          <button className="button button--primary" onClick={onLeave}>返回首页</button>
        </div>
      )}

      {!room && !onEntryResult && state.connection !== 'expired' ? (
        <div className="loading-state" role="status">
          <span />
          <p>正在建立安全连接并同步房间…</p>
        </div>
      ) : room && (
        <div className="desktop-content">
          {/* 模块一：状态 (恐惧点 + 倒计时) */}
          <section className="section-block">
            <div className="section-head">
              <h2 className="section-title">状态</h2>
            </div>
            <div className="status-grid">
              <FearTracker
                value={room.fear.value}
                max={room.fear.max}
                ready={ready}
                canEdit={canControlFear}
                onChange={handleFearChange}
                combatSlot={
                  (showEnemyEntry || showMapEntry) ? (
                    <>
                      {showEnemyEntry && (
                        <button
                          ref={combatTriggerRef}
                          type="button"
                          className={`btn-combat-entry ${absorbingPulse ? 'is-absorbing' : ''}`}
                          onClick={() => setCombatDialogOpen(true)}
                        >
                          <span className="btn-combat-entry__title">敌人</span>
                        </button>
                      )}
                      {showMapEntry && (
                        <button type="button" className="btn-combat-entry btn-map-entry" disabled={!room.map} onClick={() => setMapOpen(true)}>
                          <span className="btn-combat-entry__title">地图</span>
                        </button>
                      )}
                    </>
                  ) : undefined
                }
              />
              <CountdownTracker
                clocks={room.clocks}
                ready={ready}
                canEdit={canControlCountdown}
                onCreate={(name, max) => submit({ type: 'clock.create', id: crypto.randomUUID(), name, max })}
                onAdjust={(id, delta) => submit({ type: 'clock.adjust', id, delta })}
                onReset={id => submit({ type: 'clock.reset', id })}
                onDelete={id => submit({ type: 'clock.delete', id })}
              />
            </div>
          </section>

          {/* 模块二：玩家 (一行四卡) */}
          <CharacterPanelBoard
            roomId={session.roomId}
            characters={room.characters}
            page={ui.page}
            ready={ready}
            targetingActive={targetingActive}
            selectedTargetKey={selectedTargetKey}
            onSelectTarget={character => setSelectedTargetKey(`${character.name}:${character.generation}`)}
            onPage={sync.ui.setPage}
            onHope={handleHopeChange}
            onMark={mark}
            onDetail={character => void openDetail(character)}
            onActions={canOpenActionEditor ? character => setActionEditorName(character.name) : undefined}
            onDelete={remove}
            onAddIndicator={(character, name, value) => submit({ type: 'character.addIndicator', name: character.name, generation: character.generation, id: crypto.randomUUID(), indicatorName: name, value })}
            onAdjustIndicator={(character, id, delta) => submit({ type: 'character.adjustIndicator', name: character.name, generation: character.generation, id, delta })}
            onQuickRollStat={quickRollStat}
            bindings={room.characterBindings}
            playerId={session.playerId}
            isGm={isGm}
            canOperateUnbound={canControlUnboundCharacter}
            actionEditorEnabled={automation.enabled && automation.actionEditor}
            statusAutomationEnabled={automation.statusAutomationEnabled}
            statusDefs={room.statusDefs}
            characterActions={room.characterActions}
            statuses={room.statuses}
            onApplyStatus={applyStatusWithTriggers}
            onRemoveStatus={(status: ActorStatus) => submit({ type: 'status.remove', actorKey: status.actorKey, id: status.id })}
            activeRest={room.activeRest ?? null}
            myBoundCharacterName={myBoundCharacterName}
            onSetRest={isGm ? rest => submit({ type: 'room.setRest', rest }) : undefined}
            onRestAction={(character, action) => submit({ type: 'character.restAction', name: character.name, generation: character.generation, action })}
          />

          {/* 模块三：掷骰 (对称三栏：房间记录 + 掷骰操作 + 掷骰记录) */}
          <DicePanel
            ref={dicePanelRef}
            dice={room.dice}
            ready={ready}
            pending={sync.pending().some(entry => entry.command.type === 'dice.roll')}
            activeTab={diceTab}
            automation={automation}
            reactionMode={reactionMode}
            onReactionModeChange={setReactionMode}
            onActiveTabChange={setDiceTab}
            onRoll={(request: DiceRollRequest) => executeDualRollWithStatuses(request, request.source_character_name ?? myBoundCharacterName)}
            onClear={() => submit({ type: 'dice.clearHistory' })}
            roomLog={roomLog}
            onClearRoomLog={handleClearRoomLog}
            betaEnabled={betaEnabled}
          />
        </div>
      )}
    </div>

    {/* 底部敌人手牌 & 杀戮尖塔式瞄准箭头 */}
    {room && automation.enemyEnabled && (
      <>
        <EnemyHandDock
          hand={enemyHand}
          selectedId={selectedEnemyId}
          defeatingIds={defeatingIds}
          targetCharacter={selectedTargetCharacter}
          advantage={attackAdvantage}
          attacking={attacking}
          ready={ready}
          onSelectCard={id => {
            setSelectedEnemyId(id)
            setSelectedTargetKey(null)
          }}
          onChangeAdvantage={setAttackAdvantage}
          onUpdateMark={handleUpdateEnemyMark}
          onRemoveCard={handleRemoveHandCard}
          onInspectFeatures={card => setInspectingEnemyId(card.instanceId)}
          onConfirmAttack={() => void handleConfirmEnemyAttack()}
          onCancel={() => {
            setSelectedEnemyId(null)
            setSelectedTargetKey(null)
          }}
          onSelectedAnchorChange={setSelectedCardAnchor}
          onMeasureCardRect={handleMeasureCardRect}
        />
        <AimingArrowOverlay
          from={
            targetingActive && ((selectedTargetCharacter && lockedTargetAnchor) || (!selectedTargetCharacter && hoveringTargetCard && pointerPos))
              ? selectedCardAnchor
              : null
          }
          to={
            targetingActive
              ? (selectedTargetCharacter && lockedTargetAnchor
                  ? lockedTargetAnchor
                  : (!selectedTargetCharacter && hoveringTargetCard ? pointerPos : null))
              : null
          }
          hasTargetHover={Boolean(selectedTargetCharacter && lockedTargetAnchor) || hoveringTargetCard}
          flights={flights}
        />
      </>
    )}

    {mapOpen && automation.mapEnabled && room?.map && <MapPanel
      map={room.map}
      maps={room.maps}
      activeMapId={room.activeMapId}
      tokenLibrary={room.tokenLibrary}
      enemies={room.enemies}
      sync={sync}
      pending={sync.pending()}
      connected={ready}
      onClose={() => setMapOpen(false)}
      automation={automation}
      isGm={isGm}
      canEditOverlay={canEditMapOverlay}
      myBoundCharacterName={myBoundCharacterName}
      canOperateUnbound={permissions.playerUnboundCharacter}
      onHope={handleHopeChange}
      onMark={mark}
      enemyHand={enemyHand}
      characters={room.characters}
      characterActions={room.characterActions}
      statuses={room.statuses}
      statusDefs={room.statusDefs}
      sceneActive={Boolean(room.sceneActive)}
      spotlightTokenId={room.spotlightTokenId ?? null}
      betaEnabled={Boolean(room.betaFeaturesEnabled)}
      onToggleScene={isGm && room.betaFeaturesEnabled ? handleToggleScene : undefined}
      onSetSpotlight={room.betaFeaturesEnabled ? handleSetSpotlight : undefined}
      onMapAttack={(enemy, target, advantage) => handleConfirmEnemyAttack(enemy, target, advantage)}
      onInspectEnemy={enemyId => setInspectingEnemyId(enemyId)}
      onExecuteAction={handleExecutePlayerAction}
      tokenMoveModes={tokenMoveModes}
      onOpenActionEditor={canOpenActionEditor ? character => setActionEditorName(character.name) : undefined}
      onApplyStatus={applyStatusWithTriggers}
      onRemoveStatus={(status: ActorStatus) => submit({ type: 'status.remove', actorKey: status.actorKey, id: status.id })}
      combatToast={activeToastVisible && <div className={`combat-toast ${betaEnabled ? 'combat-toast--v2' : ''} ${activeToastTone ? `is-${activeToastTone}` : ''}`} role="status" aria-live="polite">{toastContent}</div>}
      onDialogChange={setMapDialogEl}
    />}
    {awaitingInteractionId && isGm && (
      <div className="notice" role="status" style={{ position: 'fixed', bottom: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 1200 }}>
        <span>正在等待目标完成反应掷骰（20 秒超时）…</span>
        <button type="button" onClick={() => submit({ type: 'action.resolveInteraction', interactionId: awaitingInteractionId, outcome: 'ignore' })}>GM 跳过</button>
      </div>
    )}
    {actionChoice && (
      <ActionChoiceModal
        title={actionChoice.title}
        options={actionChoice.options}
        onSelect={id => {
          const resolve = actionChoice.resolve
          setActionChoice(null)
          resolve(id)
        }}
        onCancel={() => {
          const reject = actionChoice.reject
          setActionChoice(null)
          reject(new Error('ACTION_CANCELLED'))
        }}
      />
    )}
    {reactionPrompt && (
      <ReactionRollModal
        key={reactionPrompt.id}
        prompt={reactionPrompt}
        ready={ready}
        mapOpen={mapOpen}
        onRoll={() => handleReactionRoll(reactionPrompt)}
        onIgnore={() => {
          submit({ type: 'action.resolveInteraction', interactionId: reactionPrompt.id, outcome: 'ignore' })
          setReactionPromptQueue(queue => queue.filter(item => item.id !== reactionPrompt.id))
        }}
      />
    )}
    {gmReactionPrompt && (
      <GmReactionRollModal
        key={gmReactionPrompt.prompt.id}
        prompt={gmReactionPrompt.prompt}
        ready={ready}
        mapOpen={mapOpen}
        onChoice={gmReactionPrompt.resolve}
      />
    )}
    {actionEditorName && canOpenActionEditor && room && (() => {
      const targetChar = room.characters.find(c => c.name === actionEditorName)
      if (!targetChar) return null
      const canEditActions = isGm || room.characterBindings?.[targetChar.name] === session.playerId
      return (
        <ActionEditorDialog
          key={`${targetChar.name}:${targetChar.generation}`}
          character={targetChar}
          initialActions={room.characterActions?.[targetChar.name] ?? []}
          room={room}
          authorName={session.nickname}
          ready={ready}
          readOnly={!canEditActions}
          onSave={async actions => {
            const requestId = sync.submit({ type: 'character.saveActions', name: targetChar.name, generation: targetChar.generation, actions })
            await sync.waitForCommit(requestId)
          }}
          onOpenStatusEditor={room.betaFeaturesEnabled && canOpenStatusEditor ? () => setStatusEditorOpen(true) : undefined}
          onClose={() => setActionEditorName(null)}
        />
      )
    })()}
    {room?.betaFeaturesEnabled && canOpenStatusEditor && statusEditorOpen && (
      <StatusEditorDialog
        statusDefs={room.statusDefs ?? []}
        statusAutomationEnabled={automation.statusAutomationEnabled}
        authorName={session.nickname}
        roomCode={room.inviteCode}
        ready={ready}
        onSaveDef={async (def: RoomStatusDef) => {
          const requestId = sync.submit({ type: 'statusDef.save', def })
          await sync.waitForCommit(requestId)
        }}
        onDeleteDef={async (id: string) => {
          const requestId = sync.submit({ type: 'statusDef.delete', id })
          await sync.waitForCommit(requestId)
        }}
        onClose={() => setStatusEditorOpen(false)}
      />
    )}
    {damagePrompt && room && (() => {
      const targetCharacter = room.characters.find(character => character.name === damagePrompt.targetCharacterName && character.generation === damagePrompt.targetCharacterGeneration)
      if (!targetCharacter) return null
      const effectiveTarget = computeEffectiveCharacter(targetCharacter, room.statuses ?? [], automation.statusAutomationEnabled, room.statusDefs)
      return (
        <CombatDamageModal
          key={damagePrompt.id}
          prompt={damagePrompt}
          resources={targetCharacter.resources}
          ready={ready}
          mapOpen={mapOpen}
          preventArmorMark={effectiveTarget.flags.preventArmorMark}
          preventArmorMarkSources={effectiveTarget.flagSources.preventArmorMark}
          onResolve={(action, hpMarks, armorMarks) => {
            try {
              sync.submit({ type: 'combat.resolveDamagePrompt', promptId: damagePrompt.id, characterName: damagePrompt.targetCharacterName, generation: damagePrompt.targetCharacterGeneration, action, hpMarks, armorMarks })
              setDamagePromptQueue(queue => queue.filter(item => item.id !== damagePrompt.id))
            } catch (cause) { if (action === 'ignore') setDamagePromptQueue(queue => queue.filter(item => item.id !== damagePrompt.id)); else sync.ui.setNotice(cause instanceof Error ? cause.message : '伤害确认失败') }
          }}
        />
      )
    })()}
    {room?.activePoll && <RoomPollModal poll={room.activePoll} playerId={session.playerId} canClose={isGm || room.activePoll.createdById === session.playerId} mapOpen={mapOpen} waitingContainer={mapDialogEl} onVote={(pollId, optionId) => submit({ type: 'room.pollVote', pollId, optionId })} onClose={pollId => submit({ type: 'room.pollClose', pollId })} />}

    {combatDialogOpen && automation.enemyEnabled && (
      <EnemyLibraryDialog
        library={enemyLibrary}
        handCount={enemyHand.length}
        onClose={() => setCombatDialogOpen(false)}
        onSaveTemplate={handleSaveEnemyTemplate}
        onDuplicateTemplate={handleDuplicateEnemyTemplate}
        onDeleteTemplate={handleDeleteEnemyTemplate}
        onAddToHand={handleAddTemplateToHand}
        onClearHand={() => {
          setEnemyHand([])
          setSelectedEnemyId(null)
          setSelectedTargetKey(null)
          setInspectingEnemyId(null)
        }}
      />
    )}

    {inspectingEnemy && (
      <EnemyFeatureModal
        enemy={inspectingEnemy}
        mapOpen={mapOpen}
        onClose={() => setInspectingEnemyId(null)}
      />
    )}

    {detail && detailState && (
      <CharacterDetailDialog
        name={detail.character.name}
        spellcastTrait={liveDetail?.spellcastTrait ?? detail.character.spellcastTrait}
        state={detailState}
        ready={ready && (isGm || room?.characterBindings?.[detail.character.name] === session.playerId || canControlUnboundCharacter)}
        onClose={closeDetail}
        onRetry={() => void openDetail(detail.character)}
        onGoldChange={(index, marked) => mark(detail.character, 'gold', index, marked)}
      />
    )}

    {ui.dialog === 'backup' && (
      <BackupDialog onClose={() => sync.ui.setDialog(null)} onExport={exportBackup} />
    )}
    {automationOpen && <AutomationDialog automation={automation} betaEnabled={Boolean(room?.betaFeaturesEnabled)} ready={ready} onClose={() => setAutomationOpen(false)} onChange={(patch: RoomAutomationPatch) => submit({ type: 'room.updateAutomation', patch })} />}
    {permissionsOpen && <PermissionsDialog permissions={permissions} ready={ready} onClose={() => setPermissionsOpen(false)} onChange={(patch: RoomPermissionsPatch) => submit({ type: 'room.updatePermissions', patch })} />}

    {statusMismatch && (
      <StatusMismatchDialog info={statusMismatch} mapOpen={mapOpen} onClose={() => setStatusMismatch(null)} />
    )}
    {deleteOpen && (
      <div className="modal-overlay show" role="dialog" aria-modal="true" aria-labelledby="delete-room-title">
        <div className="modal-box modal-box--sm">
          <div className="modal-bar">
            <h2 id="delete-room-title">彻底删除房间</h2>
            <button type="button" disabled={deleting} onClick={() => setDeleteOpen(false)}>关闭</button>
          </div>
          <div className="modal-content delete-room-confirmation">
            <p>确定删除房间“{room?.name}”吗？</p>
            <p>角色卡、资源状态、掷骰记录及所有房间数据都会被永久删除，无法恢复。</p>
            {deleteError && <p className="delete-room-error" role="alert">{deleteError}</p>}
            <div className="delete-room-actions">
              <button type="button" disabled={deleting} onClick={() => setDeleteOpen(false)}>取消</button>
              <button type="button" className="btn-alert-confirm" disabled={deleting} onClick={() => void deleteRoom()}>
                {deleting ? '正在删除…' : '确认彻底删除'}
              </button>
            </div>
          </div>
        </div>
      </div>
    )}
  </main>
}

export default function DesktopRoom(props: Parameters<typeof ConnectedRoom>[0] & { onSeatPicker?: (notice?: string) => void }) {
  const [active, setActive] = useState<DesktopSession | null>(() => props.session.seat ? props.session : null)
  const [notice, setNotice] = useState('')
  useEffect(() => { if (active?.seat) localStorage.setItem(`dhol:seat:${active.roomId}`, active.seat) }, [active])
  const switchIdentity = (message = '') => {
    if (props.onSeatPicker) {
      props.onSeatPicker(message)
      return
    }
    setNotice(message)
    setActive(null)
  }
  if (!active) return <SeatPickerView session={props.session} notice={notice} onLeave={props.onLeave} onEnter={next => {
    setActive(next)
    props.onSessionRefresh?.(next)
  }} />
  return <ConnectedRoom {...props} session={active} onLeave={() => switchIdentity()} onEntryResult={message => {
    if (message?.includes('SEAT_EVICTED')) switchIdentity('你已被 GM 移出该席位，请重新选择身份')
    else if (message?.includes('SEAT_')) switchIdentity('席位已被占用或不存在，请刷新并重新选择身份')
    else props.onEntryResult?.(message)
  }} />
}
