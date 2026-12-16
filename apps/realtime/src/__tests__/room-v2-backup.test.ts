import { describe, expect, it } from 'vitest'
import { resourcesFromSheet, summaryFromSheet, type CharacterSheetJson } from '@dhgc/shared/desktop'
import daggerheart from '../../../../packages/shared/src/__tests__/fixtures/daggerheart-sheet.json'
import { routeRoomV2 } from '../room-v2-http'
import type { RoomV2Env } from '../room-v2'

describe('Room V2 backup restore', () => {
  it('accepts exported resources trimmed to displayed maxima from a v2 sheet', async () => {
    const sheet: CharacterSheetJson = {
      ...daggerheart,
      ruleSetId: 'daggerheart',
      hp: Array(18).fill(false), stress: Array(18).fill(false), armorBoxes: Array(12).fill(false),
      desktopView: {
        version: 1, evasion: '10', armorValue: '3', minorThreshold: '5', majorThreshold: '10',
        attributes: { agility: '0', strength: '0', finesse: '0', instinct: '0', presence: '0', knowledge: '0' },
        hpMax: 6, stressMax: 6, armorMax: 3,
        primaryWeaponAttribute: '', primaryWeaponRange: '', secondaryWeaponAttribute: '', secondaryWeaponRange: '',
      },
    }
    const resources = resourcesFromSheet(sheet)
    const summary = summaryFromSheet(sheet, resources, 1, 0)
    const backup = {
      schemaVersion: 2,
      room: {
        name: '备份测试', fear: { value: 0, max: 12 }, xCard: { active: false, updatedAt: null },
        characters: [summary], dice: [], clocks: [],
      },
      characters: [{ name: sheet.name, sheet }],
    }
    let restored: { state: { characters: Array<{ resources: typeof resources }> } } | undefined
    const env = {
      SESSION_SECRET: 'backup-test-secret',
      ROOMS_V2: { getByName: () => ({ fetch: async (request: Request) => {
        restored = await request.json() as typeof restored
        return Response.json({ room: { roomId: 'restored-room', inviteCode: 'ABC123' }, player: { id: 'creator', nickname: '甲' } })
      } }) },
    } as unknown as RoomV2Env

    const response = await routeRoomV2(new Request('https://room.test/api/v2/rooms/restore', {
      method: 'POST', headers: { 'CF-Connecting-IP': 'backup-test' }, body: JSON.stringify({ nickname: '甲', backup }),
    }), env)
    expect(response?.status).toBe(200)
    expect(restored?.state.characters[0].resources).toEqual(resources)
  })

  it('silently drops orphan token_line VFX while keeping valid VFX on restore', async () => {
    const token = (id: string) => ({ id, image: 'warrior', name: id, x: 1, y: 1, labelColor: '#000000' })
    const backup = {
      schemaVersion: 2,
      room: {
        name: '孤线测试', fear: { value: 0, max: 12 }, xCard: { active: false, updatedAt: null },
        characters: [], dice: [], clocks: [],
        map: {
          tokens: [token('a'), token('b')],
          strokes: [],
          groundVfx: [
            { id: 'valid-line', fxId: 'ray', geometry: { kind: 'token_line', fromTokenId: 'a', toTokenId: 'b' }, createdBy: 'gm' },
            { id: 'orphan-line', fxId: 'ray', geometry: { kind: 'token_line', fromTokenId: 'a', toTokenId: 'gone' }, createdBy: 'gm' },
            { id: 'valid-point', fxId: 'fog', geometry: { kind: 'point', point: [2, 2] }, createdBy: 'gm' },
          ],
        },
      },
      characters: [],
    }
    let restored: { state: { map: { groundVfx?: Array<{ id: string }> } } } | undefined
    const env = {
      SESSION_SECRET: 'backup-test-secret',
      ROOMS_V2: { getByName: () => ({ fetch: async (request: Request) => {
        restored = await request.json() as typeof restored
        return Response.json({ room: { roomId: 'restored-room', inviteCode: 'ABC123' }, player: { id: 'creator', nickname: '甲' } })
      } }) },
    } as unknown as RoomV2Env

    const response = await routeRoomV2(new Request('https://room.test/api/v2/rooms/restore', {
      method: 'POST', headers: { 'CF-Connecting-IP': 'backup-orphan-test' }, body: JSON.stringify({ nickname: '甲', backup }),
    }), env)
    expect(response?.status).toBe(200)
    expect(restored?.state.map.groundVfx?.map(item => item.id)).toEqual(['valid-line', 'valid-point'])
  })

  it('lists orphan statuses for confirmation and skips them when skipInvalid is confirmed', async () => {
    const backup = {
      schemaVersion: 2,
      room: {
        name: '孤儿状态测试', fear: { value: 0, max: 12 }, xCard: { active: false, updatedAt: null },
        characters: [], dice: [], clocks: [],
        statuses: [{ id: 'orphan-1', actorKey: 'pc:已删角色', statusId: 'vulnerable', label: '脆弱', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual' }],
      },
      characters: [],
    }
    const env = {
      SESSION_SECRET: 'backup-test-secret',
      ROOMS_V2: { getByName: () => ({ fetch: async () => Response.json({ room: { roomId: 'r-orphan', inviteCode: 'ABC123' }, player: { id: 'creator', nickname: '甲' } }) }) },
    } as unknown as RoomV2Env

    const first = await routeRoomV2(new Request('https://room.test/api/v2/rooms/restore', {
      method: 'POST', headers: { 'CF-Connecting-IP': 'backup-a2-1' }, body: JSON.stringify({ nickname: '甲', backup }),
    }), env)
    expect(first?.status).toBe(422)
    const firstJson = await first?.json() as { code: string; issues: string[] }
    expect(firstJson.code).toBe('BACKUP_NEEDS_CONFIRMATION')
    expect(firstJson.issues[0]).toContain('已删角色')

    const second = await routeRoomV2(new Request('https://room.test/api/v2/rooms/restore', {
      method: 'POST', headers: { 'CF-Connecting-IP': 'backup-a2-2' }, body: JSON.stringify({ nickname: '甲', backup, skipInvalid: true }),
    }), env)
    expect(second?.status).toBe(200)
    const secondJson = await second?.json() as { warnings?: string[] }
    expect(secondJson.warnings?.length).toBe(1)
  })

  it('strips legacy intermediate VFX IDs on restore while preserving status and action definitions', async () => {
    const sheet: CharacterSheetJson = { ...daggerheart, ruleSetId: 'daggerheart' }
    const resources = resourcesFromSheet(sheet)
    const summary = summaryFromSheet(sheet, resources, 1, 0)
    const backup = {
      schemaVersion: 2,
      room: {
        name: '旧特效迁移', fear: { value: 0, max: 12 }, xCard: { active: false, updatedAt: null },
        characters: [summary], dice: [], clocks: [],
        statusDefs: [{ id: 'old-st', name: '旧连线状态', polarity: 'debuff', clearOn: 'manual', modifiers: [], triggers: [], vfx: { fxId: 'ray' } }],
        characterActions: {
          [sheet.name]: [{
            schemaVersion: 1, id: 'act-1', name: '旧特效招式', scope: 'character', equipped: true,
            trigger: { kind: 'on_manual_cast' },
            body: [
              { kind: 'play_vfx', id: 'v1', fxId: 'damage', anchor: 'target' },
              { kind: 'broadcast_log', id: 'l1', text: '保留积木' },
            ],
          }],
        },
      },
      characters: [{ name: sheet.name, sheet }],
    }
    let restored: { state: { statusDefs: Array<{ id: string; vfx?: unknown }>; characterActions: Record<string, Array<{ body: Array<{ kind: string }> }>> } } | undefined
    const env = {
      SESSION_SECRET: 'backup-test-secret',
      ROOMS_V2: { getByName: () => ({ fetch: async (request: Request) => {
        restored = await request.json() as typeof restored
        return Response.json({ room: { roomId: 'r-vfx', inviteCode: 'ABC123' }, player: { id: 'creator', nickname: '甲' } })
      } }) },
    } as unknown as RoomV2Env

    const response = await routeRoomV2(new Request('https://room.test/api/v2/rooms/restore', {
      method: 'POST', headers: { 'CF-Connecting-IP': 'backup-b19' }, body: JSON.stringify({ nickname: '甲', backup }),
    }), env)
    expect(response?.status).toBe(200)
    const json = await response?.json() as { warnings?: string[] }
    expect(json.warnings?.length).toBe(2)
    expect(restored?.state.statusDefs[0].vfx).toBeUndefined()
    expect(restored?.state.characterActions[sheet.name][0].body.map(b => b.kind)).toEqual(['broadcast_log'])
  })
})
