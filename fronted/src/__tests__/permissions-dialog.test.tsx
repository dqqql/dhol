// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_ROOM_PERMISSIONS, type CharacterSummary } from '@dhgc/shared/desktop'
import PermissionsDialog from '../desktop/components/PermissionsDialog'
import FearTracker from '../desktop/components/FearTracker'
import CountdownTracker from '../desktop/components/CountdownTracker'
import RoomToolbar from '../desktop/components/RoomToolbar'
import CharacterPanelBoard from '../desktop/components/character-panel/CharacterPanelBoard'

function ensureDialogPolyfill() {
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
  ruleSetId: 'daggerheart',
  name: '阿岚',
  generation: 1,
  position: 0,
  profession: '战士',
  level: '1',
  evasion: '12',
  armorValue: '3',
  minorThreshold: '6',
  majorThreshold: '12',
  attributes: { agility: '+1', strength: '+2', finesse: '0', instinct: '0', presence: '-1', knowledge: '0' },
  primaryWeaponName: '长剑',
  primaryWeaponTrait: '力量',
  primaryWeaponRange: '近战',
  primaryWeaponDamage: '1d8+2',
  secondaryWeaponName: null,
  secondaryWeaponTrait: null,
  secondaryWeaponRange: null,
  secondaryWeaponDamage: null,
  resources: {
    hope: 2,
    hopeMax: 6,
    hp: [false, false, false, false],
    stress: [false, false, false],
    armor: [false, false],
  },
}

function mount(node: React.ReactNode) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => { root.render(node) })
  return {
    host,
    rerender(next: React.ReactNode) { act(() => { root.render(next) }) },
    unmount() { act(() => { root.unmount() }); host.remove() },
  }
}

describe('PermissionsDialog and PL permission gating', () => {
  it('renders all 6 permission switches and emits patches on toggle', () => {
    ensureDialogPolyfill()
    const onChange = vi.fn()
    const view = mount(<PermissionsDialog permissions={DEFAULT_ROOM_PERMISSIONS} ready onChange={onChange} onClose={() => undefined} />)
    const switches = view.host.querySelectorAll<HTMLButtonElement>('button[role="switch"]')
    expect(switches).toHaveLength(6)
    const fearSwitch = view.host.querySelector<HTMLButtonElement>('button[aria-label="允许玩家操控恐惧点"]')!
    expect(fearSwitch.getAttribute('aria-checked')).toBe('true')
    act(() => { fearSwitch.click() })
    expect(onChange).toHaveBeenCalledWith({ playerFear: false })
    view.unmount()
  })

  it('shows 权限 in RoomToolbar 更多 menu only when onPermissions is passed', () => {
    const onPermissions = vi.fn()
    const view = mount(
      <RoomToolbar roomName="测试房" inviteCode="ABC123" status="ready" onExport={() => undefined} onLeave={() => undefined} onPermissions={onPermissions} />,
    )
    const trigger = view.host.querySelector<HTMLButtonElement>('.room-more__trigger')!
    act(() => { trigger.click() })
    const permBtn = [...view.host.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')].find(btn => btn.textContent?.includes('权限'))
    expect(permBtn).toBeTruthy()
    act(() => { permBtn!.click() })
    expect(onPermissions).toHaveBeenCalledTimes(1)

    view.rerender(<RoomToolbar roomName="测试房" inviteCode="ABC123" status="ready" onExport={() => undefined} onLeave={() => undefined} />)
    act(() => { view.host.querySelector<HTMLButtonElement>('.room-more__trigger')!.click() })
    const hiddenPermBtn = [...view.host.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')].find(btn => btn.textContent?.includes('权限'))
    expect(hiddenPermBtn).toBeUndefined()
    view.unmount()
  })

  it('hides fear and countdown control buttons when canEdit is false', () => {
    const view = mount(<>
      <FearTracker value={3} max={12} ready canEdit={false} onChange={() => undefined} />
      <CountdownTracker
        clocks={[{ id: 'c1', name: '援军', value: 1, max: 4 }]}
        ready
        canEdit={false}
        onCreate={() => undefined}
        onAdjust={() => undefined}
        onReset={() => undefined}
        onDelete={() => undefined}
      />
    </>)
    expect(view.host.querySelector('.fear-actions')).toBeNull()
    expect(view.host.querySelector('.fear-presets')).toBeNull()
    expect(view.host.querySelector('.clock-item-foot')).toBeNull()
    expect(view.host.querySelector('.clock-new-box')).toBeNull()
    expect(view.host.textContent).toContain('援军')
    view.unmount()
  })

  it('hides unbound character controls for PL while keeping bound character operable', () => {
    const boundChar: CharacterSummary = { ...sampleCharacter, name: '我方', generation: 2, position: 1 }
    const view = mount(
      <CharacterPanelBoard
        roomId="r1"
        characters={[sampleCharacter, boundChar]}
        page={0}
        ready
        onPage={() => undefined}
        onHope={() => undefined}
        onMark={() => undefined}
        onDetail={() => undefined}
        onActions={() => undefined}
        onDelete={() => undefined}
        onAddIndicator={() => undefined}
        onAdjustIndicator={() => undefined}
        onQuickRollStat={() => undefined}
        bindings={{ 我方: 'pl-1' }}
        playerId="pl-1"
        isGm={false}
        canOperateUnbound={false}
        actionEditorEnabled
      />,
    )
    expect(view.host.querySelector('.btn-character-bind')).toBeNull()
    expect(view.host.querySelectorAll('.btn-indicator-add')).toHaveLength(1)
    expect(view.host.querySelectorAll('.btn-remove-player')).toHaveLength(1)
    expect(view.host.querySelectorAll('.track-steppers')).toHaveLength(1)
    expect(view.host.querySelectorAll('.btn-actions')).toHaveLength(1)
    view.unmount()
  })
})
