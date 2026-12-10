import { useEffect, useRef, useState } from 'react'
import { apiBase } from '../desktop-api'
import { FEEDBACK_CATEGORY_LABELS, FEEDBACK_STATUS_LABELS, type FeedbackItem } from './feedback-types'
import './action-feedback.css'

export default function ActionFeedbackDialog({ onClose, authorName, roomCode }: { onClose: () => void; authorName: string; roomCode: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [closing, setClosing] = useState(false)
  const [items, setItems] = useState<FeedbackItem[]>([])
  const [status, setStatus] = useState('')
  const [category, setCategory] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState({ category: 'bug', title: '', content: '', authorName })
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  useEffect(() => { const node = dialog.current; if (node && !node.open) node.showModal(); return () => { if (node?.open) node.close() } }, [])
  useEffect(() => { if (!closing) return; const timer = setTimeout(onClose, 160); return () => clearTimeout(timer) }, [closing, onClose])
  useEffect(() => {
    let live = true
    const params = new URLSearchParams()
    if (status) params.set('status', status)
    if (category) params.set('category', category)
    fetch(`${apiBase()}/api/v2/feedback?${params}`).then(async response => {
      if (!response.ok) throw new Error('读取反馈失败')
      return response.json() as Promise<{ items: FeedbackItem[] }>
    }).then(data => { if (live) setItems(data.items) }).catch(() => { if (live) setNotice('反馈列表暂时无法读取，请稍后重试') }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [status, category, sending])
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (sending) return
    setSending(true); setNotice('')
    try {
      const response = await fetch(`${apiBase()}/api/v2/feedback`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, roomCode }) })
      if (!response.ok) throw new Error(response.status === 429 ? '提交过于频繁，请十分钟后再试' : '提交失败，请检查内容后重试')
      setForm(previous => ({ ...previous, title: '', content: '' }))
      setFormOpen(false)
      setNotice('反馈提交成功，感谢你的建议')
    } catch (error) { setNotice(error instanceof Error ? error.message : '提交失败') }
    finally { setSending(false) }
  }
  return <dialog ref={dialog} className={`ae-feedback-dialog ${closing ? 'is-closing' : ''}`} aria-label="反馈与建议" onCancel={event => { event.preventDefault(); setClosing(true) }}>
    <header className="ae-feedback-header"><div><small>COMMUNITY / FEEDBACK</small><h2>反馈 / 建议</h2><p>所有房间的建议公开可见，管理员回复也会显示在这里。</p></div><button type="button" onClick={() => setClosing(true)} aria-label="关闭反馈">✕</button></header>
    <div className="ae-feedback-controls">
      <label>状态<select aria-label="状态筛选" value={status} onChange={event => { setLoading(true); setStatus(event.target.value) }}><option value="">全部</option>{Object.entries(FEEDBACK_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>分类<select aria-label="分类筛选" value={category} onChange={event => { setLoading(true); setCategory(event.target.value) }}><option value="">全部</option>{Object.entries(FEEDBACK_CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <button type="button" onClick={() => setFormOpen(open => !open)}>{formOpen ? '收起表单' : '+ 提交反馈'}</button>
    </div>
    {formOpen && <form className="ae-feedback-form" onSubmit={submit}>
      <label>分类<select value={form.category} onChange={event => setForm({ ...form, category: event.target.value })}><option value="bug">问题反馈</option><option value="feature">功能建议</option><option value="ux">使用体验</option></select></label>
      <label>称呼<input value={form.authorName} maxLength={32} required onChange={event => setForm({ ...form, authorName: event.target.value })} /></label>
      <label className="ae-feedback-wide">标题<input value={form.title} maxLength={80} required onChange={event => setForm({ ...form, title: event.target.value })} /></label>
      <label className="ae-feedback-wide">详细说明<textarea value={form.content} maxLength={1200} required rows={5} onChange={event => setForm({ ...form, content: event.target.value })} /></label>
      <button type="submit" disabled={sending}>{sending ? '提交中…' : '发布反馈'}</button>
    </form>}
    {notice && <p className="ae-feedback-notice" role="status">{notice}</p>}
    <div className="ae-feedback-list" aria-live="polite">{loading ? <p>正在读取反馈…</p> : items.length === 0 ? <p>暂无反馈，欢迎提交第一条建议。</p> : items.map(item => <article className="ae-feedback-card" key={item.id}>
      <div className="ae-feedback-card__meta"><span className={`ae-feedback-status is-${item.status}`}>{FEEDBACK_STATUS_LABELS[item.status]}</span><span>{FEEDBACK_CATEGORY_LABELS[item.category]}</span><span>{item.authorName}</span><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString('zh-CN')}</time></div>
      <h3>{item.title}</h3><p>{item.content}</p>
      {item.replies.map(reply => <div className="ae-feedback-reply" key={reply.id}><strong>管理员回复</strong><time dateTime={reply.createdAt}>{new Date(reply.createdAt).toLocaleString('zh-CN')}</time><p>{reply.content}</p></div>)}
    </article>)}</div>
  </dialog>
}
