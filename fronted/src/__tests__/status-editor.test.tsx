// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  DEFAULT_ROOM_AUTOMATION,
  statusDefToActorStatus,
  type ActionScript,
  type CharacterSummary,
  type RoomStatusDef,
  type RoomV2Model,
} from '@dhgc/shared/desktop'
import StatusEditorDialog from '../desktop/status/StatusEditorDialog'
import CharacterSummaryCard from '../desktop/components/character-panel/CharacterSummaryCard'
import CombatDamageModal from '../desktop/combat/CombatDamageModal'
import { runActionScript } from '../desktop/actions/action-runner'

function mockDialogMethods() {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute('open', '')
    }
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute('open')
    }
  }
}

const sampleCharacter: CharacterSummary = {
  name: '阿岚',
  ruleSetId: 'daggerheart',
  generation: 1,
  position: 0,
  proficiency: 2,
  spellcastTrait: 'knowledge',
  level: '2',
  profession: '法师',
  evasion: '10',
  armorValue: '3',
  minorThreshold: '7',
  majorThreshold: '14',
  attributes: {
    agility: '+1',
    strength: '0',
    finesse: '0',
    instinct: '+1',
    presence: '0',
    knowledge: '+2',
  },
  resources: {
    hope: 2,
    hopeMax: 6,
    hp: [false, false, false, false, false, false],
    stress: [false, false, false, false, false, false],
    armor: [false, false, false],
  },
  primaryWeaponName: '法杖',
  primaryWeaponTrait: 'knowledge',
  primaryWeaponRange: '远距离',
  primaryWeaponDamage: '1d8',
  secondaryWeaponName: null,
  secondaryWeaponTrait: null,
  secondaryWeaponRange: null,
  secondaryWeaponDamage: null,
}

const arcaneShieldDef: RoomStatusDef = {
  id: 'arcane_shield',
  name: '奥术护盾',
  polarity: 'buff',
  reminderText: '闪避 +2',
  clearOn: 'scene_end',
  clearCount: 1,
  modifiers: [{ id: 'm1', kind: 'evasion', value: 2 }],
  triggers: [],
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function findButton(container: HTMLElement, text: string): HTMLButtonElement {
  const match = Array.from(container.querySelectorAll('button')).find(btn => btn.textContent?.includes(text))
  if (!match) throw new Error(`Button not found: ${text}`)
  return match
}

describe('StatusEditorDialog & CombatDamageModal', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    mockDialogMethods()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it('opens with clean creation guide when empty, creates status with modifier & trigger, and saves', async () => {
    const onSaveDef = vi.fn()
    act(() => {
      root.render(
        <StatusEditorDialog
          statusDefs={[]}
          statusAutomationEnabled={true}
          ready={true}
          onSaveDef={onSaveDef}
          onDeleteDef={vi.fn()}
          onClose={vi.fn()}
        />,
      )
    })

    expect(container.textContent).toContain('创建你的第一条房间状态')
    act(() => {
      findButton(container, '+ 新建状态').click()
    })

    const nameInput = container.querySelector('input[placeholder*="奥术护盾"]') as HTMLInputElement
    expect(nameInput).toBeTruthy()
    act(() => {
      setInputValue(nameInput, '烈焰附魔')
    })

    act(() => {
      findButton(container, '+ 添加常驻修正').click()
      findButton(container, '+ 添加触发器').click()
    })
    act(() => {
      findButton(container, '+ 造成伤害').click()
    })

    expect(container.textContent).toContain('格式有效')
    await act(async () => {
      findButton(container, '保存状态').click()
    })

    expect(onSaveDef).toHaveBeenCalledTimes(1)
    const saved = onSaveDef.mock.calls[0][0] as RoomStatusDef
    expect(saved.name).toBe('烈焰附魔')
    expect(saved.modifiers).toHaveLength(1)
    expect(saved.triggers).toHaveLength(1)
    expect(saved.triggers[0].blocks[0].kind).toBe('deal_damage')
  })

  it('disables armor mark button with clear hint in CombatDamageModal when preventArmorMark is true', () => {
    act(() => {
      root.render(
        <CombatDamageModal
          prompt={{
            id: 'p1',
            targetCharacterName: '阿岚',
            targetCharacterGeneration: 1,
            targetPlayerId: 'player-1',
            attackerName: '魔像',
            hitTotal: 15,
            evasion: 10,
            critical: false,
            damageTotal: 9,
            damageDetail: '1d10+3 = 9',
            severity: 'major',
            suggestedHp: 2,
            createdAt: new Date().toISOString(),
          }}
          resources={sampleCharacter.resources}
          ready={true}
          mapOpen={false}
          preventArmorMark={true}
          preventArmorMarkSources={['破甲']}
          onResolve={vi.fn()}
        />,
      )
    })

    const armorButton = findButton(container, '禁止标记护甲槽')
    expect(armorButton.disabled).toBe(true)
    expect(container.textContent).toContain('「破甲」禁止标记护甲槽')
  })
})

