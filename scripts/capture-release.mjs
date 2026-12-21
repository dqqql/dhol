// Capture the currently deployed, pre-loader frontend once, for a safe migration.
import { writeFile } from 'node:fs/promises'
const [origin, id, output] = process.argv.slice(2)
if (!/^https:\/\/[a-f0-9]+\.screenol\.pages\.dev$/.test(origin ?? '') || !/^[a-f0-9]{7,40}$/.test(id ?? '') || !output) throw new Error('Expected immutable Pages origin, commit, output file')
const html = await (await fetch(origin)).text()
const entry = /<script[^>]*type="module"[^>]*src="([^"]+)"/.exec(html)?.[1]
if (!entry?.startsWith('/assets/')) throw new Error('App entry not found')
const styles = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)].map(m => m[1]).filter(p => p.startsWith('/assets/'))
const assets = new Set([entry, ...styles])
for (const path of assets) {
  const response = await fetch(origin + path)
  if (!response.ok) throw new Error(`Asset unavailable: ${path}`)
  if (response.headers.get('Content-Type')?.includes('text/html')) { assets.delete(path); continue }
  if (!/\.(js|css)$/.test(path)) continue
  const text = await response.text()
  for (const match of text.matchAll(/["'`(]((?:\.?\.?\/)?(?:assets\/)?[A-Za-z0-9_./-]+\.(?:js|css|png|svg|webp|jpg|woff2?))["'`)]/g)) {
    const raw = match[1]
    const next = raw.startsWith('assets/') ? '/' + raw : new URL(raw, origin + path).pathname
    if (next.startsWith('/assets/') && !next.includes('..')) assets.add(next)
  }
}
await writeFile(output, JSON.stringify({ id, origin, entry, styles, assets: [...assets].sort(), builtAt: new Date(0).toISOString(), featuresEnabled: true }, null, 2) + '\n', 'utf8')
console.log(`Captured ${assets.size} assets`)
