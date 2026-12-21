import type { AppRelease, ReleaseChannels } from '@dhgc/shared/desktop'
import baseline from './baseline-release.json'

// Only release metadata lives here. Room databases and whitelist entries stay untouched.
export class AppReleaseStore {
  constructor(private readonly sql: SqlStorage) {
    sql.exec('CREATE TABLE IF NOT EXISTS app_releases (id TEXT PRIMARY KEY, descriptor TEXT NOT NULL)')
    sql.exec('CREATE TABLE IF NOT EXISTS app_release_channels (id INTEGER PRIMARY KEY CHECK (id = 1), stable_id TEXT NOT NULL, beta_id TEXT NOT NULL)')
  }
  initialize(legacyMode: 'all' | 'whitelist') {
    if (this.sql.exec('SELECT id FROM app_release_channels WHERE id = 1').toArray().length) return
    const initial = baseline as AppRelease
    const stable = legacyMode === 'all' ? initial : { ...initial, id: initial.id + '-legacy', artifactId: initial.id, featuresEnabled: false }
    for (const release of [stable, initial]) this.sql.exec('INSERT OR IGNORE INTO app_releases VALUES (?, ?)', release.id, JSON.stringify(release))
    this.sql.exec('INSERT INTO app_release_channels VALUES (1, ?, ?)', stable.id, initial.id)
  }
  get(id: string): AppRelease | null {
    const row = this.sql.exec<{ descriptor: string }>('SELECT descriptor FROM app_releases WHERE id = ?', id).toArray()[0]
    return row ? JSON.parse(row.descriptor) as AppRelease : null
  }
  channels(): ReleaseChannels {
    const row = this.sql.exec<{ stable_id: string; beta_id: string }>('SELECT stable_id, beta_id FROM app_release_channels WHERE id = 1').one()
    return { stable: this.get(row.stable_id)!, beta: this.get(row.beta_id)!, hasPending: row.stable_id !== row.beta_id }
  }
  register(release: AppRelease) {
    if (this.get(release.id)) return
    this.sql.exec('INSERT INTO app_releases VALUES (?, ?)', release.id, JSON.stringify(release))
    if (Date.parse(release.builtAt) > Date.parse(this.channels().beta.builtAt)) {
      this.sql.exec('UPDATE app_release_channels SET beta_id = ? WHERE id = 1', release.id)
    }
  }
  promote(expected: string): boolean {
    const current = this.channels()
    if (current.beta.id !== expected) return false
    this.sql.exec('UPDATE app_release_channels SET stable_id = beta_id WHERE id = 1')
    return true
  }
}
