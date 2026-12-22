// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRoomV2Fixture } from '../../../packages/shared/src/__tests__/fixtures/room-v2-fixture'
import CharacterPanelBoard from '../desktop/components/character-panel/CharacterPanelBoard'
import StatusEditorDialog from '../desktop/status/StatusEditorDialog'
import { runCommittedTriggers } from '../desktop/status/status-triggers'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  vi.restoreAllMocks()
})

function mount(element: React.ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  cleanups.push(async () => { await act(async () => root.unmount()); container.remove() })
  act(() => { root.render(element) })
  return container
}

describe('rest UI controls and status triggers', () => {
  it('renders GM short/long rest toggles in the 玩家 section header with active blue state and mutual exclusion', () => {
    const fixture = createRoomV2Fixture()
    const onSetRest = vi.fn()
    const baseProps = {
      roomId: fixture.roomId,
      characters: fixture.characters,
      page: 0,
      ready: true,
      onPage: vi.fn(),
      onHope: vi.fn(),
      onMark: vi.fn(),
      onDetail: vi.fn(),
      onDelete: vi.fn(),
      onAddIndicator: vi.fn(),
      onAdjustIndicator: vi.fn(),
      onQuickRollStat: vi.fn(),
      isGm: true,
      onSetRest,
    }

    const container = mount(<CharacterPanelBoard {...baseProps} activeRest="short" />)
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.section-head .rest-btn')]
    expect(buttons.map(btn => btn.textContent)).toEqual(['结束短休', '开始长休'])
    expect(buttons[0].classList.contains('is-active')).toBe(true)
    expect(buttons[1].disabled).toBe(true)
    act(() => { buttons[0].click() })
    expect(onSetRest).toHaveBeenCalledWith(null)
  })

  it('hides PL rest buttons when idle and shows 5 short/long action buttons when active', () => {
    const fixture = createRoomV2Fixture()
    const char = fixture.characters[0]!
    const onRestAction = vi.fn()
    const baseProps = {
      roomId: fixture.roomId,
      characters: fixture.characters,
      page: 0,
      ready: true,
      onPage: vi.fn(),
      onHope: vi.fn(),
      onMark: vi.fn(),
      onDetail: vi.fn(),
      onDelete: vi.fn(),
      onAddIndicator: vi.fn(),
      onAdjustIndicator: vi.fn(),
      onQuickRollStat: vi.fn(),
      isGm: false,
      myBoundCharacterName: char.name,
      onRestAction,
    }

    const idle = mount(<CharacterPanelBoard {...baseProps} activeRest={null} />)
    expect(idle.querySelector('.rest-controls')).toBeNull()

    const short = mount(<CharacterPanelBoard {...baseProps} activeRest="short" />)
    const shortButtons = [...short.querySelectorAll<HTMLButtonElement>('.section-head .rest-btn')]
    expect(shortButtons.map(btn => btn.textContent)).toEqual(['恢复生命', '缓解压力', '修理护甲', '+1 希望', '+2 希望'])
    act(() => { shortButtons[0].click() })
    expect(onRestAction).toHaveBeenCalledWith(char, 'heal_hp')

    const long = mount(<CharacterPanelBoard {...baseProps} activeRest="long" />)
    const longButtons = [...long.querySelectorAll<HTMLButtonElement>('.section-head .rest-btn')]
    expect(longButtons.map(btn => btn.textContent)).toEqual(['回满生命', '清零压力', '修满护甲', '+1 希望', '+2 希望'])
    act(() => { longButtons[3].click() })
    expect(onRestAction).toHaveBeenCalledWith(char, 'gain_hope_1')
  })

  it('exposes 短休时 / 长休时 / 休息时 options in StatusEditorDialog', () => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true }
    HTMLDialogElement.prototype.close = function () { this.open = false }
    const container = mount(
      <StatusEditorDialog
        statusDefs={[{
          id: 'custom_rest_test',
          name: '测试休整状态',
          polarity: 'buff',
          clearOn: 'short_rest',
          clearCount: 1,
          modifiers: [],
          triggers: [{ id: 't1', when: 'any_rest', blocks: [] }],
        }]}
        statusAutomationEnabled
        ready
        onSaveDef={vi.fn()}
        onDeleteDef={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    const optionTexts = [...container.querySelectorAll('option')].map(option => option.textContent)
    expect(optionTexts).toContain('短休时')
    expect(optionTexts).toContain('长休时')
    expect(optionTexts).toContain('休息时')
  })

  it('fires short_rest and any_rest status triggers on committed room.restChanged event', async () => {
    const room = createRoomV2Fixture()
    const char = room.characters[0]!
    room.automation = { ...room.automation!, statusAutomationEnabled: true }
    room.statusDefs = [{
      id: 'rest_buff',
      name: '营火鼓舞',
      polarity: 'buff',
      clearOn: 'manual',
      modifiers: [],
      triggers: [
        { id: 't_short', when: 'short_rest', blocks: [{ id: 'b1', kind: 'modify_resource', target: 'self', resource: 'hope', mode: 'add', amount: 1 }] },
        { id: 't_any', when: 'any_rest', blocks: [{ id: 'b2', kind: 'modify_resource', target: 'self', resource: 'hope', mode: 'add', amount: 1 }] },
      ],
    }]
    room.statuses = [{
      id: 'st-1',
      actorKey: `pc:${char.name}`,
      statusId: 'rest_buff',
      label: '营火鼓舞',
      polarity: 'buff',
      stacks: 1,
      visibility: 'public',
      expiresOn: 'manual',
      clearOn: 'manual',
    }]
    const submitted: Array<Record<string, unknown>> = []
    const submit = vi.fn((cmd: Record<string, unknown>) => { submitted.push(cmd); return 'req-1' })
    await runCommittedTriggers(room, {
      type: 'room.restChanged',
      activeRest: 'short',
      seq: room.seq + 1,
      requestId: 'r-rest',
      statusExecutor: 'all',
    }, { submit, waitForCommit: vi.fn(), waitForEvent: vi.fn() } as never)

    const logTexts = submitted.filter(cmd => cmd.type === 'room.appendLog').map(cmd => String(cmd.text ?? ''))
    expect(logTexts.some(text => text.includes('短休时'))).toBe(true)
    expect(logTexts.some(text => text.includes('休息时'))).toBe(true)
  })

  it('renders 玩家 section header and GM rest toggles even when room has zero characters', () => {
    const onSetRest = vi.fn()
    const container = mount(
      <CharacterPanelBoard
        roomId="empty-room"
        characters={[]}
        page={0}
        ready
        onPage={vi.fn()}
        onHope={vi.fn()}
        onMark={vi.fn()}
        onDetail={vi.fn()}
        onDelete={vi.fn()}
        onAddIndicator={vi.fn()}
        onAdjustIndicator={vi.fn()}
        onQuickRollStat={vi.fn()}
        isGm
        activeRest={null}
        onSetRest={onSetRest}
      />,
    )
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.section-head .rest-btn')]
    expect(buttons.map(btn => btn.textContent)).toEqual(['开始短休', '开始长休'])
    expect(container.querySelector('.empty-state')?.textContent).toContain('暂无角色')
    act(() => { buttons[0].click() })
    expect(onSetRest).toHaveBeenCalledWith('short')
  })

  it('fires threshold status triggers on character.restActionResolved when resource crosses threshold', async () => {
    const room = createRoomV2Fixture()
    const char = room.characters[0]!
    char.resources.hp = [true, true, true, false, false, false]
    room.automation = { ...room.automation!, statusAutomationEnabled: true }
    room.statusDefs = [{
      id: 'recovery_threshold',
      name: '重振旗鼓',
      polarity: 'buff',
      clearOn: 'manual',
      modifiers: [],
      triggers: [{
        id: 't_thresh',
        when: 'on_roll',
        triggerMode: 'threshold',
        threshold: { metric: 'hpMarked', op: '<=', value: 1 },
        blocks: [{ id: 'b1', kind: 'modify_resource', target: 'self', resource: 'hope', mode: 'add', amount: 1 }],
      }],
    }]
    room.statuses = [{
      id: 'st-thresh',
      actorKey: `pc:${char.name}`,
      statusId: 'recovery_threshold',
      label: '重振旗鼓',
      polarity: 'buff',
      stacks: 1,
      visibility: 'public',
      expiresOn: 'manual',
      clearOn: 'manual',
    }]
    const submitted: Array<Record<string, unknown>> = []
    const submit = vi.fn((cmd: Record<string, unknown>) => { submitted.push(cmd); return 'req-2' })
    await runCommittedTriggers(room, {
      type: 'character.restActionResolved',
      name: char.name,
      generation: char.generation,
      rest: 'short',
      action: 'heal_hp',
      resources: { ...char.resources, hp: [false, false, false, false, false, false] },
      seq: room.seq + 1,
      requestId: 'r-heal',
      statusExecutor: 'all',
    }, { submit, waitForCommit: vi.fn(), waitForEvent: vi.fn() } as never)

    const logTexts = submitted.filter(cmd => cmd.type === 'room.appendLog').map(cmd => String(cmd.text ?? ''))
    expect(logTexts.some(text => text.includes('重振旗鼓') && text.includes('生命已标记 <= 1'))).toBe(true)
  })
})
