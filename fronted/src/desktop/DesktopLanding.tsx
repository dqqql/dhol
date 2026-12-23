import LandingAnnouncements from './LandingAnnouncements'
import SupportPopover from './components/SupportPopover'
import ThemeControl from './components/ThemeControl'
import { useEffect, useState, useRef, type ChangeEvent, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { apiBase, type DesktopSession } from './desktop-api'
import { getSavedNickname, saveSavedNickname, getRoomHistory, removeRoomHistoryItem, saveRoomHistoryItem, getRoomOwnerKey, getRoomOwnerKeyByCode, saveRoomOwnerKey, type HistoryRoomItem } from './room-history'

interface SessionResponse { session: DesktopSession; room: { roomId: string; inviteCode: string; name?: string; members?: Array<{ id: string }> }; ownerKey?: string; code?: string; issues?: string[]; warnings?: string[] }
const errors: Record<string, string> = {
  ROOM_NOT_FOUND: '找不到这个房间。',
  ROOM_EXPIRED: '房间已过期。',
  RATE_LIMITED: '操作太频繁，请稍后重试。',
  INVALID_BACKUP: '备份文件无效或不是新版房间备份。'
}

export default function DesktopLanding({
  onEnter,
  onStart,
  onFailure,
  onOpenSeatPicker,
  onCloseSeatPicker,
  onNicknameChange,
  seatPicker,
  connectionError,
  initialInviteCode = '',
  retryInviteCode,
}: {
  onEnter: (session: DesktopSession) => void
  onStart?: (code?: string) => void
  onFailure?: () => void
  onOpenSeatPicker?: (target: { inviteCode: string; nickname: string }) => void
  onCloseSeatPicker?: () => void
  onNicknameChange?: (nickname: string) => void
  seatPicker?: ReactNode
  connectionError?: string
  initialInviteCode?: string
  retryInviteCode?: string
}) {
  const [nickname, setNickname] = useState(() => getSavedNickname())
  const [roomName, setRoomName] = useState('')
  const [inviteCode, setInviteCode] = useState(initialInviteCode)
  const [backup, setBackup] = useState<unknown>(null)
  const [backupName, setBackupName] = useState('')
  const [restoreConfirmIssues, setRestoreConfirmIssues] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [historyRooms, setHistoryRooms] = useState<HistoryRoomItem[]>(() => {
    const saved = getSavedNickname()
    return saved ? getRoomHistory(saved) : []
  })
  const [animKey, setAnimKey] = useState(0)
  const [historyMenu, setHistoryMenu] = useState<{ nickname: string; code: string; x: number; y: number } | null>(null)
  const [supportOpen, setSupportOpen] = useState(false)
  const historyMenuRef = useRef<HTMLDivElement | null>(null)
  const supportWrapRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!supportOpen) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!supportWrapRef.current?.contains(event.target as Node)) setSupportOpen(false)
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setSupportOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [supportOpen])

  useEffect(() => {
    if (!historyMenu) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!historyMenuRef.current?.contains(event.target as Node)) setHistoryMenu(null)
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setHistoryMenu(null)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [historyMenu])

  function refreshHistory(targetNickname: string) {
    const trimmed = targetNickname.trim()
    saveSavedNickname(trimmed)
    if (trimmed) {
      setHistoryRooms(getRoomHistory(trimmed))
      setAnimKey(prev => prev + 1)
    } else {
      setHistoryRooms([])
    }
  }

  function handleNicknameBlur() {
    refreshHistory(nickname)
  }

  function handleNicknameKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.currentTarget.blur()
    }
  }

  async function request(path: string, body: unknown) {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 30000)
    setBusy(true)
    setError('')
    try {
      const joining = path === '/api/v2/rooms/join'
      const joinBody = body as { invite_code?: string; inviteCode?: string }
      const code = joining ? (joinBody.invite_code ?? joinBody.inviteCode ?? '').trim().toUpperCase() : undefined
      onStart?.(code)
      const savedCodeKey = code ? getRoomOwnerKeyByCode(code) : null
      const send = (ownerKey?: string) => fetch(`${apiBase()}${path}`, {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', ...(ownerKey ? { 'X-Room-Owner-Key': ownerKey } : {}) },
        body: JSON.stringify({ ...body as object, seatProtocol: 1 })
      })
      const response = await send(savedCodeKey ?? undefined)
      let result = await response.json() as SessionResponse
      if (response.status === 422 && result.code === 'BACKUP_NEEDS_CONFIRMATION' && Array.isArray(result.issues) && result.issues.length > 0) {
        onFailure?.()
        setRestoreConfirmIssues(result.issues)
        return
      }
      if (!response.ok) throw new Error(errors[result.code ?? ''] ?? '无法进入房间，请检查输入后重试。')

      if (joining && !savedCodeKey && result.room?.roomId && result.session.playerId !== result.room.members?.[0]?.id) {
        const legacyKey = getRoomOwnerKey(result.room.roomId)
        if (legacyKey) {
          const restored = await send(legacyKey)
          const restoredResult = await restored.json() as SessionResponse
          if (!restored.ok) throw new Error(errors[restoredResult.code ?? ''] ?? '无法进入房间，请检查输入后重试。')
          if (restoredResult.session.playerId === restoredResult.room.members?.[0]?.id) {
            saveRoomOwnerKey(restoredResult.room.roomId, legacyKey, restoredResult.session.inviteCode)
            result = restoredResult
          }
        }
      }

      const currentNickname = nickname.trim() || result.session.nickname
      const targetName = (result.room as { name?: string })?.name || roomName.trim() || '未命名房间'
      saveSavedNickname(currentNickname)
      saveRoomHistoryItem(currentNickname, result.session.inviteCode, targetName)
      if (result.ownerKey) saveRoomOwnerKey(result.session.roomId, result.ownerKey, result.session.inviteCode)
      if (result.warnings?.length) {
        try { sessionStorage.setItem(`dhol:restore-warnings:${result.session.roomId}`, JSON.stringify(result.warnings)) } catch { /* ignore */ }
      }
      setRestoreConfirmIssues(null)

      onEnter(result.session)
    } catch (cause) {
      onFailure?.()
      setError(controller.signal.aborted ? '网络连接超时。' : cause instanceof Error ? cause.message : '网络连接失败。')
    } finally {
      window.clearTimeout(timeout)
      setBusy(false)
    }
  }

  function submit(event: FormEvent, action: 'create' | 'join') {
    event.preventDefault()
    if (action === 'join' && onOpenSeatPicker) {
      const trimmedNickname = nickname.trim()
      const code = inviteCode.trim().toUpperCase()
      saveSavedNickname(trimmedNickname)
      setError('')
      onOpenSeatPicker({ inviteCode: code, nickname: trimmedNickname })
      return
    }
    void request(
      `/api/v2/rooms${action === 'join' ? '/join' : ''}`,
      action === 'join'
        ? { nickname: nickname.trim(), invite_code: inviteCode.trim().toUpperCase() }
        : { nickname: nickname.trim(), room_name: roomName.trim() }
    )
  }

  function handleSelectHistoryRoom(room: HistoryRoomItem) {
    if (busy || !nickname.trim()) return
    setInviteCode(room.code)
    if (onOpenSeatPicker) {
      const trimmedNickname = nickname.trim()
      saveSavedNickname(trimmedNickname)
      setError('')
      onOpenSeatPicker({ inviteCode: room.code, nickname: trimmedNickname })
      return
    }
    void request('/api/v2/rooms/join', { nickname: nickname.trim(), invite_code: room.code })
  }

  function openHistoryMenu(event: MouseEvent<HTMLButtonElement>, room: HistoryRoomItem) {
    event.preventDefault()
    if (busy) return
    setHistoryMenu({
      nickname: nickname.trim(),
      code: room.code,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 150)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 55))
    })
  }

  function deleteHistoryRoom() {
    if (!historyMenu) return
    if (!removeRoomHistoryItem(historyMenu.nickname, historyMenu.code)) {
      setError('删除历史记录失败，请重试。')
    } else {
      setHistoryRooms(getRoomHistory(nickname))
    }
    setHistoryMenu(null)
  }

  async function chooseBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    setBackupName(file.name)
    setError('')
    try {
      setBackup(JSON.parse(await file.text()) as unknown)
    } catch {
      setBackup(null)
      setError('无法读取这个备份文件。')
    }
  }

  const hasNickname = nickname.trim().length > 0
  const canJoin = hasNickname && /^[A-Z0-9]{6}$/.test(inviteCode.trim())
  const canRestore = hasNickname && Boolean(backup)

  return (
    <main className="desktop-landing">
      <div className="landing-container">
        <a className="landing-table-link" href="/table">
          <svg aria-hidden="true" viewBox="0 0 60 32" width="56" height="30" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="10" cy="18" r="8" strokeDasharray="3 3.28" stroke="var(--feedback-done)" />
            <circle cx="50" cy="18" r="8" strokeDasharray="3 3.28" stroke="var(--yellow-dark)" />
            <circle cx="30" cy="16" r="13" />
            <path d="M19 9a13 13 0 0 1 22 0" stroke="var(--red)" />
            <path className="landing-table-needle" d="M30 16l6-7" />
            <circle cx="30" cy="16" r="2" fill="currentColor" stroke="none" />
          </svg>
          面团仪表盘
        </a>
        <div className="landing-primary">
        {seatPicker && (
          <div
            className="landing-seat-slot"
            onClick={event => {
              if (event.target === event.currentTarget) onCloseSeatPicker?.()
            }}
          >
            {seatPicker}
          </div>
        )}
        <div className="landing-window">
          {/* 顶部标题栏 */}
          <header className="landing-window__head">
            <h1>匕首港</h1>
            <p className="landing-window__notice">
              玩家请从SRD车卡器<a href="https://dhsheet.top" target="_blank" rel="noreferrer">dhsheet.top</a>或者pbdh车卡器<a href="https://daggerheart.cn/pbdh" target="_blank" rel="noreferrer">daggerheart.cn/pbdh</a>直接发送角色卡至房间，无需文件导入
            </p>
          </header>

          <div className="landing-window__body">
            {/* 玩家称呼（全局前提） */}
            <section className="landing-identity-bar">
              <label htmlFor="nickname">你的称呼</label>
              <div className="landing-identity-field">
                <input
                  id="nickname"
                  className="landing-identity-input"
                  value={nickname}
                  maxLength={24}
                  autoComplete="nickname"
                  placeholder="请输入称呼（必填）"
                  onChange={event => {
                    const value = event.target.value
                    setNickname(value)
                    onNicknameChange?.(value)
                  }}
                  onBlur={handleNicknameBlur}
                  onKeyDown={handleNicknameKeyDown}
                  required
                />
                <ThemeControl variant="landing" />
                <div className="landing-support-wrap" ref={supportWrapRef}>
                  <button
                    type="button"
                    className="landing-theme-btn landing-support-btn"
                    aria-expanded={supportOpen}
                    aria-controls="landing-support-popover"
                    onClick={() => setSupportOpen(open => !open)}
                  >
                    支持我❤️
                  </button>
                  {supportOpen && <SupportPopover onClose={() => setSupportOpen(false)} />}
                </div>
              </div>
            </section>

            {/* 错误提示 */}
            {(error || connectionError) && (
              <div className="landing-error-bar" role="alert">
                <span>{error || connectionError}</span>
                {retryInviteCode && hasNickname && (
                  <button
                    type="button"
                    disabled={busy}
                    style={{ marginLeft: '0.75rem' }}
                    onClick={() => {
                      setInviteCode(retryInviteCode)
                      if (onOpenSeatPicker) {
                        const trimmedNickname = nickname.trim()
                        saveSavedNickname(trimmedNickname)
                        setError('')
                        onOpenSeatPicker({ inviteCode: retryInviteCode, nickname: trimmedNickname })
                        return
                      }
                      void request('/api/v2/rooms/join', { nickname: nickname.trim(), invite_code: retryInviteCode })
                    }}
                  >
                    重进原房（{retryInviteCode}）
                  </button>
                )}
              </div>
            )}
            {restoreConfirmIssues && (
              <div className="landing-error-bar" role="alert">
                <div>
                  <strong>备份包含 {restoreConfirmIssues.length} 项异常状态（原文件不会被修改）：</strong>
                  <ul style={{ margin: '0.35rem 0 0.5rem 1.2rem' }}>
                    {restoreConfirmIssues.map((issue, idx) => <li key={idx}>{issue}</li>)}
                  </ul>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      disabled={busy || !canRestore}
                      onClick={() => void request('/api/v2/rooms/restore', { nickname: nickname.trim(), backup, skipInvalid: true })}
                    >
                      跳过异常项并恢复
                    </button>
                    <button type="button" disabled={busy} onClick={() => setRestoreConfirmIssues(null)}>
                      取消
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 三栏核心动作区 */}
            <div className="landing-grid">
              {/* 1. 创建房间 */}
              <section className="landing-action-cell">
                <header className="landing-action-cell__head">
                  <h2>创建房间</h2>
                </header>
                <form className="landing-action-cell__body" onSubmit={event => submit(event, 'create')}>
                  <div className="landing-form-group">
                    <input
                      id="room-name"
                      aria-label="房间名称"
                      className="landing-input"
                      value={roomName}
                      maxLength={60}
                      onChange={event => setRoomName(event.target.value)}
                      placeholder="未命名房间"
                    />
                  </div>
                  <button type="submit" className="landing-btn-submit" disabled={busy || !hasNickname}>
                    创建房间
                  </button>
                </form>
              </section>

              {/* 2. 加入房间 */}
              <section className="landing-action-cell">
                <header className="landing-action-cell__head">
                  <h2>加入房间</h2>
                </header>
                <form className="landing-action-cell__body" onSubmit={event => submit(event, 'join')}>
                  <div className="landing-form-group">
                    <input
                      id="invite-code"
                      aria-label="六位邀请码"
                      className="landing-input landing-input--mono"
                      value={inviteCode}
                      maxLength={6}
                      spellCheck={false}
                      onChange={event => setInviteCode(event.target.value.toUpperCase())}
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    className="landing-btn-submit"
                    disabled={busy || !canJoin}
                  >
                    加入房间
                  </button>
                </form>
              </section>

              {/* 3. 恢复房间 */}
              <section className="landing-action-cell">
                <header className="landing-action-cell__head">
                  <h2>恢复房间</h2>
                </header>
                <div className="landing-action-cell__body">
                  <div className="landing-form-group">
                    <label htmlFor="backup-file" className="landing-file-btn">
                      {backupName ? backupName : '点击选择备份文件'}
                    </label>
                    <input
                      id="backup-file"
                      type="file"
                      className="landing-file-hidden"
                      accept="application/json,.json"
                      onChange={event => void chooseBackup(event)}
                    />
                  </div>
                  <button
                    type="button"
                    className="landing-btn-submit landing-btn-submit--outline"
                    disabled={busy || !canRestore}
                    onClick={() => void request('/api/v2/rooms/restore', { nickname: nickname.trim(), backup })}
                  >
                    恢复房间
                  </button>
                </div>
              </section>
            </div>
          </div>
        </div>
        <aside className="landing-announcements-slot" aria-label="港口公告">
          <LandingAnnouncements />
        </aside>
        </div>

        {/* 历史房间区域（红框对应位置） */}
        {hasNickname && historyRooms.length > 0 && (
          <section className="landing-history" aria-label="曾加入的房间">
            <header className="landing-history__head">
              <span className="landing-history__title">曾加入的房间</span>
              <span className="landing-history__tip">左键进入 · 右键删除记录</span>
            </header>
            <div className="landing-history__grid">
              {historyRooms.map((room, index) => {
                return (
                  <button
                    key={`${animKey}:${room.code}`}
                    type="button"
                    className="landing-history-card"
                    style={{ animationDelay: `${index * 70}ms` }}
                    onClick={() => handleSelectHistoryRoom(room)}
                    onContextMenu={event => openHistoryMenu(event, room)}
                    title={`加入房间：${room.name} (${room.code})`}
                    disabled={busy}
                  >
                    <span className="landing-history-card__code">{room.code}</span>
                    <span className="landing-history-card__name">{room.name}</span>
                  </button>
                )
              })}
            </div>
            {historyMenu && (
              <div ref={historyMenuRef} className="landing-history-menu" role="menu" aria-label="历史房间操作" style={{ left: historyMenu.x, top: historyMenu.y }}>
                <button type="button" role="menuitem" onClick={deleteHistoryRoom}>删除记录</button>
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  )
}
