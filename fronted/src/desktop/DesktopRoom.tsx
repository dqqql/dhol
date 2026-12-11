import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import MapPanel from './map/MapPanel'
import { normalizeRoomAutomation, isActionEditorBetaRoom, type ActionBlock, type ActionInteractionPrompt, type ActionScript, type ActorStatus, type CharacterResources, type CharacterSheetJson, type CharacterSummary, type CombatDamagePrompt, type DiceModifierMode, type DiceRollRecord, type DiceRollRequest, type MapToken, type RoomAutomationPatch, type TrackResource } from '@dhgc/shared/desktop'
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
import BackupDialog from './components/BackupDialog'
import AutomationDialog from './components/AutomationDialog'
import EnemyLibraryDialog from './combat/EnemyLibraryDialog'
import EnemyHandDock from './combat/EnemyHandDock'
import AimingArrowOverlay, { type Point2D } from './combat/AimingArrowOverlay'
import { applyCriticalDamage, formatSignedModifier, parseDamageFormula, parseEvasionValue } from './combat/damage-formula'
import { damageSeverity } from './combat/damage-severity'
import CombatDamageModal from './combat/CombatDamageModal'
import ActionEditorDialog from './actions/ActionEditorDialog'
import ActionChoiceModal from './actions/ActionChoiceModal'
import ReactionRollModal from './actions/ReactionRollModal'
import { formatActionRoomSummary, resolveEnemyUndoPatches, runActionScript, type ActionTarget, type ResourceUndoEntry } from './actions/action-runner'
import {
  createHandCardFromTemplate,
  loadEnemyHand,
  loadEnemyLibrary,
  nextNumberedName,
  saveEnemyHand,
  saveEnemyLibrary,
} from './combat/enemy-storage'
import type { AttackRollAdvantage, CombatToastData, EnemyHandCard, EnemyTemplate, LightAbsorbFlight } from './combat/enemy-types'
import { clearRoomBrowserState, loadLegacyCountdowns } from './room-browser-state'
import { clearRoomOwnerKey, getRoomOwnerKey, getRoomOwnerKeyByCode, saveRoomHistoryItem, saveRoomOwnerKey } from './room-history'
import './components/character-panel/character-panel.css'
import './combat/combat.css'

