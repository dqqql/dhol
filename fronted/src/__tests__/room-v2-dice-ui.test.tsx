// @vitest-environment jsdom
import type { DiceRollRecord, RoomLogEntry } from '@dhgc/shared/desktop'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import DicePanel from '../desktop/components/DicePanel'

it('shows a pending server roll without inventing a temporary result', () => {
  const html = renderToStaticMarkup(<DicePanel dice={[]} ready pending activeTab="dual" onActiveTabChange={vi.fn()} onRoll={vi.fn()} onClear={vi.fn()} />)
  expect(html).toContain('掷骰中')
  expect(html).not.toMatch(/>\d+<\/b>/)
})

it('renders 关键成功 verdict and hist-tag--crit badge for critical duality rolls', () => {
  const critRoll: DiceRollRecord = {
    id: 'crit-1',
    created_at: new Date().toISOString(),
    actor_player_id: 'p1',
    actor_name: 'Player One',
    normalized_formula: '2d12',
    request: { mode: 'dual', modifier_mode: 'normal', repeat: 1, modifier: 0, dice: [] },
    mode: 'dual',
    modifier_mode: 'normal',
    results: [
      {
        total: 20,
        critical: true,
        outcome: 'critical',
        hope: 10,
        fear: 10,
        primary_rolls: [10, 10],
        terms: [],
      },
    ],
  }

  const html = renderToStaticMarkup(<DicePanel dice={[critRoll]} ready pending={false} activeTab="dual" onActiveTabChange={vi.fn()} onRoll={vi.fn()} onClear={vi.fn()} />)
  expect(html).toContain('关键成功')
  expect(html).not.toContain('大成功')
  expect(html).toContain('hist-tag--crit')
})

it('shows rolled values in history without a redundant standard dice tag', () => {
  const roll: DiceRollRecord = {
    id: 'standard-1', created_at: new Date().toISOString(), actor_player_id: 'p1', actor_name: 'Player One',
    normalized_formula: '1d6 + 2d8 + 2',
    request: { mode: 'standard', modifier_mode: 'normal', repeat: 1, modifier: 2, dice: [{ sides: 6, count: 1 }, { sides: 8, count: 2 }] },
    mode: 'standard', modifier_mode: 'normal',
    results: [{ total: 14, critical: false, primary_rolls: [], terms: [
      { notation: '1d6', sides: 6, count: 1, rolls: [3], subtotal: 3 },
      { notation: '2d8', sides: 8, count: 2, rolls: [4, 5], subtotal: 9 },
    ] }],
  }

  const html = renderToStaticMarkup(<DicePanel dice={[roll]} ready pending={false} activeTab="dual" onActiveTabChange={vi.fn()} onRoll={vi.fn()} onClear={vi.fn()} />)
  expect(html).toContain('1d6[3] + 2d8[4, 5] + 2')
  expect(html).not.toContain('class="hist-tag ')
})

it('renders action room logs collapsed by default and expands ordered steps on click, while keeping non-action logs open', () => {
  const actionEntry: RoomLogEntry = {
    id: 'act-1',
    text: '阿岚 使用「旋风斩」：动作检定 19，命中 · 伤害 8',
    createdAt: '2026-12-16T05:00:00.000Z',
    actorId: 'p1',
    actorName: '玩家甲',
    tag: '行动',
    notice: {
      kind: 'action.executed',
      actor: '阿岚',
      action: '旋风斩',
      target: '哥布林',
      result: '动作检定 19，命中 · 伤害 8',
      tone: 'hit',
      category: '行动',
      steps: [
        { label: '掷骰', value: '动作检定 19，命中' },
        { label: '伤害', value: '造成 8 点物理伤害' },
      ],
    },
  }
  const diceEntry: RoomLogEntry = {
    id: 'dice-1',
    text: '掷敏捷 希望 d12 + 恐惧 d12 + 2 = 16',
    createdAt: '2026-12-16T05:01:00.000Z',
    actorId: 'p1',
    actorName: '玩家甲',
    tag: '掷骰',
    notice: {
      kind: 'dice.rolled',
      actor: '阿岚',
      action: '掷敏捷',
      result: '16（希望）',
      tone: 'hit',
      category: '掷骰',
      steps: [{ label: '公式', value: '希望 d12 + 恐惧 d12 + 2' }],
    },
  }

  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  try {
    act(() => {
      root.render(
        <DicePanel
          dice={[]}
          ready
          pending={false}
          activeTab="dual"
          onActiveTabChange={vi.fn()}
          onRoll={vi.fn()}
          onClear={vi.fn()}
          betaEnabled
          roomLog={[
            { id: actionEntry.id, text: actionEntry.text, time: '13:00:00', tag: actionEntry.tag, entry: actionEntry },
            { id: diceEntry.id, text: diceEntry.text, time: '13:01:00', tag: diceEntry.tag, entry: diceEntry },
          ]}
        />,
      )
    })

    // Action log is collapsed by default: shows summary + expand button, hides ordered trace
    expect(host.textContent).toContain('动作检定 19，命中 · 伤害 8')
    expect(host.querySelector('.room-log-trace')).toBeNull()
    // Non-action dice log remains expanded inline
    expect(host.textContent).toContain('希望 d12 + 恐惧 d12 + 2')

    const toggle = host.querySelector<HTMLButtonElement>('.room-log-expand-btn')
    expect(toggle?.textContent).toContain('展开详情 (2步)')
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')

    act(() => { toggle?.click() })

    const items = host.querySelectorAll('.room-log-trace__item')
    expect(items).toHaveLength(2)
    expect(items[0].textContent).toContain('01')
    expect(items[0].textContent).toContain('掷骰')
    expect(items[0].textContent).toContain('动作检定 19，命中')
    expect(items[1].textContent).toContain('02')
    expect(items[1].textContent).toContain('伤害')
    expect(items[1].textContent).toContain('造成 8 点物理伤害')
    expect(toggle?.textContent).toContain('收起详情')
    expect(toggle?.getAttribute('aria-expanded')).toBe('true')

    act(() => { toggle?.click() })
    expect(host.querySelector('.room-log-trace')).toBeNull()
  } finally {
    act(() => { root.unmount() })
    host.remove()
  }
})

