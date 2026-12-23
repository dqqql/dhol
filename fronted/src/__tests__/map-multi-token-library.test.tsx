// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  normalizeRoomAutomation,
  type CharacterSummary,
  type MapToken,
  type RoomEnemyTemplate,
  type RoomMap,
  type RoomMapEntry,
  type RoomTokenAsset,
  type RoomV2Model,
} from '@dhgc/shared/desktop'
import MapPanel from '../desktop/map/MapPanel'
import MapTokenEditor from '../desktop/map/MapTokenEditor'
import { overlaySliderFromZoom, overlayZoomFromSlider } from '../desktop/map/map-geometry'
import { runCommittedTriggers } from '../desktop/status/status-triggers'
import type { RoomSync } from '../desktop/state/room-sync'

const SAMPLE_IMG = 'avatar-circle:data:image/webp;base64,UklGRg=='

function makeSync(submit = vi.fn(() => true)): RoomSync {
  return {
    options: { roomId: 'room-multi-test' },
    getState: () => ({ save: 'idle', reason: null }),
    submit,
    sendVfxPlay: vi.fn(),
    subscribeVfx: vi.fn(() => () => undefined),
    mapFailures: vi.fn(() => new Map()),
    clearMapFailure: vi.fn(),
    ui: { setNotice: vi.fn() },
  } as unknown as RoomSync
}

function makeCharacter(name: string, avatar?: string): CharacterSummary {
  return {
    name,
    ruleSetId: 'daggerheart',
    generation: 1,
    position: 0,
    resources: { hope: 2, hopeMax: 6, hp: [false, false], stress: [false, false], armor: [false, false] },
    level: '2',
    profession: '游侠',
    evasion: '12',
    armorValue: '2',
    minorThreshold: '6',
    majorThreshold: '12',
    attributes: { agility: '2', strength: '1', finesse: '1', instinct: '1', presence: '0', knowledge: '0' },
    primaryWeaponName: '长弓',
    primaryWeaponTrait: '敏捷',
    primaryWeaponRange: '远距离',
    primaryWeaponDamage: '1d8',
    secondaryWeaponName: null,
    secondaryWeaponTrait: null,
    secondaryWeaponRange: null,
    secondaryWeaponDamage: null,
    ...(avatar ? { avatar } : {}),
  }
}

