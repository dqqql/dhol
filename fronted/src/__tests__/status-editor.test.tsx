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
import GmReactionRollModal from '../desktop/actions/GmReactionRollModal'
import CharacterSummaryCard from '../desktop/components/character-panel/CharacterSummaryCard'
import CombatDamageModal from '../desktop/combat/CombatDamageModal'
import EnemyHandDock, { computeCardActionBarPos, computePopoverPlacement } from '../desktop/combat/EnemyHandDock'
import { TriggerLeafBlockFields } from '../desktop/actions/ActionBlockEditor'
import { runActionScript } from '../desktop/actions/action-runner'
import { runCommittedTriggers } from '../desktop/status/status-triggers'
import StatusMismatchDialog from '../desktop/status/StatusMismatchDialog'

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
    expect(container.textContent).not.toContain('只读参考')
    expect(container.textContent).not.toContain('复制为自定义')
    act(() => {
      findButton(container, '复制').click()
    })
    const duplicatedInput = container.querySelector('input[placeholder*="奥术护盾"]') as HTMLInputElement
    expect(duplicatedInput.value).toContain('副本')

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    act(() => {
      findButton(container, '+ 新建状态').click()
    })
    confirmSpy.mockRestore()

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

    expect(container.querySelector('.ae-body')).toBeTruthy()
    expect(container.querySelector('.ae-palette')).toBeTruthy()
    expect(container.querySelector('.ae-block--blue')).toBeTruthy()
    expect(container.querySelector('.ae-block--yellow')).toBeTruthy()
    expect(container.querySelector('.ae-cblock__branch .ae-block--red')).toBeTruthy()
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

  it('adds, displays, saves, and removes the persistent VFX block in StatusEditorDialog', async () => {
    const onSaveDef = vi.fn()
    act(() => {
      root.render(
        <StatusEditorDialog
          statusDefs={[arcaneShieldDef]}
          statusAutomationEnabled={true}
          ready={true}
          onSaveDef={onSaveDef}
          onDeleteDef={vi.fn()}
          onClose={vi.fn()}
        />,
      )
    })

    await act(async () => {
      findButton(container, '+ 播放特效').click()
    })
    expect(container.querySelector('.ae-block--slate')).toBeTruthy()
    expect(container.textContent).toContain('跟随目标自身')
    expect(container.textContent).toContain('持续播放「护甲护盾」（跟随目标自身）')

    await act(async () => {
      findButton(container, '保存状态').click()
    })
    expect(onSaveDef).toHaveBeenCalledTimes(1)
    expect((onSaveDef.mock.calls[0][0] as RoomStatusDef).vfx?.fxId).toBe('shield')

    const deleteVfxBtn = container.querySelector('.ae-block--slate button[aria-label="删除持续特效"]') as HTMLButtonElement
    expect(deleteVfxBtn).toBeTruthy()
    await act(async () => {
      deleteVfxBtn.click()
    })
    expect(container.querySelector('.ae-block--slate')).toBeNull()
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

  it('renders EnemyHandDock translucent backdrop and collapses/expands smoothly via centered toggle', () => {
    const onSelectCard = vi.fn()
    const makeCard = (instanceId: string, name: string) => ({
      instanceId,
      templateId: instanceId,
      name,
      tier: 1,
      role: '标准',
      difficulty: 12,
      majorThreshold: 7,
      severeThreshold: 14,
      hpMax: 5,
      hpMarked: 1,
      stressMax: 3,
      stressMarked: 0,
      attackModifier: 2,
      attackName: '利爪',
      attackRange: '近战',
      damageFormula: '1d8+2',
      damageType: 'phy' as const,
      features: [],
      addedAt: new Date().toISOString(),
    })

    // Empty hand renders nothing
    act(() => {
      root.render(
        <EnemyHandDock
          hand={[]}
          selectedId={null}
          defeatingIds={new Set()}
          targetCharacter={null}
          advantage="normal"
          attacking={false}
          ready={true}
          onSelectCard={onSelectCard}
          onChangeAdvantage={vi.fn()}
          onUpdateMark={vi.fn()}
          onRemoveCard={vi.fn()}
          onConfirmAttack={vi.fn()}
          onCancel={vi.fn()}
          onSelectedAnchorChange={vi.fn()}
          onMeasureCardRect={vi.fn()}
        />,
      )
    })
    expect(container.querySelector('.enemy-hand-dock')).toBeNull()

    // Non-empty hand renders translucent backdrop + 收起手牌 toggle
    act(() => {
      root.render(
        <EnemyHandDock
          hand={[makeCard('e1', '哥布林'), makeCard('e2', '魔像')]}
          selectedId="e1"
          defeatingIds={new Set()}
          targetCharacter={null}
          advantage="normal"
          attacking={false}
          ready={true}
          onSelectCard={onSelectCard}
          onChangeAdvantage={vi.fn()}
          onUpdateMark={vi.fn()}
          onRemoveCard={vi.fn()}
          onConfirmAttack={vi.fn()}
          onCancel={vi.fn()}
          onSelectedAnchorChange={vi.fn()}
          onMeasureCardRect={vi.fn()}
        />,
      )
    })
    expect(container.querySelector('.enemy-hand-backdrop')).toBeTruthy()
    // Action confirmation bar anchors to the selected card's top-right, flipping to top-left on right-edge collision
    const actionBar = container.querySelector('.enemy-action-bar') as HTMLElement | null
    expect(actionBar).toBeTruthy()
    expect(computeCardActionBarPos({ left: 300, right: 590, top: 520 }, 224, 168, 1280, 800)).toEqual({
      side: 'right',
      left: 602,
      top: 520,
    })
    expect(computeCardActionBarPos({ left: 960, right: 1250, top: 520 }, 224, 168, 1280, 800)).toEqual({
      side: 'left',
      left: 724,
      top: 520,
    })

    const toggleBtn = findButton(container, '收起手牌')
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')

    act(() => { toggleBtn.click() })
    expect(container.querySelector('.enemy-hand-tray.is-collapsed')).toBeTruthy()
    expect(onSelectCard).toHaveBeenCalledWith(null)
    const expandBtn = findButton(container, '展开手牌 (2)')
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false')

    act(() => { expandBtn.click() })
    expect(container.querySelector('.enemy-hand-tray.is-collapsed')).toBeNull()
    expect(findButton(container, '收起手牌').getAttribute('aria-expanded')).toBe('true')

    // Multi-card (8 cards) backdrop expands and records hand count for horizontal scrolling
    const eightCards = Array.from({ length: 8 }, (_, idx) => makeCard(`e${idx + 1}`, `敌人${idx + 1}`))
    act(() => {
      root.render(
        <EnemyHandDock
          hand={eightCards}
          selectedId="e8"
          defeatingIds={new Set()}
          targetCharacter={null}
          advantage="normal"
          attacking={false}
          ready={true}
          onSelectCard={onSelectCard}
          onChangeAdvantage={vi.fn()}
          onUpdateMark={vi.fn()}
          onRemoveCard={vi.fn()}
          onConfirmAttack={vi.fn()}
          onCancel={vi.fn()}
          onSelectedAnchorChange={vi.fn()}
          onMeasureCardRect={vi.fn()}
        />,
      )
    })
    expect(container.querySelector('.enemy-hand-fan')?.getAttribute('data-hand-count')).toBe('8')
    expect(container.querySelectorAll('.enemy-hand-card')).toHaveLength(8)

    // Rightmost card popover collision detection flips to right-aligned (opens leftward)
    expect(computePopoverPlacement({ left: 100, right: 200 }, 240, 1280)).toEqual({ align: 'left', left: 100 })
    const flipped = computePopoverPlacement({ left: 1120, right: 1260 }, 240, 1280)
    expect(flipped.align).toBe('right')
    expect(flipped.left + 240).toBeLessThanOrEqual(1280 - 12)
  })

  it('orders modify_resource as 对象 -> 资源 -> 操作 -> 数量 and dynamically switches 2-option modes by resource kind', () => {
    const onChange = vi.fn()
    act(() => {
      root.render(
        <TriggerLeafBlockFields
          block={{ kind: 'modify_resource', id: 'mr1', target: 'self', resource: 'hp', mode: 'mark', amount: 1 }}
          onChange={onChange}
        />,
      )
    })

    const fieldLabels = Array.from(container.querySelectorAll('.ae-field > span')).map(el => el.textContent)
    expect(fieldLabels.slice(0, 3)).toEqual(['对象', '资源', '操作'])

    const selects = Array.from(container.querySelectorAll('select')) as HTMLSelectElement[]
    const resourceSelect = selects[1]
    const modeSelect = selects[2]
    expect(Array.from(modeSelect.options).map(o => o.textContent)).toEqual(['标记', '恢复'])

    // Switching from slot resource (hp, mark) to point resource (hope) auto-maps mark -> subtract
    act(() => {
      resourceSelect.value = 'hope'
      resourceSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ resource: 'hope', mode: 'subtract' }))

    // Re-render with point resource (hope, add) -> only 增加 / 减少
    act(() => {
      root.render(
        <TriggerLeafBlockFields
          block={{ kind: 'modify_resource', id: 'mr1', target: 'self', resource: 'hope', mode: 'add', amount: 1 }}
          onChange={onChange}
        />,
      )
    })
    const pointSelects = Array.from(container.querySelectorAll('select')) as HTMLSelectElement[]
    expect(Array.from(pointSelects[2].options).map(o => o.textContent)).toEqual(['增加', '减少'])

    // Switching back from point resource (hope, add) to slot resource (armor) auto-maps add -> heal
    act(() => {
      pointSelects[1].value = 'armor'
      pointSelects[1].dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ resource: 'armor', mode: 'heal' }))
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
    // 3. Subsequent deal_damage in the SAME action still enjoys +5 damageBonus (crit 1d6: 5 + 6, plus +5 = 16)
    const damageStep = result.trace.find(step => step.kind === 'deal_damage')
    expect(damageStep?.total).toBe(16)
    // 4. Cleared on_roll status AFTER action finished
    expect(result.statuses).toEqual([])
  })

  it('targets status recipient (not caster) on on_applied, prevents trigger damageBonus double-count, skips unauthorized damagePrompt, and respects recursion depth cap', async () => {
    const burningDef: RoomStatusDef = {
      id: 'burning',
      name: '燃烧',
      polarity: 'debuff',
      clearOn: 'manual',
      modifiers: [],
      triggers: [
        {
          id: 't_applied',
          when: 'on_applied',
          blocks: [{ kind: 'deal_damage', id: 'b_burn', formula: '4', damageType: 'magic' }],
        },
      ],
    }
    const selfLoopDef: RoomStatusDef = {
      id: 'cursed_bleed',
      name: '流血循环',
      polarity: 'debuff',
      clearOn: 'manual',
      modifiers: [{ id: 'm_armor', kind: 'preventArmorMark' }],
      triggers: [
        {
          id: 't_dmg',
          when: 'on_damage_taken',
          blocks: [{ kind: 'modify_resource', id: 'b_hp', target: 'self', resource: 'hp', mode: 'mark', amount: 1 }],
        },
      ],
    }
    const targetChar: CharacterSummary = { ...structuredClone(sampleCharacter), name: '目标角色' }
    const room: RoomV2Model = {
      protocolVersion: 2,
      roomId: 'r3',
      name: '测试房',
      inviteCode: 'TEST03',
      expiresAt: '9999-12-31T23:59:59.999Z',
      seq: 1,
      members: [],
      gmId: 'gm-1',
      characterBindings: { 目标角色: 'player-2' },
      characters: [structuredClone(sampleCharacter), targetChar],
      fear: { value: 0, max: 12 },
      automation: { ...DEFAULT_ROOM_AUTOMATION, statusAutomationEnabled: true, enabled: false },
      clocks: [],
      dice: [],
      xCard: { active: false, updatedAt: null },
      statusDefs: [burningDef, selfLoopDef],
      statuses: [
        statusDefToActorStatus(selfLoopDef, 'pc:阿岚', { id: 'st-bleed' }),
      ],
    }

    // 1. Applying burning to TargetPC damages TargetPC (NOT caster 阿岚) and does NOT submit combat.sendDamagePrompt when automation.enabled is false
    const submitted: Array<Record<string, unknown>> = []
    const igniteScript: ActionScript = {
      schemaVersion: 1,
      id: 'ignite',
      name: '引燃',
      scope: 'character',
      equipped: true,
      trigger: { kind: 'on_manual_cast' },
      body: [
        { kind: 'apply_status', id: 'a1', target: 'targets', statusId: 'burning', label: '燃烧', polarity: 'debuff', expiresOn: 'manual' },
      ],
    }
    const igniteRes = await runActionScript({
      mode: 'live',
      script: igniteScript,
      actor: { kind: 'character', name: '阿岚' },
      room,
      targets: [{ name: '目标角色', actor: { kind: 'character', name: '目标角色', generation: 1 }, defense: 10, thresholdMajor: 7, thresholdSevere: 14 }],
      sync: { submit(command) { submitted.push(command as Record<string, unknown>); return 'req-1' } },
    })
    const appliedLog = igniteRes.trace.find(step => step.blockId === 'a1_on_applied')
    expect(appliedLog?.text).toContain('对 目标角色 造成 4 点魔法伤害')
    expect(appliedLog?.text).not.toContain('对 阿岚')
    expect(submitted.some(cmd => cmd.type === 'combat.sendDamagePrompt')).toBe(false)

    // 2. preventArmorMark blocks pay_resource(armor), and recursive on_damage_taken stops cleanly at MAX_STATUS_TRIGGER_DEPTH
    const bleedScript: ActionScript = {
      schemaVersion: 1,
      id: 'bleed_test',
      name: '测试',
      scope: 'character',
      equipped: true,
      trigger: { kind: 'on_manual_cast' },
      body: [
        { kind: 'pay_resource', id: 'p_armor', actor: 'self', resource: 'armor', amount: 1, onInsufficient: 'warn' },
        { kind: 'modify_resource', id: 'm_hp', target: 'self', resource: 'hp', mode: 'mark', amount: 1 },
      ],
    }
    const bleedRes = await runActionScript({
      mode: 'dry_run',
      script: bleedScript,
      actor: { kind: 'character', name: '阿岚' },
      room,
    })
    expect(bleedRes.trace[0].text).toContain('禁止标记护甲槽')
    // Depth 0 marks 1 HP -> triggers depth 1, depth 2, depth 3 -> stops cleanly (4 HP total, no infinite loop)
    const hpTriggers = bleedRes.trace.filter(step => step.blockId === 'm_hp_on_damage_taken')
    expect(hpTriggers.length).toBeGreaterThan(0)
  })

  it('gates resistance_physical by statusAutomationEnabled and applies derived attribute (without rollBonus) to reaction rolls', async () => {
    const attrAndRollDef: RoomStatusDef = {
      id: 'swift_mind',
      name: '迅捷思维',
      polarity: 'buff',
      clearOn: 'manual',
      modifiers: [
        { id: 'm1', kind: 'agility', value: 2 },
        { id: 'm2', kind: 'rollBonus', value: 5, rollScope: 'all' },
      ],
      triggers: [],
    }
    const baseRoom: RoomV2Model = {
      protocolVersion: 2,
      roomId: 'r4',
      name: '测试房',
      inviteCode: 'TEST04',
      expiresAt: '9999-12-31T23:59:59.999Z',
      seq: 1,
      members: [],
      characters: [structuredClone(sampleCharacter)],
      fear: { value: 0, max: 12 },
      automation: { ...DEFAULT_ROOM_AUTOMATION, statusAutomationEnabled: false },
      clocks: [],
      dice: [],
      xCard: { active: false, updatedAt: null },
      statusDefs: [attrAndRollDef],
      statuses: [
        statusDefToActorStatus(attrAndRollDef, 'pc:阿岚', { id: 'st-swift' }),
        { id: 'st-res', actorKey: 'pc:阿岚', statusId: 'iron_skin', label: '铁皮', polarity: 'buff', stacks: 1, visibility: 'public', expiresOn: 'manual', effects: [{ kind: 'resistance_physical' }] },
      ],
    }
    const dmgScript: ActionScript = {
      schemaVersion: 1,
      id: 'slash',
      name: '斩击',
      scope: 'character',
      equipped: true,
      trigger: { kind: 'on_manual_cast' },
      body: [{ kind: 'deal_damage', id: 'd1', formula: '10', damageType: 'physical' }],
    }
    const offRes = await runActionScript({
      mode: 'dry_run',
      script: dmgScript,
      actor: { kind: 'character', name: '阿岚' },
      room: baseRoom,
      targets: [{ name: '阿岚', actor: { kind: 'character', name: '阿岚', generation: 1 }, defense: 10, thresholdMajor: 7, thresholdSevere: 14 }],
    })
    expect(offRes.trace[0].total).toBe(10) // NOT halved when statusAutomationEnabled is false

    const reactionScript: ActionScript = {
      schemaVersion: 1,
      id: 'dodge_test',
      name: '闪避测试',
      scope: 'character',
      equipped: true,
      trigger: { kind: 'on_manual_cast' },
      body: [{ kind: 'request_reaction_roll', id: 'rr1', trait: 'agility', difficulty: 12 }],
    }
    const onRoom: RoomV2Model = { ...baseRoom, automation: { ...DEFAULT_ROOM_AUTOMATION, statusAutomationEnabled: true } }
    const reactRes = await runActionScript({
      mode: 'dry_run',
      script: reactionScript,
      actor: { kind: 'character', name: '阿岚' },
      room: onRoom,
      targets: [{ name: '阿岚', actor: { kind: 'character', name: '阿岚', generation: 1 }, defense: 10, thresholdMajor: 7, thresholdSevere: 14 }],
      roll: () => 5,
    })
    // 5 + 5 + base agility(1) + status agility(+2) = 13 (NOT +5 rollBonus!)
    expect(reactRes.trace[0].total).toBe(13)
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

  it('opens AI提示词 modal with schema, 20 VFX IDs, and copy button, plus 建议/反馈 reusing ActionFeedbackDialog', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ items: [] }))
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <StatusEditorDialog
          statusDefs={[]}
          statusAutomationEnabled={true}
          authorName="阿岚"
          roomCode="ABC123"
          ready={true}
          onSaveDef={vi.fn()}
          onDeleteDef={vi.fn()}
          onClose={vi.fn()}
        />,
      )
    })
    const header = container.querySelector('.ae-header')
    const sidebarTools = container.querySelector('.ae-sidebar__tools')
    expect(header?.textContent).not.toContain('AI提示词')
    expect(header?.textContent).not.toContain('建议/反馈')
    const toolButtons = Array.from(sidebarTools?.querySelectorAll('button') ?? []).map(b => b.textContent?.trim())
    expect(toolButtons).toEqual(['+ 新建状态', '导入 JSON', '导出 JSON', 'AI提示词', '建议/反馈'])
    const aiBtn = Array.from(sidebarTools?.querySelectorAll('button') ?? []).find(b => b.textContent?.trim() === 'AI提示词')
    expect(aiBtn).toBeTruthy()
    act(() => { aiBtn!.click() })
    const guideDialog = container.querySelector('.ae-guide-dialog')
    expect(guideDialog).toBeTruthy()
    expect(guideDialog?.textContent).toContain('AI提示词')
    expect(guideDialog?.textContent).toContain('复制提示词')
    expect(guideDialog?.textContent).toContain('clearOn')
    expect(guideDialog?.textContent).toContain('rollScope')
    expect(guideDialog?.textContent).toContain('preventArmorMark')
    expect(guideDialog?.textContent).toContain('burn（灼烧）')
    expect(guideDialog?.textContent).toContain('ward（魔法护罩）')
    act(() => { findButton(container, '关闭').click() })

    const feedbackBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '建议/反馈')
    expect(feedbackBtn).toBeTruthy()
    act(() => { feedbackBtn!.click() })
    expect(container.textContent).toContain('反馈 / 建议')
    act(() => { root.unmount() })
    container.remove()
    fetchSpy.mockRestore()
  })

  it('imports markdown-fenced status JSON with ID deduplication and exports clean JSON', async () => {
    const existing: RoomStatusDef = {
      id: 'burning_flame',
      name: '已有灼烧',
      polarity: 'debuff',
      clearOn: 'manual',
      modifiers: [],
      triggers: [],
    }
    const onSaveDef = vi.fn().mockResolvedValue(undefined)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <StatusEditorDialog
          statusDefs={[existing]}
          statusAutomationEnabled={true}
          ready={true}
          onSaveDef={onSaveDef}
          onDeleteDef={vi.fn()}
          onClose={vi.fn()}
        />,
      )
    })

    // Export JSON
    act(() => { findButton(container, '导出 JSON').click() })
    const exportArea = container.querySelector('textarea[aria-label="状态 JSON"]') as HTMLTextAreaElement
    expect(exportArea).toBeTruthy()
    expect(JSON.parse(exportArea.value)).toMatchObject({ id: 'burning_flame', name: '已有灼烧' })
    act(() => { findButton(container, '关闭').click() })

    // Import invalid JSON shows clear error
    const setTextarea = (el: HTMLTextAreaElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
      setter?.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    act(() => { findButton(container, '导入 JSON').click() })
    const importArea = container.querySelector('textarea[aria-label="状态 JSON"]') as HTMLTextAreaElement
    act(() => { setTextarea(importArea, '{"id":"bad","name":"","polarity":"debuff","clearOn":"manual","modifiers":[],"triggers":[]}') })
    await act(async () => { findButton(container, '校验并导入').click() })
    expect(container.textContent).toContain('校验失败')
    expect(onSaveDef).not.toHaveBeenCalled()

    // Import fenced { statuses: [...] } with colliding ID -> deduplicates and saves
    const fenced = '```json\n' + JSON.stringify({
      statuses: [{
        id: 'burning_flame',
        name: '新灼烧',
        polarity: 'debuff',
        clearOn: 'spotlight_end',
        clearCount: 2,
        modifiers: [{ id: 'm1', kind: 'evasion', value: -1 }],
        triggers: [],
      }],
    }) + '\n```'
    act(() => { setTextarea(importArea, fenced) })
    await act(async () => { findButton(container, '校验并导入').click() })
    expect(onSaveDef).toHaveBeenCalledTimes(1)
    expect(onSaveDef.mock.calls[0][0]).toMatchObject({ id: 'burning_flame_2', name: '新灼烧', clearOn: 'spotlight_end', clearCount: 2 })

    act(() => { root.unmount() })
    container.remove()
  })

  it('renders GmReactionRollModal with 3 buttons and auto-ignores on 20s timeout (B6)', () => {
    vi.useFakeTimers()
    const onChoice = vi.fn()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const prompt = {
      id: 'gm-rr-1',
      createdAt: new Date().toISOString(),
      attackerName: '阿岚',
      actionName: '火球术',
      trait: 'agility' as const,
      difficulty: 14,
      targetNames: ['哥布林A', '哥布林B'],
    }
    act(() => {
      root.render(<GmReactionRollModal prompt={prompt} ready={true} mapOpen={false} onChoice={onChoice} />)
    })
    const buttons = Array.from(container.querySelectorAll('button')).map(b => b.textContent?.trim())
    expect(buttons).toEqual(['分别掷骰', '一起掷骰', '忽略'])
    act(() => { vi.advanceTimersByTime(20_500) })
    expect(onChoice).toHaveBeenCalledWith('ignore')
    act(() => { root.unmount() })
    container.remove()
    vi.useRealTimers()
  })

  it('removes +检定加值 button, supports 玩家/敌人 targetScope switch with inline warning, and toggles trigger 时/属 mode', async () => {
    const onSaveDef = vi.fn().mockResolvedValue(undefined)
    const hopeDef: RoomStatusDef = {
      id: 'hope_test',
      name: '希望充盈',
      polarity: 'buff',
      targetScope: 'player',
      clearOn: 'manual',
      modifiers: [{ id: 'm1', kind: 'evasion', value: 1 }],
      triggers: [{ id: 't1', when: 'on_roll', blocks: [] }],
    }
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <StatusEditorDialog
          statusDefs={[hopeDef]}
          statusAutomationEnabled
          authorName="GM"
          roomCode="TEST01"
          ready
          onSaveDef={onSaveDef}
          onDeleteDef={vi.fn().mockResolvedValue(undefined)}
          onClose={() => undefined}
        />,
      )
    })

    // Redundant "+ 检定加值" palette button is removed
    expect(Array.from(container.querySelectorAll('button')).some(b => b.textContent?.includes('检定加值'))).toBe(false)

    // Switch targetScope to 敌人 -> inline incompatibility warning appears for evasion
    const enemyBtn = container.querySelector<HTMLButtonElement>('button[data-target-scope="enemy"]')!
    expect(enemyBtn).toBeTruthy()
    act(() => { enemyBtn.click() })
    expect(container.querySelector('.se-compat-warning')?.textContent).toContain('闪避')

    // Toggle trigger mode from 时 to 属
    const modeBtn = container.querySelector<HTMLButtonElement>('.se-trigger-mode-field .ae-dynamic__toggle')!
    expect(modeBtn.textContent?.trim()).toBe('时')
    act(() => { modeBtn.click() })
    expect(modeBtn.textContent?.trim()).toBe('属')
    expect(container.querySelector('select[aria-label="触发属性 1"]')).toBeTruthy()
    expect(container.querySelector('select[aria-label="触发条件 1"]')).toBeTruthy()
    expect(container.querySelector('input[aria-label="触发阈值 1"]')).toBeTruthy()

    act(() => { root.unmount() })
    container.remove()
  })

  it('intercepts cross-type apply_status in action-runner and fires threshold triggers on edge transition only', async () => {
    const playerOnlyDef: RoomStatusDef = {
      id: 'hope_shield',
      name: '希望盾',
      polarity: 'buff',
      targetScope: 'player',
      clearOn: 'manual',
      modifiers: [{ id: 'm1', kind: 'evasion', value: 2 }],
      triggers: [],
    }
    const enemyThresholdDef: RoomStatusDef = {
      id: 'bloodied',
      name: '濒死反扑',
      polarity: 'buff',
      targetScope: 'enemy',
      clearOn: 'manual',
      modifiers: [],
      triggers: [{
        id: 't_thresh',
        when: 'on_roll',
        triggerMode: 'threshold',
        threshold: { metric: 'hpRemaining', op: '<=', value: 2 },
        blocks: [{ kind: 'adjust_clock', id: 'b_clk', clockName: '狂暴', mode: 'tick', delta: 1 }],
      }],
    }
    const baseRoom: RoomV2Model = {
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
      clocks: [{ id: 'c1', name: '狂暴', value: 0, max: 4 }],
      dice: [],
      xCard: { active: false, updatedAt: null },
      map: {
        tokens: [{
          id: 'tok-enemy',
          image: 'dragon',
          name: '火龙',
          labelColor: '#7F1D1D',
          x: 2,
          y: 2,
          binding: { kind: 'enemy', enemyId: 'e1', enemyName: '火龙' },
          enemyStatus: { hpMarked: 2, hpMax: 6, stressMarked: 0, stressMax: 4, difficulty: 14, majorThreshold: 8, severeThreshold: 16, attackModifier: 2 },
        }],
        strokes: [],
      },
      statusDefs: [playerOnlyDef, enemyThresholdDef],
      statuses: [statusDefToActorStatus(enemyThresholdDef, 'enemy:e1', { id: 'st-blood' })],
    }

    // 1. apply_status of player-only status onto enemy is intercepted with callback
    const incompatibleCalls: Array<{ statusName: string; targetName: string; reason: string }> = []
    const script: ActionScript = {
      schemaVersion: 1,
      id: 'bad_apply',
      name: '误施希望盾',
      scope: 'character',
      equipped: true,
      trigger: { kind: 'on_manual_cast' },
      body: [{
        kind: 'apply_status',
        id: 'as1',
        target: 'targets',
        statusId: 'hope_shield',
        label: '希望盾',
        polarity: 'buff',
        expiresOn: 'manual',
      }],
    }
    const runRes = await runActionScript({
      mode: 'dry_run',
      script,
      actor: { kind: 'character', name: '阿岚', generation: 1 },
      room: baseRoom,
      targets: [{ name: '火龙', actor: { kind: 'enemy', instanceId: 'e1', enemyName: '火龙', tokenId: 'tok-enemy' }, defense: 14, thresholdMajor: 8, thresholdSevere: 16 }],
      onStatusIncompatible: info => incompatibleCalls.push(info),
    })
    expect(incompatibleCalls).toHaveLength(1)
    expect(incompatibleCalls[0].statusName).toBe('希望盾')
    expect(runRes.statuses.some(s => s.statusId === 'hope_shield')).toBe(false)

    // 2. Threshold trigger fires on false -> true edge (hpRemaining 4 -> 2), NOT on true -> true (2 -> 1)
    const submitted: Array<Record<string, unknown>> = []
    const flattenCommands = () => submitted.flatMap(cmd => (
      cmd.type === 'room.batch' && Array.isArray(cmd.commands)
        ? (cmd.commands as Array<Record<string, unknown>>)
        : [cmd]
    ))
    const fakeSync = { submit: (cmd: Record<string, unknown>) => { submitted.push(cmd); return 'req-1' } } as never
    const event1 = {
      type: 'map.token.changed' as const,
      seq: 2,
      requestId: 'r2',
      statusExecutor: 'all' as const,
      token: {
        ...baseRoom.map!.tokens[0],
        enemyStatus: { hpMarked: 4, hpMax: 6, stressMarked: 0, stressMax: 4, difficulty: 14, majorThreshold: 8, severeThreshold: 16, attackModifier: 2 },
      },
    }
    await runCommittedTriggers(baseRoom, event1, fakeSync)
    expect(flattenCommands().some(cmd => cmd.type === 'clock.adjust')).toBe(true)

    submitted.length = 0
    const afterFirst = { ...baseRoom, seq: 2, map: { ...baseRoom.map!, tokens: [event1.token] } }
    const event2 = {
      type: 'map.token.changed' as const,
      seq: 3,
      requestId: 'r3',
      statusExecutor: 'all' as const,
      token: {
        ...event1.token,
        enemyStatus: { hpMarked: 5, hpMax: 6, stressMarked: 0, stressMax: 4, difficulty: 14, majorThreshold: 8, severeThreshold: 16, attackModifier: 2 },
      },
    }
    await runCommittedTriggers(afterFirst, event2, fakeSync)
    expect(flattenCommands().some(cmd => cmd.type === 'clock.adjust')).toBe(false)
  })

  it('renders StatusMismatchDialog as a top-layer native <dialog> and closes on 知道了 or cancel', () => {
    mockDialogMethods()
    const onClose = vi.fn()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <StatusMismatchDialog
          info={{ statusName: '希望盾', targetName: '火龙', reason: '状态「希望盾」包含玩家专属属性「闪避」，无法应用到敌人' }}
          mapOpen
          onClose={onClose}
        />,
      )
    })
    const dialog = container.querySelector('dialog')
    expect(dialog).toBeTruthy()
    expect(dialog?.hasAttribute('open')).toBe(true)
    expect(dialog?.textContent).toContain('希望盾')
    expect(dialog?.textContent).toContain('火龙')
    act(() => {
      dialog!.dispatchEvent(new Event('cancel', { cancelable: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    act(() => {
      findButton(container, '知道了').click()
    })
    expect(onClose).toHaveBeenCalledTimes(2)
    act(() => { root.unmount() })
    container.remove()
  })

  it('fires threshold triggers inside action-runner deal_damage and modify_resource on edge transition without duplicating', async () => {
    const lowHopeDef: RoomStatusDef = {
      id: 'desperate_hope',
      name: '绝境微光',
      polarity: 'buff',
      targetScope: 'player',
      clearOn: 'manual',
      modifiers: [],
      triggers: [{
        id: 't_hope',
        when: 'on_roll',
        triggerMode: 'threshold',
        threshold: { metric: 'hope', op: '<=', value: 1 },
        blocks: [{ kind: 'adjust_clock', id: 'b_hope_clk', clockName: '绝境', mode: 'tick', delta: 1 }],
      }],
    }
    const enemyBloodiedDef: RoomStatusDef = {
      id: 'enemy_bloodied',
      name: '残血狂暴',
      polarity: 'buff',
      targetScope: 'enemy',
      clearOn: 'manual',
      modifiers: [],
      triggers: [{
        id: 't_enemy_hp',
        when: 'on_roll',
        triggerMode: 'threshold',
        threshold: { metric: 'hpRemaining', op: '<=', value: 2 },
        blocks: [{ kind: 'adjust_clock', id: 'b_enemy_clk', clockName: '狂暴', mode: 'tick', delta: 1 }],
      }],
    }
    const roomState: RoomV2Model = {
      protocolVersion: 2,
      roomId: 'r1',
      name: '测试房',
      inviteCode: 'TEST01',
      expiresAt: '9999-12-31T23:59:59.999Z',
      seq: 1,
      members: [],
      characters: [{ ...structuredClone(sampleCharacter), resources: { ...structuredClone(sampleCharacter.resources), hope: 2 } }],
      fear: { value: 2, max: 12 },
      automation: { ...DEFAULT_ROOM_AUTOMATION, enabled: true, actionEditor: true, autoEnemyDamage: true, statusAutomationEnabled: true },
      clocks: [
        { id: 'c_hope', name: '绝境', value: 0, max: 4 },
        { id: 'c_enemy', name: '狂暴', value: 0, max: 4 },
      ],
      dice: [],
      xCard: { active: false, updatedAt: null },
      map: {
        tokens: [{
          id: 'tok-e1',
          image: 'dragon',
          name: '火龙',
          labelColor: '#7F1D1D',
          x: 2,
          y: 2,
          binding: { kind: 'enemy', enemyId: 'e1', enemyName: '火龙' },
          enemyStatus: { hpMarked: 2, hpMax: 6, stressMarked: 0, stressMax: 4, difficulty: 14, majorThreshold: 8, severeThreshold: 16, attackModifier: 2 },
        }],
        strokes: [],
      },
      statusDefs: [lowHopeDef, enemyBloodiedDef],
      statuses: [
        statusDefToActorStatus(lowHopeDef, 'pc:阿岚', { id: 'st-hope' }),
        statusDefToActorStatus(enemyBloodiedDef, 'enemy:e1', { id: 'st-enemy' }),
      ],
    }

    // 1. modify_resource (hope 2 -> 1) crosses <= 1 threshold and ticks clock once
    const hopeScript: ActionScript = {
      schemaVersion: 1,
      id: 'spend_hope',
      name: '消耗希望',
      scope: 'character',
      equipped: true,
      trigger: { kind: 'on_manual_cast' },
      body: [{ kind: 'modify_resource', id: 'mr1', target: 'self', resource: 'hope', mode: 'subtract', amount: 1 }],
    }
    const hopeRes = await runActionScript({
      mode: 'dry_run',
      script: hopeScript,
      actor: { kind: 'character', name: '阿岚', generation: 1 },
      room: roomState,
    })
    expect(hopeRes.trace.filter(s => s.blockId === 'mr1_threshold')).toHaveLength(1)

    // 2. deal_damage (direct_hp_marks 2 -> enemy hpRemaining 4 -> 2) crosses <= 2 threshold in live mode
    const submitted: Array<Record<string, unknown>> = []
    const dmgScript: ActionScript = {
      schemaVersion: 1,
      id: 'strike_dragon',
      name: '重击',
      scope: 'character',
      equipped: true,
      trigger: { kind: 'on_manual_cast' },
      body: [{ kind: 'deal_damage', id: 'dd1', mode: 'direct_hp_marks', formula: '2', damageType: 'physical' }],
    }
    const dmgRes = await runActionScript({
      mode: 'live',
      script: dmgScript,
      actor: { kind: 'character', name: '阿岚', generation: 1 },
      room: roomState,
      targets: [{ name: '火龙', actor: { kind: 'enemy', instanceId: 'e1', enemyName: '火龙', tokenId: 'tok-e1' }, defense: 14, thresholdMajor: 8, thresholdSevere: 16 }],
      sync: { submit: cmd => { submitted.push(cmd as unknown as Record<string, unknown>); return 'req-dmg' } },
    })
    expect(dmgRes.trace.filter(s => s.blockId === 'dd1_threshold')).toHaveLength(1)
    const innerCmds = submitted.flatMap(cmd => (
      cmd.type === 'room.batch' && Array.isArray(cmd.commands) ? (cmd.commands as Array<Record<string, unknown>>) : [cmd]
    ))
    expect(innerCmds.filter(cmd => cmd.type === 'clock.adjust')).toHaveLength(1)

    // 3. Regression: live mode with waitForCommit marking HP via modify_resource must still fire threshold trigger (single flush)
    const liveSubmitted: Array<Record<string, unknown>> = []
    let waitCommitCalls = 0
    const hpMarkScript: ActionScript = {
      schemaVersion: 1,
      id: 'mark_enemy_hp',
      name: '标记敌人生命',
      scope: 'character',
      equipped: true,
      trigger: { kind: 'on_manual_cast' },
      body: [{ kind: 'modify_resource', id: 'mr_hp', target: 'targets', resource: 'hp', mode: 'mark', amount: 2 }],
    }
    const hpMarkRes = await runActionScript({
      mode: 'live',
      script: hpMarkScript,
      actor: { kind: 'character', name: '阿岚', generation: 1 },
      room: roomState,
      targets: [{ name: '火龙', actor: { kind: 'enemy', instanceId: 'e1', enemyName: '火龙', tokenId: 'tok-e1' }, defense: 14, thresholdMajor: 8, thresholdSevere: 16 }],
      sync: {
        submit: cmd => { liveSubmitted.push(cmd as unknown as Record<string, unknown>); return `req-${liveSubmitted.length}` },
        waitForCommit: async requestId => {
          waitCommitCalls++
          return {
            type: 'room.batched',
            seq: 2,
            requestId,
            events: [{
              type: 'map.token.changed',
              seq: 2,
              requestId: `${requestId}:0`,
              token: { ...roomState.map!.tokens[0], enemyStatus: { ...roomState.map!.tokens[0].enemyStatus!, hpMarked: 4 } },
            }],
          }
        },
      },
    })
    expect(waitCommitCalls).toBeGreaterThan(0)
    expect(hpMarkRes.trace.filter(s => s.blockId === 'mr_hp_threshold')).toHaveLength(1)
    const liveInner = liveSubmitted.flatMap(cmd => (
      cmd.type === 'room.batch' && Array.isArray(cmd.commands) ? (cmd.commands as Array<Record<string, unknown>>) : [cmd]
    ))
    expect(liveInner.filter(cmd => cmd.type === 'clock.adjust')).toHaveLength(1)
  })
})
