// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRoomV2Fixture } from '../../../packages/shared/src/__tests__/fixtures/room-v2-fixture'
import DesktopApp from '../desktop/DesktopApp'
import { saveSavedNickname } from '../desktop/room-history'

let root: Root
let socket: WebSocket
const room = createRoomV2Fixture()
const session = { seat: 'gm', roomId: room.roomId, playerId: 'player-a', nickname: '测试甲', inviteCode: 'ABC123', token: 'test' }
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const blade = () => document.getElementById('entry-blade')?.style.visibility

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('WebSocket', class {
    readyState = 1
    constructor() { socket = this as unknown as WebSocket }
    send() {}
    close() {}
  })
  vi.stubGlobal('fetch', async () => Response.json({ session, room }))
  saveSavedNickname('测试甲')
  root = createRoot(document.body.appendChild(document.createElement('div')))
  act(() => root.render(<DesktopApp />))
})

afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function start() {
  await act(async () => document.querySelector<HTMLButtonElement>('.landing-btn-submit')!.click())
}
function snapshot() {
  act(() => {
    socket.onopen?.(new Event('open'))
    socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ type: 'room.snapshot', protocolVersion: 2, room, receipts: [] }) }))
  })
}

it('waits for a rendered snapshot, then cleaves and releases the room', async () => {
  await start()
  expect(document.querySelector('#entry-stamp')?.textContent).toBe('ABC123')
  advance(300)
  const die = document.getElementById('entry-d00')!
  const before = die.style.transform
  advance(1000)
  expect(die.style.transform).not.toBe(before)
  expect(blade()).toBe('hidden')
  snapshot()
  expect(document.querySelector('.desktop-content')).toBeTruthy()
  advance(240)
  expect(blade()).toBe('visible')
  advance(560)
  expect(document.querySelector('.room-entry, [inert]')).toBeNull()
  expect(document.querySelector('.desktop-content')).toBeTruthy()
})

it.each(['http', 'socket', 'timeout'])('reverses on %s without a blade or stale session', async kind => {
  if (kind === 'http') vi.stubGlobal('fetch', async () => Response.json({ code: 'ROOM_NOT_FOUND' }, { status: 404 }))
  await start()
  if (kind === 'socket') act(() => socket.onclose?.(new CloseEvent('close', { code: 1008, reason: '会话失效' })))
  if (kind === 'timeout') advance(30000)
  else advance(480)
  advance(200)
  expect(blade()).toBe('hidden')
  advance(200)
  expect(document.querySelector('.room-entry, [inert]')).toBeNull()
  expect(document.querySelector('.landing-error-bar')?.textContent).toContain(
    kind === 'http' ? '找不到这个房间' : kind === 'socket' ? '会话失效' : '超时')
  expect(localStorage.getItem('dhol:desktop:v2:session')).toBeNull()
})

it('keeps a static reduced-motion frame for the minimum dwell then fades out', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  await start()
  snapshot()
  const die = document.getElementById('entry-d00')!
  const before = die.style.transform
  advance(500)
  expect(die.style.transform).toBe(before)
  expect(blade()).toBe('hidden')
  advance(120)
  expect(document.querySelector('.room-entry')).toBeNull()
})
