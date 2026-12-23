import { displayedResourceMax, effectiveStatusClearOn, isMapAvatar, normalizeRoomAutomation, normalizeRoomPermissions, resourcesFromSheet, summaryFromSheet, type ActionInteractionPrompt, type ActionScript, type ActorStatus, type CharacterResources, type CharacterSheetJson, type CharacterSummary, type CombatDamagePrompt, type CountdownClock, type DiceRollRecord, type MutationAck, type RoomAutomationSettings, type RoomEnemyTemplate, type RoomLogEntry, type RoomPermissions, type RoomRestMode, type RoomStatusDef, type RoomV2Model, type StatusClearOn } from '@dhgc/shared/desktop'
import { EMPTY_MAP, MAP_DATA_BYTES, MAP_STROKE_LIMIT, MAP_TOKEN_LIMIT, MAP_VFX_LIMIT, utf8Bytes, type MapGroundVfx, type MapStroke, type MapToken, type RoomMap, type RoomMapEntry, type RoomTokenAsset } from '@dhgc/shared/desktop'

export interface StoredMeta {
  roomId: string
  name: string
  inviteCode: string
  createdAt: string
  expiresAt: string
  players: { id: string; nickname: string }[]
  protocolVersion: 2
  ownerKeyHash?: string
  gmId?: string | null
  gmNickname?: string
}

export function effectiveGmId(meta: StoredMeta): string | null { return meta.gmId ?? meta.players[0]?.id ?? null }

export function projectTokenForPlayer(token: MapToken, assetsById: ReadonlyMap<string, RoomTokenAsset>): MapToken {
  if (!token.assetId) return token
  const asset = assetsById.get(token.assetId)
  if (!asset || asset.category === 'player') return token
  const next: MapToken = {
    ...token,
    image: isMapAvatar(asset.image) ? asset.image : `avatar-circle:${asset.image}`,
  }
  delete next.assetId
  return next
}

export function projectMapForPlayer(map: RoomMap, assetsById: ReadonlyMap<string, RoomTokenAsset>): RoomMap {
  if (!map.tokens.some(token => Boolean(token.assetId))) return map
  return {
    ...map,
    tokens: map.tokens.map(token => projectTokenForPlayer(token, assetsById)),
  }
}

type MetaRow = { room_json: string; seq: number; fear: number; xcard_json: string | null; automation_json?: string | null; permissions_json?: string | null; character_bindings_json?: string | null; scene_active?: number | null; active_rest?: string | null; spotlight_token_id?: string | null; active_map_id?: string | null }
type CharacterHeader = { name: string; generation: number; position: number }
type ResourceRow = { resources_json: string }
type TtlRecord = 'damage_prompts' | 'action_interactions'
const TTL_JSON_COLUMN = { damage_prompts: 'prompt_json', action_interactions: 'interaction_json' } satisfies Record<TtlRecord, string>
const PROMPT_TTL_MS = 5 * 60 * 1000
type DiceRow = { record_json: string }
type ClockRow = { clock_json: string }
type ReceiptRow = { payload_hash: string; seq: number; result_json: string }
const RECEIPT_RETENTION_MS = 31 * 24 * 60 * 60 * 1000
const RECEIPT_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000
const RECEIPT_CLEANUP_BATCH = 500
type SessionAccessRow = { room_id: string | null; invite_code: string | null; member: number | null }
export interface RoomV2SessionAccess { roomId: string | null; inviteCode: string | null; member: boolean }

function readResources(sheet: CharacterSheetJson, json: string): CharacterResources {
  const resources = JSON.parse(json) as CharacterResources
  return {
    ...resources,
    hp: Array.from({ length: displayedResourceMax(sheet, 'hp') }, (_, index) => Boolean(resources.hp[index])),
    stress: Array.from({ length: displayedResourceMax(sheet, 'stress') }, (_, index) => Boolean(resources.stress[index])),
    armor: resources.armor.slice(0, sheet.desktopView?.armorMax ?? (typeof sheet.armorMax === 'number' ? sheet.armorMax : resources.armor.length)),
    gold: Array.from({ length: 21 }, (_, index) => Boolean((resources.gold ?? (Array.isArray(sheet.gold) ? sheet.gold : []))[index])),
  }
}

export class RoomV2Storage {
  private deleted = false
  constructor(private readonly storage: DurableObjectStorage) {}

