// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import RoomToolbar from '../desktop/components/RoomToolbar'
import guide from '../content/user-guide.md?raw'
import { readFileSync } from 'node:fs'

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
  expect(html).not.toContain('使用指南')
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

it.each(['gm', 'player'])('opens the Markdown guide from 更多 for %s', currentPlayerId => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  ensureDialogPolyfill()
  const node = document.createElement('div')
  document.body.appendChild(node)
  const root = createRoot(node)
  try {
    act(() => root.render(<RoomToolbar roomName="房间" inviteCode="ABC123" status="ready"
      currentPlayerId={currentPlayerId} gmId="gm" onExport={vi.fn()} onLeave={vi.fn()} />))
    act(() => node.querySelector<HTMLButtonElement>('.room-more__trigger')!.click())
    const item = Array.from(node.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find(button => button.textContent === '使用指南')
    act(() => item!.click())
    expect(node.querySelector('#room-more-menu')).toBeNull()
    const dialog = node.querySelector('dialog.ae-guide-dialog.user-guide-dialog[open]')!
    expect(dialog.querySelector('#user-guide-title')?.textContent).toBe('匕首港使用指南')
    expect(dialog.textContent).not.toContain('匕首港 · 使用说明')
    const headings = Array.from(guide.matchAll(/^## (.+)$/gm), match => match[1])
    expect(Array.from(dialog.querySelectorAll('article h2'), el => el.textContent)).toEqual(headings)
    expect(Array.from(dialog.querySelectorAll('nav a'), el => el.textContent)).toEqual(headings)
    expect(dialog.querySelector('.ae-guide-body > .ae-guide-content article table')).not.toBeNull()
    act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="关闭使用指南"]')!.click())
    expect(node.querySelector('.user-guide-dialog')).toBeNull()
  } finally {
    act(() => root.unmount())
    node.remove()
  }
})

it('centers the guide and confines scrolling to its content and navigation', () => {
  const editorCss = readFileSync('src/desktop/actions/action-guide.css', 'utf8')
  const guideCss = readFileSync('src/desktop/components/user-guide.css', 'utf8')
  expect(editorCss).toMatch(/dialog\.ae-guide-dialog\s*\{[^}]*margin:\s*auto;[^}]*inset:\s*0;[^}]*overflow:\s*hidden;/)
  expect(editorCss).toMatch(/\.ae-guide-body\s*\{[^}]*flex:\s*1;[^}]*min-height:\s*0;/)
  expect(guideCss).toMatch(/\.user-guide-dialog \.ae-guide-body\s*\{[^}]*overflow:\s*hidden;/)
  for (const selector of ['.ae-guide-content', '.ae-guide-toc']) {
    expect(editorCss.split(selector + ' {')[1].split('}')[0]).toContain('overflow-y: auto')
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
