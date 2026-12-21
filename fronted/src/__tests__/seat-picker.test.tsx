// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import DesktopApp from '../desktop/DesktopApp'
import SeatPickerView from '../desktop/SeatPickerView'
import { saveSavedNickname } from '../desktop/room-history'
import { RoomClient, type RoomSocket } from '../desktop/sync/room-client'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const session = { roomId: 'r', inviteCode: 'ABC123', playerId: 'p', nickname: '甲', token: 'token', websocketUrl: 'ws://localhost' }
const room = { roomId: 'r', inviteCode: 'ABC123', name: '冒险者', seats: [{ id: 'gm', label: '主持人（GM）', occupant: null }, { id: 'character:阿风', label: '阿风', occupant: null }] }
afterEach(() => { localStorage.clear(); history.replaceState(null, '', '/'); vi.unstubAllGlobals() })
async function renderPicker(data: unknown = room, notice = '') {
  const fetcher = vi.fn(async () => Response.json(data))
  vi.stubGlobal('fetch', fetcher)
  const node = document.createElement('div')
  const root = createRoot(node)
  const onEnter = vi.fn()
  await act(async () => {
    root.render(<SeatPickerView session={session} notice={notice} onEnter={onEnter} onLeave={vi.fn()} />)
    await new Promise(resolve => setTimeout(resolve, 20))
  })
  // Effects are flushed after the initial render in React's act boundary.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  return { node, fetcher, onEnter, unmount: () => act(() => root.unmount()) }
}
it('shows seats and last selected identity without room code or nickname input or opening a socket', async () => {
  localStorage.setItem('dhol:seat:r', 'character:阿风')
  const h = await renderPicker()
  expect(h.node.querySelector('#seat-picker-title')?.textContent).toBe('选择身份')
  expect(h.node.textContent).not.toContain('ABC123')
  expect(h.node.querySelector('.seat-picker__code')).toBeNull()
  expect(h.node.querySelector('input')).toBeNull()
  expect(h.node.querySelector('[aria-pressed=true]')?.textContent).toContain('阿风')
  expect([...h.node.querySelectorAll('button')].find(button => button.textContent === '进入')?.disabled).toBe(false)
  h.unmount()
})
it('blocks full rooms, explains delivery and refreshes seats', async () => {
  localStorage.setItem('dhol:seat:r', 'gm')
  const h = await renderPicker({ ...room, seats: [{ ...room.seats[0], occupant: { playerId: 'other', nickname: '乙' } }] })
  expect(h.node.textContent).toContain('已占用（乙）')
  expect(h.node.textContent).toContain('当前没有可用席位，请先在车卡器使用房间码投递角色卡')
  expect(h.node.textContent).toContain('上次选择的身份已被占用')
  expect([...h.node.querySelectorAll('button')].find(button => button.textContent === '进入')?.disabled).toBe(true)
  await act(async () => { [...h.node.querySelectorAll('button')].find(button => button.textContent === '刷新席位')!.click() })
  expect(h.fetcher).toHaveBeenCalledTimes(2)
  expect(h.node.textContent).not.toMatch(/游客|旁观/)
  h.unmount()
})
it('rechecks availability and sends the chosen identity when entering', async () => {
  localStorage.setItem('dhol:seat:r', 'gm')
  const h = await renderPicker()
  h.fetcher.mockImplementation(async (...args: unknown[]) => Response.json(args[1] ? { session: { ...session, seat: 'gm' } } : room))
  await act(async () => { [...h.node.querySelectorAll('button')].find(button => button.textContent === '进入')!.click() })
  expect(h.fetcher).toHaveBeenLastCalledWith(expect.stringContaining('/rooms/join'), expect.objectContaining({ body: JSON.stringify({ inviteCode: 'ABC123', nickname: '甲', seat: 'gm', seatProtocol: 1 }) }))
  expect(h.onEnter).toHaveBeenCalledWith(expect.objectContaining({ seat: 'gm' }))
  h.unmount()
})
it('shows the eviction notice on the picker', async () => {
  const h = await renderPicker(room, '你已被 GM 移出该席位，请重新选择身份')
  expect(h.node.querySelector('[role=alert]')?.textContent).toContain('你已被 GM 移出该席位')
  h.unmount()
})
it('stops reconnecting when evicted so the UI can return to seat selection', () => {
  const socket = { readyState: 1, onopen: null, onmessage: null, onclose: null, onerror: null, send: vi.fn(), close: vi.fn() } as RoomSocket
  const status = vi.fn()
  const client = new RoomClient({ roomId: 'r', websocketUrl: 'ws://localhost', socketFactory: () => socket, pendingIds: () => [], afterSeq: () => 0, onMessage: vi.fn(), onStatus: status })
  client.connect()
  socket.onmessage?.call(socket as WebSocket, { data: JSON.stringify({ type: 'seat.evicted' }) } as MessageEvent)
  expect(status).toHaveBeenLastCalledWith('expired', 'SEAT_EVICTED')
  expect(socket.close).toHaveBeenCalledWith(4003, 'SEAT_EVICTED')
  client.destroy()
})

it('opens seat picker as a floating panel beside Landing when joining and closes cleanly', async () => {
  saveSavedNickname('甲')
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/seats')) return Response.json(room)
    return Response.json({ items: [] })
  })
  vi.stubGlobal('fetch', fetcher)
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  try {
    await act(async () => { root.render(<DesktopApp />) })
    const inviteInput = container.querySelector<HTMLInputElement>('#invite-code')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inviteInput, 'ABC123')
      inviteInput.dispatchEvent(new Event('input', { bubbles: true }))
      inviteInput.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const joinBtn = [...container.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.textContent === '加入房间')!
    await act(async () => {
      joinBtn.click()
      await new Promise(resolve => setTimeout(resolve, 20))
    })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    expect(container.querySelector('.landing-window')).not.toBeNull()
    expect(container.querySelector('.landing-seat-slot .seat-picker')).not.toBeNull()
    expect(container.querySelector('.landing-announcements-slot')).not.toBeNull()
    const primaryChildren = [...container.querySelector('.landing-primary')!.children]
    expect(primaryChildren.map(child => child.className)).toEqual([
      'landing-seat-slot',
      'landing-window',
      'landing-announcements-slot',
    ])
    expect(container.querySelector('#seat-picker-title')?.textContent).toBe('选择身份')
    expect(container.querySelector('.seat-picker__code')).toBeNull()
    expect(container.querySelector('.seat-picker input')).toBeNull()

    const closeBtn = container.querySelector<HTMLButtonElement>('button[aria-label="关闭选座浮窗"]')!
    await act(async () => { closeBtn.click() })
    expect(container.querySelector('.seat-picker')).toBeNull()
    expect(container.querySelector('.landing-window')).not.toBeNull()
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

it('opens floating seat picker beside Landing on direct ?room= links and restores remembered seat', async () => {
  localStorage.setItem('dhol:seat:r', 'character:阿风')
  history.replaceState(null, '', '/?room=ABC123')
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/seats')) return Response.json(room)
    return Response.json({ items: [] })
  })
  vi.stubGlobal('fetch', fetcher)
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  try {
    await act(async () => {
      root.render(<DesktopApp />)
      await new Promise(resolve => setTimeout(resolve, 20))
    })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    expect(container.querySelector('.landing-window')).not.toBeNull()
    expect(container.querySelector('.landing-seat-slot .seat-picker')).not.toBeNull()
    expect(container.querySelector('.seat-picker [aria-pressed="true"]')?.textContent).toContain('阿风')
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
