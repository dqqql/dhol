import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { RoomPoll } from '@dhgc/shared/desktop'

function raisePopover(node: HTMLDivElement) {
  if (typeof node.showPopover !== 'function') return
  try { node.hidePopover?.() } catch { /* not open */ }
  try { node.showPopover() } catch { /* detached or unsupported */ }
}

export default function RoomPollModal({ poll, playerId, canClose, mapOpen, waitingContainer, onVote, onClose }: {
  poll: RoomPoll; playerId: string; canClose: boolean; mapOpen: boolean
  waitingContainer?: HTMLElement | null
  onVote: (pollId: string, optionId: string) => void; onClose: (pollId: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const waitingRef = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(0)
  const [pendingPollId, setPendingPollId] = useState<string | null>(null)
  const hasVoted = pendingPollId === poll.id || Boolean(poll.votedPlayerIds?.includes(playerId))
  const waitingTarget = hasVoted && mapOpen ? waitingContainer ?? null : null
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
    if (hasVoted) return
    const node = dialog.current
    if (!node) return
    // Reenter the browser top layer after other native dialogs have opened.
    if (node.open) node.close()
    node.showModal()
    return () => { if (node.open) node.close() }
  }, [mapOpen, poll.id, hasVoted])
  useEffect(() => {
    // Only the unvoted modal keeps itself above newly opened dialogs so waiting never covers interactive modals.
    if (hasVoted) return
    const observer = new MutationObserver(records => {
      const modal = dialog.current
      if (!modal || !records.some(record => record.target !== modal && record.target instanceof HTMLDialogElement && record.target.open)) return
      window.setTimeout(() => {
        if (modal.open) { modal.close(); modal.showModal() }
      }, 0)
    })
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] })
    return () => observer.disconnect()
  }, [poll.id, hasVoted])
  useEffect(() => {
    if (!hasVoted || waitingTarget) return
    const node = waitingRef.current
    if (!node) return
    // Outside a modal map dialog, use a manual popover in #top-layer with z-index fallback in CSS.
    raisePopover(node)
    return () => {
      if (typeof node.hidePopover !== 'function') return
      try { node.hidePopover() } catch { /* already closed */ }
    }
  }, [poll.id, hasVoted, waitingTarget])
  const seconds = Math.max(0, Math.ceil((poll.expiresAt - (now || poll.createdAt)) / 1000))
  const head = <div className="room-poll-modal__head"><strong>{poll.title}</strong><span>{poll.anonymous ? '匿名投票' : '公开投票'} · {seconds}s</span></div>
  if (hasVoted) {
    const waitingNode = <div ref={waitingRef} popover={waitingTarget ? undefined : 'manual'} className="room-poll-modal is-waiting" role="status" aria-live="polite">
      {head}
      <div className="room-poll-modal__waiting">已投票 {poll.votedCount} / {poll.eligibleCount} 人{canClose && <button type="button" onClick={() => onClose(poll.id)}>提前结束</button>}</div>
    </div>
    return waitingTarget ? createPortal(waitingNode, waitingTarget) : waitingNode
  }
  return <dialog ref={dialog} className="room-poll-modal" onCancel={event => event.preventDefault()}>
    {head}
    <div className="room-poll-modal__options">{poll.options.map(option => <button type="button" key={option.id} onClick={() => { setPendingPollId(poll.id); onVote(poll.id, option.id) }}>{option.label}</button>)}</div>
  </dialog>
}
