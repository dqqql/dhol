import { useCallback, useEffect, useState } from 'react'
import type { RoomSeatId, RoomSeatsResponse } from '@dhgc/shared/desktop'
import { apiBase, type DesktopSession } from './desktop-api'
import { getSavedNickname, saveSavedNickname } from './room-history'
import './seat-picker.css'

export default function SeatPickerView({ session, notice = '', onEnter, onLeave }: {
  session: DesktopSession; notice?: string; onEnter: (session: DesktopSession) => void; onLeave: () => void
}) {
  const key = `dhol:seat:${session.roomId}`
  const [selected, setSelected] = useState(() => localStorage.getItem(key) as RoomSeatId | null)
  const [nickname, setNickname] = useState(() => getSavedNickname() || session.nickname)
  const [room, setRoom] = useState<RoomSeatsResponse | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const refresh = useCallback(async () => {
    setBusy(true)
    try {
      const response = await fetch(`${apiBase()}/api/v2/rooms/${session.inviteCode}/seats`)
      if (!response.ok) throw new Error('无法读取房间席位，请重试')
      setRoom(await response.json() as RoomSeatsResponse)
    } catch (cause) { setError((cause as Error).message) }
    finally { setBusy(false) }
  }, [session.inviteCode])
  useEffect(() => { const timer = window.setTimeout(() => void refresh(), 0); return () => window.clearTimeout(timer) }, [refresh])
  const seat = room?.seats.find(item => item.id === selected)
  const full = room && room.seats.every(item => item.occupant)
  async function enter() {
    if (!seat || seat.occupant || !nickname.trim()) return
    setBusy(true); setError('')
    try {
      // Refresh first for a useful error; the socket handshake remains authoritative.
      const seatsResponse = await fetch(`${apiBase()}/api/v2/rooms/${session.inviteCode}/seats`)
      if (!seatsResponse.ok) throw new Error('无法刷新席位，请重试')
      const latest = await seatsResponse.json() as RoomSeatsResponse
      setRoom(latest)
      if (!latest.seats.some(item => item.id === selected && !item.occupant)) throw new Error('席位已被占用或不存在，请另选身份')
      const response = await fetch(`${apiBase()}/api/v2/rooms/join`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteCode: session.inviteCode, nickname: nickname.trim(), seat: selected, seatProtocol: 1 })
      })
      const data = await response.json() as { session: DesktopSession; message?: string }
      if (!response.ok) throw new Error(data.message || '无法进入房间，请重试')
      localStorage.setItem(key, selected!)
      saveSavedNickname(nickname.trim())
      onEnter(data.session)
    } catch (cause) { setError((cause as Error).message); setBusy(false) }
  }
  return <main className="seat-picker">
    <header><span className="seat-picker__eyebrow">匕首港 / ROOM</span><h1>选择身份</h1><h2>{room?.name || '正在读取房间…'}</h2></header>
    <div className="seat-picker__code"><span>房间码 <strong>{session.inviteCode}</strong></span><button className="button button--ghost" onClick={() => { void navigator.clipboard?.writeText(session.inviteCode).then(() => setCopied(true)).catch(() => setError('复制失败，请手动复制房间码')) }}>{copied ? '已复制' : '复制房间码'}</button></div>
    {notice && <p role="alert">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="seat-picker__list" role="group" aria-label="房间席位">{room?.seats.map(item => <button key={item.id} className="seat-picker__seat" type="button" aria-pressed={selected === item.id} disabled={Boolean(item.occupant) || busy} onClick={() => setSelected(item.id)}><strong>{item.label}</strong><span>{item.occupant ? `已占用（${item.occupant.nickname}）` : '空闲'}</span></button>)}</div>
    {seat?.occupant && <p role="alert">上次选择的身份已被占用，请另选席位。</p>}
    {full && <p role="status">当前没有可用席位，请先在车卡器使用房间码投递角色卡，再刷新并选择对应角色进入</p>}
    <label className="seat-picker__nickname">玩家昵称<input maxLength={24} value={nickname} onChange={event => setNickname(event.target.value)} /></label>
    <footer><button className="button button--ghost" disabled={busy} onClick={() => void refresh()}>刷新席位</button><button className="button button--primary" disabled={busy || !seat || Boolean(seat.occupant) || !nickname.trim()} onClick={() => void enter()}>进入</button><button className="button button--ghost" onClick={onLeave}>返回首页</button></footer>
  </main>
}
