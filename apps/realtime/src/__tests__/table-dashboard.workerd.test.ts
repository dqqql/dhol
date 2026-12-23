import { env, runInDurableObject, runDurableObjectAlarm, SELF } from 'cloudflare:test'
import { expect, it } from 'vitest'
import type { TableSession, TableState } from '@dhgc/shared/desktop'

const base = 'https://screenol.pages.dev/api/v2/table/'
const gm = crypto.randomUUID()
const pl = crypto.randomUUID()

async function enter(pin: string, clientToken: string) {
  const response = await SELF.fetch(base + pin + '/enter', {
    method: 'POST', body: JSON.stringify({ clientToken }),
  })
  expect(response.status).toBe(200)
  return response.json<TableSession>()
}

function read(ws: WebSocket) {
  return new Promise<TableSession & { ack?: boolean }>(resolve =>
    ws.addEventListener('message', e => resolve(JSON.parse(String(e.data))), { once: true }))
}

async function connect(token: string, role: string) {
  const response = await SELF.fetch(base + '0001/ws?token=' + token, { headers: { Upgrade: 'websocket' } })
  const ws = response.webSocket!
  const snapshot = read(ws)
  ws.accept()
  expect((await snapshot).role).toBe(role)
  return ws
}

it('assigns one creator, restores ownership and broadcasts only authorized edits', async () => {
  expect((await enter('0001', gm)).role).toBe('creator')
  const viewer = await enter('0001', pl)
  expect(viewer.role).toBe('viewer')
  expect(JSON.stringify(viewer)).not.toContain(gm)
  const creator = await connect(gm, 'creator')
  const observer = await connect(pl, 'viewer')
  const rejected = await connect(pl, 'viewer')
  const closed = new Promise<number>(resolve => rejected.addEventListener('close', e => resolve(e.code)))
  const broadcast = read(observer)
  const ack = read(creator)
  rejected.send(JSON.stringify({ fear: 11 }))
  expect(await closed).toBe(4003)
  expect((await enter('0001', gm)).state.fear).toBe(4)
  creator.send(JSON.stringify({ fear: 9, consequence: { name: '风暴' } }))
  expect(await ack).toMatchObject({ ack: true, state: { fear: 9 } })
  expect(await broadcast).toMatchObject({ state: { fear: 9, consequence: { name: '风暴' } } })
  expect(await enter('0001', gm)).toMatchObject({ role: 'creator', state: { fear: 9 } })
  creator.close()
  observer.close()
})

it('assigns exactly one creator to concurrent first arrivals', async () => {
  const sessions = await Promise.all([enter('0004', gm), enter('0004', pl)])
  expect(sessions.map(session => session.role).sort()).toEqual(['creator', 'viewer'])
})

it('releases expired codes via alarms and lazy expiry without reclaiming on reconnect', async () => {
  for (const pin of ['0002', '0003']) {
    const { state } = await enter(pin, gm)
    const stub = env.TABLE_DASHBOARDS.getByName(pin)
    await runInDurableObject(stub, async (_, ctx) => {
      expect(await ctx.storage.getAlarm()).toBe(state.updatedAt + 86400000)
      const stored = (await ctx.storage.get<{ state: TableState }>('table'))!
      stored.state.updatedAt -= 86400001
      await ctx.storage.put('table', stored)
    })
    if (pin === '0002') expect(await runDurableObjectAlarm(stub)).toBe(true)
    const reconnect = await SELF.fetch(base + pin + '/ws?token=' + gm, { headers: { Upgrade: 'websocket' } })
    const ws = reconnect.webSocket!
    const closed = new Promise<number>(resolve => ws.addEventListener('close', e => resolve(e.code)))
    ws.accept()
    expect(await closed).toBe(4001)
    expect((await enter(pin, pl)).role).toBe('creator')
    expect((await enter(pin, gm)).role).toBe('viewer')
  }
})

it('rejects invalid PINs, tokens and foreign origins before admission', async () => {
  for (const [pin, origin, status] of [['123', '', 404], ['0123', '', 400], ['0123', 'https://example.org', 403]] as const) {
    const response = await SELF.fetch(base + pin + '/enter', { method: 'POST', headers: { origin }, body: '{}' })
    expect(response.status).toBe(status)
  }
})
