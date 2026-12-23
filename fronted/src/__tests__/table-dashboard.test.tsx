// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { newTable, type TableSession } from '@dhgc/shared/desktop'
import TableDashboard from '../table/TableDashboard'

class Socket {
  static OPEN = 1
  static latest: Socket
  readyState = 1
  send = vi.fn()
  close = vi.fn()
  onmessage!: (event: { data: string }) => void
  onclose!: (event: { code: number }) => void
  readonly url: URL
  constructor(url: URL) { this.url = url; Socket.latest = this }
  receive(data: unknown) { this.onmessage({ data: JSON.stringify(data) }) }
}

let unmount: () => void
afterEach(() => {
  unmount?.()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

async function mount(role: TableSession['role']) {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('WebSocket', Socket)
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const state = newTable('1002', 1)
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ role, state }) }))
  vi.stubGlobal('fetch', fetch)
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  unmount = () => { act(() => root.unmount()); node.remove() }
  act(() => root.render(<TableDashboard />))
  const view = node.firstElementChild!.shadowRoot!
  const get = (selector: string) => view.querySelector<HTMLElement>(selector)!
  for (const k of ['3', 'del', '1', '00', '2']) get('[data-k="' + k + '"]').click()
  expect(get('#slots').textContent).toBe('1002')
  await vi.advanceTimersByTimeAsync(530)
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/table/1002/enter'), expect.anything())
  const ws = Socket.latest
  ws.receive({ role, state })
  await vi.advanceTimersByTimeAsync(3000)
  const press = (type: string) => get('#dialProg .hit-center').dispatchEvent(new MouseEvent(type, { bubbles: true }))
  const click = (selector: string) => get(selector).dispatchEvent(new MouseEvent('click', { bubbles: true }))
  return { ws, get, press, click, state }
}

it('increments, sets ticks, distinguishes taps from holds and saves live clock edits', async () => {
  const { ws, get, press, click, state } = await mount('creator')
  click('#dialFear .hit-center')
  expect(ws.send).toHaveBeenLastCalledWith('{"fear":5}')
  state.fear = 5
  ws.receive({ state, ack: true })
  click('#dialFear [data-v="9"]')
  expect(ws.send).toHaveBeenLastCalledWith('{"fear":9}')
  state.fear = 9
  ws.receive({ state, ack: true })
  press('pointerdown')
  vi.advanceTimersByTime(199)
  expect(get('#dialProg').classList.contains('charging')).toBe(false)
  press('pointerup')
  expect(ws.send).toHaveBeenLastCalledWith('{"progress":{"value":3}}')
  state.progress.value = 3
  ws.receive({ state, ack: true })
  press('pointerdown')
  vi.advanceTimersByTime(200)
  expect(get('#dialProg').classList.contains('charging')).toBe(true)
  vi.advanceTimersByTime(350)
  press('pointerup')
  expect(ws.send).toHaveBeenCalledTimes(3)
  expect(get('#editor').classList.contains('open')).toBe(true)
  const input = get('#edName') as HTMLInputElement
  input.value = '风暴'
  input.dispatchEvent(new Event('input'))
  expect(ws.send).toHaveBeenLastCalledWith('{"progress":{"name":"风暴"}}')
  state.progress.name = '风暴'
  ws.receive({ state, ack: true })
  click('[data-n="5"]')
  expect(ws.send).toHaveBeenLastCalledWith('{"progress":{"total":5}}')
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  expect(get('#editor').classList.contains('open')).toBe(false)
  get('#hudBrand').click()
  expect(ws.close).toHaveBeenCalled()
  expect(get('#slots').textContent).toBe('')
})

it('keeps viewers read-only and refreshes the snapshot after a disconnect', async () => {
  const { ws, get, press, click, state } = await mount('viewer')
  click('#dialFear .hit-center')
  click('#dialCons [data-v="5"]')
  press('pointerdown')
  vi.advanceTimersByTime(600)
  press('pointerup')
  expect(get('#editor').classList.contains('open')).toBe(false)
  expect(ws.send).not.toHaveBeenCalled()
  ws.onclose({ code: 1006 })
  vi.advanceTimersByTime(500)
  expect(Socket.latest).not.toBe(ws)
  expect(Socket.latest.url.href).toBe(ws.url.href)
  Socket.latest.receive({ role: 'viewer', state: { ...state, progress: { ...state.progress, value: 6 } } })
  expect(get('#dialProg').classList.contains('full')).toBe(true)
})

it('restores a creator token, replays pending edits in order and exits on expiry', async () => {
  const { ws, click, state } = await mount('creator')
  click('#dialFear .hit-center')
  click('#dialFear .hit-center')
  ws.onclose({ code: 1006 })
  vi.advanceTimersByTime(500)
  const resumed = Socket.latest
  resumed.receive({ role: 'creator', state })
  expect(resumed.send).toHaveBeenLastCalledWith('{"fear":5}')
  resumed.receive({ state: { ...state, fear: 5 }, ack: true })
  expect(resumed.send).toHaveBeenLastCalledWith('{"fear":6}')
  unmount()
  const refreshed = await mount('creator')
  expect(refreshed.ws.url.searchParams.get('token')).toBe(ws.url.searchParams.get('token'))
  refreshed.ws.onclose({ code: 4001 })
  vi.advanceTimersByTime(10000)
  expect(refreshed.get('#slots').textContent).toBe('')
  expect(Socket.latest).toBe(refreshed.ws)
})
