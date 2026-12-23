// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DesktopLanding from '../desktop/DesktopLanding'
import { saveRoomHistoryItem, saveSavedNickname } from '../desktop/room-history'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

afterEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

function stubBrowserStorage(): Storage {
  const memory = new Map<string, string>()
  const storage: Storage = {
    get length() { return memory.size },
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { memory.set(key, value) },
    removeItem: (key: string) => { memory.delete(key) },
    clear: () => { memory.clear() },
    key: (i: number) => Array.from(memory.keys())[i] ?? null,
  }
  vi.stubGlobal('localStorage', storage)
  return storage
}

it('keeps the dashboard link and primary grid unchanged when the seat panel opens', () => {
  stubBrowserStorage()
  const node = document.createElement('div')
  for (const seatPicker of [null, <div key="seats">选座</div>]) {
    node.innerHTML = renderToStaticMarkup(<DesktopLanding onEnter={() => {}} seatPicker={seatPicker} />)
    const link = node.querySelector('.landing-container > a[href="/table"]')!
    expect(link.textContent).toBe('面团仪表盘')
    expect(link.querySelector('svg[aria-hidden="true"] .landing-table-needle')).not.toBeNull()
    expect(link.nextElementSibling?.className).toBe('landing-primary')
    expect(link.nextElementSibling?.querySelector('.landing-seat-slot') !== null).toBe(Boolean(seatPicker))
  }
})

describe('DesktopLanding history display', () => {
  it('renders history rooms when saved nickname exists and has history', () => {
    const storage = stubBrowserStorage()

    saveSavedNickname('不冻港', storage)
    saveRoomHistoryItem('不冻港', 'NEB4F8', '冰风谷避难所', storage)
    saveRoomHistoryItem('不冻港', 'K7X9PQ', '冒险者酒馆', storage)

    const html = renderToStaticMarkup(<DesktopLanding onEnter={() => {}} />)

    expect(html).toContain('value="不冻港"')
    expect(html).toContain('曾加入的房间')
    expect(html).toContain('NEB4F8')
    expect(html).toContain('冰风谷避难所')
    expect(html).toContain('K7X9PQ')
    expect(html).toContain('冒险者酒馆')
    expect(html).toContain('landing-history__grid')
  })

  it('does not render history section when nickname is empty', () => {
    stubBrowserStorage()

    const html = renderToStaticMarkup(<DesktopLanding onEnter={() => {}} />)

    expect(html).not.toContain('landing-history')
  })

  it('renders character sheet builder notice and links in the top header and announcements', () => {
    stubBrowserStorage()

    const html = renderToStaticMarkup(<DesktopLanding onEnter={() => {}} />)
    const headMatch = html.match(/<header class="landing-window__head">[\s\S]*?<\/header>/)

    expect(headMatch).not.toBeNull()
    const headHtml = headMatch![0]
    expect(headHtml).toContain('landing-window__notice')
    expect(headHtml).toContain('玩家请从SRD车卡器')
    expect(headHtml).toContain('直接发送角色卡至房间，无需文件导入')
    expect(headHtml).toContain('href="https://dhsheet.top"')
    expect(headHtml).toContain('href="https://daggerheart.cn/pbdh"')
    expect(headHtml).toContain('target="_blank"')
    expect(headHtml).toContain('rel="noreferrer"')
    expect(headHtml).not.toContain('theme-entry')
    expect(html).toContain('landing-announcements-slot')

    const identityMatch = html.match(/<section class="landing-identity-bar">[\s\S]*?<\/section>/)
    expect(identityMatch).not.toBeNull()
    const identityHtml = identityMatch![0]
    expect(identityHtml).toContain('landing-identity-field')
    expect(identityHtml).toContain('landing-identity-input')
    expect(identityHtml).toContain('landing-theme-btn theme-entry')
    expect(identityHtml).toContain('主题')
    expect(identityHtml).toContain('landing-theme-btn landing-support-btn')
    expect(identityHtml).toContain('支持我❤️')
  })

  it('toggles the non-modal support popover on click with exact copy, afdian link, and close handlers', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(<DesktopLanding onEnter={() => {}} />)
    })

    const supportBtn = container.querySelector('.landing-support-btn') as HTMLButtonElement
    expect(supportBtn).not.toBeNull()
    expect(supportBtn.textContent?.trim()).toBe('支持我❤️')
    expect(supportBtn.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('.support-popover')).toBeNull()
    expect(container.querySelector('dialog.support-dialog')).toBeNull()

    // Open via click
    act(() => supportBtn.click())
    expect(supportBtn.getAttribute('aria-expanded')).toBe('true')

    const popover = container.querySelector('.support-popover') as HTMLDivElement
    expect(popover).not.toBeNull()
    expect(popover.getAttribute('role')).toBe('region')
    expect(popover.textContent).toContain(
      '万分感谢！您的支持是我最大的动力。不过无论是否有人支持，我都会持续免费更新下去。所以支持也不会获得额外的权益。只是会让我干活更快（赛博挥鞭QaQ）。下方是爱发电链接',
    )

    const link = popover.querySelector('.support-popover__link') as HTMLAnchorElement
    expect(link).not.toBeNull()
    expect(link.getAttribute('href')).toBe('https://afdian.com/a/imbdg')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')

    // Toggle closed by clicking the button again
    act(() => supportBtn.click())
    expect(container.querySelector('.support-popover')).toBeNull()
    expect(supportBtn.getAttribute('aria-expanded')).toBe('false')

    // Re-open and close via close button
    act(() => supportBtn.click())
    const closeBtn = container.querySelector('.support-popover__close') as HTMLButtonElement
    act(() => closeBtn.click())
    expect(container.querySelector('.support-popover')).toBeNull()

    // Re-open and close via Esc keydown
    act(() => supportBtn.click())
    expect(container.querySelector('.support-popover')).not.toBeNull()
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(container.querySelector('.support-popover')).toBeNull()

    // Re-open and close via outside pointerdown
    act(() => supportBtn.click())
    expect(container.querySelector('.support-popover')).not.toBeNull()
    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(container.querySelector('.support-popover')).toBeNull()

    act(() => root.unmount())
  })
})
