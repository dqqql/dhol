import { DurableObject } from 'cloudflare:workers'
import { newTable, updateTable, validTablePin, type TableState } from '@dhgc/shared/desktop'

type StoredTable = { state: TableState; creatorToken: string }
type TableEnv = { TABLE_DASHBOARDS?: DurableObjectNamespace; ALLOWED_ORIGIN?: string }
const ttl = 24 * 60 * 60 * 1000
const invalid = (status = 400) => new Response(null, { status })

export function routeTable(request: Request, env: TableEnv) {
  const path = new URL(request.url).pathname
  if (!path.startsWith('/api/v2/table/')) return null
  const origin = request.headers.get('Origin')
  if (origin && env.ALLOWED_ORIGIN && origin !== env.ALLOWED_ORIGIN) return invalid(403)
  const match = /^\/api\/v2\/table\/(\d{4})\/(enter|ws)$/.exec(path)
  if (!match) return invalid(404)
  if (!env.TABLE_DASHBOARDS) return invalid(503)
  return env.TABLE_DASHBOARDS.getByName(match[1]).fetch(request)
}

export class TableDashboardDurableObject extends DurableObject {
  private async current() {
    const table = await this.ctx.storage.get<StoredTable>('table')
    if (!table || table.state.updatedAt + ttl > Date.now()) return table
    for (const ws of this.ctx.getWebSockets()) ws.close(4001, 'Expired')
    await this.ctx.storage.deleteAll()
    return undefined
  }

  private async save(table: StoredTable) {
    await Promise.all([
      this.ctx.storage.put('table', table),
      this.ctx.storage.setAlarm(table.state.updatedAt + ttl),
    ])
  }

  async alarm() {
    const table = await this.current()
    if (table) await this.ctx.storage.setAlarm(table.state.updatedAt + ttl)
  }

  async fetch(request: Request) {
    const url = new URL(request.url)
    const [, , , , pin, action] = url.pathname.split('/')
    if (!validTablePin(pin)) return invalid()
    let token: unknown
    if (action === 'enter' && request.method === 'POST') {
      if (Number(request.headers.get('content-length')) > 512) return invalid(413)
      const data = await request.json<{ clientToken?: unknown }>().catch(() => null)
      token = data?.clientToken
    } else if (action === 'ws' && request.method === 'GET' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      token = url.searchParams.get('token')
    } else return invalid(405)
    if (typeof token !== 'string' || !/^[\w-]{32,128}$/.test(token)) return invalid()
    const table = await this.current()
    if (action === 'enter') {
      const now = Date.now()
      const state = table ? { ...table.state, updatedAt: now } : newTable(pin, now)
      const creatorToken = table?.creatorToken ?? token
      await this.save({ state, creatorToken })
      return Response.json({ role: token === creatorToken ? 'creator' : 'viewer', state },
        { headers: { 'Cache-Control': 'no-store' } })
    }
    const [client, server] = Object.values(new WebSocketPair())
    // A browser cannot read HTTP error codes on a failed WebSocket upgrade.
    // Expiry must stop reconnect attempts without claiming a fresh PIN.
    if (!table) {
      server.accept()
      server.close(4001, 'Expired')
      return new Response(null, { status: 101, webSocket: client })
    }
    const role = token === table.creatorToken ? 'creator' : 'viewer'
    this.ctx.acceptWebSocket(server, [role])
    server.send(JSON.stringify({ role, state: table.state }))
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketClose(ws: WebSocket) {
    ws.close(1000)
  }

  webSocketError(ws: WebSocket) {
    ws.close(1011)
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (!this.ctx.getTags(ws).includes('creator')) return ws.close(4003, 'Read only')
    if (typeof message !== 'string' || message.length > 1024) return ws.close(4002, 'Invalid patch')
    let patch: unknown
    try { patch = JSON.parse(message) } catch { return ws.close(4002, 'Invalid patch') }
    const table = await this.current()
    if (!table || ws.readyState !== WebSocket.OPEN) return
    const state = updateTable(table.state, patch, Date.now())
    if (!state) return ws.close(4002, 'Invalid patch')
    await this.save({ ...table, state })
    for (const peer of this.ctx.getWebSockets()) {
      if (peer.readyState === WebSocket.OPEN) peer.send(JSON.stringify({ state, ack: peer === ws }))
    }
  }
}
