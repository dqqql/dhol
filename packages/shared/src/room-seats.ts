import { characterNameKey } from './character-panel'

export type RoomSeatId = 'gm' | `character:${string}`
export interface RoomSeatStatus {
  id: RoomSeatId
  label: string
  occupant: { playerId: string; nickname: string } | null
}
export interface RoomSeatsResponse { roomId: string; name: string; inviteCode: string; seats: RoomSeatStatus[] }
export function parseRoomSeatId(value: unknown): RoomSeatId {
  if (value === 'gm') return value
  if (typeof value === 'string' && value.startsWith('character:')) {
    const name = value.slice(10)
    if (name && characterNameKey(name) === name) return `character:${name}`
  }
  throw new Error('请选择有效席位')
}
