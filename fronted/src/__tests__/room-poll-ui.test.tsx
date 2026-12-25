// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { resolveTopToast, type RoomLogEntry, type RoomPoll, type RoomV2Model } from '@dhgc/shared/desktop'
import RoomToolbar from '../desktop/components/RoomToolbar'
import RoomPollModal from '../desktop/components/RoomPollModal'
import DicePanel from '../desktop/components/DicePanel'
import { applyRoomEvent } from '../desktop/state/room-store'

function mount(node: React.ReactNode) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(node))
  return { host, rerender(next: React.ReactNode) { act(() => root.render(next)) }, unmount() { act(() => root.unmount()); host.remove() } }
}

it('places a poll trigger beside X card for both GM and PL and submits 10-second steps', () => {
  const onPollStart = vi.fn()
  for (const gmId of ['pl', 'gm']) {
    const view = mount(<RoomToolbar roomName="测试" inviteCode="ABC123" status="ready" currentPlayerId="pl" gmId={gmId} xCardNode={<button>X卡</button>} onExport={() => undefined} onLeave={() => undefined} onPollStart={onPollStart} />)
    const actions = view.host.querySelector('.room-toolbar__actions')!
    expect(actions.textContent?.indexOf('投票')).toBeGreaterThan(actions.textContent?.indexOf('X卡'))
    act(() => { [...actions.querySelectorAll('button')].find(button => button.textContent === '投票')!.click() })
    const popover = view.host.querySelector('.room-poll-popover')!
    const inputs = popover.querySelectorAll<HTMLInputElement>('input:not([type=checkbox])')
    act(() => {
      for (const [index, value] of ['去哪？', '森林', '港口'].entries()) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        setter.call(inputs[index], value)
        inputs[index].dispatchEvent(new Event('input', { bubbles: true }))
      }
      [...popover.querySelectorAll('button')].find(button => button.textContent === '+10s')!.click()
    })
    expect(popover.textContent).toContain('40s')
    act(() => { [...popover.querySelectorAll('button')].find(button => button.textContent === '发起投票')!.click() })
    expect(onPollStart).toHaveBeenLastCalledWith('去哪？', ['森林', '港口'], true, 40)
    view.unmount()
  }
})

