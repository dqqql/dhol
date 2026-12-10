// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoomV2Fixture } from '../../../packages/shared/src/__tests__/fixtures/room-v2-fixture'
import ActionEditorDialog from '../desktop/actions/ActionEditorDialog'
import {
  blockNestingHeight,
  canDropBlock,
  insertBlockInTree,
  moveBlockInTree,
  ROOT_CONTAINER_TARGET,
} from '../desktop/actions/action-editor-helpers'
import { validateActionScript, type ActionBlock, type ActionScript } from '@dhgc/shared/desktop'
import {
  GUIDE_AI_EXAMPLE_AOE_SPELL,
  GUIDE_AI_EXAMPLE_DASH_STRIKE,
  GUIDE_AI_PROMPT,
} from '../desktop/actions/action-guide-content'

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

  it('offers conditional damage, range movement, optional choice and a dynamic number toggle', async () => {
    const room=createRoomV2Fixture()
    const action:ActionScript={schemaVersion:1,id:'new-fields',name:'新字段',scope:'character',equipped:false,trigger:{kind:'on_manual_cast'},body:[
      {kind:'deal_damage',id:'damage',formula:'1d8',damageType:'magic'},
      {kind:'move_token',id:'move',target:'targets',direction:'pull',cells:2},
      {kind:'adjust_clock',id:'clock',clockName:'飞行',mode:'create',max:4},
      {kind:'prompt_choice',id:'choice',title:'追加',options:[{id:'one',label:'执行',blocks:[]},{id:'two',label:'放弃',blocks:[]}]},
    ]}
    await act(async()=>root.render(<ActionEditorDialog character={room.characters[0]} initialActions={[action]} room={room} ready onSave={()=>undefined} onClose={()=>undefined} />))
    const block=(id:string)=>container.querySelector(`[data-block-id="${id}"]`)!
    await act(async()=>{(Array.from(block('damage').querySelectorAll('button')).find(button=>button.textContent?.includes('添加条件增伤')) as HTMLButtonElement).click()})
    expect(block('damage').querySelector('select[aria-label="增伤条件"]')).toBeTruthy()
    expect((block('damage').querySelector('input[aria-label="增伤公式"]') as HTMLInputElement).value).toBe('1d8')
    await act(async()=>{(Array.from(block('move').querySelectorAll('button')).find(button=>button.textContent==='至射程') as HTMLButtonElement).click()})
    expect(block('move').querySelector('select[aria-label="移至射程"]')).toBeTruthy()
    await act(async()=>{(block('clock').querySelector('button[aria-label="最大格数改为引用属性"]') as HTMLButtonElement).click()})
    expect(block('clock').querySelector('select[aria-label="最大格数引用属性"]')).toBeTruthy()
    await act(async()=>{(block('choice').querySelector('input[type="checkbox"]') as HTMLInputElement).click()})
    expect(block('choice').textContent).toContain('跳过按钮文案')
  })
  it('collapses an empty otherwise branch and folds a choice option into one line', async () => {
    const room=createRoomV2Fixture()
    const action:ActionScript={schemaVersion:1,id:'branches',name:'分支',scope:'character',equipped:false,trigger:{kind:'on_manual_cast'},body:[{kind:'if_else',id:'if',condition:{kind:'last_roll',outcome:'hit'},thenBlocks:[]},{kind:'prompt_choice',id:'choice',title:'法术',options:[{id:'first',label:'火球术',blocks:[{kind:'broadcast_log',id:'log',text:'完成'}]},{id:'second',label:'锁链',blocks:[]}]}]}
    await act(async()=>root.render(<ActionEditorDialog character={room.characters[0]} initialActions={[action]} room={room} ready onSave={()=>undefined} onClose={()=>undefined} />))
    const branch=container.querySelector('[data-block-id="if"]')!
    expect(branch.textContent).toContain('+ 添加否则分支')
    await act(async()=>{(Array.from(branch.querySelectorAll('button')).find(button=>button.textContent?.includes('添加否则分支')) as HTMLButtonElement).click()})
    expect(branch.textContent).toContain('否则执行')
    const choice=container.querySelector('[data-block-id="choice"]')!
    await act(async()=>{(choice.querySelector('button[aria-label="收起分支"]') as HTMLButtonElement).click()})
    expect(choice.textContent).toContain('1 步：播报叙事卡')
  })

  it('shows mode-specific movement fields and fills area range from the action header', async () => {
    const room = createRoomV2Fixture()
    const action: ActionScript = { schemaVersion: 1, id: 'move-test', name: '移动测试', scope: 'character', equipped: false, range: 'far', trigger: { kind: 'on_manual_cast' }, body: [{ kind: 'move_token', id: 'move', target: 'targets', direction: 'knockback', cells: 2 }] }
    await act(async () => root.render(<ActionEditorDialog character={room.characters[0]} initialActions={[action]} room={room} ready onSave={() => undefined} onClose={() => undefined} />))
    const fields = () => container.querySelector('.ae-block__body')!
    const labels = () => Array.from(fields().querySelectorAll('.ae-field > span')).map(span => span.textContent)
    expect(labels().join('、')).toContain('对象、方向、距离')
    const targetSelect = fields().querySelector('select')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(targetSelect, 'area')
      targetSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(labels().join('、')).toContain('对象、筛选范围、方向、距离')
    expect(labels()).toContain('筛选阵营')
    expect(labels()).toContain('碰撞处理')
    expect(Array.from(fields().querySelectorAll('select')).find(select => Array.from(select.options).some(option => option.value === 'far'))?.value).toBe('far')
    expect(container.textContent).toContain('将远距离范围内所有目标击退 2 格')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(fields().querySelector('select')!, 'targets')
      fields().querySelector('select')!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(labels().join('、')).toContain('对象、方向、距离')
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

    // Sandbox is collapsed by default; expanding shows 7x7 minimap with caster, 2 enemies, 1 ally
    expect(container.querySelector('.ae-minimap__svg')).toBeNull()
    const expandSandboxBtn = container.querySelector('.ae-sandbox-toggle__btn') as HTMLButtonElement
    expect(expandSandboxBtn).toBeTruthy()
    await act(async () => { expandSandboxBtn.click() })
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
    expect(container.querySelector('.ae-action-item .ae-tag--group')).toBeNull()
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

    // Expand sandbox, then run simulation: knockback moves sim-enemy-1 from (4,3) to (5,3) and applies 束缚 badge
    await act(async () => { (container.querySelector('.ae-sandbox-toggle__btn') as HTMLButtonElement).click() })
    const dryRunBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('▶ 模拟运行'))!
    await act(async () => { dryRunBtn.click() })
    expect(container.querySelector('[data-sim-token="sim-enemy-1"]')?.getAttribute('data-cell')).toBe('5,3')
    expect(container.querySelector('[data-sim-token="sim-enemy-1"] [data-sim-badge="束"]')).toBeTruthy()

    // Reset minimap restores positions and clears simulated badges
    const resetBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '重置站位')!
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

      await act(async () => { (container.querySelector('.ae-sandbox-toggle__btn') as HTMLButtonElement).click() })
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

    await act(async () => { (container.querySelector('.ae-sandbox-toggle__btn') as HTMLButtonElement).click() })
    expect(container.textContent).toContain('切换行动保留沙盘；点击选中，拖动移位，右键移除')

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

  it('moves blocks across root, if_else branches, and prompt_choice options while enforcing self-nesting and MAX_DEPTH=2 guards', () => {
    const leaf1: ActionBlock = { kind: 'broadcast_log', id: 'log1', text: 'A' }
    const leaf2: ActionBlock = { kind: 'broadcast_log', id: 'log2', text: 'B' }
    const innerIf: ActionBlock = {
      kind: 'if_else',
      id: 'if_inner',
      condition: { kind: 'last_roll', outcome: 'critical' },
      thenBlocks: [],
      elseBlocks: [],
    }
    const outerIf: ActionBlock = {
      kind: 'if_else',
      id: 'if_outer',
      condition: { kind: 'last_roll', outcome: 'hit' },
      thenBlocks: [innerIf],
      elseBlocks: [],
    }
    const choice: ActionBlock = {
      kind: 'prompt_choice',
      id: 'ch1',
      title: '选择',
      options: [
        { id: 'opt1', label: '一', blocks: [] },
        { id: 'opt2', label: '二', blocks: [] },
      ],
    }

    const initial: ActionBlock[] = [leaf1, leaf2, outerIf, choice]
    expect(blockNestingHeight(leaf1)).toBe(0)
    expect(blockNestingHeight(innerIf)).toBe(1)
    expect(blockNestingHeight(outerIf)).toBe(2)

    // Root -> if_else.thenBlocks
    const movedToThen = moveBlockInTree(initial, 'log1', { kind: 'if_then', blockId: 'if_outer' }, 0)
    expect(movedToThen.map(b => b.id)).toEqual(['log2', 'if_outer', 'ch1'])
    const outerAfterThen = movedToThen.find(b => b.id === 'if_outer') as Extract<ActionBlock, { kind: 'if_else' }>
    expect(outerAfterThen.thenBlocks.map(b => b.id)).toEqual(['log1', 'if_inner'])

    // if_else.thenBlocks -> if_else.elseBlocks
    const movedToElse = moveBlockInTree(movedToThen, 'log1', { kind: 'if_else', blockId: 'if_outer' }, 0)
    const outerAfterElse = movedToElse.find(b => b.id === 'if_outer') as Extract<ActionBlock, { kind: 'if_else' }>
    expect(outerAfterElse.thenBlocks.map(b => b.id)).toEqual(['if_inner'])
    expect(outerAfterElse.elseBlocks?.map(b => b.id)).toEqual(['log1'])

    // if_else.elseBlocks -> prompt_choice.options[1].blocks
    const movedToOpt = moveBlockInTree(movedToElse, 'log1', { kind: 'choice_option', blockId: 'ch1', optionId: 'opt2' }, 0)
    const choiceAfter = movedToOpt.find(b => b.id === 'ch1') as Extract<ActionBlock, { kind: 'prompt_choice' }>
    expect(choiceAfter.options[1].blocks.map(b => b.id)).toEqual(['log1'])

    // Branch -> root
    const movedToRoot = moveBlockInTree(movedToOpt, 'log1', ROOT_CONTAINER_TARGET, 1)
    expect(movedToRoot.map(b => b.id)).toEqual(['log2', 'log1', 'if_outer', 'ch1'])

    // Self-nesting / descendant-nesting rejected
    const selfCheck = canDropBlock(movedToRoot, { kind: 'existing', blockId: 'if_outer' }, { kind: 'if_then', blockId: 'if_outer' })
    expect(selfCheck.ok).toBe(false)
    if (!selfCheck.ok) expect(selfCheck.reason).toBe('self_or_descendant')

    const descCheck = canDropBlock(movedToRoot, { kind: 'existing', blockId: 'if_outer' }, { kind: 'if_then', blockId: 'if_inner' })
    expect(descCheck.ok).toBe(false)
    if (!descCheck.ok) expect(descCheck.reason).toBe('self_or_descendant')

    expect(moveBlockInTree(movedToRoot, 'if_outer', { kind: 'if_then', blockId: 'if_inner' }, 0)).toBe(movedToRoot)

    // Third-level branches are allowed; a fourth level is rejected.
    const depthCheck1 = canDropBlock(movedToRoot, { kind: 'palette', blockKind: 'if_else' }, { kind: 'if_then', blockId: 'if_inner' })
    expect(depthCheck1.ok).toBe(true)

    const depthCheck2 = canDropBlock(movedToRoot, { kind: 'existing', blockId: 'if_outer' }, { kind: 'choice_option', blockId: 'ch1', optionId: 'opt1' })
    expect(depthCheck2.ok).toBe(true)

    const withThird = insertBlockInTree(movedToRoot, {kind:'if_else',id:'if_deep',condition:{kind:'last_roll',outcome:'hit'},thenBlocks:[]}, {kind:'if_then',blockId:'if_inner'}, 0)
    const fourth = canDropBlock(withThird, {kind:'palette',blockKind:'if_else'}, {kind:'if_then',blockId:'if_deep'})
    expect(fourth.ok).toBe(false)
    if (!fourth.ok) expect(fourth.reason).toBe('max_depth')

    // Leaf block IS allowed inside depth-2 innerIf.thenBlocks (depth 2 + 0 <= 2)
    const leafDepthCheck = canDropBlock(movedToRoot, { kind: 'existing', blockId: 'log1' }, { kind: 'if_then', blockId: 'if_inner' })
    expect(leafDepthCheck.ok).toBe(true)
    const insertedLeaf = insertBlockInTree(movedToRoot, { kind: 'broadcast_log', id: 'new_leaf', text: 'X' }, { kind: 'if_then', blockId: 'if_inner' }, 0)
    const outerInserted = insertedLeaf.find(b => b.id === 'if_outer') as Extract<ActionBlock, { kind: 'if_else' }>
    const innerInserted = outerInserted.thenBlocks[0] as Extract<ActionBlock, { kind: 'if_else' }>
    expect(innerInserted.thenBlocks.map(b => b.id)).toEqual(['new_leaf'])
  })

  it('supports interactive cross-branch drag-and-drop with insertion preview line, empty branch highlight, and depth/self-nesting rejection', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const action: ActionScript = {
      schemaVersion: 1,
      id: 'dnd-test',
      name: '跨分支拖拽测试',
      scope: 'character',
      equipped: false,
      range: 'melee',
      trigger: { kind: 'on_manual_cast' },
      body: [
        { kind: 'broadcast_log', id: 'log_root', text: '根播报' },
        {
          kind: 'if_else',
          id: 'if1',
          condition: { kind: 'last_roll', outcome: 'hit' },
          thenBlocks: [],
          elseBlocks: [{ kind: 'broadcast_log', id: 'log_else', text: '否则播报' }],
        },
      ],
    }

    const makeDataTransfer = () => {
      const store = new Map<string, string>()
      return {
        effectAllowed: 'all',
        dropEffect: 'move',
        setData: (type: string, val: string) => store.set(type, val),
        getData: (type: string) => store.get(type) ?? '',
      }
    }

    const fireDrag = (el: Element, type: string, dt: ReturnType<typeof makeDataTransfer>, clientY = 0) => {
      const ev = new Event(type, { bubbles: true, cancelable: true }) as Event & {
        dataTransfer: ReturnType<typeof makeDataTransfer>
        clientY: number
      }
      ev.dataTransfer = dt
      ev.clientY = clientY
      el.dispatchEvent(ev)
    }

    await act(async () => {
      root.render(<ActionEditorDialog character={character} initialActions={[action]} room={room} ready onSave={() => undefined} onClose={() => undefined} />)
    })

    // 1. Drag root block 'log_root' over empty if_else.thenBlocks -> highlights empty container and shows '松手放入此处', no preview line on root
    const dt1 = makeDataTransfer()
    const rootLogBlock = container.querySelector('[data-block-id="log_root"]')!
    const thenContainer = container.querySelector('[data-block-container="if_then:if1"]')!

    await act(async () => {
      fireDrag(rootLogBlock, 'dragstart', dt1)
      fireDrag(thenContainer, 'dragover', dt1)
    })
    expect(container.querySelector('[data-empty-drop="if_then:if1"]')?.classList.contains('is-drop-target')).toBe(true)
    expect(container.querySelector('[data-empty-drop="if_then:if1"]')?.textContent).toContain('松手放入此处')
    expect(container.querySelector('[data-drop-line^="root:"]')).toBeNull()

    await act(async () => {
      fireDrag(thenContainer, 'drop', dt1)
    })
    // Now 'log_root' is inside thenBlocks and the summary keeps the branch indentation.
    expect(thenContainer.querySelector('[data-block-id="log_root"]')).toBeTruthy()
    expect(container.textContent).toContain('若条件满足：')
    expect(container.textContent).toContain('- 根播报')

    // 2. Drag 'log_root' from thenBlocks over 'else' block top half -> renders Swiss blue drop line in if_else:if1 and moves it before 'log_else'
    const dt2 = makeDataTransfer()
    const movedBlock = container.querySelector('[data-block-id="log_root"]')!
    const elseBlock = container.querySelector('[data-block-id="log_else"]')!
    vi.spyOn(elseBlock, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      bottom: 180,
      height: 80,
      left: 0,
      right: 200,
      width: 200,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    })

    await act(async () => {
      fireDrag(movedBlock, 'dragstart', dt2)
      fireDrag(elseBlock, 'dragover', dt2, 110)
    })
    expect(container.querySelector('[data-drop-line="if_else:if1:0"]')).toBeTruthy()

    await act(async () => {
      fireDrag(elseBlock, 'drop', dt2, 110)
    })
    const elseContainer = container.querySelector('[data-block-container="if_else:if1"]')!
    const elseIds = Array.from(elseContainer.querySelectorAll('[data-block-id]')).map(el => el.getAttribute('data-block-id'))
    expect(elseIds).toEqual(['log_root', 'log_else'])

    // 3. Drag 'if1' into its own empty 'thenBlocks' -> shows invalid state and rejects drop
    const dt3 = makeDataTransfer()
    const ifBlock = container.querySelector('[data-block-id="if1"]')!
    await act(async () => {
      fireDrag(ifBlock, 'dragstart', dt3)
      fireDrag(thenContainer, 'dragover', dt3)
    })
    expect(container.querySelector('[data-empty-drop="if_then:if1"]')?.classList.contains('is-drop-invalid')).toBe(true)
    expect(container.querySelector('[data-empty-drop="if_then:if1"]')?.textContent).toContain('不能将积木拖入自身或子分支内')

    await act(async () => {
      fireDrag(thenContainer, 'drop', dt3)
    })
    // 'if1' remains in root
    expect(container.querySelector('[data-block-container="root"] > .ae-block-slot > [data-block-id="if1"]')).toBeTruthy()

    // 4. Drag palette chip '播报叙事卡' directly into empty thenBlocks
    const dt4 = makeDataTransfer()
    const paletteLogBtn = Array.from(container.querySelectorAll('.ae-palette button')).find(b => b.textContent?.includes('播报叙事卡'))!
    await act(async () => {
      fireDrag(paletteLogBtn, 'dragstart', dt4)
      fireDrag(thenContainer, 'dragover', dt4)
      fireDrag(thenContainer, 'drop', dt4)
    })
    expect(thenContainer.querySelectorAll('[data-block-id]').length).toBe(1)
  })

  it('persists sandbox tokens across action switches, supports adding/removing enemies & allies, and includes added units in dry-run', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const actions: ActionScript[] = [
      {
        schemaVersion: 1,
        id: 'act_aoe',
        name: '范围束缚',
        scope: 'character',
        equipped: true,
        range: 'melee',
        trigger: { kind: 'on_manual_cast' },
        body: [
          { kind: 'select_targets', id: 'sel1', mode: 'area_around_self', faction: 'enemy', range: 'melee' },
          { kind: 'apply_status', id: 'st1', target: 'targets', statusId: 'restrained', label: '束缚', polarity: 'debuff', expiresOn: 'manual' },
        ],
      },
      {
        schemaVersion: 1,
        id: 'act_single',
        name: '单体攻击',
        scope: 'character',
        equipped: false,
        range: 'far',
        trigger: { kind: 'on_manual_cast' },
        body: [
          { kind: 'select_targets', id: 'sel2', mode: 'single', faction: 'enemy', range: 'far' },
        ],
      },
    ]

    await act(async () => {
      root.render(<ActionEditorDialog character={character} initialActions={actions} room={room} ready onSave={() => undefined} onClose={() => undefined} />)
    })

    await act(async () => { (container.querySelector('.ae-sandbox-toggle__btn') as HTMLButtonElement).click() })
    const btn = (label: string) =>
      Array.from(container.querySelectorAll('.ae-minimap__toolbar button')).find(b => b.textContent?.trim() === label) as HTMLButtonElement

    // 1. Add enemy -> sim-enemy-3 created at nearest empty cell (adjacent to caster, within melee)
    await act(async () => { btn('+ 敌人').click() })
    expect(container.querySelector('[data-sim-token="sim-enemy-3"]')).toBeTruthy()

    // Add up to 6 enemies -> button becomes disabled
    for (let i = 0; i < 3; i++) {
      await act(async () => { btn('+ 敌人').click() })
    }
    expect(container.querySelectorAll('[data-sim-token^="sim-enemy-"]').length).toBe(6)
    expect(btn('+ 敌人').disabled).toBe(true)

    // Add ally -> sim-ally-2 created, add up to 6 allies -> button becomes disabled
    await act(async () => { btn('+ 盟友').click() })
    expect(container.querySelector('[data-sim-token="sim-ally-2"]')).toBeTruthy()
    for (let i = 0; i < 4; i++) {
      await act(async () => { btn('+ 盟友').click() })
    }
    expect(container.querySelectorAll('[data-sim-token^="sim-ally-"]').length).toBe(6)
    expect(btn('+ 盟友').disabled).toBe(true)

    // 2. Right-click removes non-caster token; right-clicking caster does not remove caster
    const enemy6 = container.querySelector('[data-sim-token="sim-enemy-6"]')!
    await act(async () => {
      enemy6.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-sim-token="sim-enemy-6"]')).toBeNull()
    expect(btn('+ 敌人').disabled).toBe(false)

    const caster = container.querySelector('[data-sim-token="sim-caster"]')!
    await act(async () => {
      caster.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-sim-token="sim-caster"]')).toBeTruthy()

    // Click to select sim-enemy-5 and remove via '移除选中' button
    const svg = container.querySelector('.ae-minimap__svg') as SVGSVGElement
    const enemy5 = container.querySelector('[data-sim-token="sim-enemy-5"]')!
    await act(async () => {
      enemy5.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 10, button: 0, clientX: 10, clientY: 10 }))
      svg.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 10, button: 0, clientX: 10, clientY: 10 }))
    })
    expect(btn('移除选中').disabled).toBe(false)
    await act(async () => { btn('移除选中').click() })
    expect(container.querySelector('[data-sim-token="sim-enemy-5"]')).toBeNull()
    expect(btn('移除选中').disabled).toBe(true)

    // 3. Drag sim-enemy-3 or move via drag, switch action on the left -> sandbox keeps added tokens & positions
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
    const enemy4 = container.querySelector('[data-sim-token="sim-enemy-4"]')!
    await act(async () => {
      enemy4.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 11, button: 0, clientX: 100, clientY: 100 }))
      svg.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 11, clientX: 20, clientY: 20 }))
      svg.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 11, button: 0, clientX: 20, clientY: 20 }))
    })
    expect(container.querySelector('[data-sim-token="sim-enemy-4"]')?.getAttribute('data-cell')).toBe('0,0')

    const secondActionBtn = Array.from(container.querySelectorAll('.ae-action-item__main')).find(b => b.textContent?.includes('单体攻击')) as HTMLButtonElement
    await act(async () => { secondActionBtn.click() })
    expect(container.querySelector('[data-sim-token="sim-enemy-3"]')).toBeTruthy()
    expect(container.querySelector('[data-sim-token="sim-ally-2"]')).toBeTruthy()
    expect(container.querySelector('[data-sim-token="sim-enemy-4"]')?.getAttribute('data-cell')).toBe('0,0')

    // 4. Switch back to '范围束缚' and run dry-run -> newly added sim-enemy-3 (adjacent to caster) gets 束缚 badge!
    const firstActionBtn = Array.from(container.querySelectorAll('.ae-action-item__main')).find(b => b.textContent?.includes('范围束缚')) as HTMLButtonElement
    await act(async () => { firstActionBtn.click() })
    const dryRunBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('▶ 模拟运行'))!
    await act(async () => { dryRunBtn.click() })
    expect(container.querySelector('[data-sim-token="sim-enemy-3"] [data-sim-badge="束"]')).toBeTruthy()

    // 5. '重置站位' restores default 4 tokens (1 caster + 2 enemies + 1 ally) and clears badges
    await act(async () => { btn('重置站位').click() })
    expect(container.querySelectorAll('[data-sim-token]').length).toBe(4)
    expect(container.querySelector('[data-sim-token="sim-enemy-3"]')).toBeNull()
    expect(container.querySelector('[data-sim-token="sim-ally-2"]')).toBeNull()
    expect(container.querySelector('[data-sim-token="sim-enemy-1"] [data-sim-badge="束"]')).toBeNull()
  })

  it('collapses dry-run sandbox by default, toggles cleanly without lag warning text, and runs text trace while collapsed', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const action: ActionScript = {
      schemaVersion: 1,
      id: 'act_log',
      name: '默认收起测试',
      scope: 'character',
      equipped: false,
      range: 'melee',
      trigger: { kind: 'on_manual_cast' },
      body: [{ kind: 'broadcast_log', id: 'log1', text: '沙盘收起也可运行' }],
    }

    await act(async () => {
      root.render(<ActionEditorDialog character={character} initialActions={[action]} room={room} ready onSave={() => undefined} onClose={() => undefined} />)
    })

    // Collapsed by default: no SVG mounted, toggle button shows '展开演练沙盘'
    const toggleBtn = container.querySelector('.ae-sandbox-toggle__btn') as HTMLButtonElement
    expect(toggleBtn).toBeTruthy()
    expect(toggleBtn.textContent).toContain('展开演练沙盘')
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('.ae-minimap')).toBeNull()
    expect(container.querySelector('.ae-minimap__svg')).toBeNull()

    // Dry-run still works while collapsed
    const dryRunBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('▶ 模拟运行'))!
    await act(async () => { dryRunBtn.click() })
    expect(container.querySelector('.ae-trace-list')?.textContent).toContain('沙盘收起也可运行')

    // Click to expand -> renders sandbox without '可能会造成轻微卡顿'
    await act(async () => { toggleBtn.click() })
    expect(toggleBtn.textContent).toContain('收起演练沙盘')
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('.ae-minimap__svg')).toBeTruthy()
    expect(container.textContent).not.toContain('可能会造成轻微卡顿')

    // Click to collapse again -> unmounts sandbox SVG
    await act(async () => { toggleBtn.click() })
    expect(toggleBtn.textContent).toContain('展开演练沙盘')
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('.ae-minimap')).toBeNull()
    expect(container.querySelector('.ae-minimap__svg')).toBeNull()
  })

  it('allows clicking anywhere on sidebar action card (meta blank area & range tag) to select while op buttons stop propagation', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const actions: ActionScript[] = [
      { schemaVersion: 1, id: 'c1', name: '行动甲', scope: 'character', equipped: true, range: 'melee', trigger: { kind: 'on_manual_cast' }, body: [] },
      { schemaVersion: 1, id: 'c2', name: '行动乙', scope: 'character', equipped: false, range: 'far', trigger: { kind: 'on_manual_cast' }, body: [] },
    ]

    await act(async () => {
      root.render(<ActionEditorDialog character={character} initialActions={actions} room={room} ready onSave={() => undefined} onClose={() => undefined} />)
    })

    const nameInput = () => container.querySelector('input[aria-label="行动名称"]') as HTMLInputElement
    expect(nameInput().value).toBe('行动甲')

    // Click the blank bottom meta area of card 2 (between tag and ops)
    const cards = Array.from(container.querySelectorAll('.ae-action-item'))
    const card2Meta = cards[1].querySelector('.ae-action-item__meta') as HTMLElement
    await act(async () => { card2Meta.click() })
    expect(nameInput().value).toBe('行动乙')
    expect(cards[1].classList.contains('is-selected')).toBe(true)

    // Click range tag on card 1 -> switches back to 行动甲
    const card1Tag = cards[0].querySelector('.ae-tag') as HTMLElement
    await act(async () => { card1Tag.click() })
    expect(nameInput().value).toBe('行动甲')
    expect(cards[0].classList.contains('is-selected')).toBe(true)

    // Clicking '装配' on card 2 moves it to equipped without selecting card 2 (selection remains on 行动甲)
    const equipCard2Btn = Array.from(cards[1].querySelectorAll('.ae-action-item__ops button')).find(b => b.textContent?.trim() === '装配') as HTMLButtonElement
    await act(async () => { equipCard2Btn.click() })
    expect(container.textContent).toContain('装配区 (2/6)')
    expect(nameInput().value).toBe('行动甲')
  })

  it('supports move_token self option and deal_damage scaleByStat dropdown in editor UI', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    character.spellcastTrait = 'knowledge'
    character.attributes.knowledge = '2'
    character.proficiency = 2
    const action: ActionScript = {
      schemaVersion: 1,
      id: 'r2_ui',
      name: '二轮UI测试',
      scope: 'character',
      equipped: false,
      range: 'far',
      trigger: { kind: 'on_manual_cast' },
      body: [
        { kind: 'move_token', id: 'mv', target: 'targets', direction: 'knockback', cells: 2 },
        { kind: 'deal_damage', id: 'dm', formula: '1d8+3', scaleByProficiency: true, damageType: 'magic' },
      ],
    }
    await act(async () => {
      root.render(<ActionEditorDialog character={character} initialActions={[action]} room={room} ready onSave={() => undefined} onClose={() => undefined} />)
    })

    const mvBlock = container.querySelector('[data-block-id="mv"]')!
    const targetSel = mvBlock.querySelector('select') as HTMLSelectElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(targetSel, 'self')
      targetSel.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(mvBlock.textContent).toContain('靠近目标')
    expect(mvBlock.textContent).toContain('远离目标')
    expect(container.textContent).toContain('将自身移向目标至近战')

    const dmBlock = container.querySelector('[data-block-id="dm"]')!
    const scaleSel = dmBlock.querySelector('select[aria-label="骰数缩放"]') as HTMLSelectElement
    expect(scaleSel.value).toBe('proficiency')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(scaleSel, 'spellcast')
      scaleSel.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.textContent).toContain('造成1d8+3魔法伤害（按施法属性值缩放）')
  })

  it('imports and saves more than 24 actions (e.g. 37 draft cards) while keeping equipped limit at 6', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const onSave = vi.fn()
    const pack37: ActionScript[] = Array.from({ length: 37 }, (_, i) => ({
      schemaVersion: 1,
      id: `draft_${i + 1}`,
      name: `领域卡 ${i + 1}`,
      scope: 'character',
      equipped: false,
      range: 'melee',
      trigger: { kind: 'on_manual_cast' },
      body: [{ kind: 'broadcast_log', id: `log_${i + 1}`, text: `效果 ${i + 1}` }],
    }))

    await act(async () => {
      root.render(<ActionEditorDialog character={character} initialActions={[]} room={room} ready onSave={onSave} onClose={() => undefined} />)
    })

    const importBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '导入 JSON') as HTMLButtonElement
    await act(async () => { importBtn.click() })
    const textarea = container.querySelector('textarea[aria-label="行动包 JSON"]') as HTMLTextAreaElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, JSON.stringify(pack37))
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
      textarea.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const confirmImportBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('校验并导入覆盖')) as HTMLButtonElement
    await act(async () => { confirmImportBtn.click() })

    expect(container.textContent).toContain('草稿区 (37)')
    expect(container.textContent).toContain('已导入 37 个行动')

    const saveBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '保存并关闭') as HTMLButtonElement
    await act(async () => { saveBtn.click() })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave.mock.calls[0][0]).toHaveLength(37)
  })

  it('renders concise deal_damage output in dry-run trace without formula brackets', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const action: ActionScript = {
      schemaVersion: 1,
      id: 'concise_dmg',
      name: '精简伤害演练',
      scope: 'character',
      equipped: false,
      range: 'melee',
      trigger: { kind: 'on_manual_cast' },
      body: [
        { kind: 'select_targets', id: 'sel', mode: 'area_around_self', faction: 'enemy', range: 'melee' },
        { kind: 'deal_damage', id: 'dmg', formula: '2d6+1', scaleByProficiency: true, halfDamage: true, damageType: 'physical' },
      ],
    }

    await act(async () => {
      root.render(<ActionEditorDialog character={character} initialActions={[action]} room={room} ready onSave={() => undefined} onClose={() => undefined} />)
    })

    const dryRunBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('▶ 模拟运行'))!
    await act(async () => { dryRunBtn.click() })
    const traceText = container.querySelector('.ae-trace-list')?.textContent ?? ''
    expect(traceText).toMatch(/对 .+ 造成 \d+ 点物理伤害/)
    expect(traceText).not.toContain('基础 ')
    expect(traceText).not.toContain('半伤')
  })

  it('switches DynamicIntInput floor between 至少 1, 至少 2, and 不设保底 via select dropdown', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const onSave = vi.fn()
    const action: ActionScript = {
      schemaVersion: 1,
      id: 'dyn_floor',
      name: '动态保底测试',
      scope: 'character',
      equipped: false,
      trigger: { kind: 'on_manual_cast' },
      body: [
        { kind: 'modify_resource', id: 'mod', target: 'self', resource: 'indicator', indicatorName: '剑意', mode: 'add', amount: 1 },
      ],
    }

    await act(async () => {
      root.render(<ActionEditorDialog character={character} initialActions={[action]} room={room} ready onSave={onSave} onClose={() => undefined} />)
    })

    const toggleBtn = container.querySelector('button[aria-label="数量改为引用属性"]') as HTMLButtonElement
    await act(async () => { toggleBtn.click() })

    const floorSel = container.querySelector('select[aria-label="数量保底"]') as HTMLSelectElement
    expect(floorSel).toBeTruthy()
    expect(Array.from(floorSel.options).map(o => o.textContent)).toEqual(['至少 1', '至少 2', '不设保底'])
    expect(floorSel.value).toBe('1')

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(floorSel, '2')
      floorSel.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.textContent).toContain('（至少 2）')

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(floorSel, '')
      floorSel.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.textContent).not.toContain('（至少')

    const saveBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '保存并关闭') as HTMLButtonElement
    await act(async () => { saveBtn.click() })
    expect(onSave).toHaveBeenCalledTimes(1)
    const savedBlock = onSave.mock.calls[0][0][0].body[0]
    expect(savedBlock.amount).toEqual({ kind: 'stat', stat: 'agility' })
  })

  it('lays out sidebar tools in two rows, appends single AI JSON to drafts, and opens read-only guide dialog with TOC and clipboard prompt', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    await act(async () => {
      root.render(<ActionEditorDialog character={character} initialActions={[]} room={room} ready onSave={() => undefined} onClose={() => undefined} />)
    })

    // Sidebar three-row layout check
    const toolRows = container.querySelectorAll('.ae-sidebar__tools-row')
    expect(toolRows).toHaveLength(3)
    expect(Array.from(toolRows[0].querySelectorAll('button')).map(b => b.textContent?.trim())).toEqual(['+ 空白行动', '从模板新建 ▾'])
    expect(Array.from(toolRows[1].querySelectorAll('button')).map(b => b.textContent?.trim())).toEqual(['导入 JSON', '导出 JSON'])
    expect(Array.from(toolRows[2].querySelectorAll('button')).map(b => b.textContent?.trim())).toEqual(['使用指南', '反馈/建议'])
    expect(container.textContent).not.toContain('默认收起以保持切换流畅')

    // Open read-only guide dialog
    const guideBtn = Array.from(toolRows[2].querySelectorAll('button')).find(b => b.textContent?.trim() === '使用指南') as HTMLButtonElement
    await act(async () => { guideBtn.click() })

    const guideDialog = container.querySelector('.ae-guide-dialog') as HTMLDialogElement
    expect(guideDialog).toBeTruthy()
    expect(guideDialog.hasAttribute('open')).toBe(true)
    expect(guideDialog.classList.contains('notes-dialog')).toBe(false)
    expect(guideDialog.querySelector('.notes-editor')).toBeNull()
    expect(guideDialog.textContent).not.toContain('内置文档 · 只读')
    expect(guideDialog.textContent).toContain('行动编辑器使用指南')
    expect(guideDialog.textContent).toContain('第一章：零基础新手入门')
    expect(guideDialog.textContent).toContain('第二章：AI 帮写提示词（复制即用）')
    // Beginner examples & plain-language guidance without bare English in chapter 1
    const ch1Text = guideDialog.querySelector('#guide-ch1')?.textContent ?? ''
    expect(ch1Text).toContain('余烬之握')
    expect(ch1Text).toContain('滂沱剑雨')
    expect(ch1Text).toContain('护身爆发')
    expect(ch1Text).toContain('飞行奇术')
    expect(ch1Text).toContain('满足条件时执行')
    expect(ch1Text).not.toContain('Token')
    // Read-only: no save button and no textarea/input inside guide dialog
    expect(Array.from(guideDialog.querySelectorAll('button')).some(b => b.textContent?.trim() === '保存')).toBe(false)
    expect(guideDialog.querySelectorAll('textarea, input')).toHaveLength(0)

    // TOC items and smooth jump
    const tocItems = Array.from(guideDialog.querySelectorAll('.ae-guide-toc__item')) as HTMLButtonElement[]
    expect(tocItems.map(item => item.textContent?.trim())).toEqual([
      '第一章：零基础新手入门',
      '1.1 行动编辑器是什么？',
      '1.2 手把手实战：拼出第一张卡',
      '1.3 常见积木大白话速查',
      '1.4 试跑验证与新手问答',
      '第二章：AI 帮写提示词（复制即用）',
      '2.1 零基础 4 步用法',
      '2.2 完整系统提示词',
    ])
    const sec22 = guideDialog.querySelector('#guide-2-2') as HTMLElement
    const scrollIntoViewMock = vi.fn()
    sec22.scrollIntoView = scrollIntoViewMock
    const toc22 = tocItems.find(item => item.textContent?.trim() === '2.2 完整系统提示词')!
    await act(async () => { toc22.click() })
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1)
    expect(toc22.classList.contains('is-active')).toBe(true)

    // Copy AI prompt button
    const copyPromptBtn = Array.from(guideDialog.querySelectorAll('button')).find(b => b.textContent?.trim() === '一键复制提示词') as HTMLButtonElement
    await act(async () => { copyPromptBtn.click() })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith(GUIDE_AI_PROMPT)
    expect(guideDialog.textContent).toContain('已复制到剪贴板')

    // Latest DSL keywords and valid embedded JSON examples
    expect(GUIDE_AI_PROMPT).toContain('schemaVersion')
    expect(GUIDE_AI_PROMPT).toContain('MAX_DEPTH = 3')
    expect(GUIDE_AI_PROMPT).toContain('MAX_BLOCKS = 60')
    expect(GUIDE_AI_PROMPT).toContain('area_around_target')
    expect(GUIDE_AI_PROMPT).toContain('aoeRadius')
    expect(GUIDE_AI_PROMPT).toContain('scaleByStat')
    expect(GUIDE_AI_PROMPT).toContain('conditionalBonuses')
    expect(GUIDE_AI_PROMPT).toContain('distanceMode')
    expect(GUIDE_AI_PROMPT).toContain('skippable')
    expect(GUIDE_AI_PROMPT).toContain('not_full')
    expect(GUIDE_AI_PROMPT).toContain('vulnerable')
    expect(GUIDE_AI_PROMPT).toContain('restrained')
    expect(GUIDE_AI_PROMPT).toContain('hidden')
    expect(() => validateActionScript(GUIDE_AI_EXAMPLE_AOE_SPELL)).not.toThrow()
    expect(() => validateActionScript(GUIDE_AI_EXAMPLE_DASH_STRIKE)).not.toThrow()

    // Fallback message when clipboard API fails
    writeText.mockRejectedValueOnce(new Error('denied'))
    await act(async () => { copyPromptBtn.click() })
    expect(guideDialog.textContent).toContain('请按 Ctrl+C 手动全选复制下方提示词')

    // Close guide dialog and verify appending single AI example JSON to drafts works
    const closeGuideBtn = Array.from(guideDialog.querySelectorAll('.ae-guide-bar__actions button')).find(b => b.textContent?.trim() === '关闭') as HTMLButtonElement
    await act(async () => { closeGuideBtn.click() })
    expect(container.querySelector('.ae-guide-dialog')).toBeNull()

    const importBtn = Array.from(toolRows[1].querySelectorAll('button')).find(b => b.textContent?.trim() === '导入 JSON') as HTMLButtonElement
    await act(async () => { importBtn.click() })
    const textarea = container.querySelector('textarea[aria-label="行动包 JSON"]') as HTMLTextAreaElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, JSON.stringify(GUIDE_AI_EXAMPLE_AOE_SPELL))
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
      textarea.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const appendBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '追加到草稿区') as HTMLButtonElement
    await act(async () => { appendBtn.click() })
    expect(container.textContent).toContain('草稿区 (1)')
    expect(container.textContent).toContain('星陨震爆')
  })

  it('plays closing animation before unmounting guide dialog when CSS animation is active, and closes immediately on reduced motion', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]

    await act(async () => {
      root.render(<ActionEditorDialog character={character} initialActions={[]} room={room} ready onSave={() => undefined} onClose={() => undefined} />)
    })

    const guideBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '使用指南') as HTMLButtonElement
    await act(async () => { guideBtn.click() })
    let guideDialog = container.querySelector('.ae-guide-dialog') as HTMLDialogElement
    expect(guideDialog).toBeTruthy()

    const origGetComputedStyle = window.getComputedStyle
    const computedSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation(el => {
      const base = origGetComputedStyle.call(window, el)
      if ((el as Element).classList?.contains('is-closing')) {
        return { ...base, animationName: 'ae-guide-out', animationDuration: '0.15s' } as CSSStyleDeclaration
      }
      return base
    })

    try {
      // Closing via Escape/cancel waits for animationend when animation is active
      await act(async () => {
        guideDialog.dispatchEvent(new Event('cancel', { bubbles: false, cancelable: true }))
      })
      guideDialog = container.querySelector('.ae-guide-dialog') as HTMLDialogElement
      expect(guideDialog).toBeTruthy()
      expect(guideDialog.classList.contains('is-closing')).toBe(true)

      await act(async () => {
        guideDialog.dispatchEvent(new Event('animationend'))
      })
      expect(container.querySelector('.ae-guide-dialog')).toBeNull()

      // With prefers-reduced-motion: reduce, close unmounts immediately without waiting for animationend
      const origMatchMedia = window.matchMedia
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: query === '(prefers-reduced-motion: reduce)',
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      })
      try {
        await act(async () => { guideBtn.click() })
        guideDialog = container.querySelector('.ae-guide-dialog') as HTMLDialogElement
        const closeBtn = Array.from(guideDialog.querySelectorAll('.ae-guide-bar__actions button')).find(b => b.textContent?.trim() === '关闭') as HTMLButtonElement
        await act(async () => { closeBtn.click() })
        expect(container.querySelector('.ae-guide-dialog')).toBeNull()
      } finally {
        Object.defineProperty(window, 'matchMedia', { configurable: true, value: origMatchMedia })
      }
    } finally {
      computedSpy.mockRestore()
    }
  })
})
