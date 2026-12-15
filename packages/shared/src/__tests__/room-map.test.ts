import { describe, expect, it } from 'vitest'
import { fitMapToken, mapTokenSize, parseMapOperation, parseRoomMap, MAP_AVATAR_MAX_LENGTH, type MapToken } from '../room-map'

const token: MapToken = { id: 'token-1', image: 'dragon', name: '巨龙', labelColor: '#263950', x: 39, y: 39 }

describe('map token binding', () => {
  it('validates bounded enemy status and clears it with null', () => {
    const enemyStatus = { hpMarked: 2, hpMax: 5, stressMarked: 1, stressMax: 3 }
    expect(parseMapOperation({ type: 'map.token.create', token: { ...token, enemyStatus } })).toMatchObject({ token: { enemyStatus } })
    expect(parseMapOperation({ type: 'map.token.update', id: token.id, patch: { enemyStatus } })).toMatchObject({ patch: { enemyStatus } })
    expect(parseMapOperation({ type: 'map.token.update', id: token.id, patch: { enemyStatus: null } })).toMatchObject({ patch: { enemyStatus: null } })
    expect(fitMapToken({ ...token, enemyStatus: null }).enemyStatus).toBeUndefined()
    for (const invalid of [{ ...enemyStatus, hpMarked: 6 }, { ...enemyStatus, stressMax: 100 }, { ...enemyStatus, hpMax: 1.5 }, { ...enemyStatus, stressMarked: -1 }]) {
      expect(() => parseMapOperation({ type: 'map.token.create', token: { ...token, enemyStatus: invalid } })).toThrow()
      expect(() => parseMapOperation({ type: 'map.token.update', id: token.id, patch: { enemyStatus: invalid } })).toThrow()
    }
  })
  it('validates and retains enemy and character bindings, and clears them with null', () => {
    const enemy = { kind: 'enemy' as const, enemyId: 'enemy-1', enemyName: ' 哥布林 ' }
    expect(parseMapOperation({ type: 'map.token.create', token: { ...token, binding: enemy } })).toMatchObject({ token: { binding: { ...enemy, enemyName: '哥布林' } } })
    expect(parseMapOperation({ type: 'map.token.update', id: token.id, patch: { binding: { kind: 'character', characterName: ' 阿岚 ' } } })).toMatchObject({ patch: { binding: { kind: 'character', characterName: '阿岚' } } })
    expect(parseMapOperation({ type: 'map.token.update', id: token.id, patch: { binding: null } })).toMatchObject({ patch: { binding: null } })
    expect(fitMapToken({ ...token, binding: null }).binding).toBeUndefined()
  })
  it('rejects malformed bindings', () => {
    for (const binding of [{ kind: 'enemy', enemyId: '../bad', enemyName: 'X' }, { kind: 'enemy', enemyId: 'ok', enemyName: ' ' }, { kind: 'character', characterName: ' ' }, { kind: 'character', characterName: 'a'.repeat(81) }]) {
      expect(() => parseMapOperation({ type: 'map.token.create', token: { ...token, binding } })).toThrow()
    }
  })
})

describe('ground VFX', () => {
  const base = { id: 'vfx-1', fxId: 'fog', geometry: { kind: 'point', point: [4, 5] }, color: '#ff4400', scale: 1.2 }
  it('validates the shared placement whitelist and restores legacy maps', () => {
    expect(parseRoomMap({ tokens: [], strokes: [] }).groundVfx).toEqual([])
    expect(parseMapOperation({ type: 'map.vfx.create', vfx: base })).toMatchObject({ vfx: base })
    expect(parseRoomMap({ tokens: [], strokes: [], groundVfx: [{ ...base, createdBy: 'player-1' }] }).groundVfx).toMatchObject([{ ...base, createdBy: 'player-1' }])
    for (const fxId of ['fireball', 'tether', 'shield']) expect(() => parseMapOperation({ type: 'map.vfx.create', vfx: { ...base, fxId } })).toThrow()
    expect(() => parseMapOperation({ type: 'map.vfx.create', vfx: { ...base, geometry: { kind: 'line', from: [1, 1], to: [2, 2] } } })).toThrow()
    expect(() => parseMapOperation({ type: 'map.vfx.create', vfx: { ...base, color: 'red' } })).toThrow()
    expect(() => parseRoomMap({ tokens: [], strokes: [], groundVfx: Array.from({ length: 65 }, (_, i) => ({ ...base, id: `vfx-${i}`, createdBy: 'player-1' })) })).toThrow()
  })
})