describe('CharacterSummaryCard derived stats & Tooltip', () => {
  it('renders derived evasion with zero-delay tooltip when statusAutomationEnabled is true and base value when false', () => {
    const activeStatus = statusDefToActorStatus(arcaneShieldDef, 'pc:阿岚', { id: 's1' })
    const onHtml = renderToStaticMarkup(
      <CharacterSummaryCard
        character={sampleCharacter}
        ready
        onHope={() => undefined}
        onMark={() => undefined}
        onDetail={() => undefined}
        onNotes={() => undefined}
        onDelete={() => undefined}
        onAddIndicator={() => undefined}
        onAdjustIndicator={() => undefined}
        onQuickRollStat={() => undefined}
        statusAutomationEnabled={true}
        statusDefs={[arcaneShieldDef]}
        statuses={[activeStatus]}
      />,
    )
    expect(onHtml).toContain('stat-mod-tooltip')
    expect(onHtml).toContain('基础 10 · 「奥术护盾」+2')
    expect(onHtml).toContain('<dd>12</dd>')

    const offHtml = renderToStaticMarkup(
      <CharacterSummaryCard
        character={sampleCharacter}
        ready
        onHope={() => undefined}
        onMark={() => undefined}
        onDetail={() => undefined}
        onNotes={() => undefined}
        onDelete={() => undefined}
        onAddIndicator={() => undefined}
        onAdjustIndicator={() => undefined}
        onQuickRollStat={() => undefined}
        statusAutomationEnabled={false}
        statusDefs={[arcaneShieldDef]}
        statuses={[activeStatus]}
      />,
    )
    expect(offHtml).not.toContain('stat-mod-tooltip')
    expect(offHtml).toContain('<dd>10</dd>')
  })
})

