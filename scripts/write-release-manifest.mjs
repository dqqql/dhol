import { readFile, readdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const dist = fileURLToPath(new URL('../fronted/dist', import.meta.url))
if (process.env.CF_PAGES_COMMIT_SHA && process.env.CF_PAGES_URL) {
  const manifest = JSON.parse(await readFile(resolve(dist, '.vite/manifest.json'), 'utf8'))
  const app = manifest['src/main.tsx']
  if (!app?.isEntry) throw new Error('Missing application entry')
  const assets = []
  async function walk(directory, prefix) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(resolve(directory, entry.name), prefix + entry.name + '/')
      else assets.push(prefix + entry.name)
    }
  }
  await walk(resolve(dist, 'assets'), '/assets/')
  await writeFile(resolve(dist, 'release.json'), JSON.stringify({ id: process.env.CF_PAGES_COMMIT_SHA,
    origin: new URL(process.env.CF_PAGES_URL).origin, entry: '/' + app.file, styles: (app.css ?? []).map(p => '/' + p),
    assets: assets.sort(), builtAt: new Date().toISOString(), featuresEnabled: true,
  }))
  await writeFile(resolve(dist, '_headers'), '/release.json\n  Cache-Control: no-store\n')
}
