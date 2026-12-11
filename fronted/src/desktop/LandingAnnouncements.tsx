import { announcements } from '../content/announcements'

function inlineText(text: string) {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https:\/\/[^)\s]+\))/g).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>
    const link = part.match(/^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/)
    if (link) return <a key={index} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>
    return part
  })
}

export default function LandingAnnouncements() {
  const published = announcements.flatMap((item, index) => {
    const version = item.version.trim()
    const lines = item.content.trim().split(/\r?\n/)
    const title = lines.shift()?.trim()
    return version && title ? [{ version, title, body: lines.join('\n').trim(), slot: index + 1 }] : []
  }).reverse()

  return <section className="landing-announcements" aria-labelledby="landing-announcements-heading">
    <header className="landing-announcements__head">
      <h2 id="landing-announcements-heading">公告</h2>
    </header>
    <div className="landing-announcements__scroll" tabIndex={0} role="region" aria-label="公告内容，可滚动查看">
      {published.map((item, index) => <details key={item.slot} className="landing-announcement" open={index === 0}>
        <summary>
          <span className="landing-announcement__number">{String(item.slot).padStart(2, '0')}</span>
          <span className="landing-announcement__heading">
            <span className="landing-announcement__eyebrow">{item.version} {index === 0 && <span className="landing-announcement__latest">最新</span>}</span>
            <span className="landing-announcement__title">{item.title}</span>
          </span>
          <span className="landing-announcement__toggle" aria-hidden="true" />
        </summary>
        <div className="landing-announcement__content">
          {item.body.split(/\n\s*\n/).filter(Boolean).map((block, blockIndex) => {
            const lines = block.split('\n').map(line => line.trimStart())
            return lines.every(line => line.startsWith('- '))
              ? <ul key={blockIndex}>{lines.map((line, lineIndex) => <li key={lineIndex}>{inlineText(line.slice(2))}</li>)}</ul>
              : <p key={blockIndex} className={blockIndex === 0 ? 'landing-announcement__intro' : undefined}>{inlineText(block)}</p>
          })}
        </div>
      </details>)}
    </div>
  </section>
}
