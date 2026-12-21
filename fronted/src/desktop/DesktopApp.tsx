import RoomEntryTransition from './components/RoomEntryTransition'
import { useCallback, useEffect, useState } from 'react'
import DesktopLanding from './DesktopLanding'
import DesktopRoom from './DesktopRoom'
import { apiBase, resolveWebsocketUrl, type DesktopSession } from './desktop-api'
import { roomCodeFromSearch } from './room-links'
import './desktop.css'
import './theme.css'

const SESSION_KEY = 'dhol:desktop:v2:session'

function normalize(session: DesktopSession): DesktopSession {
  return { ...session, websocketUrl: resolveWebsocketUrl(apiBase(), session) }
}

function restore(targetRoom: string | null): DesktopSession | null {
  try {
    const value = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as DesktopSession | null
    if (targetRoom && value?.inviteCode !== targetRoom) return null
    return value && typeof value.roomId === 'string' && typeof value.inviteCode === 'string' && typeof value.playerId === 'string' && typeof value.token === 'string' ? normalize({ ...value, seat: undefined }) : null
  } catch { return null }
}

export default function DesktopApp() {
  const [targetRoom, setTargetRoom] = useState(() => roomCodeFromSearch(window.location.search))
  const [session, setSession] = useState<DesktopSession | null>(() => restore(targetRoom))
  const [entry, setEntry] = useState<'waiting' | 'ready' | 'failed' | null>(null)
  const [covered, setCovered] = useState(false)
  const [code, setCode] = useState<string>()
  const [retryCode, setRetryCode] = useState<string | null>(null)
  const [error, setError] = useState('')
  const connecting = entry === 'waiting' && !!session

  const fail = useCallback((message = '') => {
    const failedCode = session?.inviteCode ?? code ?? null
    setSession(null)
    setRetryCode(failedCode)
    setError(message)
    setEntry('failed')
  }, [session?.inviteCode, code])

  useEffect(() => {
    if (!connecting) return
    const timeout = window.setTimeout(() => fail('房间同步超时，请重试。'), 30000)
    return () => window.clearTimeout(timeout)
  }, [connecting, fail])

  const enter = useCallback((normalized: DesktopSession) => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(normalized))
    const url = new URL(window.location.href)
    url.searchParams.set('room', normalized.inviteCode)
    window.history.replaceState(null, '', url)
    setTargetRoom(normalized.inviteCode)
    setSession(normalized)
  }, [])
  const refresh = useCallback((next: DesktopSession) => enter(normalize(next)), [enter])
  function leave() {
    localStorage.removeItem(SESSION_KEY)
    setSession(null)
  }
  return <>
    {(!session || entry) && <div hidden={covered && !!session} inert={!!entry}>
      <DesktopLanding initialInviteCode={targetRoom ?? ''} retryInviteCode={retryCode ?? undefined} connectionError={error}
        onStart={invite => {
          setError('')
          setRetryCode(null)
          setCode(invite)
          setCovered(false)
          setEntry('waiting')
        }}
        onEnter={next => {
          if (!next.seat) setEntry(null)
          setCode(next.inviteCode)
          setSession(normalize(next))
        }}
        onFailure={fail} />
    </div>}
    {session && <div hidden={!!entry && !covered} inert={!!entry}>
      <DesktopRoom key={`${session.roomId}:${session.playerId}`} session={session} onLeave={leave}
        onSeatPicker={() => { setEntry(null); setCovered(false) }}
        onSessionRefresh={refresh}
        onEntryResult={connecting ? message => {
          if (message) return fail(message)
          try {
            enter(session)
            setEntry('ready')
          } catch {
            fail('无法保存房间会话，请重试。')
          }
        } : undefined} />
    </div>}
    {entry && <RoomEntryTransition status={entry} code={session?.inviteCode ?? code}
      onCovered={() => setCovered(true)} onFinish={() => setEntry(null)} />}
  </>
}
