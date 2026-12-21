import { useCallback, useEffect, useState } from 'react'
import type { RoomSeatId, RoomSeatsResponse } from '@dhgc/shared/desktop'
import { apiBase, type DesktopSession } from './desktop-api'
import { getSavedNickname, saveRoomHistoryItem, saveSavedNickname } from './room-history'
import './seat-picker.css'

export interface SeatPickerTarget {
  inviteCode: string
  roomId?: string
  nickname?: string
}

export default function SeatPickerView({ session, notice = '', onEnter, onLeave, onClose }: {
  session: DesktopSession | SeatPickerTarget
  notice?: string
  onEnter: (session: DesktopSession) => void
  onLeave?: () => void
  onClose?: () => void
}) {
  const dismiss = onClose ?? onLeave
  const [selected, setSelected] = useState<RoomSeatId | null>(() => (
    session.roomId ? (localStorage.getItem(`dhol:seat:${session.roomId}`) as RoomSeatId | null) : null
  ))
  const [nickname, setNickname] = useState(() => session.nickname?.trim() || getSavedNickname())
  const [room, setRoom] = useState<RoomSeatsResponse | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const refresh = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`${apiBase()}/api/v2/rooms/${session.inviteCode}/seats`)
      if (response.status === 404) throw new Error('找不到这个房间，请检查房间码')
      if (!response.ok) throw new Error('无法读取房间席位，请重试')
      const data = await response.json() as RoomSeatsResponse
      setRoom(data)
      setSelected(current => current ?? (localStorage.getItem(`dhol:seat:${data.roomId}`) as RoomSeatId | null))
    } catch (cause) { setError((cause as Error).message) }
    finally { setBusy(false) }
  }, [session.inviteCode])

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0)
    return () => window.clearTimeout(timer)
  }, [refresh])

  useEffect(() => {
    if (!dismiss) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) dismiss()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [busy, dismiss])

  const seat = room?.seats.find(item => item.id === selected)
  const full = Boolean(room && room.seats.every(item => item.occupant))

  async function enter() {
    if (!seat || seat.occupant || !nickname.trim()) return
    setBusy(true)
    setError('')
    try {
      // Refresh first for a useful error; the socket handshake remains authoritative.
      const seatsResponse = await fetch(`${apiBase()}/api/v2/rooms/${session.inviteCode}/seats`)
      if (seatsResponse.status === 404) throw new Error('找不到这个房间，请检查房间码')
      if (!seatsResponse.ok) throw new Error('无法刷新席位，请重试')
      const latest = await seatsResponse.json() as RoomSeatsResponse
      setRoom(latest)
      if (!latest.seats.some(item => item.id === selected && !item.occupant)) throw new Error('席位已被占用或不存在，请另选身份')
      const trimmedNickname = nickname.trim()
      const response = await fetch(`${apiBase()}/api/v2/rooms/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteCode: session.inviteCode, nickname: trimmedNickname, seat: selected, seatProtocol: 1 }),
      })
      const data = await response.json() as { session: DesktopSession; message?: string }
      if (!response.ok) throw new Error(data.message || '无法进入房间，请重试')
      const roomId = data.session.roomId || latest.roomId || session.roomId
      if (roomId && selected) localStorage.setItem(`dhol:seat:${roomId}`, selected)
      saveSavedNickname(trimmedNickname)
      saveRoomHistoryItem(trimmedNickname, data.session.inviteCode, latest.name || '未命名房间')
      onEnter(data.session)
    } catch (cause) {
      setError((cause as Error).message)
      setBusy(false)
    }
  }

  return (
    <section className="seat-picker" role="dialog" aria-modal="false" aria-labelledby="seat-picker-title">
      <header className="seat-picker__head">
        <div className="seat-picker__heading">
          <span className="seat-picker__eyebrow">选择身份</span>
          <h2 id="seat-picker-title">{room?.name || '正在读取房间…'}</h2>
        </div>
        {dismiss && (
          <button
            type="button"
            className="seat-picker__close"
            aria-label="关闭选座浮窗"
            title="关闭"
            disabled={busy}
            onClick={dismiss}
          >
            ×
          </button>
        )}
      </header>

      <div className="seat-picker__body">
        <div className="seat-picker__code">
          <span>房间码 <strong>{session.inviteCode}</strong></span>
          <button
            type="button"
            className="seat-picker__copy"
            onClick={() => {
              void navigator.clipboard?.writeText(session.inviteCode)
                .then(() => setCopied(true))
                .catch(() => setError('复制失败，请手动复制房间码'))
            }}
          >
            {copied ? '已复制' : '复制房间码'}
          </button>
        </div>

        {notice && <p className="seat-picker__alert" role="alert">{notice}</p>}
        {error && <p className="seat-picker__alert" role="alert">{error}</p>}

        <div className="seat-picker__list" role="group" aria-label="房间席位">
          {room?.seats.map(item => (
            <button
              key={item.id}
              className="seat-picker__seat"
              type="button"
              aria-pressed={selected === item.id}
              disabled={Boolean(item.occupant) || busy}
              onClick={() => setSelected(item.id)}
            >
              <strong>{item.label}</strong>
              <span className={item.occupant ? 'seat-picker__status is-occupied' : 'seat-picker__status'}>
                {item.occupant ? `已占用（${item.occupant.nickname}）` : '空闲'}
              </span>
            </button>
          ))}
        </div>

        {seat?.occupant && (
          <p className="seat-picker__alert" role="alert">上次选择的身份已被占用，请另选席位。</p>
        )}
        {full && (
          <p className="seat-picker__status-note" role="status">
            当前没有可用席位，请先在车卡器使用房间码投递角色卡，再刷新并选择对应角色进入
          </p>
        )}

        <label className="seat-picker__nickname">
          <span>玩家昵称</span>
          <input
            maxLength={24}
            value={nickname}
            placeholder="请输入称呼"
            disabled={busy}
            onChange={event => setNickname(event.target.value)}
          />
        </label>
      </div>

      <footer className="seat-picker__footer">
        <button type="button" className="seat-picker__refresh" disabled={busy} onClick={() => void refresh()}>
          刷新席位
        </button>
        <button
          type="button"
          className="seat-picker__enter"
          disabled={busy || !seat || Boolean(seat.occupant) || !nickname.trim()}
          onClick={() => void enter()}
        >
          进入
        </button>
      </footer>
    </section>
  )
}
