// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoomV2Fixture } from '../../../packages/shared/src/__tests__/fixtures/room-v2-fixture'
import ActionEditorDialog from '../desktop/actions/ActionEditorDialog'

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

    // Open preset menu and add "常规武器攻击"
    const presetBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('从模板新建'))!
    await act(async () => { presetBtn.click() })
    const weaponPreset = Array.from(container.querySelectorAll('[role="menuitem"]')).find(b => b.textContent?.includes('常规武器攻击')) as HTMLButtonElement
    expect(weaponPreset).toBeTruthy()
    await act(async () => { weaponPreset.click() })

    expect(container.textContent).toContain('草稿区 (1)')
    expect(container.textContent).toContain('常规武器攻击')
    // Live Chinese summary renders immediately
    expect(container.textContent).toContain('实时中文规则卡')
    expect(container.textContent).toContain('进行primary_weapon动作检定')

    // Move from Drafts to Equipped
    const equipBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '装配')!
    await act(async () => { equipBtn.click() })
    expect(container.textContent).toContain('装配区 (1/6)')
    expect(container.textContent).toContain('草稿区 (0)')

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

    // Save all actions
    const saveBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('保存全部行动'))!
    await act(async () => { saveBtn.click() })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave.mock.calls[0][0]).toHaveLength(1)
    expect(onSave.mock.calls[0][0][0].equipped).toBe(true)
  })
})
