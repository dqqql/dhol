import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import RoomToolbar from '../desktop/components/RoomToolbar'

it('shows the destructive room action only to the room creator', () => {
  const common = { roomName: '测试房间', inviteCode: 'ABC123', status: 'ready', onExport: vi.fn(), onLeave: vi.fn() }
  expect(renderToStaticMarkup(<RoomToolbar {...common} onDelete={vi.fn()} />)).toContain('删除房间')
  expect(renderToStaticMarkup(<RoomToolbar {...common} />)).not.toContain('删除房间')
  expect(renderToStaticMarkup(<RoomToolbar {...common} />)).toContain('分享链接')
})

it('shows the automation entry only when the GM supplies its action and keeps scene controls out of the room toolbar', () => {
  const common = { roomName: '测试房间', inviteCode: 'ABC123', status: 'ready', onExport: vi.fn(), onLeave: vi.fn() }
  expect(renderToStaticMarkup(<RoomToolbar {...common} />)).not.toContain('automation-entry')
  expect(renderToStaticMarkup(<RoomToolbar {...common} />)).not.toContain('自动化')
  const gmHtml = renderToStaticMarkup(<RoomToolbar {...common} currentPlayerId="gm" gmId="gm" onAutomation={vi.fn()} onStatusEditor={vi.fn()} />)
  expect(gmHtml).toContain('automation-entry')
  expect(gmHtml).toContain('状态库')
  expect(gmHtml).not.toContain('开始场景')
  expect(gmHtml).not.toContain('结束场景')
})
// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'

it('opens members and offers transfer to an online player', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const node = document.createElement('div')
  const root = createRoot(node)
  const onSetGm = vi.fn()
  act(() => root.render(<RoomToolbar roomName="房间" inviteCode="ABC123" status="ready" activeCount={2} members={[{ id: 'gm', nickname: '主持人', online: true }, { id: 'b', nickname: '乙', online: true }]} currentPlayerId="gm" gmId="gm" onSetGm={onSetGm} onExport={vi.fn()} onLeave={vi.fn()} />))
  const badge = node.querySelector('.member-count-badge') as HTMLButtonElement
  act(() => badge.click())
  expect(badge.getAttribute('aria-expanded')).toBe('true')
  expect(node.textContent).toContain('主持人 (我)')
  expect(node.textContent).toContain('乙')
  expect(node.querySelector('.room-members-popover__gm')?.textContent).toBe('GM')
  act(() => (node.querySelector('.room-members-popover__action') as HTMLButtonElement).click())
  expect(onSetGm).toHaveBeenCalledWith('b')
  expect(node.querySelector('.room-members-popover')).toBeNull()
  act(() => root.unmount())
})

it('offers an offline GM claim to the current online member', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const node = document.createElement('div')
  const root = createRoot(node)
  const onSetGm = vi.fn()
  act(() => root.render(<RoomToolbar roomName="房间" inviteCode="ABC123" status="ready" activeCount={1} members={[{ id: 'gm', nickname: '离线主持人', online: false }, { id: 'b', nickname: '乙', online: true }]} currentPlayerId="b" gmId="gm" onSetGm={onSetGm} onExport={vi.fn()} onLeave={vi.fn()} />))
  act(() => (node.querySelector('.member-count-badge') as HTMLButtonElement).click())
  expect(node.textContent).toContain('离线主持人')
  expect(node.textContent).toContain('当前 GM 已离线，可认领 GM 权限')
  act(() => (node.querySelector('.room-members-popover__action--claim') as HTMLButtonElement).click())
  expect(onSetGm).toHaveBeenCalledWith('b')
  act(() => root.unmount())
})
