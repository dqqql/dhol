import { ROOM_V2_SESSION_AUDIENCE } from '@dhgc/shared/desktop'
import type { RoomSeatId } from '@dhgc/shared/desktop'

export interface RoomV2Session {
  aud: typeof ROOM_V2_SESSION_AUDIENCE
  roomId: string
  inviteCode: string
  playerId: string
  nickname: string
  seatProtocol?: 1
  seat?: RoomSeatId
  exp: number
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function decode(value: string): Uint8Array {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0))
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function secretKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

export async function signSessionClaims(secret: string, claims: object): Promise<string> {
  const body = base64url(encoder.encode(JSON.stringify(claims)))
  const signature = await crypto.subtle.sign('HMAC', await secretKey(secret), encoder.encode(body))
  return `${body}.${base64url(new Uint8Array(signature))}`
}

export async function verifySessionClaims<T>(secret: string, token: string, maxBodyLength = Infinity): Promise<T | null> {
  try {
    const [body, signature, extra] = token.split('.')
    if (!body || !signature || extra || body.length > maxBodyLength) return null
    const valid = await crypto.subtle.verify('HMAC', await secretKey(secret), decode(signature), encoder.encode(body))
    return valid ? JSON.parse(decoder.decode(decode(body))) as T : null
  } catch { return null }
}

export function signRoomV2Session(secret: string, payload: Omit<RoomV2Session, 'aud' | 'exp'>): Promise<string> {
  return signSessionClaims(secret, { ...payload, aud: ROOM_V2_SESSION_AUDIENCE, exp: Math.floor(Date.now() / 1000) + 12 * 3600 })
}

export async function verifyRoomV2Session(secret: string, token: string): Promise<RoomV2Session | null> {
  const payload = await verifySessionClaims<RoomV2Session>(secret, token)
  if (payload?.aud !== ROOM_V2_SESSION_AUDIENCE || !Number.isSafeInteger(payload.exp) || payload.exp <= Date.now() / 1000 ||
    typeof payload.roomId !== 'string' || typeof payload.inviteCode !== 'string' || typeof payload.playerId !== 'string' || typeof payload.nickname !== 'string') return null
  return payload
}

export async function secretMatches(input: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([input, expected].map(value => crypto.subtle.digest('SHA-256', encoder.encode(value))))
  const left = new Uint8Array(a), right = new Uint8Array(b)
  let difference = 0
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i]
  return difference === 0
}