it('uses modal dialog while unvoted, portals waiting bar into map dialog when open, and never preempts other dialogs while waiting', async () => {
  const showModal = vi.fn(function (this: HTMLDialogElement) { this.setAttribute('open', '') })
  const closeDialog = vi.fn(function (this: HTMLDialogElement) { this.removeAttribute('open') })
  const showPopover = vi.fn(function (this: HTMLElement) { this.setAttribute('data-popover-open', 'true') })
  const hidePopover = vi.fn(function (this: HTMLElement) { this.removeAttribute('data-popover-open') })
  HTMLDialogElement.prototype.showModal = showModal
  HTMLDialogElement.prototype.close = closeDialog
  Object.defineProperty(HTMLElement.prototype, 'showPopover', { configurable: true, writable: true, value: showPopover })
  Object.defineProperty(HTMLElement.prototype, 'hidePopover', { configurable: true, writable: true, value: hidePopover })
  const poll: RoomPoll = { id: 'p1', title: '去哪？', anonymous: true, durationSeconds: 30, createdAt: 100, expiresAt: Date.now() + 30_000, createdById: 'gm', createdByName: 'GM', eligibleCount: 2, votedCount: 0, options: [{ id: 'a', label: '森林', votes: 0 }, { id: 'b', label: '港口', votes: 0 }] }
  const onVote = vi.fn()
  const onClose = vi.fn()
  const view = mount(<RoomPollModal poll={poll} playerId="pl" canClose mapOpen={false} onVote={onVote} onClose={onClose} />)
  expect(view.host.querySelector('dialog')?.hasAttribute('open')).toBe(true)
  expect(showModal).toHaveBeenCalledTimes(1)
  expect(showPopover).not.toHaveBeenCalled()

  // Voting switches from modal dialog to manual popover outside map dialog.
  act(() => { [...view.host.querySelectorAll('button')].find(button => button.textContent === '森林')!.click() })
  expect(onVote).toHaveBeenCalledWith('p1', 'a')
  expect(closeDialog).toHaveBeenCalledTimes(1)
  expect(view.host.querySelector('dialog')).toBeNull()
  const mainWaiting = view.host.querySelector('[popover="manual"]')!
  expect(mainWaiting).not.toBeNull()
  expect(mainWaiting.getAttribute('data-popover-open')).toBe('true')
  expect(showPopover).toHaveBeenCalledTimes(1)
  expect(view.host.textContent).toContain('已投票 0 / 2 人')

  // Opening another interactive dialog (e.g. CombatDamageModal / ReactionRollModal) must NOT re-raise the waiting bar.
  const damageDialog = document.createElement('dialog')
  document.body.appendChild(damageDialog)
  await act(async () => {
    damageDialog.setAttribute('open', '')
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  expect(showPopover).toHaveBeenCalledTimes(1)
  damageDialog.remove()

  // When mapOpen is true, the waiting bar portals inside the map <dialog> so it is never inert and 提前结束 stays clickable.
  const mapDialog = document.createElement('dialog')
  mapDialog.className = 'room-map-dialog'
  mapDialog.setAttribute('open', '')
  document.body.appendChild(mapDialog)
  view.rerender(<RoomPollModal poll={{ ...poll, votedCount: 1, votedPlayerIds: ['pl'] }} playerId="pl" canClose mapOpen waitingContainer={mapDialog} onVote={onVote} onClose={onClose} />)
  expect(showModal).toHaveBeenCalledTimes(1)
  expect(mainWaiting.hasAttribute('data-popover-open')).toBe(false)
  const portaled = mapDialog.querySelector('.room-poll-modal.is-waiting')
  expect(portaled).not.toBeNull()
  expect(portaled?.hasAttribute('popover')).toBe(false)
  expect(portaled?.textContent).toContain('已投票 1 / 2 人')
  act(() => { [...mapDialog.querySelectorAll('button')].find(button => button.textContent === '提前结束')!.click() })
  expect(onClose).toHaveBeenCalledWith('p1')

  // Opening another dialog while waiting inside the map also must not raise or call showModal/showPopover.
  const reactionDialog = document.createElement('dialog')
  document.body.appendChild(reactionDialog)
  await act(async () => {
    reactionDialog.setAttribute('open', '')
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  expect(showModal).toHaveBeenCalledTimes(1)
  expect(showPopover).toHaveBeenCalledTimes(1)
  reactionDialog.remove()

  view.unmount()
  expect(mapDialog.querySelector('.room-poll-modal')).toBeNull()
  expect(document.querySelector('.room-poll-modal')).toBeNull()
  mapDialog.remove()
})

it('renders resolved poll results (counts, percentages, public voters, no anonymous voters, no toast) in DicePanel Room Log even when betaEnabled is false', () => {
  const publicLog: RoomLogEntry = {
    id: 'log-poll-public',
    text: '投票「下一步去哪？」结束（2/2 人参与）：森林 2 票 (100%) · 甲、乙；港口 0 票 (0%)',
    createdAt: '2026-12-25T04:00:00.000Z',
    actorId: 'gm',
    actorName: 'GM',
    tag: '投票',
    notice: {
      kind: 'room.pollResolved',
      actor: 'GM',
      action: '投票结束',
      target: '下一步去哪？',
      result: '2/2 人参与',
      category: '房间',
      steps: [
        { label: '森林', value: '2 票 (100%) · 甲、乙' },
        { label: '港口', value: '0 票 (0%)' },
      ],
    },
  }
  const anonymousLog: RoomLogEntry = {
    id: 'log-poll-anon',
    text: '投票「是否休息？」结束（1/2 人参与 · 匿名）：短休 1 票 (100%)；继续 0 票 (0%)',
    createdAt: '2026-12-25T04:01:00.000Z',
    actorId: 'gm',
    actorName: 'GM',
    tag: '投票',
    notice: {
      kind: 'room.pollResolved',
      actor: 'GM',
      action: '投票结束',
      target: '是否休息？',
      result: '1/2 人参与 · 匿名',
      category: '房间',
      steps: [
        { label: '短休', value: '1 票 (100%)' },
        { label: '继续', value: '0 票 (0%)' },
      ],
    },
  }
  expect(resolveTopToast(publicLog)).toBeNull()
  expect(resolveTopToast(anonymousLog)).toBeNull()

  const baseRoom: RoomV2Model = {
    protocolVersion: 2,
    roomId: 'r1',
    name: '测试',
    inviteCode: 'ABC123',
    expiresAt: '9999-12-31T00:00:00.000Z',
    seq: 1,
    members: [],
    characters: [],
    fear: { value: 0, max: 12 },
    clocks: [],
    dice: [],
    roomLog: [],
    xCard: { active: false, updatedAt: null },
  }
  const afterPublic = applyRoomEvent(baseRoom, { type: 'room.pollResolved', pollId: 'p1', seq: 2, requestId: 'req-1', log: publicLog })
  const afterAnon = applyRoomEvent(afterPublic, { type: 'room.pollResolved', pollId: 'p2', seq: 3, requestId: 'req-2', log: anonymousLog })
  expect(afterAnon.activePoll).toBeNull()
  expect(afterAnon.roomLog).toHaveLength(2)

  const roomLogItems = (afterAnon.roomLog ?? []).slice().reverse().map(entry => ({
    id: entry.id,
    text: entry.text,
    time: '12:00:00',
    tag: entry.tag,
    entry,
  }))

  // Render with betaEnabled=false (e.g. non-beta or local dev room) -> poll results must still render in full!
  const view = mount(
    <DicePanel
      dice={[]}
      ready
      pending={false}
      activeTab="dual"
      onActiveTabChange={() => undefined}
      onRoll={() => undefined}
      onClear={() => undefined}
      roomLog={roomLogItems}
      betaEnabled={false}
    />,
  )
  const text = view.host.textContent ?? ''
  expect(text).toContain('下一步去哪？')
  expect(text).toContain('2 票 (100%) · 甲、乙')
  expect(text).toContain('0 票 (0%)')
  expect(text).toContain('是否休息？')
  expect(text).toContain('1/2 人参与 · 匿名')
  expect(text).toContain('短休')
  expect(text).toContain('1 票 (100%)')
  view.unmount()
})
