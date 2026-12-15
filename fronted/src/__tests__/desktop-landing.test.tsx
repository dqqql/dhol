import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DesktopLanding from '../desktop/DesktopLanding'
import { saveRoomHistoryItem, saveSavedNickname } from '../desktop/room-history'

afterEach(() => {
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
  vi.stubGlobal('window', { location: { search: '', origin: 'https://screenol.pages.dev' }, localStorage: storage })
  return storage
}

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
  })
})
