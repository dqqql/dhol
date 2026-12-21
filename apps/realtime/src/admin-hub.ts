import { DurableObject } from 'cloudflare:workers'
import type { RoomV2Env } from './room-v2'
import { validAppRelease } from '@dhgc/shared/desktop'
import { AppReleaseStore } from './app-release-store'

export type FeedbackCategory = 'bug' | 'feature' | 'ux'
export type FeedbackStatus = 'pending' | 'in_progress' | 'done' | 'rejected'
export const FEEDBACK_CATEGORIES: FeedbackCategory[] = ['bug', 'feature', 'ux']
export const FEEDBACK_STATUSES: FeedbackStatus[] = ['pending', 'in_progress', 'done', 'rejected']

type RoomReport = { inviteCode: string; roomId: string; name: string; createdAt: string; memberCount: number; onlineCount: number; characterCount: number; memberDelta?: number; deleted?: boolean }
type FeedbackRow = { id: string; category: FeedbackCategory; title: string; content: string; author_name: string; room_code: string | null; status: FeedbackStatus; created_at: string; updated_at: string }

const json = (value: unknown, status = 200) => Response.json(value, { status })
const validText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= max && value.length <= max

export class AdminHubDurableObject extends DurableObject<RoomV2Env> {
  private releases?: AppReleaseStore
  constructor(ctx: DurableObjectState, env: RoomV2Env) {
    super(ctx, env)
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS admin_rooms (invite_code TEXT PRIMARY KEY, room_id TEXT NOT NULL, name TEXT NOT NULL, member_count INTEGER NOT NULL DEFAULT 0, online_count INTEGER NOT NULL DEFAULT 0, character_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, last_active_at TEXT NOT NULL, deleted_at TEXT);
      CREATE TABLE IF NOT EXISTS feedback_items (id TEXT PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, author_name TEXT NOT NULL, room_code TEXT, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS feedback_replies (id TEXT PRIMARY KEY, feedback_id TEXT NOT NULL, author_label TEXT NOT NULL DEFAULT '管理员', content TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS feedback_rate_limits (ip TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS beta_gate_settings (id INTEGER PRIMARY KEY CHECK (id = 1), mode TEXT NOT NULL DEFAULT 'whitelist', updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS beta_gate_rooms (invite_code TEXT PRIMARY KEY, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS feedback_created_at ON feedback_items(created_at DESC);
      CREATE INDEX IF NOT EXISTS feedback_reply_item ON feedback_replies(feedback_id, created_at);
    `)
  }

  private list(status: string | null, category: string | null, privateView: boolean) {
    const sql = this.ctx.storage.sql
    const rows = sql.exec<FeedbackRow>(`
      SELECT * FROM feedback_items WHERE status = COALESCE(?, status) AND category = COALESCE(?, category)
      ORDER BY created_at DESC
    `, status || null, category || null).toArray()
    if (!rows.length) return []
    const replies = new Map(sql.exec<{ feedback_id: string; replies: string }>(`
      SELECT feedback_id, json_group_array(json_object('id', id, 'authorLabel', author_label, 'content', content, 'createdAt', created_at) ORDER BY created_at, id) AS replies
      FROM feedback_replies WHERE feedback_id IN (SELECT value FROM json_each(?)) GROUP BY feedback_id
    `, JSON.stringify(rows.map(row => row.id))).toArray().map(row => [row.feedback_id, JSON.parse(row.replies)]))
    return rows.map(row => ({
      id: row.id, category: row.category, title: row.title, content: row.content, authorName: row.author_name,
      ...(privateView ? { roomCode: row.room_code } : {}), status: row.status, createdAt: row.created_at, updatedAt: row.updated_at,
      replies: replies.get(row.id) ?? [],
    }))
  }

  private betaMode(): 'whitelist' | 'all' {
    const row = this.ctx.storage.sql.exec<{ mode: string }>('SELECT mode FROM beta_gate_settings WHERE id = 1').toArray()[0]
    return row?.mode === 'all' ? 'all' : 'whitelist'
  }

  private releaseStore(): AppReleaseStore | undefined {
    if (!this.env.RELEASE_ASSETS || this.env.RELEASE_ROUTING_ENABLED !== 'true') return undefined
    if (!this.releases) {
      this.releases = new AppReleaseStore(this.ctx.storage.sql)
      this.releases.initialize(this.betaMode())
    }
    return this.releases
  }

  private betaRooms() {
    return this.ctx.storage.sql.exec<{ invite_code: string; note: string; created_at: string }>(
      'SELECT invite_code, note, created_at FROM beta_gate_rooms ORDER BY created_at DESC, invite_code ASC',
    ).toArray().map(row => ({ inviteCode: row.invite_code, ...(row.note ? { note: row.note } : {}), createdAt: row.created_at }))
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname
    const store = this.releaseStore()
    if (store && path === '/internal/admin-hub/releases/register' && request.method === 'POST') {
      const release: unknown = await request.json()
      if (!validAppRelease(release) || release.artifactId || !release.featuresEnabled) return json({ code: 'INVALID_RELEASE' }, 400)
      store.register(release)
      return json(store.channels())
    }
    if (store && path === '/internal/admin-hub/releases/resolve' && request.method === 'GET') {
      const channels = store.channels()
      const code = url.searchParams.get('room')?.trim().toUpperCase() ?? ''
      const beta = url.searchParams.get('admin') === '1' || /^[A-Z0-9]{6}$/.test(code) && this.betaRooms().some(room => room.inviteCode === code)
      return json({ release: beta ? channels.beta : channels.stable, channel: beta && channels.hasPending ? 'beta' : 'stable', hasPending: channels.hasPending })
    }
    if (store && path.startsWith('/internal/admin-hub/releases/asset/') && request.method === 'GET') {
      const release = store.get(path.slice('/internal/admin-hub/releases/asset/'.length))
      return release ? json(release) : json({ code: 'NOT_FOUND' }, 404)
    }
    if (path === '/internal/admin-hub/report' && request.method === 'POST') {
      const report = await request.json() as RoomReport
      if (!/^[A-Z0-9]{6}$/.test(report.inviteCode) || !report.roomId || !report.name) return json({ code: 'INVALID_REPORT' }, 400)
      const now = new Date().toISOString()
      const memberCount = Math.max(0, Math.floor(report.memberCount))
      const onlineCount = Math.max(0, Math.floor(report.onlineCount))
      const characterCount = Math.max(0, Math.floor(report.characterCount))
      this.ctx.storage.sql.exec(`INSERT INTO admin_rooms (invite_code, room_id, name, member_count, online_count, character_count, created_at, last_active_at, deleted_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(invite_code) DO UPDATE SET room_id = excluded.room_id, name = excluded.name,
          member_count = CASE WHEN admin_rooms.room_id = excluded.room_id THEN MAX(admin_rooms.member_count + ?, excluded.member_count) ELSE excluded.member_count END,
          online_count = excluded.online_count, character_count = excluded.character_count,
          created_at = CASE WHEN admin_rooms.room_id = excluded.room_id THEN admin_rooms.created_at ELSE excluded.created_at END,
          last_active_at = excluded.last_active_at, deleted_at = excluded.deleted_at
        WHERE admin_rooms.deleted_at IS NULL OR admin_rooms.room_id != excluded.room_id OR excluded.deleted_at IS NOT NULL`,
        report.inviteCode, report.roomId, report.name, memberCount, report.deleted ? 0 : onlineCount, characterCount,
        report.createdAt, now, report.deleted ? now : null, report.memberDelta ?? 0)
      return json({ ok: true })
    }
    if (path === '/internal/admin-hub/feedback' && request.method === 'GET') return json({ items: this.list(url.searchParams.get('status'), url.searchParams.get('category'), url.searchParams.get('private') === '1') })
    if (path === '/internal/admin-hub/feedback' && request.method === 'POST') {
      const input = await request.json() as Record<string, unknown>
      if (!FEEDBACK_CATEGORIES.includes(input.category as FeedbackCategory) || !validText(input.title, 80) || !validText(input.content, 1200) || !validText(input.authorName, 32)) return json({ code: 'VALIDATION_ERROR' }, 400)
      const ip = typeof input.ip === 'string' ? input.ip.slice(0, 128) : 'unknown'
      const nowMs = Date.now()
      const prior = this.ctx.storage.sql.exec<{ window_start: number; count: number }>('SELECT window_start, count FROM feedback_rate_limits WHERE ip = ?', ip).toArray()[0]
      if (prior && nowMs - prior.window_start < 600_000 && prior.count >= 5) return json({ code: 'RATE_LIMITED' }, 429)
      this.ctx.storage.sql.exec('INSERT INTO feedback_rate_limits (ip, window_start, count) VALUES (?, ?, ?) ON CONFLICT(ip) DO UPDATE SET window_start = excluded.window_start, count = excluded.count', ip, prior && nowMs - prior.window_start < 600_000 ? prior.window_start : nowMs, prior && nowMs - prior.window_start < 600_000 ? prior.count + 1 : 1)
      this.ctx.storage.sql.exec('DELETE FROM feedback_rate_limits WHERE window_start < ?', nowMs - 600_000)
      const id = crypto.randomUUID(), now = new Date(nowMs).toISOString()
      const roomCode = typeof input.roomCode === 'string' && /^[A-Z0-9]{6}$/i.test(input.roomCode) ? input.roomCode.toUpperCase() : null
      this.ctx.storage.sql.exec('INSERT INTO feedback_items (id, category, title, content, author_name, room_code, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, input.category, input.title.trim(), input.content.trim(), input.authorName.trim(), roomCode, 'pending', now, now)
      return json({ id, status: 'pending' }, 201)
    }
    if (path === '/internal/admin-hub/overview' && request.method === 'GET') {
      return json(this.ctx.storage.sql.exec(`
        WITH rooms AS (SELECT COUNT(*) AS totalRooms, COUNT(*) FILTER (WHERE deleted_at IS NULL) AS activeRooms,
          COALESCE(SUM(online_count) FILTER (WHERE deleted_at IS NULL), 0) AS totalOnlineUsers,
          COALESCE(SUM(member_count), 0) AS totalMembers FROM admin_rooms),
        feedback AS (SELECT COUNT(*) AS totalFeedback, COUNT(*) FILTER (WHERE status = 'pending') AS pendingFeedback,
          COUNT(*) FILTER (WHERE status = 'in_progress') AS inProgressFeedback,
          COUNT(*) FILTER (WHERE status = 'done') AS doneFeedback,
          COUNT(*) FILTER (WHERE status = 'rejected') AS rejectedFeedback FROM feedback_items)
        SELECT * FROM rooms CROSS JOIN feedback
      `).one())
    }
    if (path === '/internal/admin-hub/rooms' && request.method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 80)
      const rows = this.ctx.storage.sql.exec<{ invite_code: string; name: string; member_count: number; online_count: number; character_count: number; created_at: string; last_active_at: string; deleted_at: string | null }>('SELECT * FROM admin_rooms ORDER BY last_active_at DESC').toArray()
      return json({ rooms: rows.filter(room => !q || room.invite_code.toLowerCase().includes(q) || room.name.toLowerCase().includes(q)).map(room => ({ inviteCode: room.invite_code, name: room.name, onlineCount: room.online_count, memberCount: room.member_count, characterCount: room.character_count, createdAt: room.created_at, lastActiveAt: room.last_active_at, deletedAt: room.deleted_at })) })
    }
    const feedbackMatch = path.match(/^\/internal\/admin-hub\/feedback\/([\w-]+)(\/replies|\/status)?$/)
    if (feedbackMatch) {
      const id = feedbackMatch[1]
      const exists = this.ctx.storage.sql.exec('SELECT id FROM feedback_items WHERE id = ?', id).toArray().length > 0
      if (!exists) return json({ code: 'NOT_FOUND' }, 404)
      if ((request.method === 'PATCH' && !feedbackMatch[2]) || (request.method === 'POST' && feedbackMatch[2] === '/status')) {
        let input: Record<string, unknown>
        try { input = await request.json() as Record<string, unknown> } catch { return json({ code: 'VALIDATION_ERROR' }, 400) }
        if (!input || typeof input !== 'object' || !FEEDBACK_STATUSES.includes(input.status as FeedbackStatus)) return json({ code: 'VALIDATION_ERROR' }, 400)
        this.ctx.storage.sql.exec('UPDATE feedback_items SET status = ?, updated_at = ? WHERE id = ?', input.status, new Date().toISOString(), id)
        return json({ ok: true })
      }
      if (request.method === 'POST' && feedbackMatch[2] === '/replies') {
        let input: Record<string, unknown>
        try { input = await request.json() as Record<string, unknown> } catch { return json({ code: 'VALIDATION_ERROR' }, 400) }
        if (!input || typeof input !== 'object' || !validText(input.content, 1000)) return json({ code: 'VALIDATION_ERROR' }, 400)
        const replyId = crypto.randomUUID(), now = new Date().toISOString()
        this.ctx.storage.sql.exec('INSERT INTO feedback_replies (id, feedback_id, author_label, content, created_at) VALUES (?, ?, ?, ?, ?)', replyId, id, '管理员', input.content.trim(), now)
        return json({ id: replyId, createdAt: now }, 201)
      }
      if (request.method === 'DELETE' && !feedbackMatch[2]) {
        this.ctx.storage.sql.exec('DELETE FROM feedback_replies WHERE feedback_id = ?', id)
        this.ctx.storage.sql.exec('DELETE FROM feedback_items WHERE id = ?', id)
        return json({ ok: true })
      }
    }
    if (path === '/internal/admin-hub/beta-gate' && request.method === 'GET') {
      return json({ mode: store ? store.channels().hasPending ? 'whitelist' : 'all' : this.betaMode(), rooms: this.betaRooms(), ...(store ? { releases: store.channels() } : {}) })
    }
    if (path === '/internal/admin-hub/beta-gate/check' && request.method === 'GET') {
      if (store) {
        const channels = store.channels()
        const code = url.searchParams.get('code')?.trim().toUpperCase()
        const beta = this.betaRooms().some(room => room.inviteCode === code)
        return json({ enabled: (beta ? channels.beta : channels.stable).featuresEnabled })
      }
      const mode = this.betaMode()
      if (mode === 'all') return json({ enabled: true, mode })
      const rawCode = (url.searchParams.get('code') ?? '').trim().toUpperCase()
      if (!/^[A-Z0-9]{6}$/.test(rawCode)) return json({ enabled: false, mode })
      const exists = this.ctx.storage.sql.exec('SELECT 1 FROM beta_gate_rooms WHERE invite_code = ?', rawCode).toArray().length > 0
      return json({ enabled: exists, mode })
    }
    if (path === '/internal/admin-hub/beta-gate/mode' && request.method === 'POST') {
      let input: Record<string, unknown>
      try { input = await request.json() as Record<string, unknown> } catch { return json({ code: 'VALIDATION_ERROR' }, 400) }
      if (store) {
        if (input.mode !== 'all' || typeof input.releaseId !== 'string') return json({ code: 'RELEASE_ID_REQUIRED' }, 400)
        if (!store.promote(input.releaseId)) return json({ code: 'RELEASE_CHANGED', message: '内测版已更新，请刷新后确认要发布的版本' }, 409)
        return json({ mode: 'all', releases: store.channels() })
      }
      if (input.mode !== 'whitelist' && input.mode !== 'all') return json({ code: 'VALIDATION_ERROR' }, 400)
      const now = new Date().toISOString()
      this.ctx.storage.sql.exec('INSERT INTO beta_gate_settings (id, mode, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET mode = excluded.mode, updated_at = excluded.updated_at', input.mode, now)
      return json({ mode: input.mode })
    }
    if (path === '/internal/admin-hub/beta-gate/rooms' && request.method === 'POST') {
      let input: Record<string, unknown>
      try { input = await request.json() as Record<string, unknown> } catch { return json({ code: 'VALIDATION_ERROR' }, 400) }
      const inviteCode = typeof input.inviteCode === 'string' ? input.inviteCode.trim().toUpperCase() : ''
      if (!/^[A-Z0-9]{6}$/.test(inviteCode)) return json({ code: 'VALIDATION_ERROR' }, 400)
      const note = typeof input.note === 'string' ? input.note.trim().slice(0, 80) : ''
      const now = new Date().toISOString()
      this.ctx.storage.sql.exec('INSERT INTO beta_gate_rooms (invite_code, note, created_at) VALUES (?, ?, ?) ON CONFLICT(invite_code) DO UPDATE SET note = excluded.note', inviteCode, note, now)
      return json({ inviteCode, ...(note ? { note } : {}), createdAt: now }, 201)
    }
    const betaRoomMatch = path.match(/^\/internal\/admin-hub\/beta-gate\/rooms\/([A-Z0-9]{6})(\/remove)?$/i)
    if (betaRoomMatch && ((request.method === 'DELETE' && !betaRoomMatch[2]) || (request.method === 'POST' && betaRoomMatch[2] === '/remove'))) {
      const inviteCode = betaRoomMatch[1].toUpperCase()
      this.ctx.storage.sql.exec('DELETE FROM beta_gate_rooms WHERE invite_code = ?', inviteCode)
      return json({ ok: true })
    }
    return json({ code: 'NOT_FOUND' }, 404)
  }
}