  initialize(): void {
    this.deleted = false
    this.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS panel_v2_meta (id INTEGER PRIMARY KEY CHECK (id = 1), room_json TEXT NOT NULL, seq INTEGER NOT NULL, fear INTEGER NOT NULL, xcard_json TEXT, automation_json TEXT, permissions_json TEXT, character_bindings_json TEXT);
      CREATE TABLE IF NOT EXISTS panel_v2_damage_prompts (id TEXT PRIMARY KEY, prompt_json TEXT NOT NULL, resolved INTEGER NOT NULL DEFAULT 0, created_at_ms INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS panel_v2_statuses (id TEXT PRIMARY KEY, actor_key TEXT NOT NULL, status_json TEXT NOT NULL, created_at_ms INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS panel_v2_status_defs (id TEXT PRIMARY KEY, position INTEGER NOT NULL, def_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS panel_v2_enemies (id TEXT PRIMARY KEY, position INTEGER NOT NULL, enemy_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS panel_v2_character_actions (name TEXT PRIMARY KEY, actions_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS panel_v2_action_interactions (id TEXT PRIMARY KEY, interaction_json TEXT NOT NULL, resolved INTEGER NOT NULL DEFAULT 0, created_at_ms INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS panel_v2_characters (name TEXT PRIMARY KEY, generation INTEGER NOT NULL, position INTEGER NOT NULL, source_json TEXT NOT NULL, summary_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS panel_v2_resources (name TEXT PRIMARY KEY, resources_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS panel_v2_dice (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, record_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS panel_v2_room_log (seq INTEGER PRIMARY KEY, entry_json TEXT NOT NULL, notice_json TEXT);
      CREATE TABLE IF NOT EXISTS panel_v2_clocks (id TEXT PRIMARY KEY, position INTEGER NOT NULL, clock_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS panel_v2_map (kind TEXT NOT NULL, id TEXT NOT NULL, item_json TEXT NOT NULL, bytes INTEGER NOT NULL, PRIMARY KEY (kind, id));
      CREATE TABLE IF NOT EXISTS panel_v2_map_overlay (id INTEGER PRIMARY KEY CHECK (id = 1), image TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS panel_v2_maps (id TEXT PRIMARY KEY, position INTEGER NOT NULL, name TEXT NOT NULL, map_json TEXT NOT NULL, spotlight_token_id TEXT);
      CREATE TABLE IF NOT EXISTS panel_v2_token_assets (id TEXT PRIMARY KEY, position INTEGER NOT NULL, category TEXT NOT NULL, asset_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS panel_v2_receipts (actor TEXT NOT NULL, request_id TEXT NOT NULL, payload_hash TEXT NOT NULL, seq INTEGER NOT NULL, result_json TEXT NOT NULL, created_at_ms INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (actor, request_id));
      CREATE TABLE IF NOT EXISTS panel_v2_receipt_gc (id INTEGER PRIMARY KEY CHECK (id = 1), legacy_epoch_ms INTEGER NOT NULL, last_pruned_at_ms INTEGER NOT NULL DEFAULT 0);
    `)
    const columns = this.storage.sql.exec<{ name: string }>('PRAGMA table_info(panel_v2_receipts)').toArray()
    if (!columns.some(column => column.name === 'created_at_ms')) this.storage.sql.exec('ALTER TABLE panel_v2_receipts ADD COLUMN created_at_ms INTEGER NOT NULL DEFAULT 0')
    const metaColumns = this.storage.sql.exec<{ name: string }>('PRAGMA table_info(panel_v2_meta)').toArray()
    if (!metaColumns.some(column => column.name === 'automation_json')) this.storage.sql.exec('ALTER TABLE panel_v2_meta ADD COLUMN automation_json TEXT')
    if (!metaColumns.some(column => column.name === 'permissions_json')) this.storage.sql.exec('ALTER TABLE panel_v2_meta ADD COLUMN permissions_json TEXT')
    if (!metaColumns.some(column => column.name === 'character_bindings_json')) this.storage.sql.exec('ALTER TABLE panel_v2_meta ADD COLUMN character_bindings_json TEXT')
    if (!metaColumns.some(column => column.name === 'scene_active')) this.storage.sql.exec('ALTER TABLE panel_v2_meta ADD COLUMN scene_active INTEGER NOT NULL DEFAULT 0')
    if (!metaColumns.some(column => column.name === 'active_rest')) this.storage.sql.exec('ALTER TABLE panel_v2_meta ADD COLUMN active_rest TEXT')
    if (!metaColumns.some(column => column.name === 'spotlight_token_id')) this.storage.sql.exec('ALTER TABLE panel_v2_meta ADD COLUMN spotlight_token_id TEXT')
    if (!metaColumns.some(column => column.name === 'active_map_id')) this.storage.sql.exec('ALTER TABLE panel_v2_meta ADD COLUMN active_map_id TEXT')
    const promptColumns = this.storage.sql.exec<{ name: string }>('PRAGMA table_info(panel_v2_damage_prompts)').toArray()
    if (!promptColumns.some(column => column.name === 'created_at_ms')) this.storage.sql.exec('ALTER TABLE panel_v2_damage_prompts ADD COLUMN created_at_ms INTEGER NOT NULL DEFAULT 0')
    const logColumns = this.storage.sql.exec<{ name: string }>('PRAGMA table_info(panel_v2_room_log)').toArray()
    if (!logColumns.some(column => column.name === 'notice_json')) {
      try { this.storage.sql.exec('ALTER TABLE panel_v2_room_log ADD COLUMN notice_json TEXT') } catch { /* already migrated */ }
    }
    this.storage.sql.exec('INSERT OR IGNORE INTO panel_v2_receipt_gc (id, legacy_epoch_ms) VALUES (1, ?)', Date.now())
  }

  metaRow(): MetaRow | null {
    if (this.deleted) return null
    return this.storage.sql.exec<MetaRow>('SELECT room_json, seq, fear, xcard_json, automation_json, permissions_json, character_bindings_json, scene_active, active_rest, spotlight_token_id, active_map_id FROM panel_v2_meta WHERE id = 1').toArray()[0] ?? null
  }

  resetAfterDelete(): void { this.deleted = true }

  meta(): StoredMeta | null {
    const row = this.metaRow()
    return row ? JSON.parse(row.room_json) as StoredMeta : null
  }

  sessionAccess(playerId: string): RoomV2SessionAccess | null {
    if (this.deleted) return null
    const row = this.storage.sql.exec<SessionAccessRow>(`
      SELECT
        json_extract(room_json, '$.roomId') AS room_id,
        json_extract(room_json, '$.inviteCode') AS invite_code,
        EXISTS (
          SELECT 1 FROM json_each(room_json, '$.players')
          WHERE json_extract(value, '$.id') = ?
        ) AS member
      FROM panel_v2_meta WHERE id = 1
    `, playerId).toArray()[0]
    return row ? { roomId: row.room_id, inviteCode: row.invite_code, member: row.member === 1 } : null
  }

  create(meta: StoredMeta): boolean {
    if (this.deleted) this.initialize()
    if (this.metaRow()) return false
    this.storage.sql.exec('INSERT INTO panel_v2_meta (id, room_json, seq, fear, xcard_json) VALUES (1, ?, 0, 0, NULL)', JSON.stringify({ ...meta, gmId: effectiveGmId(meta) }))
    return true
  }

  restore(meta: StoredMeta, state: { fear: number; automation?: RoomAutomationSettings; permissions?: RoomPermissions; characterBindings?: Record<string, string>; statuses?: ActorStatus[]; statusDefs?: RoomStatusDef[]; enemies?: RoomEnemyTemplate[]; sceneActive?: boolean; spotlightTokenId?: string | null; characterActions?: Record<string, ActionScript[]>; xCard: RoomV2Model['xCard']; dice: DiceRollRecord[]; clocks?: CountdownClock[]; map?: RoomMap; maps?: RoomMapEntry[]; activeMapId?: string; tokenLibrary?: RoomTokenAsset[]; characters: Array<{ sheet: CharacterSheetJson; resources: CharacterResources; position: number }> }): boolean {
    if (this.deleted) this.initialize()
    return this.transaction(() => {
      if (!this.create(meta)) return false
      state.characters.forEach((item, index) => {
        const generation = index + 1
        const summary = summaryFromSheet(item.sheet, item.resources, generation, item.position)
        this.saveCharacter(summary.name, generation, item.position, item.sheet, summary, item.resources)
      })
      state.dice.slice(-50).forEach((roll, index) => this.saveDice(index + 1, roll))
      state.clocks?.forEach((clock, index) => this.saveClock(clock, index))
      state.statuses?.forEach(status => this.saveStatus(status))
      state.statusDefs?.forEach((def, index) => this.saveStatusDef(def, index))
      state.enemies?.forEach((enemy, index) => this.saveEnemy(enemy, index))
      state.tokenLibrary?.forEach((asset, index) => this.saveTokenAsset(asset, index))
      for (const [name, actions] of Object.entries(state.characterActions ?? {})) if (state.characters.some(item => item.sheet.name === name)) this.saveCharacterActions(name, actions)
      let activeMapId: string | null = null
      let activeSpotlight: string | null = state.spotlightTokenId ?? null
      if (state.maps?.length) {
        state.maps.forEach((entry, index) => {
          const { id, name, spotlightTokenId, ...restMap } = entry
          this.storage.sql.exec(
            'INSERT INTO panel_v2_maps (id, position, name, map_json, spotlight_token_id) VALUES (?, ?, ?, ?, ?)',
            id,
            index,
            name,
            JSON.stringify(restMap),
            spotlightTokenId ?? null,
          )
        })
        const activeEntry = state.maps.find(item => item.id === state.activeMapId) ?? state.maps[0]
        activeMapId = activeEntry.id
        activeSpotlight = activeEntry.spotlightTokenId ?? null
        activeEntry.tokens.forEach(item => this.writeMapItem('token', item))
        activeEntry.strokes.forEach(item => this.writeMapItem('stroke', item))
        activeEntry.groundVfx?.forEach(item => this.writeMapItem('vfx', item))
        if (activeEntry.overlay) this.setMapOverlay(activeEntry.overlay)
      } else {
        state.map?.tokens.forEach(item => this.writeMapItem('token', item))
        state.map?.strokes.forEach(item => this.writeMapItem('stroke', item))
        state.map?.groundVfx?.forEach(item => this.writeMapItem('vfx', item))
        if (state.map?.overlay) this.setMapOverlay(state.map.overlay)
      }
      const seq = Math.max(1, state.characters.length, state.dice.length)
      this.storage.sql.exec('UPDATE panel_v2_meta SET seq = ?, fear = ?, xcard_json = ?, automation_json = ?, permissions_json = ?, character_bindings_json = ?, scene_active = ?, spotlight_token_id = ?, active_map_id = ? WHERE id = 1', seq, state.fear, JSON.stringify(state.xCard), JSON.stringify(normalizeRoomAutomation(state.automation)), JSON.stringify(normalizeRoomPermissions(state.permissions)), JSON.stringify(state.characterBindings ?? {}), state.sceneActive ? 1 : 0, activeSpotlight, activeMapId)
      return true
    })
  }

  updateMeta(meta: StoredMeta): void {
    this.storage.sql.exec('UPDATE panel_v2_meta SET room_json = ? WHERE id = 1', JSON.stringify(meta))
  }

  receipt(actor: string, requestId: string): ReceiptRow | null {
    if (this.deleted) return null
    return this.storage.sql.exec<ReceiptRow>('SELECT payload_hash, seq, result_json FROM panel_v2_receipts WHERE actor = ? AND request_id = ?', actor, requestId).toArray()[0] ?? null
  }

  receipts(actor: string, requestIds: string[]): MutationAck[] {
    return requestIds.flatMap(requestId => {
      const row = this.receipt(actor, requestId)
      return row ? [{ type: 'operation.ack' as const, requestId, seq: row.seq }] : []
    })
  }

  characterHeader(name: string): CharacterHeader | null {
    return this.storage.sql.exec<CharacterHeader>('SELECT name, generation, position FROM panel_v2_characters WHERE name = ?', name).toArray()[0] ?? null
  }

  characterCount(): number {
    return this.storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM panel_v2_characters').one().count
  }

  characterLevel(name: string): string | null {
    const row = this.storage.sql.exec<{ summary_json: string }>('SELECT summary_json FROM panel_v2_characters WHERE name = ?', name).toArray()[0]
    if (!row) return null
    const summary = JSON.parse(row.summary_json) as { level?: string | null }
    return summary.level ?? null
  }

  resources(name: string): CharacterResources | null {
    const row = this.storage.sql.exec<ResourceRow & { source_json: string }>('SELECT r.resources_json, c.source_json FROM panel_v2_resources r JOIN panel_v2_characters c ON c.name = r.name WHERE r.name = ?', name).toArray()[0]
    return row ? readResources(JSON.parse(row.source_json) as CharacterSheetJson, row.resources_json) : null
  }

  nextPosition(): number {
    return this.storage.sql.exec<{ position: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM panel_v2_characters').one().position
  }

  transaction<T>(callback: () => T): T {
    return this.storage.transactionSync(callback)
  }

  advance(seq: number, fear?: number, xCard?: RoomV2Model['xCard'], automation?: RoomAutomationSettings, permissions?: RoomPermissions): void {
    if (fear !== undefined) this.storage.sql.exec('UPDATE panel_v2_meta SET seq = ?, fear = ? WHERE id = 1', seq, fear)
    else if (xCard !== undefined) this.storage.sql.exec('UPDATE panel_v2_meta SET seq = ?, xcard_json = ? WHERE id = 1', seq, JSON.stringify(xCard))
    else if (automation !== undefined) this.storage.sql.exec('UPDATE panel_v2_meta SET seq = ?, automation_json = ? WHERE id = 1', seq, JSON.stringify(automation))
    else if (permissions !== undefined) this.storage.sql.exec('UPDATE panel_v2_meta SET seq = ?, permissions_json = ? WHERE id = 1', seq, JSON.stringify(permissions))
    else this.storage.sql.exec('UPDATE panel_v2_meta SET seq = ? WHERE id = 1', seq)
  }

  saveCharacterBindings(bindings: Record<string, string>): void {
    this.storage.sql.exec('UPDATE panel_v2_meta SET character_bindings_json = ? WHERE id = 1', JSON.stringify(bindings))
  }

  damagePrompt(id: string): { prompt: CombatDamagePrompt; resolved: boolean } | null {
    const row = this.readTtlRecord<CombatDamagePrompt>('damage_prompts', id)
    return row && { prompt: row.body, resolved: row.resolved }
  }

  actionInteraction(id: string): { interaction: ActionInteractionPrompt; resolved: boolean } | null {
    const row = this.readTtlRecord<ActionInteractionPrompt>('action_interactions', id)
    return row && { interaction: row.body, resolved: row.resolved }
  }

  saveDamagePrompt(prompt: CombatDamagePrompt): void { this.saveTtlRecord('damage_prompts', prompt) }
  resolveDamagePrompt(id: string): void { this.resolveTtlRecord('damage_prompts', id) }
  saveActionInteraction(interaction: ActionInteractionPrompt): void { this.saveTtlRecord('action_interactions', interaction) }
  resolveActionInteraction(id: string): void { this.resolveTtlRecord('action_interactions', id) }

  private readTtlRecord<T>(table: TtlRecord, id: string) {
    const row = this.storage.sql.exec<{ body: string; resolved: number }>(`SELECT ${TTL_JSON_COLUMN[table]} AS body, resolved FROM panel_v2_${table} WHERE id = ?`, id).toArray()[0]
    return row ? { body: JSON.parse(row.body) as T, resolved: row.resolved !== 0 } : null
  }

  private saveTtlRecord(table: TtlRecord, item: CombatDamagePrompt | ActionInteractionPrompt): void {
    const now = Date.now()
    this.storage.sql.exec(`INSERT INTO panel_v2_${table} (id, ${TTL_JSON_COLUMN[table]}, created_at_ms) VALUES (?, ?, ?)`, item.id, JSON.stringify(item), now)
    this.storage.sql.exec(`DELETE FROM panel_v2_${table} WHERE resolved = 1 OR created_at_ms < ?`, now - PROMPT_TTL_MS)
  }

  private resolveTtlRecord(table: TtlRecord, id: string): void {
    this.storage.sql.exec(`DELETE FROM panel_v2_${table} WHERE id = ? OR resolved = 1 OR created_at_ms < ?`, id, Date.now() - PROMPT_TTL_MS)
  }

  statuses(): ActorStatus[] { return this.storage.sql.exec<{ status_json: string }>('SELECT status_json FROM panel_v2_statuses ORDER BY created_at_ms, id').toArray().map(row => JSON.parse(row.status_json) as ActorStatus) }
  saveStatus(status: ActorStatus): void { this.storage.sql.exec('INSERT INTO panel_v2_statuses (id, actor_key, status_json, created_at_ms) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET actor_key = excluded.actor_key, status_json = excluded.status_json', status.id, status.actorKey, JSON.stringify(status), Date.now()) }
  deleteStatus(id: string): void { this.storage.sql.exec('DELETE FROM panel_v2_statuses WHERE id = ?', id) }
  expireStatuses(actorKey: string, expiry: ActorStatus['expiresOn']): ActorStatus[] | undefined {
    const deleted = this.storage.sql.exec("DELETE FROM panel_v2_statuses WHERE actor_key = ? AND json_extract(status_json, '$.expiresOn') = ?", actorKey, expiry)
    return deleted.rowsWritten > 0 ? this.statuses() : undefined
  }
  tickStatuses(clearOn: Exclude<StatusClearOn, 'manual'> | readonly Exclude<StatusClearOn, 'manual'>[], actorKey?: string): ActorStatus[] | undefined {
    const targets = Array.isArray(clearOn) ? clearOn : [clearOn]
    const all = this.statuses()
    let changed = false
    const next: ActorStatus[] = []
    for (const status of all) {
      if ((actorKey !== undefined && status.actorKey !== actorKey) || !targets.includes(effectiveStatusClearOn(status) as Exclude<StatusClearOn, 'manual'>)) {
        next.push(status)
        continue
      }
      changed = true
      const remaining = (status.remainingCount ?? 1) - 1
      if (remaining > 0) {
        const updated: ActorStatus = { ...status, remainingCount: remaining }
        this.saveStatus(updated)
        next.push(updated)
      } else {
        this.deleteStatus(status.id)
      }
    }
    return changed ? next : undefined
  }
  statusDefs(): RoomStatusDef[] {
    return this.storage.sql.exec<{ def_json: string }>('SELECT def_json FROM panel_v2_status_defs ORDER BY position, id').toArray().map(row => JSON.parse(row.def_json) as RoomStatusDef)
  }
  saveStatusDef(def: RoomStatusDef, position?: number): void {
    const nextPosition = position ?? this.storage.sql.exec<{ position: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM panel_v2_status_defs').one().position
    this.storage.sql.exec('INSERT INTO panel_v2_status_defs (id, position, def_json) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET def_json = excluded.def_json', def.id, nextPosition, JSON.stringify(def))
  }
  deleteStatusDef(id: string): void {
    this.storage.sql.exec('DELETE FROM panel_v2_status_defs WHERE id = ?', id)
  }
  enemies(): RoomEnemyTemplate[] {
    return this.storage.sql.exec<{ enemy_json: string }>('SELECT enemy_json FROM panel_v2_enemies ORDER BY position, id').toArray().map(row => JSON.parse(row.enemy_json) as RoomEnemyTemplate)
  }
  enemy(id: string): RoomEnemyTemplate | null {
    const row = this.storage.sql.exec<{ enemy_json: string }>('SELECT enemy_json FROM panel_v2_enemies WHERE id = ?', id).toArray()[0]
    return row ? JSON.parse(row.enemy_json) as RoomEnemyTemplate : null
  }
  findEnemyBySourceOrName(sourceId?: string, name?: string): RoomEnemyTemplate | null {
    const list = this.enemies()
    if (sourceId) {
      const bySource = list.find(item => item.sourceId && item.sourceId === sourceId)
      if (bySource) return bySource
    }
    const cleanName = name?.trim()
    if (cleanName) {
      return list.find(item => item.name.trim() === cleanName) ?? null
    }
    return null
  }
  saveEnemy(enemy: RoomEnemyTemplate, position?: number): void {
    const nextPosition = position ?? this.storage.sql.exec<{ position: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM panel_v2_enemies').one().position
    this.storage.sql.exec('INSERT INTO panel_v2_enemies (id, position, enemy_json) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET enemy_json = excluded.enemy_json', enemy.id, nextPosition, JSON.stringify(enemy))
  }
  deleteEnemy(id: string): void {
    this.storage.sql.exec('DELETE FROM panel_v2_enemies WHERE id = ?', id)
  }
  setSceneActive(active: boolean): void {
    this.storage.sql.exec('UPDATE panel_v2_meta SET scene_active = ? WHERE id = 1', active ? 1 : 0)
  }
  setActiveRest(rest: RoomRestMode | null): void {
    this.storage.sql.exec('UPDATE panel_v2_meta SET active_rest = ? WHERE id = 1', rest)
  }
  setSpotlightTokenId(tokenId: string | null): void {
    this.storage.sql.exec('UPDATE panel_v2_meta SET spotlight_token_id = ? WHERE id = 1', tokenId)
  }
  characterActions(): Record<string, ActionScript[]> { return Object.fromEntries(this.storage.sql.exec<{ name: string; actions_json: string }>('SELECT name, actions_json FROM panel_v2_character_actions').toArray().map(row => [row.name, JSON.parse(row.actions_json) as ActionScript[]])) }
  saveCharacterActions(name: string, actions: ActionScript[]): void { this.storage.sql.exec('INSERT INTO panel_v2_character_actions (name, actions_json) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET actions_json = excluded.actions_json', name, JSON.stringify(actions)) }
  pendingActionInteractions(playerId: string): number {
    return this.storage.sql.exec<{ count: number }>("SELECT COUNT(*) AS count FROM panel_v2_action_interactions WHERE resolved = 0 AND created_at_ms >= ? AND json_extract(interaction_json, '$.targetPlayerId') = ?", Date.now() - PROMPT_TTL_MS, playerId).one().count
  }

  saveReceipt(actor: string, requestId: string, hash: string, seq: number, result: unknown): void {
    const now = Date.now()
    this.storage.sql.exec('INSERT INTO panel_v2_receipts (actor, request_id, payload_hash, seq, result_json, created_at_ms) VALUES (?, ?, ?, ?, ?, ?)', actor, requestId, hash, seq, JSON.stringify(result), now)
    const gc = this.storage.sql.exec<{ legacy_epoch_ms: number; last_pruned_at_ms: number }>('SELECT legacy_epoch_ms, last_pruned_at_ms FROM panel_v2_receipt_gc WHERE id = 1').one()
    if (now - gc.last_pruned_at_ms < RECEIPT_CLEANUP_INTERVAL_MS) return
    const cutoff = now - RECEIPT_RETENTION_MS
    this.storage.sql.exec(`DELETE FROM panel_v2_receipts WHERE rowid IN (
      SELECT rowid FROM panel_v2_receipts
      WHERE (created_at_ms > 0 AND created_at_ms < ?)
         OR (created_at_ms = 0 AND ? <= ?)
      LIMIT ${RECEIPT_CLEANUP_BATCH}
    )`, cutoff, gc.legacy_epoch_ms, cutoff)
    const deleted = this.storage.sql.exec<{ count: number }>('SELECT changes() AS count').one().count
    if (deleted < RECEIPT_CLEANUP_BATCH) this.storage.sql.exec('UPDATE panel_v2_receipt_gc SET last_pruned_at_ms = ? WHERE id = 1', now)
  }

  saveResources(name: string, resources: CharacterResources): void {
    this.storage.sql.exec('UPDATE panel_v2_resources SET resources_json = ? WHERE name = ?', JSON.stringify(resources), name)
  }

  saveCharacter(name: string, generation: number, position: number, sheet: CharacterSheetJson, summary: CharacterSummary, resources: CharacterResources): void {
    this.storage.sql.exec('INSERT INTO panel_v2_characters (name, generation, position, source_json, summary_json) VALUES (?, ?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET generation = excluded.generation, source_json = excluded.source_json, summary_json = excluded.summary_json', name, generation, position, JSON.stringify(sheet), JSON.stringify(summary))
    this.storage.sql.exec('INSERT INTO panel_v2_resources (name, resources_json) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET resources_json = excluded.resources_json', name, JSON.stringify(resources))
  }

  deleteCharacter(name: string): void {
    this.storage.sql.exec('DELETE FROM panel_v2_character_actions WHERE name = ?', name)
    this.storage.sql.exec('DELETE FROM panel_v2_statuses WHERE actor_key = ?', `pc:${name}`)
    this.storage.sql.exec('DELETE FROM panel_v2_resources WHERE name = ?', name)
    this.storage.sql.exec('DELETE FROM panel_v2_characters WHERE name = ?', name)
    for (const row of this.storage.sql.exec<{ id: string; item_json: string }>('SELECT id, item_json FROM panel_v2_map WHERE kind = ?', 'token')) {
      const token = JSON.parse(row.item_json) as MapToken
      if (token.binding?.kind === 'character' && token.binding.characterName === name) {
        const unbound: MapToken = { ...token }
        delete unbound.binding
        this.writeMapItem('token', unbound)
      }
    }
    for (const mapRow of this.storage.sql.exec<{ id: string; map_json: string }>('SELECT id, map_json FROM panel_v2_maps')) {
      const parsed = JSON.parse(mapRow.map_json) as RoomMap
      if (parsed.tokens.some(token => token.binding?.kind === 'character' && token.binding.characterName === name)) {
        const nextMap: RoomMap = {
          ...parsed,
          tokens: parsed.tokens.map(token => {
            if (token.binding?.kind === 'character' && token.binding.characterName === name) {
              const unbound: MapToken = { ...token }
              delete unbound.binding
              return unbound
            }
            return token
          }),
        }
        this.storage.sql.exec('UPDATE panel_v2_maps SET map_json = ? WHERE id = ?', JSON.stringify(nextMap), mapRow.id)
      }
    }
  }

  saveDice(seq: number, roll: DiceRollRecord): void {
    this.storage.sql.exec('INSERT INTO panel_v2_dice (seq, id, record_json) VALUES (?, ?, ?)', seq, roll.id, JSON.stringify(roll))
    this.storage.sql.exec('DELETE FROM panel_v2_dice WHERE seq NOT IN (SELECT seq FROM panel_v2_dice ORDER BY seq DESC LIMIT 50)')
  }

  clearDice(): void {
    this.storage.sql.exec('DELETE FROM panel_v2_dice')
  }

  roomLog(): RoomLogEntry[] {
    return this.storage.sql
      .exec<{ entry_json: string; notice_json: string | null }>('SELECT entry_json, notice_json FROM panel_v2_room_log ORDER BY seq DESC LIMIT 50')
      .toArray()
      .reverse()
      .map(row => {
        const entry = JSON.parse(row.entry_json) as RoomLogEntry
        if (row.notice_json) {
          try {
            entry.notice = JSON.parse(row.notice_json) as RoomLogEntry['notice']
          } catch { /* ignore malformed notice_json */ }
        }
        return entry
      })
  }

  saveRoomLog(seq: number, entry: RoomLogEntry): void {
    const { notice, ...base } = entry
    const noticeJson = notice ? JSON.stringify(notice) : null
    this.storage.sql.exec(
      'INSERT INTO panel_v2_room_log (seq, entry_json, notice_json) VALUES (?, ?, ?)',
      seq,
      JSON.stringify(base),
      noticeJson,
    )
    this.storage.sql.exec('DELETE FROM panel_v2_room_log WHERE seq NOT IN (SELECT seq FROM panel_v2_room_log ORDER BY seq DESC LIMIT 50)')
  }

  clearRoomLog(): void { this.storage.sql.exec('DELETE FROM panel_v2_room_log') }

  clocks(): CountdownClock[] {
    return this.storage.sql.exec<ClockRow>('SELECT clock_json FROM panel_v2_clocks ORDER BY position').toArray().map(row => JSON.parse(row.clock_json) as CountdownClock)
  }

  clock(id: string): CountdownClock | null {
    const row = this.storage.sql.exec<ClockRow>('SELECT clock_json FROM panel_v2_clocks WHERE id = ?', id).toArray()[0]
    return row ? JSON.parse(row.clock_json) as CountdownClock : null
  }

  saveClock(clock: CountdownClock, position?: number): void {
    const nextPosition = position ?? this.storage.sql.exec<{ position: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM panel_v2_clocks').one().position
    this.storage.sql.exec('INSERT INTO panel_v2_clocks (id, position, clock_json) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET clock_json = excluded.clock_json', clock.id, nextPosition, JSON.stringify(clock))
  }

  deleteClock(id: string): void { this.storage.sql.exec('DELETE FROM panel_v2_clocks WHERE id = ?', id) }

  mapToken(id: string): MapToken | null { return this.mapItem<MapToken>('token', id) }
  mapHasStroke(id: string): boolean {
    return this.storage.sql.exec('SELECT 1 FROM panel_v2_map WHERE kind = ? AND id = ?', 'stroke', id).toArray().length > 0
  }
  mapHasVfx(id: string): boolean {
    return this.storage.sql.exec('SELECT 1 FROM panel_v2_map WHERE kind = ? AND id = ?', 'vfx', id).toArray().length > 0
  }

  private mapItem<T>(kind: 'token' | 'stroke', id: string): T | null {
    const row = this.storage.sql.exec<{ item_json: string }>('SELECT item_json FROM panel_v2_map WHERE kind = ? AND id = ?', kind, id).toArray()[0]
    return row ? JSON.parse(row.item_json) as T : null
  }

  private writeMapItem(kind: 'token' | 'stroke' | 'vfx', item: MapToken | MapStroke | MapGroundVfx, json = JSON.stringify(item), bytes = utf8Bytes(json)): void {
    this.storage.sql.exec(`INSERT INTO panel_v2_map (kind, id, item_json, bytes) VALUES (?, ?, ?, ?)
      ON CONFLICT (kind, id) DO UPDATE SET item_json = excluded.item_json, bytes = excluded.bytes`, kind, item.id, json, bytes)
  }

  saveMapItem(kind: 'token' | 'stroke' | 'vfx', item: MapToken | MapStroke | MapGroundVfx): boolean {
    const json = JSON.stringify(item)
    const bytes = utf8Bytes(json)
    const totals = this.storage.sql.exec<{ bytes: number; count: number }>(`
      SELECT COALESCE(SUM(bytes), 0) AS bytes, COUNT(CASE WHEN kind = ? THEN 1 END) AS count
      FROM panel_v2_map WHERE kind != ? OR id != ?
    `, kind, kind, item.id).one()
    if (totals.bytes + bytes > MAP_DATA_BYTES || totals.count >= (kind === 'token' ? MAP_TOKEN_LIMIT : kind === 'stroke' ? MAP_STROKE_LIMIT : MAP_VFX_LIMIT)) return false
    this.writeMapItem(kind, item, json, bytes)
    return true
  }

  deleteMapItem(kind: 'token' | 'stroke' | 'vfx', id: string): void {
    this.storage.sql.exec('DELETE FROM panel_v2_map WHERE kind = ? AND id = ?', kind, id)
  }

  deleteTokenLineVfxForToken(tokenId: string): void {
    for (const row of this.storage.sql.exec<{ id: string; item_json: string }>('SELECT id, item_json FROM panel_v2_map WHERE kind = ?', 'vfx')) {
      const item = JSON.parse(row.item_json) as MapGroundVfx
      if (item.geometry.kind === 'token_line' && (item.geometry.fromTokenId === tokenId || item.geometry.toTokenId === tokenId)) {
        this.storage.sql.exec('DELETE FROM panel_v2_map WHERE kind = ? AND id = ?', 'vfx', row.id)
      }
    }
  }

  setMapOverlay(image: string | null): void {
    if (image === null) this.storage.sql.exec('DELETE FROM panel_v2_map_overlay WHERE id = 1')
    else this.storage.sql.exec(`INSERT INTO panel_v2_map_overlay (id, image) VALUES (1, ?)
      ON CONFLICT (id) DO UPDATE SET image = excluded.image`, image)
  }

  private roomMap(): RoomMap {
    const overlay = this.storage.sql.exec<{ image: string }>('SELECT image FROM panel_v2_map_overlay WHERE id = 1').toArray()[0]?.image
    const map: RoomMap = { tokens: [], strokes: [], groundVfx: [], ...(overlay ? { overlay } : {}) }
    for (const row of this.storage.sql.exec<{ kind: string; item_json: string }>('SELECT kind, item_json FROM panel_v2_map ORDER BY rowid')) {
      if (row.kind === 'token') map.tokens.push(JSON.parse(row.item_json) as MapToken)
      else if (row.kind === 'stroke') map.strokes.push(JSON.parse(row.item_json) as MapStroke)
      else if (row.kind === 'vfx') map.groundVfx!.push(JSON.parse(row.item_json) as MapGroundVfx)
    }
    return map
  }

  private ensureMapsInitialized(): string {
    const count = this.storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM panel_v2_maps').one().count
    const metaRow = this.metaRow()
    if (count === 0) {
      const currentMap = this.roomMap()
      const spotlight = metaRow?.spotlight_token_id ?? null
      this.storage.sql.exec(
        'INSERT INTO panel_v2_maps (id, position, name, map_json, spotlight_token_id) VALUES (?, 0, ?, ?, ?)',
        'default',
        '默认地图',
        JSON.stringify(currentMap),
        spotlight,
      )
      if (metaRow) {
        this.storage.sql.exec('UPDATE panel_v2_meta SET active_map_id = ? WHERE id = 1', 'default')
      }
      return 'default'
    }
    const activeId = metaRow?.active_map_id
    if (activeId) {
      const exists = this.storage.sql.exec<{ id: string }>('SELECT id FROM panel_v2_maps WHERE id = ?', activeId).toArray()[0]
      if (exists) return activeId
    }
    const first = this.storage.sql.exec<{ id: string }>('SELECT id FROM panel_v2_maps ORDER BY position, id LIMIT 1').one()
    if (metaRow) {
      this.storage.sql.exec('UPDATE panel_v2_meta SET active_map_id = ? WHERE id = 1', first.id)
    }
    return first.id
  }

  private syncActiveMapToMapsTable(): string {
    const activeId = this.ensureMapsInitialized()
    const currentMap = this.roomMap()
    const spotlight = this.metaRow()?.spotlight_token_id ?? null
    this.storage.sql.exec(
      'UPDATE panel_v2_maps SET map_json = ?, spotlight_token_id = ? WHERE id = ?',
      JSON.stringify(currentMap),
      spotlight,
      activeId,
    )
    return activeId
  }

  private loadMapIntoActive(entry: RoomMapEntry): void {
    this.storage.sql.exec('DELETE FROM panel_v2_map')
    this.storage.sql.exec('DELETE FROM panel_v2_map_overlay')
    for (const item of entry.tokens) this.writeMapItem('token', item)
    for (const item of entry.strokes) this.writeMapItem('stroke', item)
    for (const item of entry.groundVfx ?? []) this.writeMapItem('vfx', item)
    if (entry.overlay) this.setMapOverlay(entry.overlay)
    this.storage.sql.exec(
      'UPDATE panel_v2_meta SET active_map_id = ?, spotlight_token_id = ? WHERE id = 1',
      entry.id,
      entry.spotlightTokenId ?? null,
    )
  }

  activeMapId(): string {
    return this.ensureMapsInitialized()
  }

  maps(): RoomMapEntry[] {
    this.syncActiveMapToMapsTable()
    return this.storage.sql
      .exec<{ id: string; name: string; map_json: string; spotlight_token_id: string | null }>('SELECT id, name, map_json, spotlight_token_id FROM panel_v2_maps ORDER BY position, id')
      .toArray()
      .map(row => {
        const parsed = JSON.parse(row.map_json) as RoomMap
        return {
          id: row.id,
          name: row.name,
          tokens: parsed.tokens ?? [],
          strokes: parsed.strokes ?? [],
          groundVfx: parsed.groundVfx ?? [],
          ...(parsed.overlay !== undefined ? { overlay: parsed.overlay } : {}),
          spotlightTokenId: row.spotlight_token_id ?? null,
        }
      })
  }

  createMap(id: string, name: string): RoomMapEntry {
    this.syncActiveMapToMapsTable()
    const nextPosition = this.storage.sql.exec<{ position: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM panel_v2_maps').one().position
    const entry: RoomMapEntry = { id, name, ...EMPTY_MAP, tokens: [], strokes: [], groundVfx: [], spotlightTokenId: null }
    this.storage.sql.exec(
      'INSERT INTO panel_v2_maps (id, position, name, map_json, spotlight_token_id) VALUES (?, ?, ?, ?, NULL)',
      id,
      nextPosition,
      name,
      JSON.stringify({ tokens: [], strokes: [], groundVfx: [] }),
    )
    return entry
  }

  renameMap(id: string, name: string): boolean {
    this.ensureMapsInitialized()
    const result = this.storage.sql.exec('UPDATE panel_v2_maps SET name = ? WHERE id = ?', name, id)
    return result.rowsWritten > 0
  }

  switchMap(id: string): { map: RoomMap; spotlightTokenId: string | null } | null {
    const activeId = this.syncActiveMapToMapsTable()
    const targetRow = this.storage.sql
      .exec<{ id: string; name: string; map_json: string; spotlight_token_id: string | null }>('SELECT id, name, map_json, spotlight_token_id FROM panel_v2_maps WHERE id = ?', id)
      .toArray()[0]
    if (!targetRow) return null
    const parsed = JSON.parse(targetRow.map_json) as RoomMap
    const entry: RoomMapEntry = {
      id: targetRow.id,
      name: targetRow.name,
      tokens: parsed.tokens ?? [],
      strokes: parsed.strokes ?? [],
      groundVfx: parsed.groundVfx ?? [],
      ...(parsed.overlay !== undefined ? { overlay: parsed.overlay } : {}),
      spotlightTokenId: targetRow.spotlight_token_id ?? null,
    }
    if (activeId !== id) {
      this.loadMapIntoActive(entry)
    }
    return {
      map: {
        tokens: entry.tokens,
        strokes: entry.strokes,
        groundVfx: entry.groundVfx,
        ...(entry.overlay !== undefined ? { overlay: entry.overlay } : {}),
      },
      spotlightTokenId: entry.spotlightTokenId ?? null,
    }
  }

  deleteMap(id: string): { activeMapId: string; map: RoomMap; spotlightTokenId: string | null } | null {
    const currentActiveId = this.syncActiveMapToMapsTable()
    const existing = this.storage.sql.exec<{ id: string }>('SELECT id FROM panel_v2_maps WHERE id = ?', id).toArray()[0]
    if (!existing) return null
    this.storage.sql.exec('DELETE FROM panel_v2_maps WHERE id = ?', id)
    if (currentActiveId === id) {
      const nextRow = this.storage.sql
        .exec<{ id: string; name: string; map_json: string; spotlight_token_id: string | null }>('SELECT id, name, map_json, spotlight_token_id FROM panel_v2_maps ORDER BY position, id LIMIT 1')
        .toArray()[0]
      if (!nextRow) return null
      const parsed = JSON.parse(nextRow.map_json) as RoomMap
      const entry: RoomMapEntry = {
        id: nextRow.id,
        name: nextRow.name,
        tokens: parsed.tokens ?? [],
        strokes: parsed.strokes ?? [],
        groundVfx: parsed.groundVfx ?? [],
        ...(parsed.overlay !== undefined ? { overlay: parsed.overlay } : {}),
        spotlightTokenId: nextRow.spotlight_token_id ?? null,
      }
      this.loadMapIntoActive(entry)
      return {
        activeMapId: entry.id,
        map: {
          tokens: entry.tokens,
          strokes: entry.strokes,
          groundVfx: entry.groundVfx,
          ...(entry.overlay !== undefined ? { overlay: entry.overlay } : {}),
        },
        spotlightTokenId: entry.spotlightTokenId ?? null,
      }
    }
    return {
      activeMapId: currentActiveId,
      map: this.roomMap(),
      spotlightTokenId: this.metaRow()?.spotlight_token_id ?? null,
    }
  }

  tokenAssets(): RoomTokenAsset[] {
    return this.storage.sql
      .exec<{ asset_json: string }>('SELECT asset_json FROM panel_v2_token_assets ORDER BY position, id')
      .toArray()
      .map(row => JSON.parse(row.asset_json) as RoomTokenAsset)
  }

  tokenAsset(id: string): RoomTokenAsset | null {
    const row = this.storage.sql.exec<{ asset_json: string }>('SELECT asset_json FROM panel_v2_token_assets WHERE id = ?', id).toArray()[0]
    return row ? JSON.parse(row.asset_json) as RoomTokenAsset : null
  }

  saveTokenAsset(asset: RoomTokenAsset, position?: number): void {
    const nextPosition = position ?? this.storage.sql.exec<{ position: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM panel_v2_token_assets').one().position
    this.storage.sql.exec(
      'INSERT INTO panel_v2_token_assets (id, position, category, asset_json) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET category = excluded.category, asset_json = excluded.asset_json',
      asset.id,
      nextPosition,
      asset.category,
      JSON.stringify(asset),
    )
  }

  deleteTokenAsset(id: string): { asset: RoomTokenAsset; backfilledTokens: Array<{ mapId: string; token: MapToken }> } | null {
    const asset = this.tokenAsset(id)
    if (!asset) return null
    const activeId = this.syncActiveMapToMapsTable()
    this.storage.sql.exec('DELETE FROM panel_v2_token_assets WHERE id = ?', id)
    const fallbackImage = isMapAvatar(asset.image) ? asset.image : `avatar-circle:${asset.image}`
    const backfilledTokens: Array<{ mapId: string; token: MapToken }> = []
    for (const mapRow of this.storage.sql.exec<{ id: string; map_json: string }>('SELECT id, map_json FROM panel_v2_maps')) {
      const parsed = JSON.parse(mapRow.map_json) as RoomMap
      let changed = false
      const nextTokens = parsed.tokens.map(token => {
        if (token.assetId !== id) return token
        changed = true
        const updated: MapToken = { ...token, image: fallbackImage }
        delete updated.assetId
        backfilledTokens.push({ mapId: mapRow.id, token: updated })
        if (mapRow.id === activeId) {
          this.writeMapItem('token', updated)
        }
        return updated
      })
      if (changed) {
        this.storage.sql.exec('UPDATE panel_v2_maps SET map_json = ? WHERE id = ?', JSON.stringify({ ...parsed, tokens: nextTokens }), mapRow.id)
      }
    }
    return { asset, backfilledTokens }
  }

  snapshot(actor: string, pendingRequestIds: string[], onlineIds: ReadonlySet<string> = new Set(), includeMap = true): { room: RoomV2Model; receipts: MutationAck[] } | null {
    return this.transaction(() => {
      const row = this.metaRow()
      if (!row) return null
      const meta = JSON.parse(row.room_json) as StoredMeta
      const characters = this.storage.sql.exec<{ generation: number; position: number; source_json: string; resources_json: string | null }>(`
        SELECT c.generation, c.position, c.source_json, r.resources_json
        FROM panel_v2_characters AS c LEFT JOIN panel_v2_resources AS r ON r.name = c.name
        ORDER BY c.position
      `).toArray().map(item => {
        const sheet = JSON.parse(item.source_json) as CharacterSheetJson
        const resources = item.resources_json === null ? resourcesFromSheet(sheet) : readResources(sheet, item.resources_json)
        return summaryFromSheet(sheet, resources, item.generation, item.position)
      })
      const dice = this.storage.sql.exec<DiceRow>('SELECT record_json FROM panel_v2_dice ORDER BY seq DESC LIMIT 50').toArray().reverse().map(item => JSON.parse(item.record_json) as DiceRollRecord)
      const persistedBindings = row.character_bindings_json ? JSON.parse(row.character_bindings_json) as Record<string, string> : {}
      const characterBindings = Object.fromEntries(Object.entries(persistedBindings).filter(([name]) => characters.some(character => character.name === name)))
      const automation = normalizeRoomAutomation(row.automation_json ? JSON.parse(row.automation_json) as RoomAutomationSettings : null)
      const permissions = normalizeRoomPermissions(row.permissions_json ? JSON.parse(row.permissions_json) as RoomPermissions : null)
      const gmId = effectiveGmId(meta)
      const isGm = Boolean(gmId && actor === gmId)
      const allAssets = this.tokenAssets()
      const assetsById = isGm ? null : new Map(allAssets.map(asset => [asset.id, asset]))
      const tokenLibrary = isGm ? allAssets : allAssets.filter(asset => asset.category === 'player')
      const activeMapId = includeMap ? this.activeMapId() : undefined
      const rawActiveMap = includeMap ? this.roomMap() : undefined
      const activeMap = includeMap && rawActiveMap
        ? (isGm ? rawActiveMap : projectMapForPlayer(rawActiveMap, assetsById!))
        : undefined
      const rawMaps = includeMap ? this.maps() : undefined
      const maps = includeMap && rawMaps
        ? (isGm
          ? rawMaps
          : rawMaps.map(entry => entry.id === activeMapId
            ? { ...entry, ...activeMap! }
            : { id: entry.id, name: entry.name, tokens: [], strokes: [], groundVfx: [], spotlightTokenId: null }))
        : undefined
      return {
        room: {
          protocolVersion: 2, roomId: meta.roomId, name: meta.name, inviteCode: meta.inviteCode,
          expiresAt: meta.expiresAt, seq: row.seq, gmId,
          members: meta.players.map(player => ({ ...player, online: onlineIds.has(player.id) })),
          characters, characterBindings, characterActions: this.characterActions(), statuses: this.statuses().filter(status => status.visibility !== 'gm_only' || actor === gmId), statusDefs: this.statusDefs(), ...(isGm ? { enemies: this.enemies() } : {}), sceneActive: Boolean(row.scene_active), activeRest: row.active_rest === 'short' || row.active_rest === 'long' ? row.active_rest : null, spotlightTokenId: row.spotlight_token_id ?? null, fear: { value: row.fear, max: 12 }, automation, permissions, clocks: this.clocks(), dice, roomLog: this.roomLog(),
          ...(includeMap ? { map: activeMap, maps, activeMapId } : {}),
          tokenLibrary,
          xCard: row.xcard_json ? JSON.parse(row.xcard_json) as RoomV2Model['xCard'] : { active: false, updatedAt: null },
        },
        receipts: this.receipts(actor, pendingRequestIds),
      }
    })
  }

  sheet(name: string): { generation: number; sheet: CharacterSheetJson; resources: CharacterResources } | null {
    const row = this.storage.sql.exec<ResourceRow & { generation: number; source_json: string }>(`
      SELECT c.generation, c.source_json, r.resources_json FROM panel_v2_characters c
      JOIN panel_v2_resources r ON r.name = c.name WHERE c.name = ?
    `, name).toArray()[0]
    if (!row) return null
    const sheet = JSON.parse(row.source_json) as CharacterSheetJson
    const resources = readResources(sheet, row.resources_json)
    return { generation: row.generation, sheet: { ...sheet, gold: resources.gold }, resources }
  }

  export(actor = ''): unknown {
    const snapshot = this.snapshot(actor, [])
    if (!snapshot) return null
    const { name, characters, characterBindings, fear, automation, clocks, statuses, statusDefs, enemies, sceneActive, spotlightTokenId, characterActions, dice, xCard, map, maps, activeMapId, tokenLibrary } = snapshot.room
    const hasCustomMaps = Boolean(maps && (maps.length > 1 || (maps.length === 1 && (maps[0].id !== 'default' || maps[0].name !== '默认地图'))))
    return {
      schemaVersion: 2,
      room: { name, characters, characterBindings, fear, automation, clocks, statuses, statusDefs, ...(enemies?.length ? { enemies } : {}), sceneActive, spotlightTokenId, characterActions, dice, xCard, map, ...(hasCustomMaps ? { maps, activeMapId } : {}), ...(tokenLibrary?.length ? { tokenLibrary } : {}) },
      characters: characters.map(summary => ({ name: summary.name, sheet: this.sheet(summary.name)?.sheet })),
    }
  }
}
