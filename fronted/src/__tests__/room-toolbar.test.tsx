// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import RoomToolbar from '../desktop/components/RoomToolbar'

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

it('keeps outer room toolbar minimal (X卡, 分享链接, 退出房间, 更多) and tucks secondary actions into 更多 menu', () => {
  const common = { roomName: '测试房间', inviteCode: 'ABC123', status: 'ready', onExport: vi.fn(), onLeave: vi.fn() }
  const html = renderToStaticMarkup(
    <RoomToolbar
      {...common}
      currentPlayerId="gm"
      gmId="gm"
      xCardNode={<button type="button">X卡</button>}
      onStatusEditor={vi.fn()}
      onAutomation={vi.fn()}
      onDelete={vi.fn()}
    />,
  )
  expect(html).toContain('X卡')
  expect(html).toContain('分享链接')
  expect(html).toContain('退出房间')
  expect(html).toContain('更多')
  // Secondary entries are tucked inside the closed 更多 dropdown
  expect(html).not.toContain('状态编辑器')
  expect(html).not.toContain('自动化')
  expect(html).not.toContain('导出')
  expect(html).not.toContain('删除房间')
  expect(html).not.toContain('开始场景')
  expect(html).not.toContain('结束场景')
})

it('opens 更多 menu, triggers theme dialog + edit mode without unmounting, and dispatches status/automation/export/delete actions', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  ensureDialogPolyfill()
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
  const node = document.createElement('div')
  document.body.appendChild(node)
  const root = createRoot(node)
  const onStatusEditor = vi.fn()
  const onAutomation = vi.fn()
  const onExport = vi.fn()
  const onDelete = vi.fn()

  try {
    act(() => root.render(
      <RoomToolbar
        roomName="测试房间"
        inviteCode="ABC123"
        status="ready"
        currentPlayerId="gm"
        gmId="gm"
        onStatusEditor={onStatusEditor}
        onAutomation={onAutomation}
        onExport={onExport}
        onLeave={vi.fn()}
        onDelete={onDelete}
      />,
    ))

    const openMore = () => {
      const trigger = node.querySelector('.room-more__trigger') as HTMLButtonElement
      act(() => trigger.click())
    }
    const clickMenuItem = (label: string) => {
      const btn = Array.from(node.querySelectorAll('#room-more-menu button')).find(item => item.textContent?.includes(label)) as HTMLButtonElement
      expect(btn).toBeTruthy()
      act(() => btn.click())
    }

    // Open 更多 and close via Escape
    openMore()
    expect(node.querySelector('#room-more-menu')).toBeTruthy()
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(node.querySelector('#room-more-menu')).toBeNull()

    // Trigger 状态编辑器, 自动化, 导出, 删除房间
    openMore(); clickMenuItem('状态编辑器'); expect(onStatusEditor).toHaveBeenCalledTimes(1)
    openMore(); clickMenuItem('自动化'); expect(onAutomation).toHaveBeenCalledTimes(1)
    openMore(); clickMenuItem('导出'); expect(onExport).toHaveBeenCalledTimes(1)
    openMore(); clickMenuItem('删除房间'); expect(onDelete).toHaveBeenCalledTimes(1)

    // Trigger 主题 -> dropdown closes, theme dialog opens, and entering edit mode stays mounted
    openMore()
    clickMenuItem('主题')
    expect(node.querySelector('#room-more-menu')).toBeNull()
    expect(node.querySelector('dialog.theme-dialog')).toBeTruthy()

    const editBtn = node.querySelector('.theme-dialog__edit-btn') as HTMLButtonElement
    expect(editBtn).toBeTruthy()
    await act(async () => {
      editBtn.click()
      await new Promise(resolve => setTimeout(resolve, 20))
    })
    expect(document.body.textContent).toContain('保存并退出')
  } finally {
    vi.unstubAllGlobals()
    act(() => root.unmount())
    node.remove()
  }
})

it('opens members and lets the GM evict an online player', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const node = document.createElement('div')
  const root = createRoot(node)
  const onEvictMember = vi.fn()
  act(() => root.render(<RoomToolbar roomName="房间" inviteCode="ABC123" status="ready" activeCount={2} members={[{ id: 'gm', nickname: '主持人', online: true }, { id: 'b', nickname: '乙', online: true }]} currentPlayerId="gm" gmId="gm" onEvictMember={onEvictMember} onExport={vi.fn()} onLeave={vi.fn()} />))
  const badge = node.querySelector('.member-count-badge') as HTMLButtonElement
  act(() => badge.click())
  expect(badge.getAttribute('aria-expanded')).toBe('true')
  expect(node.textContent).toContain('主持人 (我)')
  expect(node.textContent).toContain('乙')
  expect(node.querySelector('.room-members-popover__gm')?.textContent).toBe('GM')
  act(() => (node.querySelector('.room-members-popover__action') as HTMLButtonElement).click())
  expect(onEvictMember).toHaveBeenCalledWith('b')
  expect(node.querySelector('.room-members-popover')).toBeNull()
  act(() => root.unmount())
})

it('never offers GM claim or transfer to a player', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const node = document.createElement('div')
  const root = createRoot(node)
  const onEvictMember = vi.fn()
  act(() => root.render(<RoomToolbar roomName="房间" inviteCode="ABC123" status="ready" activeCount={1} members={[{ id: 'gm', nickname: '离线主持人', online: false }, { id: 'b', nickname: '乙', online: true }]} currentPlayerId="b" gmId="gm" onEvictMember={onEvictMember} onExport={vi.fn()} onLeave={vi.fn()} />))
  act(() => (node.querySelector('.member-count-badge') as HTMLButtonElement).click())
  expect(node.textContent).toContain('离线主持人')
  expect(node.textContent).not.toContain('认领 GM')
  expect(node.textContent).not.toContain('转交 GM')
  expect(node.querySelector('.room-members-popover__action')).toBeNull()
  expect(node.textContent).toContain('退出房间')
  expect(onEvictMember).not.toHaveBeenCalled()
  act(() => root.unmount())
})
