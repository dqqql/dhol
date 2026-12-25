import { useEffect, useRef, useState } from 'react'
import type { RoomPoll } from '@dhgc/shared/desktop'

export default function RoomPollModal({ poll, playerId, canClose, mapOpen, onVote, onClose }: {
  poll: RoomPoll; playerId: string; canClose: boolean; mapOpen: boolean
  onVote: (pollId: string, optionId: string) => void; onClose: (pollId: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [now, setNow] = useState(0)
  const [pendingPollId, setPendingPollId] = useState<string | null>(null)
  const hasVoted = pendingPollId === poll.id || Boolean(poll.votedPlayerIds?.includes(playerId))
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    if (pendingPollId !== poll.id || poll.votedPlayerIds?.includes(playerId)) return
    const timer = window.setTimeout(() => setPendingPollId(null), 2500)
    return () => window.clearTimeout(timer)
  }, [pendingPollId, poll.id, poll.votedPlayerIds, playerId])
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    // Reenter the browser top layer after other native dialogs have opened.
    if (node.open) node.close()
    node.showModal()
    return () => { if (node.open) node.close() }
  }, [mapOpen, poll.id, hasVoted])
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    const observer = new MutationObserver(records => {
      if (!records.some(record => record.target !== node && record.target instanceof HTMLDialogElement && record.target.open)) return
      window.setTimeout(() => { if (node.open) { node.close(); node.showModal() } }, 0)
    })
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] })
    return () => observer.disconnect()
  }, [poll.id])
  const seconds = Math.max(0, Math.ceil((poll.expiresAt - (now || poll.createdAt)) / 1000))
  return <dialog ref={dialog} className={`room-poll-modal${hasVoted ? ' is-waiting' : ''}`} onCancel={event => event.preventDefault()}>
    <div className="room-poll-modal__head"><strong>{poll.title}</strong><span>{poll.anonymous ? '匿名投票' : '公开投票'} · {seconds}s</span></div>
    {hasVoted ? <div className="room-poll-modal__waiting">已投票 {poll.votedCount} / {poll.eligibleCount} 人{canClose && <button type="button" onClick={() => onClose(poll.id)}>提前结束</button>}</div> : <div className="room-poll-modal__options">{poll.options.map(option => <button type="button" key={option.id} onClick={() => { setPendingPollId(poll.id); onVote(poll.id, option.id) }}>{option.label}</button>)}</div>}
  </dialog>
}