describe('custom map avatars', () => {
  it.each(['square', 'circle'])('preserves a %s avatar in commands and backups', shape => {
    const image = `avatar-${shape}:data:image/webp;base64,UklGRg==`
    const avatar = { ...token, image }
    expect(parseMapOperation({ type: 'map.token.create', token: avatar })).toEqual({ type: 'map.token.create', token: avatar })
    expect(parseRoomMap({ tokens: [avatar], strokes: [] }).tokens[0]).toEqual(avatar)
    expect(parseMapOperation({ type: 'map.token.update', id: token.id, patch: { image } })).toEqual({ type: 'map.token.update', id: token.id, patch: { image } })
  })
  it.each([
    'avatar-circle:data:image/svg+xml;base64,PHN2Zz4=',
    'avatar-square:https://example.com/avatar.png',
    'avatar-triangle:data:image/png;base64,YQ==',
    `avatar-circle:data:image/webp;base64,${'A'.repeat(MAP_AVATAR_MAX_LENGTH)}`,
  ])('rejects unsupported or oversized avatar data', image => {
    expect(() => parseMapOperation({ type: 'map.token.create', token: { ...token, image } })).toThrow()
  })
})

describe('map token footprints', () => {
  it('keeps legacy tokens compatible as 1×1 without changing their saved shape', () => {
    expect(parseRoomMap({ tokens: [token], strokes: [] }).tokens[0]).toEqual(token)
    expect(mapTokenSize(token)).toBe(1)
  })
  it.each([1, 2, 3] as const)('preserves size %i across create and backup parsing and keeps it within the map', size => {
    const expected = { ...token, size, x: 40 - size, y: 40 - size }
    expect(parseMapOperation({ type: 'map.token.create', token: { ...token, size } })).toEqual({ type: 'map.token.create', token: expected })
    expect(parseRoomMap({ tokens: [{ ...token, size }], strokes: [] }).tokens[0]).toEqual(expected)
    expect(fitMapToken({ ...token, size })).toEqual(expected)
    expect(parseMapOperation({ type: 'map.token.update', id: token.id, patch: { size } })).toEqual({ type: 'map.token.update', id: token.id, patch: { size } })
  })
  it.each([0, 4, -1, 1.5, '2', null, NaN, Infinity])('rejects invalid footprint %s on create and update', size => {
    expect(() => parseMapOperation({ type: 'map.token.create', token: { ...token, size } })).toThrow()
    expect(() => parseMapOperation({ type: 'map.token.update', id: token.id, patch: { size } })).toThrow()
  })
})

describe('persistent token_line VFX geometry', () => {
  it.each(['ray', 'duel', 'tether'] as const)('accepts %s token_line in map.vfx.create and backup parsing', fxId => {
    const vfx = { id: `tl-${fxId}`, fxId, geometry: { kind: 'token_line' as const, fromTokenId: 'tok-a', toTokenId: 'tok-b' }, color: '#D9A400', scale: 1.2, speed: 1 }
    expect(parseMapOperation({ type: 'map.vfx.create', vfx })).toEqual({ type: 'map.vfx.create', vfx })
    expect(parseRoomMap({ tokens: [], strokes: [], groundVfx: [{ ...vfx, createdBy: 'gm' }] }).groundVfx).toEqual([{ ...vfx, createdBy: 'gm' }])
  })

  it('rejects non-token-line fxIds and identical endpoints for token_line', () => {
    expect(() => parseMapOperation({ type: 'map.vfx.create', vfx: { id: 'bad-1', fxId: 'fireball', geometry: { kind: 'token_line', fromTokenId: 'tok-a', toTokenId: 'tok-b' } } })).toThrow()
    expect(() => parseMapOperation({ type: 'map.vfx.create', vfx: { id: 'bad-2', fxId: 'fog', geometry: { kind: 'token_line', fromTokenId: 'tok-a', toTokenId: 'tok-b' } } })).toThrow()
    expect(() => parseMapOperation({ type: 'map.vfx.create', vfx: { id: 'bad-3', fxId: 'tether', geometry: { kind: 'token_line', fromTokenId: 'tok-a', toTokenId: 'tok-a' } } })).toThrow()
    expect(() => parseMapOperation({ type: 'map.vfx.create', vfx: { id: 'bad-4', fxId: 'tether', geometry: { kind: 'line', from: [1, 1], to: [5, 5] } } })).toThrow()
  })
})
