import { describe, expect, it } from 'vitest'
import { parseRoomSeatId } from '../room-seats'
import { parseMutationCommand } from '../room-v2-protocol'

describe('room seats protocol', () => {
  it.each(['gm', 'character:风行者', 'character:Name: with punctuation'])('accepts %s', seat => {
    expect(parseRoomSeatId(seat)).toBe(seat)
    expect(parseMutationCommand({ type: 'room.evictSeat', protocolVersion: 2, requestId: 'evict', seat })).toMatchObject({ seat })
  })
  it.each([null, undefined, '', 'guest', 'spectator', 'character:', 'character: padded ', 1, {}])('rejects invalid seats %j', seat => {
    expect(() => parseRoomSeatId(seat)).toThrow()
    expect(() => parseMutationCommand({ type: 'room.evictSeat', protocolVersion: 2, requestId: 'evict', seat })).toThrow()
  })
})