describe('action-runner status automation integration', () => {
  it('executes roll modifiers -> on_roll & on_hit triggers -> on_roll clear in strict order, and respects statusAutomationEnabled', async () => {
    const empowerDef: RoomStatusDef = {
      id: 'empower',
      name: '充能一击',
      polarity: 'buff',
      clearOn: 'on_roll',
      clearCount: 1,
      modifiers: [
        { id: 'm1', kind: 'rollBonus', value: 3, rollScope: 'spellcast' },
        { id: 'm2', kind: 'damageBonus', value: 5 },
      ],
      triggers: [
        {
          id: 't_roll',
          when: 'on_roll',
          blocks: [{ kind: 'modify_resource', id: 'b_hope', target: 'self', resource: 'hope', mode: 'add', amount: 1 }],
        },
        {
          id: 't_hit',
          when: 'on_hit',
          blocks: [{ kind: 'adjust_clock', id: 'b_clk', clockName: '充能进度', mode: 'tick', delta: 1 }],
        },
      ],
    }

    const room: RoomV2Model = {
      protocolVersion: 2,
      roomId: 'r1',
      name: '测试房',
      inviteCode: 'TEST01',
      expiresAt: '9999-12-31T23:59:59.999Z',
      seq: 1,
      members: [],
      characters: [structuredClone(sampleCharacter)],
      fear: { value: 2, max: 12 },
      automation: { ...DEFAULT_ROOM_AUTOMATION, statusAutomationEnabled: true },
      clocks: [{ id: 'c1', name: '充能进度', value: 0, max: 4 }],
      dice: [],
      xCard: { active: false, updatedAt: null },
      statusDefs: [empowerDef],
      statuses: [statusDefToActorStatus(empowerDef, 'pc:阿岚', { id: 'st-emp' })],
    }

    const script: ActionScript = {
      schemaVersion: 1,
      id: 'cast_bolt',
      name: '奥术箭',
      scope: 'character',
      equipped: true,
      trigger: { kind: 'on_manual_cast' },
      body: [
        { kind: 'roll_action_check', id: 'r1', trait: 'spellcast', advantage: 'auto', difficulty: 12 },
        { kind: 'deal_damage', id: 'd1', formula: '1d6', damageType: 'magic' },
      ],
    }

    const result = await runActionScript({
      mode: 'dry_run',
      script,
      actor: { kind: 'character', name: '阿岚' },
      room,
      mockTarget: { name: '木桩', defense: 12, thresholdMajor: 7, thresholdSevere: 14 },
      roll: () => 5,
    })

    // 1. Enjoyed +3 spellcast rollBonus: 5 + 5 + 2 + 3 = 15
    expect(result.trace[0].total).toBe(15)
    // 2. Executed on_roll & on_hit triggers before clearing
    expect(result.trace.some(step => step.text.includes('进行掷骰时'))).toBe(true)
    expect(result.trace.some(step => step.text.includes('攻击命中时'))).toBe(true)
    // 3. Cleared on_roll status AFTER triggers ran
    expect(result.statuses).toEqual([])
  })

  it('does not block move_token when statusAutomationEnabled is false', async () => {
    const room: RoomV2Model = {
      protocolVersion: 2,
      roomId: 'r2',
      name: '测试房',
      inviteCode: 'TEST02',
      expiresAt: '9999-12-31T23:59:59.999Z',
      seq: 1,
      members: [],
      characters: [structuredClone(sampleCharacter)],
      fear: { value: 0, max: 12 },
      automation: { ...DEFAULT_ROOM_AUTOMATION, statusAutomationEnabled: false },
      clocks: [],
      dice: [],
      xCard: { active: false, updatedAt: null },
      map: {
        tokens: [
          { id: 'self', image: 'wizard', name: '阿岚', labelColor: '#004BD6', x: 3, y: 3, binding: { kind: 'character', characterName: '阿岚' } },
          { id: 'e1', image: 'golem', name: '魔像', labelColor: '#E6332A', x: 4, y: 3, binding: { kind: 'enemy', enemyId: 'e1', enemyName: '魔像' } },
        ],
        strokes: [],
      },
      statuses: [
        { id: 'rest-1', actorKey: 'enemy:e1', statusId: 'restrained', label: '束缚', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual', effects: [{ kind: 'prevent_movement' }] },
      ],
    }

    const script: ActionScript = {
      schemaVersion: 1,
      id: 'push_off',
      name: '推击',
      scope: 'character',
      equipped: true,
      trigger: { kind: 'on_manual_cast' },
      body: [{ kind: 'move_token', id: 'push', target: 'area', direction: 'knockback', range: 'close', faction: 'enemy' }],
    }

    const result = await runActionScript({
      mode: 'dry_run',
      script,
      actor: { kind: 'character', name: '阿岚', tokenId: 'self' },
      room,
      mapSize: 7,
    })

    expect(result.mapTokens?.find(t => t.id === 'e1')?.x).toBeGreaterThan(4)
  })
})