export default function DesktopRoom({ session, onLeave, onSessionRefresh }: { session: DesktopSession; onLeave: () => void; onSessionRefresh?: (next: DesktopSession) => void }) {
  const sync = useMemo(() => new RoomSync({
    roomId: session.roomId,
    actorId: session.playerId,
    websocketUrl: session.websocketUrl,
    storage: localStorage,
    client: { visibilityTarget: document }
  }), [session])

  const lifecycle = useRef(0)
  const dicePanelRef = useRef<HTMLElement>(null)
  const quickRollSequence = useRef(0)
  const legacyClocksQueued = useRef(false)
  const ownerRecoveryAttempt = useRef<string | null>(null)
  const [diceTab, setDiceTab] = useState<DicePanelTab>('dual')
  const [reactionMode, setReactionMode] = useState(false)
  const [automationOpen, setAutomationOpen] = useState(false)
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
  const [enemyLibrary, setEnemyLibrary] = useState<EnemyTemplate[]>(() => loadEnemyLibrary(localStorage))
  const [enemyHand, setEnemyHand] = useState<EnemyHandCard[]>(() => loadEnemyHand(localStorage, session.roomId))
  const lastEnemyTokenStatus = useRef(new Map<string, string>())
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
  const toastRef = useRef<HTMLDivElement>(null)
  const [damagePrompt, setDamagePrompt] = useState<CombatDamagePrompt | null>(null)
  const [actionEditorName, setActionEditorName] = useState<string | null>(null)
  const [tokenMoveModes, setTokenMoveModes] = useState<Record<string, 'knockback' | 'pull'>>({})
  const tokenMoveTimers = useRef<Record<string, number>>({})
  useEffect(() => () => { for (const timer of Object.values(tokenMoveTimers.current)) window.clearTimeout(timer) }, [])
  const [actionChoice, setActionChoice] = useState<{ title: string; options: Array<{ id: string; label: string }>; resolve: (id: string) => void; reject: (err: Error) => void } | null>(null)
  const [reactionPrompt, setReactionPrompt] = useState<ActionInteractionPrompt | null>(null)
  const [awaitingInteractionId, setAwaitingInteractionId] = useState<string | null>(null)

  useEffect(() => sync.subscribeEvent(event => {
    if (event.type === 'combat.damagePrompted' && event.prompt.targetPlayerId === session.playerId) setDamagePrompt(event.prompt)
    if (event.type === 'combat.damageResolved') setDamagePrompt(current => current?.id === event.promptId ? null : current)
    if (event.type === 'action.interactionPrompted' && event.interaction.targetPlayerId === session.playerId) setReactionPrompt(event.interaction)
    if (event.type === 'action.interactionResolved') setReactionPrompt(current => current?.id === event.interactionId ? null : current)
  }), [sync, session.playerId])

  useEffect(() => {
    const node = toastRef.current
    if (!node || typeof node.showPopover !== 'function') return
    if (node.matches(':popover-open')) node.hidePopover()
    if (combatToast && !mapOpen) node.showPopover()
  }, [combatToast, mapOpen])

  useEffect(() => {
    setEnemyHand(loadEnemyHand(localStorage, session.roomId))
    setSelectedEnemyId(null)
    setSelectedTargetKey(null)
  }, [session.roomId])

  useEffect(() => {
    saveEnemyLibrary(localStorage, enemyLibrary)
  }, [enemyLibrary])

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
  const addRoomLog = useCallback((text: string, tag?: string) => {
    try { sync.submit({ type: 'room.appendLog', text, ...(tag ? { tag } : {}) }) }
    catch { /* connection/save status explains the failure */ }
  }, [sync])

  useEffect(() => {
    const epoch = lifecycle.current + 1
    lifecycle.current = epoch
    sync.start()
    return () => {
      quickRollSequence.current += 1
      queueMicrotask(() => { if (lifecycle.current === epoch) sync.destroy() })
    }
  }, [sync])

  const subscribe = useCallback((listener: () => void) => sync.subscribe(listener), [sync])
  const state = useSyncExternalStore(subscribe, () => sync.getState())
  const ui = useSyncExternalStore(sync.ui.subscribe, sync.ui.getState)
  const room = state.room
  const ready = state.connection === 'ready'
  const automation = useMemo(() => normalizeRoomAutomation(room?.automation), [room?.automation])
  const currentGmId = room?.gmId ?? room?.members[0]?.id ?? null
  const isGm = Boolean(currentGmId && currentGmId === session.playerId)
  useEffect(() => { if (!isGm) setAutomationOpen(false) }, [isGm])
  const recoveryRoomId = room?.roomId
  const recoveryInviteCode = room?.inviteCode
  const recoveryCreatorId = room?.members[0]?.id
  useEffect(() => {
    if (!recoveryRoomId || !recoveryInviteCode || !recoveryCreatorId || isGm || !ownerKey || !onSessionRefresh || (room?.gmId && room.gmId !== recoveryCreatorId)) return
    const attempt = `${recoveryRoomId}:${session.playerId}`
    if (ownerRecoveryAttempt.current === attempt) return
    ownerRecoveryAttempt.current = attempt
    let active = true
    void (async () => {
      try {
        const response = await fetch(`${apiBase()}/api/v2/rooms/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Room-Owner-Key': ownerKey },
          body: JSON.stringify({ inviteCode: recoveryInviteCode, nickname: session.nickname }),
        })
        if (!response.ok) return
        const data = await response.json() as { session: DesktopSession }
        if (active && data.session?.playerId === recoveryCreatorId) {
          saveRoomOwnerKey(recoveryRoomId, ownerKey, recoveryInviteCode)
          onSessionRefresh(data.session)
        }
      } catch { /* keep the current session if recovery is unavailable */ }
    })()
    return () => { active = false }
  }, [recoveryRoomId, recoveryInviteCode, recoveryCreatorId, room?.gmId, isGm, ownerKey, onSessionRefresh, session.playerId, session.nickname])
  const myBoundCharacterName = Object.entries(room?.characterBindings ?? {}).find(([, playerId]) => playerId === session.playerId)?.[0]
  const memberNames = useMemo(() => Object.fromEntries((room?.members ?? []).map(member => [member.id, member.nickname])), [room?.members])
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
    }
  }, [automation.enemyEnabled])
  useEffect(() => {
    if (!damagePrompt) return
    const exists = room?.characters.some(character => character.name === damagePrompt.targetCharacterName && character.generation === damagePrompt.targetCharacterGeneration)
    if (!exists) setDamagePrompt(null)
  }, [damagePrompt, room?.characters])
  const roomLog = (room?.roomLog ?? []).slice().reverse().map(entry => ({ ...entry, text: `${entry.actorName}：${entry.text}`, time: new Date(entry.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) }))
  const handleClearRoomLog = () => submit({ type: 'room.clearLog' })
  // The Pages frontend can deploy before the realtime Worker. Older snapshots
  // have no clocks field, so keep the room usable until the Worker is updated.
  const clocksSupported = Array.isArray(room?.clocks)
  const submit = (command: Parameters<RoomSync['submit']>[0]) => { try { sync.submit(command) } catch { /* status explains the failure */ } }

  useEffect(() => {
    if (!ready || !isGm || !room?.map || !automation.mapEnabled || !automation.enemyEnabled) return
    for (const token of room.map.tokens) {
      if (token.binding?.kind !== 'enemy') continue
      const enemyId = token.binding.enemyId
      const card = enemyHand.find(item => item.instanceId === enemyId)
      if (!card) continue
      const observed = JSON.stringify(token.enemyStatus ?? null)
      const previous = lastEnemyTokenStatus.current.get(token.id)
      lastEnemyTokenStatus.current.set(token.id, observed)
      if (previous !== undefined && previous !== observed && token.enemyStatus) {
        const { hpMarked, stressMarked } = token.enemyStatus
        setEnemyHand(current => current.map(item => item.instanceId === enemyId && (item.hpMarked !== hpMarked || item.stressMarked !== stressMarked) ? { ...item, hpMarked, stressMarked } : item))
        continue
      }
      const enemyStatus = { hpMarked: card.hpMarked, hpMax: card.hpMax, stressMarked: card.stressMarked, stressMax: card.stressMax }
      if (token.enemyStatus?.hpMarked !== card.hpMarked || token.enemyStatus?.hpMax !== card.hpMax || token.enemyStatus?.stressMarked !== card.stressMarked || token.enemyStatus?.stressMax !== card.stressMax) {
        try { sync.submit({ type: 'map.token.update', id: token.id, patch: { enemyStatus } }) } catch { /* sync state reports the error */ }
      }
    }
  }, [ready, isGm, room?.map, enemyHand, automation.enabled, automation.mapEnabled, automation.enemyEnabled, automation.enemyTokenStatus.enabled, automation.enemyTokenStatus.visibleToPlayers, sync])

  useEffect(() => {
    if (!ready || !room || !clocksSupported || legacyClocksQueued.current) return
    const legacy = loadLegacyCountdowns(localStorage, session.roomId)
    if (!legacy.length) return
    try {
      let count = room.clocks.length
      const knownIds = new Set(room.clocks.map(clock => clock.id))
      for (const clock of legacy) {
        if (knownIds.has(clock.id) || count >= 20) continue
        sync.submit({ type: 'clock.create', id: clock.id, name: clock.name.trim(), max: clock.max, value: clock.value })
        count++
        knownIds.add(clock.id)
      }
      if (legacy.every(clock => knownIds.has(clock.id))) {
        legacyClocksQueued.current = true
        localStorage.removeItem(`dhol-countdowns-${session.roomId}`)
      }
    } catch { /* outbox retains queued operations; retry any remaining clocks on reconnect */ }
  }, [ready, room, clocksSupported, session.roomId, sync])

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

  async function quickRollStat(character: CharacterSummary, statName: string, statVal: string) {
    const modifier = Number(statVal)
    if (!ready || !Number.isFinite(modifier)) return

    const sequence = ++quickRollSequence.current
    setDiceTab('dual')
    await scrollToDicePanel(dicePanelRef.current)
    if (sequence !== quickRollSequence.current || sync.getState().connection !== 'ready') return

    submit({ type: 'dice.roll', payload: { mode: 'dual', modifier_mode: 'normal', repeat: 1, modifier, dice: [], source_character_name: character.name, ...(automation.enabled && automation.reactionRollToggle && reactionMode ? { reaction: true } : {}) } })
    addRoomLog(`${character.name} 掷${statName}（${modifier >= 0 ? '+' : ''}${modifier}）`)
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

  const scheduleCombatTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      combatTimersRef.current = combatTimersRef.current.filter(item => item !== id)
      fn()
    }, ms)
    combatTimersRef.current.push(id)
    return id
  }, [])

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
      setEnemyLibrary(prev => prev.map(item => (item.id === editingId ? savedTemplate : item)))
    } else {
      savedTemplate = {
        ...draft,
        id: crypto.randomUUID(),
        createdAt: Date.now(),
      }
      setEnemyLibrary(prev => [savedTemplate, ...prev])
    }
    if (alsoAddToHand) {
      handleAddTemplateToHand(savedTemplate)
    }
  }

  function handleDuplicateEnemyTemplate(id: string) {
    setEnemyLibrary(prev => {
      const target = prev.find(item => item.id === id)
      if (!target) return prev
      const copy: EnemyTemplate = {
        ...target,
        id: crypto.randomUUID(),
        name: nextNumberedName(target.name, prev.map(item => item.name), true),
        createdAt: Date.now(),
      }
      const idx = prev.findIndex(item => item.id === id)
      const next = [...prev]
      next.splice(idx + 1, 0, copy)
      return next
    })
  }

  function handleDeleteEnemyTemplate(id: string) {
    setEnemyLibrary(prev => prev.filter(item => item.id !== id))
  }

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
      if (token.binding?.kind === 'enemy' && token.binding.enemyId === instanceId) submit({ type: 'map.token.update', id: token.id, patch: { enemyStatus: { hpMarked: updated.hpMarked, hpMax: updated.hpMax, stressMarked: updated.stressMarked, stressMax: updated.stressMax } } })
    }

    if (becameDefeated) {
      addRoomLog(`${card.name} 生命耗尽，已击败`, '战斗')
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

  function waitForServerDiceRecord(requestId: string, prevIds: Set<string>): Promise<DiceRollRecord> {
    return new Promise((resolve, reject) => {
      let settled = false
      const cleanup = () => {
        unsubscribe()
        window.clearTimeout(timeoutId)
      }
      const check = () => {
        if (settled) return
        const currentState = sync.getState()
        if (currentState.connection !== 'ready' || !currentState.room) {
          settled = true
          cleanup()
          reject(new Error('连接状态异常，掷骰已中断'))
          return
        }
        const stillPending = sync.pending().some(entry => entry.command.requestId === requestId)
        if (!stillPending) {
          const added = [...currentState.room.dice]
            .reverse()
            .find(record => !prevIds.has(record.id) && record.actor_player_id === session.playerId)
          if (added) {
            settled = true
            cleanup()
            resolve(added)
          }
        }
      }
      const unsubscribe = sync.subscribe(check)
      const timeoutId = window.setTimeout(() => {
        if (settled) return
        settled = true
        cleanup()
        reject(new Error('等待服务器返回掷骰结果超时'))
      }, 10000)
      check()
    })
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

    setAttacking(true)
    setDiceTab('standard')

    try {
      const prevHitIds = new Set((sync.getState().room?.dice ?? []).map(item => item.id))
      const hitRequestId = sync.submit({
        type: 'dice.roll',
        payload: {
          mode: 'standard',
          modifier_mode: advantage,
          repeat: 1,
          modifier: enemy.attackModifier,
          dice: [{ sides: 20, count: 1 }],
        },
      })

      const hitRecord = await waitForServerDiceRecord(hitRequestId, prevHitIds)
      const hitResult = hitRecord.results[0]
      const hitTotal = hitResult?.total ?? 0
      const naturalD20 = hitResult?.kept_primary ?? hitResult?.primary_rolls[0]
      const evasion = parseEvasionValue(target.evasion)
      const isCrit = naturalD20 === 20
      const parsedDamage = applyCriticalDamage(baseDamage, isCrit)
      if (parsedDamage.kind === 'error') throw new Error(parsedDamage.message)
      const isHit = evasion === null ? true : hitTotal >= evasion

      const advSuffix = advantage === 'advantage' ? '(优势)' : advantage === 'disadvantage' ? '(劣势)' : ''
      const hitFormulaText = `1d20${advSuffix}[${naturalD20 ?? '?'}] ${formatSignedModifier(enemy.attackModifier)} = ${hitTotal}`

      if (evasion !== null && !isHit) {
        addRoomLog(`${enemy.name} 攻击 ${target.name}：${hitFormulaText} < 闪避 ${evasion}（未命中）`, '战斗')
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
        const prevDmgIds = new Set((sync.getState().room?.dice ?? []).map(item => item.id))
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
        const dmgRecord = await waitForServerDiceRecord(dmgRequestId, prevDmgIds)
        const dmgResult = dmgRecord.results[0]
        damageTotal = dmgResult?.total ?? 0
        const termsText = (dmgResult?.terms ?? []).map(t => `${t.notation}[${t.rolls.join(',')}]`).join(' + ')
        const modText = parsedDamage.modifier !== 0 ? ` ${parsedDamage.modifier > 0 ? '+' : '-'} ${Math.abs(parsedDamage.modifier)}` : ''
        damageDetail = `${termsText}${modText} = ${damageTotal}`
      }

      const outcome: CombatToastData['outcome'] = evasion === null ? 'unverified' : isCrit ? 'crit' : 'hit'
      const outcomeLabel = outcome === 'crit' ? '暴击命中' : outcome === 'hit' ? '命中' : '未填闪避·直接掷伤'
      addRoomLog(
        `${enemy.name} 攻击 ${target.name}：${hitFormulaText}${evasion !== null ? ` ≥ 闪避 ${evasion}` : ''}（${outcomeLabel}）→ 伤害 ${damageDetail}`,
        '战斗'
      )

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

      const boundPlayerId = sync.getState().room?.characterBindings?.[target.name]
      if (isGm && automation.enabled && automation.mapEnabled && automation.enemyEnabled && automation.damagePromptOnHit && damageTotal > 0 && boundPlayerId) {
        const severity = damageSeverity(damageTotal, target.minorThreshold, target.majorThreshold)
        sync.submit({ type: 'combat.sendDamagePrompt', prompt: {
          id: crypto.randomUUID(), targetCharacterName: target.name, targetCharacterGeneration: target.generation,
          targetPlayerId: boundPlayerId, attackerName: enemy.name, hitTotal, evasion, critical: isCrit,
          damageTotal, damageDetail, ...severity,
        } })
      }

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
    for (const entry of entries) {
      if (entry.name === 'room' && entry.resource === 'fear') {
        const delta = entry.delta > 0 ? 1 : -1
        for (let i = 0; i < Math.abs(entry.delta); i++) submit({ type: 'room.adjustFear', delta })
        continue
      }
      if (entry.resource.startsWith('enemy:')) continue
      const character = room.characters.find(c => c.name === entry.name)
      if (!character) continue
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
  }

  async function handleExecutePlayerAction(character: CharacterSummary, sourceToken: MapToken, action: ActionScript, targetTokens: MapToken[], selectTargetTokens: (block: Extract<ActionBlock, { kind: 'select_targets' }>) => Promise<MapToken[] | null>, getImprovised: () => { advantageCount: number; experienceBonus: number; experienceCount: number }) {
    const currentRoom = sync.getState().room
    if (!currentRoom || !ready) return
    const resolveTargets = (tokens: MapToken[]): ActionTarget[] => tokens.map(token => {
      const binding = token.binding
      if (binding?.kind === 'character') {
        const c = currentRoom.characters.find(item => item.name === binding.characterName)
        return {
          name: c?.name ?? token.name,
          actor: { kind: 'character', name: c?.name ?? binding.characterName, generation: c?.generation, tokenId: token.id },
          defense: Number(c?.evasion) || 12,
          thresholdMajor: Number(c?.minorThreshold) || 7,
          thresholdSevere: Number(c?.majorThreshold) || 14,
        }
      }
      if (binding?.kind === 'enemy') {
        const e = enemyHand.find(item => item.instanceId === binding.enemyId)
        return {
          name: e?.name ?? binding.enemyName,
          actor: { kind: 'enemy', instanceId: binding.enemyId, enemyName: e?.name ?? binding.enemyName, tokenId: token.id },
          defense: e?.difficulty ?? 12,
          thresholdMajor: e?.majorThreshold ?? 7,
          thresholdSevere: e?.severeThreshold ?? 14,
        }
      }
      return { name: token.name, actor: { kind: 'enemy', instanceId: `unbound:${token.id}`, enemyName: token.name, tokenId: token.id }, defense: 12, thresholdMajor: 7, thresholdSevere: 14 }
    })
    const targets = resolveTargets(targetTokens)

    const choose = (title: string, options: Array<{ id: string; label: string }>) =>
      new Promise<string>((resolve, reject) => {
        setActionChoice({ title, options, resolve, reject })
      })

    const awaitInteraction = (interactionId: string) =>
      new Promise<{ outcome: 'success' | 'fail' | 'ignore'; rollTotal?: number }>(resolve => {
        setAwaitingInteractionId(interactionId)
        let settled = false
        const finish = (res: { outcome: 'success' | 'fail' | 'ignore'; rollTotal?: number }) => {
          if (settled) return
          settled = true
          stop()
          window.clearTimeout(timer)
          setAwaitingInteractionId(curr => (curr === interactionId ? null : curr))
          resolve(res)
        }
        const stop = sync.subscribeEvent(event => {
          if (event.type === 'action.interactionResolved' && event.interactionId === interactionId) {
            finish({ outcome: event.outcome, rollTotal: event.rollTotal })
          }
        })
        const timer = window.setTimeout(() => finish({ outcome: 'ignore' }), 20_000)
      })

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
      })
      const summary = formatActionRoomSummary(result.trace)
      addRoomLog(`${character.name} 使用「${action.name}」：${summary}`, '行动')
      showToast({
        id: crypto.randomUUID(),
        enemyName: character.name,
        targetName: targets.map(t => t.name).join('、') || action.name,
        hitFormula: action.name,
        hitTotal: 0,
        evasion: null,
        outcome: result.aborted ? 'miss' : 'hit',
        actionSummary: result.aborted ? `行动中止：${summary}` : summary,
        undoEntries: result.undo.length > 0 ? result.undo : undefined,
      })
    } catch (cause) {
      if (cause instanceof Error && cause.message === 'ACTION_CANCELLED') return
      sync.ui.setNotice(cause instanceof Error ? cause.message : '行动执行失败')
    }
  }

  async function handleReactionRoll(prompt: ActionInteractionPrompt) {
    const targetChar = room?.characters.find(c => c.name === prompt.targetCharacterName)
    const modifier = Number(targetChar?.attributes[prompt.trait]) || 0
    const prevIds = new Set((sync.getState().room?.dice ?? []).map(item => item.id))
    const reqId = sync.submit({
      type: 'dice.roll',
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
      const record = await waitForServerDiceRecord(reqId, prevIds)
      const total = record.results[0]?.total ?? 0
      const outcome = total >= prompt.difficulty ? 'success' : 'fail'
      submit({ type: 'action.resolveInteraction', interactionId: prompt.id, outcome, rollTotal: total })
      setReactionPrompt(null)
    } catch {
      submit({ type: 'action.resolveInteraction', interactionId: prompt.id, outcome: 'ignore' })
      setReactionPrompt(null)
    }
  }

  const toastContent = combatToast && <>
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
  </>

  return <main className="desktop-app">
    {/* 攻击战报浮层 */}
    <div ref={toastRef} popover="manual" className={`combat-toast ${combatToast ? `is-${combatToast.outcome}` : ''}`} role="status" aria-live="polite">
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
        onSetGm={targetPlayerId => submit({ type: 'room.setGm', targetPlayerId })}
        xCardNode={<XCard active={Boolean(room?.xCard.active)} ready={ready} onChange={handleXCardChange} />}
        automation={automation}
        onAutomation={isGm ? () => setAutomationOpen(true) : undefined}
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

      {!room && state.connection !== 'expired' ? (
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
                onChange={handleFearChange}
                combatSlot={
                  (automation.enemyEnabled || automation.mapEnabled) ? (
                    <>
                      {automation.enemyEnabled && (
                        <button
                          ref={combatTriggerRef}
                          type="button"
                          className={`btn-combat-entry ${absorbingPulse ? 'is-absorbing' : ''}`}
                          onClick={() => setCombatDialogOpen(true)}
                        >
                          <span className="btn-combat-entry__title">敌人</span>
                        </button>
                      )}
                      {automation.mapEnabled && (
                        <button type="button" className="btn-combat-entry btn-map-entry" disabled={!room.map} onClick={() => setMapOpen(true)}>
                          <span className="btn-combat-entry__title">地图</span>
                        </button>
                      )}
                    </>
                  ) : undefined
                }
              />
              <CountdownTracker
                clocks={clocksSupported ? room.clocks : []}
                ready={ready && clocksSupported}
                onCreate={(name, max) => submit({ type: 'clock.create', id: crypto.randomUUID(), name, max })}
                onAdjust={(id, delta) => submit({ type: 'clock.adjust', id, delta })}
                onReset={id => submit({ type: 'clock.reset', id })}
                onDelete={id => submit({ type: 'clock.delete', id })}
              />
              {!clocksSupported && <p role="status">房间服务尚未更新，倒计时暂不可用。</p>}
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
            onActions={character => setActionEditorName(character.name)}
            onDelete={remove}
            onAddIndicator={(character, name, value) => submit({ type: 'character.addIndicator', name: character.name, generation: character.generation, id: crypto.randomUUID(), indicatorName: name, value })}
            onAdjustIndicator={(character, id, delta) => submit({ type: 'character.adjustIndicator', name: character.name, generation: character.generation, id, delta })}
            onQuickRollStat={quickRollStat}
            bindingEnabled={automation.mapEnabled && automation.enabled && (automation.mapCombatBinding || (automation.enemyEnabled && automation.damagePromptOnHit) || automation.actionEditor)}
            bindings={room.characterBindings}
            playerId={session.playerId}
            isGm={isGm}
            memberNames={memberNames}
            onBindOwner={(character, playerId) => submit({ type: 'character.bindOwner', name: character.name, generation: character.generation, playerId })}
            actionEditorEnabled={isActionEditorBetaRoom(room.inviteCode) && automation.enabled && automation.actionEditor}
            characterActions={room.characterActions}
            statuses={room.statuses}
            onApplyStatus={(status: Omit<ActorStatus, 'createdAt'>) => submit({ type: 'status.apply', status })}
            onRemoveStatus={(status: ActorStatus) => submit({ type: 'status.remove', actorKey: status.actorKey, id: status.id })}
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
            onRoll={(request: DiceRollRequest) => submit({ type: 'dice.roll', payload: request })}
            onClear={() => submit({ type: 'dice.clearHistory' })}
            roomLog={roomLog}
            onClearRoomLog={handleClearRoomLog}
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
      sync={sync}
      pending={sync.pending()}
      connected={ready}
      onClose={() => setMapOpen(false)}
      automation={isActionEditorBetaRoom(room.inviteCode) ? automation : { ...automation, actionEditor: false }}
      isGm={isGm}
      myBoundCharacterName={myBoundCharacterName}
      enemyHand={enemyHand}
      characters={room.characters}
      characterActions={room.characterActions}
      statuses={room.statuses}
      onMapAttack={(enemy, target, advantage) => handleConfirmEnemyAttack(enemy, target, advantage)}
      onExecuteAction={handleExecutePlayerAction}
      tokenMoveModes={tokenMoveModes}
      onOpenActionEditor={character => setActionEditorName(character.name)}
      onApplyStatus={(status: Omit<ActorStatus, 'createdAt'>) => submit({ type: 'status.apply', status })}
      onRemoveStatus={(status: ActorStatus) => submit({ type: 'status.remove', actorKey: status.actorKey, id: status.id })}
      combatToast={combatToast && <div className={`combat-toast is-${combatToast.outcome}`} role="status" aria-live="polite">{toastContent}</div>}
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
          setReactionPrompt(null)
        }}
      />
    )}
    {actionEditorName && room && isActionEditorBetaRoom(room.inviteCode) && (() => {
      const targetChar = room.characters.find(c => c.name === actionEditorName)
      if (!targetChar) return null
      return (
        <ActionEditorDialog
          key={`${targetChar.name}:${targetChar.generation}`}
          character={targetChar}
          initialActions={room.characterActions?.[targetChar.name] ?? []}
          room={room}
          authorName={session.nickname}
          ready={ready}
          onSave={actions => new Promise<void>((resolve, reject) => {
            let requestId: string
            try { requestId = sync.submit({ type: 'character.saveActions', name: targetChar.name, generation: targetChar.generation, actions }) }
            catch (error) { reject(error); return }
            let stopped = false
            const finish = (error?: Error) => { if (stopped) return; stopped = true; clearTimeout(timer); unsubscribe(); if (error) reject(error); else resolve() }
            const inspect = () => {
              const confirmed = sync.getConfirmed()?.characterActions?.[targetChar.name]
              if (JSON.stringify(confirmed) === JSON.stringify(actions)) { finish(); return }
              if (!sync.pending().some(entry => entry.command.requestId === requestId)) finish(new Error(sync.getState().reason ?? '服务端未保存行动，请重试'))
            }
            const unsubscribe = sync.subscribe(inspect)
            const timer = setTimeout(() => finish(new Error('等待服务端确认超时，请重试')), 20000)
            inspect()
          })}
          onClose={() => setActionEditorName(null)}
        />
      )
    })()}
    {damagePrompt && room?.characters.find(character => character.name === damagePrompt.targetCharacterName && character.generation === damagePrompt.targetCharacterGeneration) && <CombatDamageModal key={damagePrompt.id} prompt={damagePrompt} resources={room.characters.find(character => character.name === damagePrompt.targetCharacterName && character.generation === damagePrompt.targetCharacterGeneration)!.resources} ready={ready} mapOpen={mapOpen} onResolve={(action, hpMarks, armorMarks) => {
      try {
        sync.submit({ type: 'combat.resolveDamagePrompt', promptId: damagePrompt.id, characterName: damagePrompt.targetCharacterName, generation: damagePrompt.targetCharacterGeneration, action, hpMarks, armorMarks })
        setDamagePrompt(null)
      } catch (cause) { if (action === 'ignore') setDamagePrompt(null); else sync.ui.setNotice(cause instanceof Error ? cause.message : '伤害确认失败') }
    }} />}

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
        }}
      />
    )}

    {detail && detailState && (
      <CharacterDetailDialog
        name={detail.character.name}
        spellcastTrait={liveDetail?.spellcastTrait ?? detail.character.spellcastTrait}
        state={detailState}
        ready={ready}
        onClose={closeDetail}
        onRetry={() => void openDetail(detail.character)}
        onGoldChange={(index, marked) => mark(detail.character, 'gold', index, marked)}
      />
    )}

    {ui.dialog === 'backup' && (
      <BackupDialog onClose={() => sync.ui.setDialog(null)} onExport={exportBackup} />
    )}
    {automationOpen && <AutomationDialog automation={automation} betaRoom={isActionEditorBetaRoom(room?.inviteCode)} ready={ready} onClose={() => setAutomationOpen(false)} onChange={(patch: RoomAutomationPatch) => submit({ type: 'room.updateAutomation', patch })} />}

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

function scrollToDicePanel(panel: HTMLElement | null): Promise<void> {
  if (!panel) return Promise.resolve()

  panel.scrollIntoView({ behavior: 'smooth', block: 'start' })

  return new Promise(resolve => {
    const startedAt = performance.now()
    let previousTop = panel.getBoundingClientRect().top
    let stableFrames = 0
    let frame = 0

    const finish = () => {
      cancelAnimationFrame(frame)
      resolve()
    }

    const checkPosition = (now: number) => {
      const top = panel.getBoundingClientRect().top
      stableFrames = Math.abs(top - previousTop) < 1 ? stableFrames + 1 : 0
      previousTop = top

      if ((now - startedAt >= 120 && stableFrames >= 3) || now - startedAt >= 1200) {
        finish()
        return
      }
      frame = requestAnimationFrame(checkPosition)
    }

    frame = requestAnimationFrame(checkPosition)
  })
}
