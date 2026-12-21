import type { ReleaseSelection } from '@dhgc/shared/desktop'
import { createReleaseSwitcher } from './release-switcher'

function roomCode() {
  const query = new URLSearchParams(location.search).get('room')
  if (query && /^[a-z0-9]{6}$/i.test(query)) return query.toUpperCase()
  try {
    const session = JSON.parse(localStorage.getItem('dhol:desktop:v2:session') ?? 'null')
    return typeof session?.inviteCode === 'string' && /^[a-z0-9]{6}$/i.test(session.inviteCode) ? session.inviteCode.toUpperCase() : ''
  } catch { return '' }
}

async function selection(code = roomCode()): Promise<ReleaseSelection> {
  const query = new URLSearchParams({ room: code })
  if (location.pathname === '/admin' || new URLSearchParams(location.search).get('admin') === '1') query.set('admin', '1')
  const response = await fetch(`/api/v2/releases/resolve?${query}`, { cache: 'no-store' })
  if (!response.ok) throw new Error('Release unavailable')
  const result = await response.json() as ReleaseSelection
  if (!/^[a-zA-Z0-9_-]{7,80}$/.test(result.release?.id) || !/^\/assets\/[a-zA-Z0-9_.-]+\.js$/.test(result.release?.entry)) throw new Error('Invalid release')
  return result
}

async function start() {
  if (import.meta.env.DEV) { await import('./main.tsx'); return }
  const initial = await selection()
  const prefix = `/api/v2/releases/${initial.release.id}`
  for (const path of initial.release.styles) {
    const link = document.createElement('link')
    link.rel = 'stylesheet'; link.href = prefix + path
    document.head.appendChild(link)
  }
  const switcher = createReleaseSwitcher(initial.release.id, roomCode, selection, () => location.reload())
  // Works with frozen older clients too: they already update ?room after saving the session.
  const replace = history.replaceState.bind(history)
  history.replaceState = (...args) => { replace(...args); switcher.check() }
  window.addEventListener('popstate', switcher.check)
  window.addEventListener('online', switcher.check)
  await import(/* @vite-ignore */ prefix + initial.release.entry)
}

void start().catch(() => {
  const root = document.getElementById('root')!
  root.replaceChildren(document.createTextNode('暂时无法加载页面，请检查网络后重试。'))
  const retry = document.createElement('button')
  retry.textContent = '重试'; retry.onclick = () => location.reload()
  root.appendChild(retry)
})
