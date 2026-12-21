import { useCallback, useEffect, useState } from 'react'
import type { BetaGateConfig } from '@dhgc/shared/desktop'
import { apiBase } from '../desktop-api'
import { FEEDBACK_CATEGORY_LABELS, FEEDBACK_STATUS_LABELS, type FeedbackItem } from '../actions/feedback-types'
import './admin.css'
import '../desktop.css'
import '../theme.css'

type Overview = { totalRooms: number; activeRooms: number; totalOnlineUsers: number; totalMembers: number; totalFeedback: number; pendingFeedback: number; inProgressFeedback: number; doneFeedback: number; rejectedFeedback: number }
type AdminRoom = { inviteCode: string; name: string; onlineCount: number; memberCount: number; characterCount: number; createdAt: string; lastActiveAt: string; deletedAt: string | null }
type AdminFeedback = FeedbackItem & { roomCode: string | null }
const date = (value: string) => new Date(value).toLocaleString('zh-CN')

export default function AdminDashboard() {
  const [token, setToken] = useState(() => { try { return sessionStorage.getItem('adminToken') ?? '' } catch { return '' } })
  const [password, setPassword] = useState('')
  const [tab, setTab] = useState<'overview' | 'rooms' | 'beta' | 'feedback'>('overview')
  const [overview, setOverview] = useState<Overview | null>(null)
  const [rooms, setRooms] = useState<AdminRoom[]>([])
  const [feedback, setFeedback] = useState<AdminFeedback[]>([])
  const [betaGate, setBetaGate] = useState<BetaGateConfig>({ mode: 'whitelist', rooms: [] })
  const [betaCodeInput, setBetaCodeInput] = useState('')
  const [betaNoteInput, setBetaNoteInput] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [reply, setReply] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision(value => value + 1)
  const api = useCallback(async (path: string, init?: RequestInit) => {
    const response = await fetch(`${apiBase()}/api/v2/admin${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers } })
    if (response.status === 401) { sessionStorage.removeItem('adminToken'); setToken(''); throw new Error('登录已过期，请重新登录') }
    if (!response.ok) throw new Error('操作失败，请稍后重试')
    return response.json()
  }, [token])
  useEffect(() => {
    if (!token) return
    let live = true
    void Promise.resolve().then(() => Promise.all([api('/overview'), api('/rooms'), api('/feedback'), api('/beta-gate').catch(() => ({ mode: 'whitelist', rooms: [] }))])).then(([nextOverview, nextRooms, nextFeedback, nextBeta]) => {
      if (!live) return
      setOverview(nextOverview as Overview)
      setRooms((nextRooms as { rooms: AdminRoom[] }).rooms)
      setFeedback((nextFeedback as { items: AdminFeedback[] }).items)
      if (nextBeta && typeof nextBeta === 'object') setBetaGate(nextBeta as BetaGateConfig)
      setNotice('')
    }).catch(error => { if (live) setNotice(error instanceof Error ? error.message : '读取失败') })
    return () => { live = false }
  }, [token, api, revision])
  const login = async (event: React.FormEvent) => {
    event.preventDefault(); if (busy) return
    setBusy(true); setNotice('')
    try {
      const response = await fetch(`${apiBase()}/api/v2/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })
      if (!response.ok) throw new Error(response.status === 503 ? '管理员密钥尚未配置' : '密钥错误，请重试')
      const data = await response.json() as { token: string }
      sessionStorage.setItem('adminToken', data.token); setToken(data.token); setPassword('')
    } catch (error) { setNotice(error instanceof Error ? error.message : '登录失败') }
    finally { setBusy(false) }
  }
  const logout = () => { sessionStorage.removeItem('adminToken'); setToken(''); setOverview(null); setRooms([]); setFeedback([]) }
  const mutate = async (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => {
    setBusy(true); setNotice('')
    try { await api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); refresh(); setNotice('操作已完成'); return true }
    catch (error) { setNotice(error instanceof Error ? error.message : '操作失败'); return false }
    finally { setBusy(false) }
  }
  if (!token) return <main className="admin-page admin-login"><form onSubmit={login} className="admin-login-card"><small>DHOL / CONTROL</small><h1>控制台登录</h1><p>请输入管理员密钥以查看房间与反馈。</p><label>管理员密钥<input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required autoFocus /></label><button type="submit" disabled={busy}>{busy ? '验证中…' : '登录控制台'}</button>{notice && <p role="alert">{notice}</p>}</form></main>
  const betaCodeSet = new Set(betaGate.rooms.map(item => item.inviteCode))
  const roomResults = rooms.filter(room => !query || room.inviteCode.toLowerCase().includes(query.toLowerCase()) || room.name.toLowerCase().includes(query.toLowerCase()))
  const feedbackResults = feedback.filter(item => !status || item.status === status)
  return <main className="admin-page"><header className="admin-top"><div><small>DHOL / ADMIN HUB</small><h1>管理控制台</h1></div><div className="admin-top-actions"><button type="button" onClick={refresh}>刷新数据</button><button type="button" onClick={logout}>退出登录</button></div></header>
    <nav className="admin-tabs" aria-label="后台导航">{([['overview', '数据总览'], ['rooms', '房间管理'], ['beta', '内测门禁'], ['feedback', '反馈管理']] as const).map(([key, label]) => <button key={key} type="button" className={tab === key ? 'is-active' : ''} onClick={() => setTab(key)}>{label}</button>)}</nav>
    {notice && <p className="admin-notice" role="status">{notice}</p>}
    {tab === 'overview' && <section className="admin-section"><h2>数据总览</h2><div className="admin-metrics">{([
      ['活跃房间数', overview?.activeRooms], ['历史总房间数', overview?.totalRooms], ['当前在线人数', overview?.totalOnlineUsers], ['累计成员数', overview?.totalMembers], ['待处理反馈', overview?.pendingFeedback], ['全部反馈', overview?.totalFeedback],
    ] as const).map(([label, value]) => <article key={label}><span>{label}</span><strong>{value ?? '—'}</strong></article>)}</div><div className="admin-overview-columns"><div><h3>最近活跃房间</h3>{rooms.slice(0, 5).map(room => <p key={room.inviteCode}><b>{room.inviteCode}</b> {room.name} <small>{date(room.lastActiveAt)}</small></p>)}</div><div><h3>最新待处理反馈</h3>{feedback.filter(item => item.status === 'pending').slice(0, 5).map(item => <p key={item.id}><b>{item.title}</b> <small>{item.authorName}</small></p>)}</div></div></section>}
    {tab === 'rooms' && <section className="admin-section"><div className="admin-section-head"><h2>房间管理</h2><input aria-label="搜索房间" placeholder="搜索邀请码或房间名" value={query} onChange={event => setQuery(event.target.value)} /></div><div className="admin-table-wrap"><table><thead><tr><th>邀请码</th><th>房间名</th><th>在线 / 成员</th><th>角色数</th><th>创建时间</th><th>最后活跃</th><th>状态</th><th>内测资格</th><th>操作</th></tr></thead><tbody>{roomResults.map(room => { const hasBeta = betaGate.mode === 'all' || betaCodeSet.has(room.inviteCode); return <tr key={room.inviteCode}><td><button type="button" onClick={() => { void navigator.clipboard?.writeText(room.inviteCode); setNotice('邀请码已复制') }}>{room.inviteCode}</button></td><td>{room.name}</td><td>{room.onlineCount} / {room.memberCount}</td><td>{room.characterCount}</td><td>{date(room.createdAt)}</td><td>{date(room.lastActiveAt)}</td><td>{room.deletedAt ? '已删除' : '活跃'}</td><td>{betaCodeSet.has(room.inviteCode) ? <button type="button" disabled={busy} onClick={() => void mutate(`/beta-gate/rooms/${room.inviteCode}/remove`, 'POST')}>关闭内测资格</button> : <button type="button" disabled={busy || Boolean(room.deletedAt)} onClick={() => void mutate('/beta-gate/rooms', 'POST', { inviteCode: room.inviteCode, note: room.name })}>发放内测资格</button>}</td><td><button type="button" disabled={busy || Boolean(room.deletedAt)} onClick={() => { if (window.confirm(`确定彻底删除房间 ${room.inviteCode}？此操作不可撤销。`)) void mutate(`/rooms/${room.inviteCode}`, 'DELETE') }}>删除房间</button>{hasBeta && betaGate.mode === 'whitelist' ? '' : null}</td></tr> })}</tbody></table></div></section>}
    {tab === 'beta' && <section className="admin-section">
      <div className="admin-section-head">
        <h2>内测门禁（房间码资格）</h2>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {(betaGate.releases?.hasPending ?? betaGate.mode !== 'all') && <button type="button" disabled={busy} onClick={() => {
            if (window.confirm('确定将当前整个内测版发布为正式版？所有房间刷新后将使用此版本，内测白名单会保留。')) {
              void mutate('/beta-gate/mode', 'POST', { mode: 'all', ...(betaGate.releases ? { releaseId: betaGate.releases.beta.id } : {}) })
            }
          }}>全量开放</button>}
        </div>
      </div>
      <p style={{ margin: '0 0 12px', color: 'var(--ink-secondary)' }}>
        {betaGate.releases ? <>正式版：<strong>{betaGate.releases.stable.id.slice(0, 12)}</strong> · 内测版：<strong>{betaGate.releases.beta.id.slice(0, 12)}</strong><br />
          {betaGate.releases.hasPending ? '有待发布更新：白名单房间使用内测版，其他房间继续使用正式版。' : '正式版与内测版一致。下次推送将自动进入内测，白名单保持有效。'}</>
          : <>当前模式：<strong>{betaGate.mode === 'all' ? '全量开放（所有房间可用内测功能）' : `白名单内测（已发放 ${betaGate.rooms.length} 个房间）`}</strong></>}
      </p>
      <form
        style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}
        onSubmit={event => {
          event.preventDefault()
          const code = betaCodeInput.trim().toUpperCase()
          if (!/^[A-Z0-9]{6}$/.test(code)) { setNotice('请输入 6 位字母/数字房间码'); return }
          void mutate('/beta-gate/rooms', 'POST', { inviteCode: code, note: betaNoteInput.trim() }).then(ok => {
            if (ok) { setBetaCodeInput(''); setBetaNoteInput('') }
          })
        }}
      >
        <input aria-label="内测房间码" placeholder="6位房间码（如 BDG666）" maxLength={6} value={betaCodeInput} onChange={event => setBetaCodeInput(event.target.value.toUpperCase())} required />
        <input aria-label="内测备注" placeholder="可选备注（如 内测团A）" maxLength={80} value={betaNoteInput} onChange={event => setBetaNoteInput(event.target.value)} />
        <button type="submit" disabled={busy || !/^[A-Z0-9]{6}$/.test(betaCodeInput.trim())}>发放内测资格</button>
      </form>
      <div className="admin-table-wrap">
        <table>
          <thead><tr><th>房间码</th><th>备注</th><th>发放时间</th><th>操作</th></tr></thead>
          <tbody>
            {betaGate.rooms.length === 0 ? (
              <tr><td colSpan={4}>暂无已发放的内测房间</td></tr>
            ) : betaGate.rooms.map(item => (
              <tr key={item.inviteCode}>
                <td><b>{item.inviteCode}</b></td>
                <td>{item.note ?? '—'}</td>
                <td>{date(item.createdAt)}</td>
                <td><button type="button" disabled={busy} onClick={() => void mutate(`/beta-gate/rooms/${item.inviteCode}/remove`, 'POST')}>关闭内测资格</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>}
    {tab === 'feedback' && <section className="admin-section"><div className="admin-section-head"><h2>反馈管理</h2><select aria-label="筛选反馈状态" value={status} onChange={event => setStatus(event.target.value)}><option value="">全部状态</option>{Object.entries(FEEDBACK_STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div><div className="admin-feedback-list">{feedbackResults.map(item => <article key={item.id}><div className="admin-feedback-meta"><b>{item.title}</b><span>{FEEDBACK_CATEGORY_LABELS[item.category]}</span><span>{item.authorName}</span><span>{item.roomCode ?? '未关联房间'}</span><time>{date(item.createdAt)}</time></div><p>{item.content}</p><div className="admin-feedback-actions"><label>处理状态<select value={item.status} disabled={busy} onChange={event => void mutate(`/feedback/${item.id}/status`, 'POST', { status: event.target.value })}>{Object.entries(FEEDBACK_STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><button type="button" disabled={busy} onClick={() => { if (window.confirm(`确定删除反馈「${item.title}」及全部回复？`)) void mutate(`/feedback/${item.id}`, 'DELETE') }}>删除</button></div>{item.replies.map(response => <div className="admin-reply" key={response.id}><b>管理员回复</b><time>{date(response.createdAt)}</time><p>{response.content}</p></div>)}<form onSubmit={event => { event.preventDefault(); const content = reply[item.id]?.trim(); if (content) { void mutate(`/feedback/${item.id}/replies`, 'POST', { content }).then(ok => { if (ok) setReply(previous => previous[item.id] === reply[item.id] ? { ...previous, [item.id]: '' } : previous) }) } }}><textarea aria-label={`回复 ${item.title}`} placeholder="输入管理员回复" maxLength={1000} value={reply[item.id] ?? ''} onChange={event => setReply(previous => ({ ...previous, [item.id]: event.target.value }))} /><button type="submit" disabled={busy || !reply[item.id]?.trim()}>发送管理员回复</button></form></article>)}</div></section>}
  </main>
}
