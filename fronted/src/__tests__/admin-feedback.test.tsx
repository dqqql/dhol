// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ActionFeedbackDialog from '../desktop/actions/ActionFeedbackDialog'
import AdminDashboard from '../desktop/admin/AdminDashboard'

function changeValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
}

describe('feedback and admin screens', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.setAttribute('open', '') })
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.removeAttribute('open') })
    sessionStorage.clear()
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  })
  afterEach(() => { act(() => root.unmount()); container.remove(); sessionStorage.clear(); vi.unstubAllGlobals() })

  it('promotes the displayed beta as a whole, hides the button when equal, and keeps whitelist controls', async () => {
    sessionStorage.setItem('adminToken', 'token')
    let promoted = false
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/beta-gate/mode')) { promoted = true; return Response.json({ ok: true }) }
      if (url.endsWith('/beta-gate')) return Response.json({ mode: promoted ? 'all' : 'whitelist', rooms: [{ inviteCode: 'BETA01', createdAt: '2026-01-01' }],
        releases: { stable: { id: promoted ? 'beta-new' : 'stable-old' }, beta: { id: 'beta-new' }, hasPending: !promoted } })
      if (url.endsWith('/rooms')) return Response.json({ rooms: [] })
      if (url.endsWith('/feedback')) return Response.json({ items: [] })
      void init
      return Response.json({})
    })
    vi.stubGlobal('fetch', fetchMock)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await act(async () => root.render(<AdminDashboard />))
    await act(async () => (Array.from(container.querySelectorAll('.admin-tabs button')).find(b => b.textContent === '内测门禁') as HTMLButtonElement).click())
    expect(container.textContent).toContain('有待发布更新')
    await act(async () => (Array.from(container.querySelectorAll('button')).find(b => b.textContent === '全量开放') as HTMLButtonElement).click())
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/beta-gate/mode'), expect.objectContaining({ body: JSON.stringify({ mode: 'all', releaseId: 'beta-new' }) }))
    expect(container.textContent).toContain('正式版与内测版一致')
    expect(Array.from(container.querySelectorAll('button')).some(b => b.textContent === '全量开放')).toBe(false)
    expect(container.querySelector('[aria-label="内测房间码"]')).toBeTruthy()
    expect(container.textContent).toContain('BETA01')
    expect(container.textContent).toContain('关闭内测资格')
    confirm.mockRestore()
  })

  it('shows public feedback and administrator replies, with a submit form', async () => {
    const fetchMock = vi.fn(async () => Response.json({ items: [{ id: 'one', category: 'bug', title: '地图问题', content: '按钮未响应', authorName: '小明', status: 'pending', createdAt: '2026-01-01T00:00:00Z', replies: [{ id: 'reply', authorLabel: '管理员', content: '已经修复', createdAt: '2026-01-02T00:00:00Z' }] }] }))
    vi.stubGlobal('fetch', fetchMock)
    await act(async () => { root.render(<ActionFeedbackDialog authorName="测试玩家" roomCode="BDG666" onClose={() => undefined} />) })
    expect(container.textContent).toContain('地图问题')
    expect(container.textContent).not.toContain('COMMUNITY / FEEDBACK')
    expect(container.textContent).not.toContain('所有房间的建议公开可见')
    expect(container.textContent).toContain('管理员回复')
    expect(container.textContent).toContain('已经修复')
    await act(async () => { (Array.from(container.querySelectorAll('button')).find(button => button.textContent?.includes('提交反馈')) as HTMLButtonElement).click() })
    expect((container.querySelector('input[maxlength="32"]') as HTMLInputElement).value).toBe('测试玩家')
    expect(container.querySelector('input[maxlength="80"]')).toBeTruthy()
    expect(container.querySelector('textarea[maxlength="1200"]')).toBeTruthy()
    await act(async () => {
      changeValue(container.querySelector('input[maxlength="80"]') as HTMLInputElement, '建议标题')
      changeValue(container.querySelector('textarea[maxlength="1200"]') as HTMLTextAreaElement, '建议正文')
    })
    await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/v2/feedback'), expect.objectContaining({ method: 'POST', body: expect.stringContaining('建议标题') }))
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/v2/feedback?'))
  })

  it('retains edits typed while an older feedback request is pending', async () => {
    let finish!: (response: Response) => void
    const response = new Promise<Response>(resolve => { finish = resolve })
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => init?.method === 'POST' ? response : Response.json({ items: [] })))
    await act(async () => { root.render(<ActionFeedbackDialog authorName="测试玩家" roomCode="BDG666" onClose={() => undefined} />) })
    const open = () => Array.from(container.querySelectorAll('button')).find(button => button.textContent?.includes('提交反馈'))!.click()
    act(open)
    const content = container.querySelector('textarea')!
    act(() => changeValue(content, 'old'))
    await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
    act(() => changeValue(content, 'new'))
    await act(async () => { finish(Response.json({})) })
    if (!container.querySelector('textarea')) act(open)
    expect(container.querySelector('textarea')!.value).toBe('new')
  })

  it('shows login and loads overview, room, and feedback management after a session token', async () => {
    await act(async () => { root.render(<AdminDashboard />) })
    expect(container.textContent).toContain('控制台登录')
    expect(container.querySelector('input[type="password"]')).toBeTruthy()
    act(() => root.unmount()); container.remove()
    sessionStorage.setItem('adminToken', 'token')
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/overview')) return Response.json({ activeRooms: 1, totalRooms: 2, totalOnlineUsers: 3, totalMembers: 4, pendingFeedback: 1, totalFeedback: 1 })
      if (url.endsWith('/rooms')) return Response.json({ rooms: [{ inviteCode: 'BDG666', name: '测试房间', onlineCount: 3, memberCount: 4, characterCount: 2, createdAt: '2026-01-01T00:00:00Z', lastActiveAt: '2026-01-02T00:00:00Z', deletedAt: null }] })
      if (url.endsWith('/beta-gate')) return Response.json({ mode: 'whitelist', rooms: [{ inviteCode: 'BDG666', note: '内测团', createdAt: '2026-01-01T00:00:00Z' }] })
      return Response.json({ items: [{ id: 'one', category: 'feature', title: '新增快捷键', content: '希望加入快捷键', authorName: '小明', roomCode: 'BDG666', status: 'pending', createdAt: '2026-01-01T00:00:00Z', replies: [] }] })
    })
    vi.stubGlobal('fetch', fetchMock)
    await act(async () => { root.render(<AdminDashboard />) })
    expect(container.textContent).toContain('活跃房间数')
    expect(container.textContent).toContain('测试房间')
    await act(async () => { (Array.from(container.querySelectorAll('.admin-tabs button')).find(button => button.textContent === '房间管理') as HTMLButtonElement).click() })
    expect(container.textContent).toContain('删除房间')
    expect(container.textContent).toContain('关闭内测资格')
    await act(async () => { (Array.from(container.querySelectorAll('.admin-tabs button')).find(button => button.textContent === '内测门禁') as HTMLButtonElement).click() })
    expect(container.textContent).toContain('内测门禁（房间码资格）')
    expect(container.textContent).toContain('BDG666')
    const codeInput = container.querySelector('input[aria-label="内测房间码"]') as HTMLInputElement
    const noteInput = container.querySelector('input[aria-label="内测备注"]') as HTMLInputElement
    await act(async () => { changeValue(codeInput, 'abc123'); changeValue(noteInput, '新内测') })
    await act(async () => { container.querySelector('.admin-section form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/beta-gate/rooms'), expect.objectContaining({ method: 'POST', body: JSON.stringify({ inviteCode: 'ABC123', note: '新内测' }) }))
    await act(async () => { (Array.from(container.querySelectorAll('button')).find(button => button.textContent === '关闭内测资格') as HTMLButtonElement).click() })
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/beta-gate/rooms/BDG666/remove'), expect.objectContaining({ method: 'POST' }))
    await act(async () => { (Array.from(container.querySelectorAll('.admin-tabs button')).find(button => button.textContent === '反馈管理') as HTMLButtonElement).click() })
    expect(container.textContent).toContain('新增快捷键')
    expect(container.textContent).toContain('发送管理员回复')
    const reply = container.querySelector('.admin-feedback-list textarea') as HTMLTextAreaElement
    await act(async () => { changeValue(reply, '待重试') })
    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 500 }))
    await act(async () => { container.querySelector('.admin-feedback-list form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
    expect(reply.value).toBe('待重试')
    await act(async () => { changeValue(container.querySelector('.admin-feedback-actions select') as HTMLSelectElement, 'done') })
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/feedback/one/status'), expect.objectContaining({ method: 'POST', body: JSON.stringify({ status: 'done' }) }))
    await act(async () => { changeValue(container.querySelector('.admin-feedback-list textarea') as HTMLTextAreaElement, '管理员处理完成') })
    await act(async () => { container.querySelector('.admin-feedback-list form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/feedback/one/replies'), expect.objectContaining({ method: 'POST', body: JSON.stringify({ content: '管理员处理完成' }) }))
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/v2/admin/overview'), expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer token' }) }))
  })
})
