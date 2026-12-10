// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoomV2Fixture } from '../../../packages/shared/src/__tests__/fixtures/room-v2-fixture'
import ActionEditorDialog from '../desktop/actions/ActionEditorDialog'
import type { ActionScript } from '@dhgc/shared/desktop'

describe('ActionEditorDialog', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    })
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open')
    })
    localStorage.clear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    localStorage.clear()
  })

  it('shows mode-specific movement fields and fills area range from the action header', async () => {
    const room = createRoomV2Fixture()
    const action: ActionScript = { schemaVersion: 1, id: 'move-test', name: '移动测试', scope: 'character', equipped: false, range: 'far', trigger: { kind: 'on_manual_cast' }, body: [{ kind: 'move_token', id: 'move', target: 'targets', direction: 'knockback', cells: 2 }] }
    await act(async () => root.render(<ActionEditorDialog character={room.characters[0]} initialActions={[action]} room={room} ready onSave={() => undefined} onClose={() => undefined} />))
    const fields = () => container.querySelector('.ae-block__body')!
    const labels = () => Array.from(fields().querySelectorAll('label > span')).map(span => span.textContent)
    expect(labels()).toEqual(['目标对象','方向','格数'])
    const targetSelect = fields().querySelector('select')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(targetSelect, 'area')
      targetSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(labels()).toEqual(['目标对象','方向','范围','目标类型','碰撞'])
    expect(Array.from(fields().querySelectorAll('select')).find(select => Array.from(select.options).some(option => option.value === 'far'))?.value).toBe('far')
    expect(container.textContent).toContain('将远距离范围内所有目标击退至范围外（碰撞：穿过）')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(fields().querySelector('select')!, 'targets')
      fields().querySelector('select')!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(labels()).toEqual(['目标对象','方向','格数'])
    const headerRange = Array.from(container.querySelectorAll('select')).find(select =>
      Array.from(select.options).some(option => option.value === 'self') && Array.from(select.options).some(option => option.value === 'far'))!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(headerRange, 'self')
      headerRange.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(fields().querySelector('select')!, 'area')
      fields().querySelector('select')!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(Array.from(fields().querySelectorAll('select')).find(select => Array.from(select.options).some(option => option.value === 'far'))?.value).toBe('close')
  })

  it('adds an action from preset, toggles Drafts/Equipped via card ops, updates Chinese translation, and runs simulation with 7x7 minimap', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const onSave = vi.fn()
    const onClose = vi.fn()

    await act(async () => {
      root.render(
        <ActionEditorDialog
          character={character}
          initialActions={[]}
          room={room}
          ready={true}
          onSave={onSave}
          onClose={onClose}
        />
      )
    })

    expect(container.textContent).toContain('装配区 (0/6)')
    expect(container.textContent).toContain('草稿区 (0)')
    expect(container.textContent).not.toContain('ACTION EDITOR')
    expect(container.textContent).not.toContain('Dry-Run')
    expect(container.querySelector('.ae-segmented')).toBeNull()
    expect(container.textContent).toContain('重度阈值')
    expect(container.textContent).toContain('严重阈值')
    expect(container.textContent).toContain('脆弱（打他优势）')
    expect(container.textContent).toContain('隐匿（打他劣势）')
    expect(container.textContent).not.toContain('物理抗性')
    expect(container.textContent).not.toContain('魔法抗性')

    // Open preset menu and add "常规武器攻击"
    const presetBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('从模板新建'))!
    await act(async () => { presetBtn.click() })
    const weaponPreset = Array.from(container.querySelectorAll('[role="menuitem"]')).find(b => b.textContent?.includes('常规武器攻击')) as HTMLButtonElement
    expect(weaponPreset).toBeTruthy()
    await act(async () => { weaponPreset.click() })

    expect(container.textContent).toContain('草稿区 (1)')
    expect(container.textContent).toContain('常规武器攻击')
    // No groupName or 结算模式 fields in UI; range caps at 远距离
    expect(container.textContent).not.toContain('分组名称')
    expect(container.textContent).not.toContain('结算模式')
    expect(Array.from(container.querySelectorAll('option')).some(o => o.value === 'very_far')).toBe(false)
    expect(Array.from(container.querySelectorAll('option')).find(o => o.value === 'target_defense')?.textContent).toBe('目标难度')
    const headerRangeSelect = container.querySelector('select[aria-label="行动射程"]') as HTMLSelectElement
    expect(Array.from(headerRangeSelect.options).find(o => o.value === '')?.textContent).toBe('不定')

    // Live Chinese translation renders immediately without English DSL tokens
    expect(container.textContent).toContain('中文转译')
    expect(container.textContent).toContain('模拟运行')
    expect(container.textContent).toContain('进行主手武器动作检定，难度目标难度')

    // 7x7 tactical minimap renders caster, 2 enemies, 1 ally
    expect(container.querySelector('[data-sim-token="sim-caster"]')).toBeTruthy()
    expect(container.querySelector('[data-sim-token="sim-enemy-1"]')).toBeTruthy()
    expect(container.querySelector('[data-sim-token="sim-enemy-2"]')).toBeTruthy()
    expect(container.querySelector('[data-sim-token="sim-ally-1"]')).toBeTruthy()

    // Selecting primary weapon on deal_damage auto-populates character.primaryWeaponDamage
    const weaponSelect = Array.from(container.querySelectorAll('select')).find(s =>
      Array.from(s.options).some(o => o.value === 'primary')
    ) as HTMLSelectElement
    expect(weaponSelect).toBeTruthy()
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      setter.call(weaponSelect, '')
      weaponSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      setter.call(weaponSelect, 'primary')
      weaponSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const formulaInput = Array.from(container.querySelectorAll('input')).find(i => i.placeholder === '如 1d8+2') as HTMLInputElement
    expect(formulaInput.value).toBe(character.primaryWeaponDamage)

    // Move from Drafts to Equipped via inline card button
    const cardEquipBtn = Array.from(container.querySelectorAll('.ae-action-item__ops button')).find(b => b.textContent?.trim() === '装配') as HTMLButtonElement
    expect(cardEquipBtn).toBeTruthy()
    await act(async () => { cardEquipBtn.click() })
    expect(container.textContent).toContain('装配区 (1/6)')
    expect(container.textContent).toContain('草稿区 (0)')
    // Equipped card also displays 3 action buttons (移回草稿, 复制, 删除)
    const equippedOps = Array.from(container.querySelectorAll('.ae-action-item__ops button')).map(b => b.textContent?.trim())
    expect(equippedOps).toEqual(['移回草稿', '复制', '删除'])

    // Append a broadcast_log block and confirm live Chinese summary updates
    const addLogBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('播报叙事卡'))!
    await act(async () => { addLogBtn.click() })
    expect(container.textContent).toContain('触发了领域卡效果。')

    // Run Dry-Run simulator
    const dryRunBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('▶ 模拟运行'))!
    await act(async () => { dryRunBtn.click() })
    const trace = container.querySelector('.ae-trace-list')
    expect(trace).toBeTruthy()
    expect(trace!.textContent).toContain('选择 1 个目标')
    expect(trace!.textContent).toContain('动作检定')
    expect(trace!.textContent).not.toMatch(/\b(hit|miss|critical|physical|magic)\b/)

    // Save and close
    const saveBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '保存并关闭')!
    await act(async () => { saveBtn.click() })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave.mock.calls[0][0]).toHaveLength(1)
    expect(onSave.mock.calls[0][0][0].equipped).toBe(true)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('debounces localStorage draft saves by 300ms, skips writes on selection switch, flushes on close, restores uncommitted draft, and clears after save', async () => {
    vi.useFakeTimers()
    try {
      const room = createRoomV2Fixture()
      const character = room.characters[0]
      const draftKey = `dhol-action-draft-${room.inviteCode}-${encodeURIComponent(character.name)}`
      const onSave = vi.fn()
      const onClose = vi.fn()
      const initialTwo: ActionScript[] = [
        { schemaVersion: 1, id: 'a1', name: '行动一', scope: 'character', equipped: false, range: 'melee', trigger: { kind: 'on_manual_cast' }, body: [] },
        { schemaVersion: 1, id: 'a2', name: '行动二', scope: 'character', equipped: false, range: 'close', trigger: { kind: 'on_manual_cast' }, body: [] },
      ]

      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')

      await act(async () => {
        root.render(<ActionEditorDialog character={character} initialActions={initialTwo} room={room} ready onSave={onSave} onClose={onClose} />)
      })

      // Switching selected action must not trigger localStorage.setItem
      setItemSpy.mockClear()
      const secondCardBtn = Array.from(container.querySelectorAll('.ae-action-item__main')).find(b => b.textContent?.includes('行动二')) as HTMLButtonElement
      await act(async () => { secondCardBtn.click() })
      await act(async () => { vi.advanceTimersByTime(400) })
      expect(setItemSpy).not.toHaveBeenCalled()

      // Closing unchanged does not call onSave
      const closeBtn = container.querySelector('button[aria-label="保存并关闭行动编辑器"]') as HTMLButtonElement
      await act(async () => { closeBtn.click() })
      expect(onSave).not.toHaveBeenCalled()
      expect(onClose).toHaveBeenCalledTimes(1)
      expect(localStorage.getItem(draftKey)).toBeNull()

      // Add a blank action -> debounced 300ms before writing localStorage
      const addBlankBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('空白行动'))!
      await act(async () => { addBlankBtn.click() })
      expect(localStorage.getItem(draftKey)).toBeNull()
      await act(async () => { vi.advanceTimersByTime(310) })
      expect(localStorage.getItem(draftKey)).toBeTruthy()

      // Re-mount dialog simulating reopen without having saved online
      await act(async () => root.render(<div />))
      await act(async () => {
        root.render(<ActionEditorDialog character={character} initialActions={initialTwo} room={room} ready onSave={onSave} onClose={onClose} />)
      })
      expect(container.textContent).toContain('已自动恢复本地未同步草稿')
      expect(container.textContent).toContain('新行动')

      // Click 保存并关闭 -> sends onSave and clears localStorage draft
      const saveBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '保存并关闭')!
      await act(async () => { saveBtn.click() })
      expect(onSave).toHaveBeenCalledTimes(1)
      expect(localStorage.getItem(draftKey)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('supports area_around_target mode, header range sync, and minimap movement/status simulation', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const action: ActionScript = {
      schemaVersion: 1,
      id: 'aoe-test',
      name: '火球术',
      scope: 'character',
      equipped: false,
      range: 'close',
      trigger: { kind: 'on_manual_cast' },
      body: [
        { kind: 'select_targets', id: 'sel1', mode: 'area_around_target', faction: 'enemy', range: 'close', aoeRadius: 'very_close' },
        { kind: 'move_token', id: 'push1', target: 'targets', direction: 'knockback', cells: 1 },
        { kind: 'apply_status', id: 'st1', target: 'targets', statusId: 'restrained', label: '束缚', polarity: 'debuff', expiresOn: 'manual' },
      ],
    }

    await act(async () => {
      root.render(<ActionEditorDialog character={character} initialActions={[action]} room={room} ready onSave={() => undefined} onClose={() => undefined} />)
    })

    expect(container.textContent).toContain('波及范围')
    expect(container.textContent).toContain('选择目标及其邻近范围内的敌方目标（施法射程：近距离）')

    // Change header range from close -> far; child select_targets syncs automatically
    const headerRange = container.querySelector('select[aria-label="行动射程"]') as HTMLSelectElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(headerRange, 'far')
      headerRange.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.textContent).toContain('施法射程：远距离')

    // Add a new select_targets block; defaults to current header range 'far'
    const addSelectBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('选择目标'))!
    await act(async () => { addSelectBtn.click() })
    const selectBlocks = container.querySelectorAll('.ae-block')
    const secondBlockSelects = selectBlocks[selectBlocks.length - 1].querySelectorAll('select')
    expect(secondBlockSelects[2].value).toBe('far')

    // Run simulation: knockback moves sim-enemy-1 from (4,3) to (5,3) and applies 束缚 badge
    const dryRunBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('▶ 模拟运行'))!
    await act(async () => { dryRunBtn.click() })
    expect(container.querySelector('[data-sim-token="sim-enemy-1"]')?.getAttribute('data-cell')).toBe('5,3')
    expect(container.querySelector('[data-sim-token="sim-enemy-1"] [data-sim-badge="束"]')).toBeTruthy()

    // Reset minimap restores positions and clears simulated badges
    const resetBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '重置位置')!
    await act(async () => { resetBtn.click() })
    expect(container.querySelector('[data-sim-token="sim-enemy-1"]')?.getAttribute('data-cell')).toBe('4,3')
    expect(container.querySelector('[data-sim-token="sim-enemy-1"] [data-sim-badge="束"]')).toBeNull()
  })

  it('does not move minimap enemies when if_else(hit) misses during dry-run (e.g. 护身爆发)', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const blast: ActionScript = {
      schemaVersion: 1,
      id: 'preservation-blast',
      name: '护身爆发',
      scope: 'character',
      equipped: true,
      range: 'melee',
      trigger: { kind: 'on_manual_cast' },
      body: [
        { kind: 'select_targets', id: 'sel', mode: 'area_around_self', faction: 'enemy', range: 'melee' },
        { kind: 'roll_action_check', id: 'roll', trait: 'spellcast', advantage: 'normal', difficulty: 'target_defense' },
        {
          kind: 'if_else',
          id: 'ifhit',
          condition: { kind: 'last_roll', outcome: 'hit' },
          thenBlocks: [
            { kind: 'move_token', id: 'push', target: 'area', direction: 'knockback', range: 'far', faction: 'enemy' },
            { kind: 'deal_damage', id: 'dmg', formula: '1d8+3', damageType: 'magic' },
          ],
        },
      ],
    }

    // Force dual-12 roll to be non-critical miss (a=2, b=3 -> total 5 < 12)
    let call = 0
    const randomSpy = vi.spyOn(Math, 'random').mockImplementation(() => (call++ % 2 === 0 ? 0.1 : 0.2))
    try {
      await act(async () => {
        root.render(<ActionEditorDialog character={character} initialActions={[blast]} room={room} ready onSave={() => undefined} onClose={() => undefined} />)
      })

      const dryRunBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('▶ 模拟运行'))!
      await act(async () => { dryRunBtn.click() })

      const traceText = container.querySelector('.ae-trace-list')?.textContent ?? ''
      expect(traceText).toContain('未命中')
      expect(traceText).toContain('不满足')
      expect(container.querySelector('[data-sim-token="sim-enemy-1"]')?.getAttribute('data-cell')).toBe('4,3')
      expect(container.querySelector('[data-sim-token="sim-enemy-2"]')?.getAttribute('data-cell')).toBe('5,2')
    } finally {
      randomSpy.mockRestore()
    }
  })

  it('supports pointer click selection and drag-to-move on the 7x7 dry-run minimap', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    await act(async () => {
      root.render(<ActionEditorDialog character={character} initialActions={[]} room={room} ready onSave={() => undefined} onClose={() => undefined} />)
    })

    expect(container.textContent).toContain('点击角色选中目标，拖动可自由调整站位')

    const svg = container.querySelector('.ae-minimap__svg') as SVGSVGElement
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 280,
      height: 280,
      right: 280,
      bottom: 280,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })

    const enemy2 = container.querySelector('[data-sim-token="sim-enemy-2"]')!
    // Click (< 4px movement) selects sim-enemy-2 with red border
    await act(async () => {
      enemy2.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, button: 0, clientX: 220, clientY: 100 }))
      svg.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, button: 0, clientX: 221, clientY: 101 }))
    })
    expect(container.querySelector('[data-sim-token="sim-enemy-2"]')?.getAttribute('data-selected-target')).toBe('true')
    expect(container.querySelector('[data-sim-token="sim-enemy-1"]')?.getAttribute('data-selected-target')).toBeNull()

    // Drag (>= 4px movement) moves sim-enemy-1 from (4,3) to (1,1) without changing selection away from sim-enemy-2
    const enemy1 = container.querySelector('[data-sim-token="sim-enemy-1"]')!
    await act(async () => {
      enemy1.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 2, button: 0, clientX: 180, clientY: 140 }))
      svg.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 2, clientX: 60, clientY: 60 }))
      svg.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 2, button: 0, clientX: 60, clientY: 60 }))
    })
    expect(container.querySelector('[data-sim-token="sim-enemy-1"]')?.getAttribute('data-cell')).toBe('1,1')
    expect(container.querySelector('[data-sim-token="sim-enemy-2"]')?.getAttribute('data-selected-target')).toBe('true')
  })
})
