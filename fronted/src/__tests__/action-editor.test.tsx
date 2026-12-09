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
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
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

  it('adds an action from preset, toggles Drafts/Equipped, updates live Chinese summary, and runs Dry-Run', async () => {
    const room = createRoomV2Fixture()
    const character = room.characters[0]
    const onSave = vi.fn()

    await act(async () => {
      root.render(
        <ActionEditorDialog
          character={character}
          initialActions={[]}
          room={room}
          ready={true}
          onSave={onSave}
          onClose={() => undefined}
        />
      )
    })

    expect(container.textContent).toContain('装配区 (0/6)')
    expect(container.textContent).toContain('草稿区 (0)')
    expect(container.textContent).not.toContain('ACTION EDITOR')
    expect(container.textContent).not.toContain('Dry-Run')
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

    // Live Chinese summary renders immediately without English DSL tokens
    expect(container.textContent).toContain('实时中文规则卡')
    expect(container.textContent).toContain('进行主手武器动作检定，难度目标难度')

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

    // Move from Drafts to Equipped via segmented toggle
    const segGroup = container.querySelector('.ae-segmented')!
    const segEquipBtn = Array.from(segGroup.querySelectorAll('button')).find(b => b.textContent?.trim() === '装配区')!
    await act(async () => { segEquipBtn.click() })
    expect(container.textContent).toContain('装配区 (1/6)')
    expect(container.textContent).toContain('草稿区 (0)')
    expect(segEquipBtn.classList.contains('is-active')).toBe(true)

    // Append a broadcast_log block and confirm live Chinese summary updates
    const addLogBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('播报叙事卡'))!
    await act(async () => { addLogBtn.click() })
    expect(container.textContent).toContain('触发了领域卡效果。')

    // Run Dry-Run simulator
    const dryRunBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('试跑一次'))!
    await act(async () => { dryRunBtn.click() })
    const trace = container.querySelector('.ae-trace-list')
    expect(trace).toBeTruthy()
    expect(trace!.textContent).toContain('选择 1 个目标')
    expect(trace!.textContent).toContain('动作检定')
    expect(trace!.textContent).not.toMatch(/\b(hit|miss|critical|physical|magic)\b/)

    // Save all actions
    const saveBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('保存全部行动'))!
    await act(async () => { saveBtn.click() })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave.mock.calls[0][0]).toHaveLength(1)
    expect(onSave.mock.calls[0][0][0].equipped).toBe(true)
  })
})
