import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { announcements } from '../content/announcements'
import LandingAnnouncements from '../desktop/LandingAnnouncements'

const original = announcements.map(item => ({ ...item }))

beforeEach(() => {
  // Keep publication checks independent of the announcements edited by the owner.
  announcements.splice(0, announcements.length, ...Array.from({ length: 100 }, (_, index) => ({
    version: index < 3 ? `fixture-v${index + 1}` : '',
    content: index < 3 ? `公告 ${index + 1}\n\n正文` : '',
  })))
})
afterEach(() => { announcements.splice(0, announcements.length, ...original.map(item => ({ ...item }))) })

describe('announcement publishing from the content file', () => {
  it('reserves 100 slots and hides the 97 unused slots', () => {
    expect(original).toHaveLength(100)
    expect(announcements).toHaveLength(100)
    expect(announcements.filter(item => !item.version && !item.content)).toHaveLength(97)
    const html = renderToStaticMarkup(<LandingAnnouncements />)
    expect(html.match(/<details /g)).toHaveLength(3)
    expect(html).not.toContain('更新与使用指南')
    expect(html).not.toContain('第三次更新')
  })

  it('publishes a completed slot first regardless of version numbering', () => {
    announcements[3] = { version: '测试版', content: '新公告标题\n\n说明\n\n- **重点：**[链接](https://example.com)' }
    const html = renderToStaticMarkup(<LandingAnnouncements />)
    expect(html.indexOf('fixture-v3')).toBeGreaterThan(-1)
    expect(html.indexOf('测试版')).toBeLessThan(html.indexOf('fixture-v3'))
    expect(html.match(/open=""/g)).toHaveLength(1)
    expect(html.match(/>最新</g)).toHaveLength(1)
    expect(html).toContain('<strong>重点：</strong>')
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('新公告标题')
  })

  it('keeps partially written drafts hidden', () => {
    announcements[3] = { version: '草稿版本', content: ' \n ' }
    expect(renderToStaticMarkup(<LandingAnnouncements />)).not.toContain('草稿版本')
    announcements[3] = { version: '  ', content: '草稿标题' }
    expect(renderToStaticMarkup(<LandingAnnouncements />)).not.toContain('草稿标题')
  })

  it('renders HTML-looking content as text', () => {
    announcements[3] = { version: '测试', content: '标题\n\n<script>alert(1)</script>' }
    const html = renderToStaticMarkup(<LandingAnnouncements />)
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
  })
})
