import { describe, expect, it } from 'vitest'
import {
  fitMapToken,
  mapTokenSize,
  nearestFreeMapCell,
  nextNumberedTokenName,
  parseMapOperation,
  parseRoomMap,
  parseRoomMapEntry,
  parseRoomTokenAsset,
  resolveTokenImage,
  MAP_AVATAR_MAX_LENGTH,
  MAX_ROOM_MAPS,
  MAX_ROOM_TOKEN_ASSETS,
  type MapToken,
} from '../room-map'
import { parseMutationCommand } from '../room-v2-protocol'
import { summaryFromSheet } from '../character-panel'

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

describe('multi-map, token library, numbering, and free cell placement', () => {
  it('validates multi-map entries, token assets, and assetId resolution', () => {
    expect(MAX_ROOM_MAPS).toBe(5)
    expect(MAX_ROOM_TOKEN_ASSETS).toBe(48)
    const entry = parseRoomMapEntry({ id: 'map-1', name: ' 地牢一层 ', tokens: [], strokes: [], spotlightTokenId: null })
    expect(entry).toMatchObject({ id: 'map-1', name: '地牢一层', tokens: [], strokes: [], spotlightTokenId: null })

    const asset = parseRoomTokenAsset({
      id: 'asset-1',
      name: '哥布林',
      category: 'enemy',
      image: 'avatar-circle:data:image/webp;base64,UklGRg==',
      createdAt: 1000,
      createdBy: 'gm-1',
    })
    expect(asset.category).toBe('enemy')
    expect(resolveTokenImage({ image: 'dragon', assetId: 'asset-1' }, [asset])).toBe(asset.image)
    expect(resolveTokenImage({ image: 'dragon', assetId: 'missing' }, [asset])).toBe('dragon')
    expect(parseMapOperation({ type: 'map.token.create', token: { ...token, assetId: 'asset-1' } })).toMatchObject({
      token: { assetId: 'asset-1' },
    })
  })

  it('parses multi-map and token library mutation commands', () => {
    const base = { protocolVersion: 2 as const, requestId: 'req-1' }
    expect(parseMutationCommand({ ...base, type: 'map.create', id: 'm2', name: ' 酒馆 ' })).toMatchObject({ type: 'map.create', id: 'm2', name: '酒馆' })
    expect(parseMutationCommand({ ...base, type: 'map.rename', id: 'm2', name: '废墟' })).toMatchObject({ type: 'map.rename', id: 'm2', name: '废墟' })
    expect(parseMutationCommand({ ...base, type: 'map.switch', id: 'm2' })).toMatchObject({ type: 'map.switch', id: 'm2' })
    expect(parseMutationCommand({ ...base, type: 'map.delete', id: 'm2' })).toMatchObject({ type: 'map.delete', id: 'm2' })
    expect(parseMutationCommand({
      ...base,
      type: 'map.tokenAsset.create',
      asset: { id: 'a1', name: '守卫', category: 'npc', image: 'avatar-circle:data:image/webp;base64,UklGRg==' },
    })).toMatchObject({ type: 'map.tokenAsset.create', asset: { id: 'a1', name: '守卫', category: 'npc' } })
    expect(parseMutationCommand({ ...base, type: 'map.tokenAsset.delete', id: 'a1' })).toMatchObject({ type: 'map.tokenAsset.delete', id: 'a1' })
  })

  it('numbers duplicate token names starting at #2 (rule 2A)', () => {
    expect(nextNumberedTokenName('哥布林', [])).toBe('哥布林')
    expect(nextNumberedTokenName('哥布林', ['哥布林'])).toBe('哥布林 #2')
    expect(nextNumberedTokenName('哥布林', ['哥布林', '哥布林 #2'])).toBe('哥布林 #3')
    expect(nextNumberedTokenName('哥布林', ['哥布林', '哥布林 #3'])).toBe('哥布林 #2')
  })

  it('finds the nearest free cell around map center without overlapping existing tokens', () => {
    expect(nearestFreeMapCell([10, 10], [])).toEqual([10, 10])
    const cell = nearestFreeMapCell([10, 10], [{ x: 10, y: 10, size: 1 }])
    expect(cell).not.toEqual([10, 10])
    expect(cell).toBeTruthy()
    expect(Math.max(Math.abs(cell![0] - 10), Math.abs(cell![1] - 10))).toBe(1)
  })

  it('exposes compact character portrait on CharacterSummary from characterImage', () => {
    const summary = summaryFromSheet(
      { ruleSetId: 'daggerheart', name: '阿岚', hope: 2, characterImage: 'data:image/webp;base64,UklGRg==' },
      { hope: 2, hopeMax: 6, hp: [false], stress: [false], armor: [false] },
      1,
      0,
    )
    expect(summary.avatar).toBe('data:image/webp;base64,UklGRg==')
  })
})