describe('multi-map sidebar, token library, and GM two-level binding', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    HTMLDialogElement.prototype.showModal = function () { this.open = true }
    HTMLDialogElement.prototype.close = function () { this.open = false }
  })

  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
  })

  it('renders left map sidebar with max-5 cap for GM and read-only view for PL', async () => {
    const submit = vi.fn(() => true)
    const maps: RoomMapEntry[] = Array.from({ length: 5 }, (_, idx) => ({
      id: `m-${idx + 1}`,
      name: `地图 ${idx + 1}`,
      tokens: [],
      strokes: [],
      groundVfx: [],
      spotlightTokenId: null,
    }))
    const map: RoomMap = { tokens: [], strokes: [], groundVfx: [] }

    await act(async () => {
      root.render(
        <MapPanel
          map={map}
          maps={maps}
          activeMapId="m-1"
          sync={makeSync(submit)}
          pending={[]}
          connected
          onClose={vi.fn()}
          automation={normalizeRoomAutomation({ mapEnabled: true })}
          isGm={true}
          enemyHand={[]}
          characters={[]}
          onMapAttack={vi.fn()}
        />,
      )
    })

    // Floating map drawer starts collapsed so the canvas is unobstructed; GM header switcher replaces plain title
    expect(container.querySelector('.room-map-sidebar')).toBeNull()
    const headerLeft = container.querySelector('.room-map-header-left')
    const switcherBtn = headerLeft?.querySelector('.room-map-switcher-trigger') as HTMLButtonElement | null
    expect(switcherBtn?.textContent).toContain('地图 · 地图 1')
    expect(switcherBtn?.textContent).toContain('(5/5)')
    expect(container.querySelector('.room-map-tools .room-map-switcher-trigger')).toBeNull()
    await act(async () => { switcherBtn?.click() })

    const sidebar = container.querySelector('.room-map-sidebar')
    expect(sidebar).toBeTruthy()
    expect(sidebar?.textContent).toContain('地图列表 (5/5)')
    const createBtn = sidebar?.querySelector('.room-map-sidebar-create-btn') as HTMLButtonElement | null
    expect(createBtn?.disabled).toBe(true)
    expect(createBtn?.textContent).toContain('已达上限 (5/5)')

    // GM clicks map 2 -> submits map.switch
    const map2Btn = Array.from(sidebar?.querySelectorAll('.room-map-sidebar-name-btn') ?? []).find(b => b.textContent?.includes('地图 2')) as HTMLButtonElement | undefined
    await act(async () => { map2Btn?.click() })
    expect(submit).toHaveBeenCalledWith({ type: 'map.switch', id: 'm-2' })

    // Overlay icon button sits to the left of rename button in sidebar and opens overlay upload menu
    const overlayBtn = sidebar?.querySelector('button[aria-label="覆盖地图 地图 1"]') as HTMLButtonElement | null
    const renameBtn = sidebar?.querySelector('button[aria-label="重命名 地图 1"]') as HTMLButtonElement | null
    expect(overlayBtn).toBeTruthy()
    expect(renameBtn).toBeTruthy()
    expect(overlayBtn!.compareDocumentPosition(renameBtn!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await act(async () => { overlayBtn?.click() })
    expect(container.querySelector('.room-map-overlay-menu')).toBeTruthy()

    // Brush toolbar has 5 pen color swatches and a width <select> dropdown (细/中/粗)
    const penSwatches = container.querySelectorAll('.room-map-brush .room-map-color-swatch')
    expect(penSwatches).toHaveLength(5)
    const widthSelect = container.querySelector('select[aria-label="画笔粗细"]') as HTMLSelectElement | null
    expect(widthSelect).toBeTruthy()
    expect(Array.from(widthSelect!.options).map(o => o.text)).toEqual(['细', '中', '粗'])

    // Token 库 button sits to the left of 最小化 in the map header window actions
    const headerActions = container.querySelector('.room-map-window-actions')
    const tokenLibTrigger = headerActions?.querySelector('.room-map-library-trigger')
    const minimizeBtn = Array.from(headerActions?.querySelectorAll('button') ?? []).find(b => b.textContent?.trim() === '最小化')
    expect(tokenLibTrigger).toBeTruthy()
    expect(minimizeBtn).toBeTruthy()
    expect(tokenLibTrigger!.compareDocumentPosition(minimizeBtn!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // Close and re-open floating drawer via close button and header switcher
    const closeBtn = sidebar?.querySelector('button[aria-label="关闭地图列表"]') as HTMLButtonElement | null
    await act(async () => { closeBtn?.click() })
    expect(container.querySelector('.room-map-sidebar')).toBeNull()
    await act(async () => { switcherBtn?.click() })
    expect(container.querySelector('.room-map-sidebar')).toBeTruthy()

    // PL sees plain text heading with no map switcher button and no map drawer
    await act(async () => {
      root.render(
        <MapPanel
          map={map}
          maps={maps}
          activeMapId="m-1"
          sync={makeSync(submit)}
          pending={[]}
          connected
          onClose={vi.fn()}
          automation={normalizeRoomAutomation({ mapEnabled: true })}
          isGm={false}
          canEditOverlay={false}
          enemyHand={[]}
          characters={[]}
          onMapAttack={vi.fn()}
        />,
      )
    })
    expect(container.querySelector('.room-map-switcher-trigger')).toBeNull()
    expect(container.querySelector('.room-map-sidebar')).toBeNull()
    expect(container.querySelector('#room-map-heading')?.textContent).toBe('地图 1')
  })

  it('shows 3 tabs for GM vs 1 tab for PL, exposes character portraits, auto-numbers 2A, and auto-binds PL tokens', async () => {
    const submit = vi.fn(() => true)
    const assets: RoomTokenAsset[] = [
      { id: 'a-p1', name: '游侠图', category: 'player', image: SAMPLE_IMG, createdAt: 1, createdBy: 'pl-1' },
      { id: 'a-e1', name: '哥布林', category: 'enemy', image: SAMPLE_IMG, createdAt: 2, createdBy: 'gm-1' },
      { id: 'a-n1', name: '酒馆老板', category: 'npc', image: SAMPLE_IMG, createdAt: 3, createdBy: 'gm-1' },
    ]
    const characters = [makeCharacter('阿岚', 'data:image/webp;base64,UklGRg==')]
    const map: RoomMap = {
      tokens: [{ id: 'existing-1', image: 'dragon', name: '哥布林', labelColor: '#263950', x: 12, y: 15 }],
      strokes: [],
      groundVfx: [],
    }

    // 1. GM opens Token Library
    await act(async () => {
      root.render(
        <MapPanel
          map={map}
          tokenLibrary={assets}
          sync={makeSync(submit)}
          pending={[]}
          connected
          onClose={vi.fn()}
          automation={normalizeRoomAutomation({ mapEnabled: true })}
          isGm={true}
          enemyHand={[]}
          characters={characters}
          onMapAttack={vi.fn()}
        />,
      )
    })

    const libraryBtn = Array.from(container.querySelectorAll('button')).find(btn => btn.textContent?.trim() === 'Token 库')
    expect(libraryBtn).toBeTruthy()
    await act(async () => { libraryBtn?.click() })

    const tabs = Array.from(container.querySelectorAll('[role="tab"]')).map(el => el.textContent?.trim())
    expect(tabs).toEqual(['玩家', '敌人', 'NPC'])
    // Clicking 上传图片 opens the reused AvatarUpload cropper UI
    const uploadToggle = Array.from(container.querySelectorAll('button')).find(btn => btn.textContent?.trim() === '上传图片') as HTMLButtonElement | undefined
    expect(uploadToggle).toBeTruthy()
    await act(async () => { uploadToggle?.click() })
    expect(container.querySelector('.room-map-token-library-cropper .room-map-avatar')).toBeTruthy()
    // Character portrait virtual item appears automatically
    expect(container.textContent).toContain('角色头像')
    expect(container.textContent).toContain('阿岚')

    // Switch to 敌人 tab and place 哥布林 -> auto-numbered 哥布林 #2
    const enemyTab = Array.from(container.querySelectorAll('[role="tab"]')).find(el => el.textContent?.trim() === '敌人') as HTMLButtonElement | undefined
    await act(async () => { enemyTab?.click() })
    const placeGoblin = container.querySelector('button[aria-label="放置 哥布林"]') as HTMLButtonElement | null
    await act(async () => { placeGoblin?.click() })
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      type: 'map.token.create',
      token: expect.objectContaining({
        name: '哥布林 #2',
        assetId: 'a-e1',
      }),
    }))

    // 2. PL sees only 玩家 tab and clicking + auto-binds to PL's seat character
    submit.mockClear()
    await act(async () => {
      root.render(
        <MapPanel
          map={map}
          tokenLibrary={[assets[0]]}
          sync={makeSync(submit)}
          pending={[]}
          connected
          onClose={vi.fn()}
          automation={normalizeRoomAutomation({ mapEnabled: true })}
          isGm={false}
          myBoundCharacterName="阿岚"
          enemyHand={[]}
          characters={characters}
          onMapAttack={vi.fn()}
        />,
      )
    })

    const plTabs = Array.from(container.querySelectorAll('[role="tab"]')).map(el => el.textContent?.trim())
    expect(plTabs).toEqual(['玩家'])
    const placePlayer = container.querySelector('button[aria-label="放置 游侠图"]') as HTMLButtonElement | null
    await act(async () => { placePlayer?.click() })
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      type: 'map.token.create',
      token: expect.objectContaining({
        name: '游侠图',
        assetId: 'a-p1',
        binding: { kind: 'character', characterName: '阿岚' },
      }),
    }))
  })

  it('supports GM two-level 绑定 (敌人/玩家) and 解绑 to pure NPC in MapTokenEditor', async () => {
    const save = vi.fn(() => true)
    const token: MapToken = { id: 'tok-1', image: 'warrior', name: '守卫', labelColor: '#263950', x: 5, y: 5 }
    const enemies: RoomEnemyTemplate[] = [{
      id: 'en-1',
      name: '深渊领主',
      tier: 2,
      enemyType: 'solo',
      difficulty: 15,
      majorThreshold: 12,
      severeThreshold: 24,
      hpMax: 8,
      stressMax: 4,
      attackModifier: 3,
      attackWeapon: '裂地斩',
      attackRange: '近战',
      damageFormula: '2d8+3',
      features: [],
      createdAt: 1,
    }]
    const characters = [makeCharacter('阿岚')]

    await act(async () => {
      root.render(
        <MapTokenEditor
          token={token}
          save={save}
          remove={vi.fn()}
          rangeIndex={0}
          onRangeChange={vi.fn()}
          actionEditorEnabled={false}
          isGm={true}
          enemyHand={[]}
          enemies={enemies}
          characters={characters}
          tokenStatuses={[]}
        />,
      )
    })

    // Click 绑定 -> bind to 敌人
    const bindBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '绑定')
    expect(bindBtn).toBeTruthy()
    await act(async () => { bindBtn?.click() })
    const enemyBtn = Array.from(container.querySelectorAll('.room-map-binding-list button')).find(b => b.textContent?.trim() === '深渊领主') as HTMLButtonElement | undefined
    expect(enemyBtn).toBeTruthy()
    await act(async () => { enemyBtn?.click() })
    expect(save).toHaveBeenCalledWith({
      binding: { kind: 'enemy', enemyId: 'en-1', enemyName: '深渊领主' },
      enemyStatus: {
        hpMarked: 0,
        hpMax: 8,
        stressMarked: 0,
        stressMax: 4,
        difficulty: 15,
        majorThreshold: 12,
        severeThreshold: 24,
        attackModifier: 3,
      },
    })

    // Switch to 玩家 tab and bind to 阿岚
    save.mockClear()
    await act(async () => { bindBtn?.click() })
    const playerTab = Array.from(container.querySelectorAll('.room-map-binding-tabs button')).find(b => b.textContent?.trim() === '玩家') as HTMLButtonElement | undefined
    await act(async () => { playerTab?.click() })
    const charBtn = Array.from(container.querySelectorAll('.room-map-binding-list button')).find(b => b.textContent?.trim() === '阿岚') as HTMLButtonElement | undefined
    await act(async () => { charBtn?.click() })
    expect(save).toHaveBeenCalledWith({
      binding: { kind: 'character', characterName: '阿岚' },
      enemyStatus: null,
    })

    // Re-render bound token -> click 解绑 turns token into pure NPC
    save.mockClear()
    await act(async () => {
      root.render(
        <MapTokenEditor
          token={{ ...token, binding: { kind: 'character', characterName: '阿岚' } }}
          save={save}
          remove={vi.fn()}
          rangeIndex={0}
          onRangeChange={vi.fn()}
          actionEditorEnabled={false}
          isGm={true}
          enemyHand={[]}
          enemies={enemies}
          characters={characters}
          tokenStatuses={[]}
        />,
      )
    })
    const unbindBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '解绑')
    expect(unbindBtn).toBeTruthy()
    await act(async () => { unbindBtn?.click() })
    expect(save).toHaveBeenCalledWith({ binding: null, enemyStatus: null })
  })

  it('runs all old-map scene_end triggers (including enemy fear triggers) while dropping map token writes to the new map', async () => {
    const submit = vi.fn<(cmd: unknown) => boolean>(() => true)
    const previous: RoomV2Model = {
      protocolVersion: 2,
      roomId: 'r1',
      name: '测试',
      inviteCode: 'ABC123',
      expiresAt: '9999-12-31T00:00:00Z',
      seq: 1,
      members: [],
      characters: [makeCharacter('阿岚')],
      fear: { value: 2, max: 12 },
      automation: normalizeRoomAutomation({ statusAutomationEnabled: true }),
      clocks: [],
      dice: [],
      xCard: { active: false, updatedAt: null },
      sceneActive: true,
      map: {
        tokens: [
          {
            id: 'old-goblin',
            image: 'dragon',
            name: '旧图哥布林',
            labelColor: '#263950',
            x: 2,
            y: 2,
            binding: { kind: 'enemy', enemyId: 'en-shared', enemyName: '哥布林' },
            enemyStatus: { hpMarked: 1, hpMax: 5, stressMarked: 0, stressMax: 3 },
          },
        ],
        strokes: [],
        groundVfx: [],
      },
      statuses: [
        {
          id: 'st-1',
          statusId: 'custom_scene_end',
          actorKey: 'pc:阿岚',
          label: '场景结束祝福',
          polarity: 'buff',
          stacks: 1,
          expiresOn: 'manual',
          visibility: 'public',
          createdAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 'st-enemy',
          statusId: 'enemy_scene_end_fear',
          actorKey: 'enemy:en-shared',
          label: '旧图敌人遗言',
          polarity: 'buff',
          stacks: 1,
          expiresOn: 'manual',
          visibility: 'public',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      statusDefs: [
        {
          id: 'custom_scene_end',
          name: '场景结束祝福',
          polarity: 'buff',
          clearOn: 'manual',
          modifiers: [],
          triggers: [{
            id: 'tr-1',
            triggerMode: 'event',
            when: 'scene_end',
            blocks: [{ id: 'b-1', kind: 'modify_resource', target: 'self', resource: 'hope', mode: 'add', amount: 1 }],
          }],
        },
        {
          id: 'enemy_scene_end_fear',
          name: '旧图敌人遗言',
          polarity: 'buff',
          clearOn: 'manual',
          modifiers: [],
          triggers: [{
            id: 'tr-en',
            triggerMode: 'event',
            when: 'scene_end',
            blocks: [
              { id: 'b-en-fear', kind: 'modify_resource', target: 'self', resource: 'fear', mode: 'add', amount: 1 },
              { id: 'b-en-hp', kind: 'modify_resource', target: 'self', resource: 'hp', mode: 'mark', amount: 1 },
            ],
          }],
        },
      ],
    }
    await runCommittedTriggers(
      previous,
      {
        type: 'map.switched',
        seq: 2,
        requestId: 'req-sw',
        activeMapId: 'm2',
        map: {
          tokens: [{
            id: 'new-goblin',
            image: 'dragon',
            name: '新图哥布林',
            labelColor: '#263950',
            x: 10,
            y: 10,
            binding: { kind: 'enemy', enemyId: 'en-shared', enemyName: '哥布林' },
            enemyStatus: { hpMarked: 0, hpMax: 5, stressMarked: 0, stressMax: 3 },
          }],
          strokes: [],
          groundVfx: [],
        },
        spotlightTokenId: null,
        sceneActive: false,
        sceneEnded: true,
        statusExecutor: 'all',
      },
      { submit } as unknown as Parameters<typeof runCommittedTriggers>[2],
    )
    const flattened = submit.mock.calls.flatMap(args => {
      const cmd = args[0] as { type: string; commands?: Array<{ type: string }> }
      return cmd.type === 'room.batch' && Array.isArray(cmd.commands) ? cmd.commands : [cmd]
    })
    expect(flattened.some(cmd => cmd.type === 'character.adjustHope')).toBe(true)
    expect(flattened.some(cmd => cmd.type === 'room.adjustFear')).toBe(true)
    expect(flattened.some(cmd => cmd.type === 'map.token.update')).toBe(false)
  })

  it('maps overlay zoom slider symmetrically with 100% centered at t=0.5 (25%..400%)', () => {
    expect(overlaySliderFromZoom(1)).toBeCloseTo(0.5, 5)
    expect(overlayZoomFromSlider(0.5)).toBeCloseTo(1, 5)
    expect(overlayZoomFromSlider(0)).toBeCloseTo(0.25, 5)
    expect(overlayZoomFromSlider(1)).toBeCloseTo(4, 5)
    expect(overlayZoomFromSlider(0.25)).toBeCloseTo(0.5, 5)
    expect(overlayZoomFromSlider(0.75)).toBeCloseTo(2, 5)
  })
})
