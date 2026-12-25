import { useEffect, useRef, useState, type ReactNode } from 'react'
import { buildRoomLink } from '../room-links'
import { DEFAULT_ROOM_AUTOMATION, type RoomAutomationSettings, type RoomMember, type RoomPoll } from '@dhgc/shared/desktop'
import UserGuideDialog from './UserGuideDialog'
import ThemeControl, { type ThemeControlHandle } from './ThemeControl'

export default function RoomToolbar({
  roomName,
  inviteCode,
  status,
  activeCount,
  members = [],
  currentPlayerId,
  gmId,
  onEvictMember,
  xCardNode,
  activePoll,
  onPollStart,
  onPollClose,
  automation = DEFAULT_ROOM_AUTOMATION,
  onStatusEditor,
  onAutomation,
  onPermissions,
  onExport,
  onLeave,
  onDelete,
}: {
  roomName: string
  inviteCode: string
  status: string
  activeCount?: number
  members?: RoomMember[]
  currentPlayerId?: string
  gmId?: string | null
  onEvictMember?: (playerId: string) => void
  xCardNode?: ReactNode
  activePoll?: RoomPoll | null
  onPollStart?: (title: string, options: string[], anonymous: boolean, durationSeconds: number) => void
  onPollClose?: (pollId: string) => void
  automation?: RoomAutomationSettings
  onStatusEditor?: () => void
  onAutomation?: () => void
  onPermissions?: () => void
  onExport: () => void
  onLeave: () => void
  onDelete?: () => void
}) {
  const copy = () => void navigator.clipboard?.writeText(inviteCode)
  const [shareLink, setShareLink] = useState('')
  const [shareStatus, setShareStatus] = useState('')
  const [membersOpen, setMembersOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [pollOpen, setPollOpen] = useState(false)
  const [pollTitle, setPollTitle] = useState('')
  const [pollOptions, setPollOptions] = useState(['', ''])
  const [pollAnonymous, setPollAnonymous] = useState(true)
  const [pollDuration, setPollDuration] = useState(30)
  const pollRef = useRef<HTMLDivElement>(null)
  const membersRef = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLDivElement>(null)
  const themeRef = useRef<ThemeControlHandle>(null)
  const isGm = Boolean(gmId && gmId === currentPlayerId)
  useEffect(() => {
    if (!pollOpen) return
    const outside = (event: PointerEvent) => { if (!pollRef.current?.contains(event.target as Node)) setPollOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setPollOpen(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [pollOpen])
  useEffect(() => {
    if (!membersOpen) return
    const outside = (event: PointerEvent) => { if (!membersRef.current?.contains(event.target as Node)) setMembersOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMembersOpen(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [membersOpen])
  useEffect(() => {
    if (!moreOpen) return
    const outside = (event: PointerEvent) => { if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMoreOpen(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [moreOpen])
  const activeAutomationCount = Number(automation.reactionRollToggle) + Number(automation.autoFearOnFearRoll) + Number(automation.autoHopeOnHopeRoll) + Number(automation.mapCombatBinding) + Number(automation.damagePromptOnHit) + Number(automation.actionEditor)
  async function share() {
    const link = buildRoomLink(window.location.href, inviteCode)
    setShareLink(link)
    setShareStatus('正在复制…')
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(link)
      setShareStatus('链接已复制，可发送给其他玩家。')
    } catch {
      setShareStatus('无法自动复制，请选择下方链接手动复制。')
    }
  }

  return <header className="room-toolbar">
    <div className="room-toolbar__brand">
      <div className="brand-logo">DH</div>
      <div>
        <h1 className="brand-title">{roomName}</h1>
      </div>
    </div>
    <div className="room-toolbar__session">
      <button type="button" className="invite-code" onClick={copy} title="复制邀请码">
        <b>{inviteCode}</b>
      </button>
      <div className="connection-badge" data-status={status}>
        <i aria-hidden="true" />
        <span>{status === 'ready' ? '已连接' : status === 'expired' ? '已过期' : '正在连接'}</span>
      </div>
      {typeof activeCount === 'number' && <div className="room-members" ref={membersRef}>
        <button type="button" className="member-count-badge" aria-expanded={membersOpen} aria-controls="room-members-popover" onClick={() => setMembersOpen(open => !open)}>{activeCount}人在线 <span aria-hidden="true">▾</span></button>
        {membersOpen && <div id="room-members-popover" className="room-members-popover" role="group" aria-label="房间成员">
          <div className="room-members-popover__header"><strong>房间成员</strong><span>{activeCount} 人在线</span></div>
          {members.map(member => <div className="room-members-popover__row" key={member.id}>
            <span className="room-members-popover__dot" data-online={member.online} aria-label={member.online ? '在线' : '离线'} />
            <span className="room-members-popover__name">{member.nickname}{member.id === currentPlayerId && <small> (我)</small>}</span>
            {member.id === gmId && <span className="room-members-popover__gm">GM</span>}
            {isGm && member.online && member.id !== currentPlayerId && onEvictMember && <button type="button" className="room-members-popover__action" onClick={() => { onEvictMember(member.id); setMembersOpen(false) }}>空出席位（踢出）</button>}
          </div>)}
        </div>}
      </div>}
    </div>
    <div className="room-toolbar__actions">
      {xCardNode}
      <div className="room-poll-trigger" ref={pollRef}>
        <button type="button" className={`button button--ghost ${activePoll ? 'is-poll-active' : ''}`} aria-expanded={pollOpen} onClick={() => setPollOpen(open => !open)}>投票</button>
        {pollOpen && <div className="room-poll-popover" role="group" aria-label="发起投票">
          <div className="room-poll-popover__head">
            <strong>{activePoll ? '进行中的投票' : '发起房间投票'}</strong>
            <button type="button" className="room-poll-popover__close" aria-label="关闭投票面板" onClick={() => setPollOpen(false)}>×</button>
          </div>
          {activePoll ? (
            <div className="room-poll-popover__body">
              <div className="room-poll-active-title">{activePoll.title}</div>
              <p className="room-poll-active-meta">已投票 {activePoll.votedCount} / {activePoll.eligibleCount} 人 · {activePoll.anonymous ? '匿名' : '公开'}</p>
              {(activePoll.createdById === currentPlayerId || isGm) && (
                <button type="button" className="room-poll-btn-danger" onClick={() => { onPollClose?.(activePoll.id); setPollOpen(false) }}>结束投票</button>
              )}
            </div>
          ) : (
            <div className="room-poll-popover__body">
              <label className="room-poll-field">
                <span className="room-poll-field__label">投票标题</span>
                <input
                  className="room-poll-input"
                  placeholder="例如：接下来去酒馆还是森林？"
                  value={pollTitle}
                  maxLength={120}
                  onChange={event => setPollTitle(event.target.value)}
                />
              </label>
              <div className="room-poll-options">
                {pollOptions.map((option, index) => (
                  <label className="room-poll-field" key={index}>
                    <span className="room-poll-field__label">选项 {index + 1}</span>
                    <span className="room-poll-option-input">
                      <input
                        className="room-poll-input"
                        placeholder={`输入选项 ${index + 1}`}
                        value={option}
                        maxLength={80}
                        onChange={event => setPollOptions(items => items.map((item, i) => i === index ? event.target.value : item))}
                      />
                      {pollOptions.length > 2 && (
                        <button
                          type="button"
                          className="room-poll-option-remove"
                          aria-label={`删除选项 ${index + 1}`}
                          title="删除选项"
                          onClick={() => setPollOptions(items => items.filter((_, i) => i !== index))}
                        >
                          ×
                        </button>
                      )}
                    </span>
                  </label>
                ))}
                {pollOptions.length < 6 && (
                  <button type="button" className="room-poll-add-option" onClick={() => setPollOptions(items => [...items, ''])}>+ 增加选项</button>
                )}
              </div>
              <div className="room-poll-settings">
                <label className="room-poll-check">
                  <input type="checkbox" checked={pollAnonymous} onChange={event => setPollAnonymous(event.target.checked)} />
                  <span>匿名投票</span>
                </label>
                <div className="room-poll-duration">
                  <span className="room-poll-duration__label">限时</span>
                  <div className="room-poll-stepper">
                    <button type="button" disabled={pollDuration <= 10} onClick={() => setPollDuration(value => value - 10)}>−10s</button>
                    <span className="room-poll-stepper__val">{pollDuration}s</span>
                    <button type="button" disabled={pollDuration >= 300} onClick={() => setPollDuration(value => value + 10)}>+10s</button>
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="room-poll-submit"
                disabled={!pollTitle.trim() || pollOptions.some(item => !item.trim())}
                onClick={() => {
                  onPollStart?.(pollTitle.trim(), pollOptions.map(item => item.trim()), pollAnonymous, pollDuration)
                  setPollTitle('')
                  setPollOptions(['', ''])
                  setPollOpen(false)
                }}
              >
                发起投票
              </button>
            </div>
          )}
        </div>}
      </div>
      <div className="room-share">
        <button type="button" className="button button--ghost" aria-expanded={Boolean(shareLink)} onClick={() => void share()}>分享链接</button>
        {shareLink && <div className="room-share__popover" role="group" aria-label="房间分享链接">
          <p role="status">{shareStatus}</p>
          <input aria-label="房间链接" readOnly value={shareLink} onFocus={event => event.currentTarget.select()} />
          <button type="button" className="button button--ghost" onClick={() => setShareLink('')}>关闭分享链接</button>
        </div>}
      </div>
      <button type="button" className="button button--ghost" onClick={onLeave}>退出房间</button>
      <div className="room-more" ref={moreRef}>
        <button
          type="button"
          className="button button--ghost room-more__trigger"
          aria-expanded={moreOpen}
          aria-controls="room-more-menu"
          onClick={() => setMoreOpen(open => !open)}
        >
          更多 <span aria-hidden="true">▾</span>
        </button>
        {moreOpen && (
          <div id="room-more-menu" className="room-more__menu" role="menu" aria-label="更多房间操作">
            <button
              type="button"
              role="menuitem"
              className="room-more__item theme-entry"
              onClick={() => {
                setMoreOpen(false)
                themeRef.current?.open()
              }}
            >
              <span>主题</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="room-more__item"
              onClick={() => {
                setMoreOpen(false)
                setGuideOpen(true)
              }}
            >
              <span>使用指南</span>
            </button>
            {onStatusEditor && (
              <button
                type="button"
                role="menuitem"
                className="room-more__item"
                onClick={() => {
                  setMoreOpen(false)
                  onStatusEditor()
                }}
              >
                <span>状态编辑器</span>
              </button>
            )}
            {onAutomation && (
              <button
                type="button"
                role="menuitem"
                className="room-more__item automation-entry"
                onClick={() => {
                  setMoreOpen(false)
                  onAutomation()
                }}
              >
                <span>自动化</span>
                {automation.enabled && activeAutomationCount > 0 && (
                  <span className="automation-entry__count">{activeAutomationCount}</span>
                )}
              </button>
            )}
            {onPermissions && (
              <button
                type="button"
                role="menuitem"
                className="room-more__item"
                onClick={() => {
                  setMoreOpen(false)
                  onPermissions()
                }}
              >
                <span>权限</span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className="room-more__item"
              onClick={() => {
                setMoreOpen(false)
                onExport()
              }}
            >
              <span>导出</span>
            </button>
            {onDelete && (
              <button
                type="button"
                role="menuitem"
                className="room-more__item room-more__item--danger"
                onClick={() => {
                  setMoreOpen(false)
                  onDelete()
                }}
              >
                <span>删除房间</span>
              </button>
            )}
          </div>
        )}
      </div>
      {/* ThemeControl remains mounted outside the dropdown so its dialog and edit overlay never unmount when 更多 closes. */}
      <ThemeControl ref={themeRef} hideTrigger />
    </div>
    {guideOpen && <UserGuideDialog onClose={() => setGuideOpen(false)} />}
  </header>
}
