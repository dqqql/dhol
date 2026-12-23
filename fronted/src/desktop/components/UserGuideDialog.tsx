import { Fragment, type ReactNode } from 'react'
import guide from '../../content/user-guide.md?raw'
import { useModalDialog } from './useModalDialog'
import './user-guide.css'

type Section = { id: string; title: string }
function sections(markdown: string): Section[] {
  return markdown.split(/\r?\n/).flatMap((line, index) => {
    const match = /^## (.+)$/.exec(line)
    return match ? [{ id: `guide-section-${index}`, title: match[1] }] : []
  })
}

function inline(source: string): ReactNode[] {
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g
  return source.split(pattern).map((part, index) => {
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part)
    if (link) {
      const safe = /^https:\/\//i.test(link[2]) ? link[2] : undefined
      return safe ? <a key={index} href={safe} target="_blank" rel="noopener noreferrer">{link[1]}</a> : link[1]
    }
    return <Fragment key={index}>{part}</Fragment>
  })
}

function renderMarkdown(markdown: string): ReactNode[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const nodes: ReactNode[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim()) { index++; continue }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line)
    if (heading) {
      const level = heading[1].length
      const id = level === 2 ? `guide-section-${index}` : undefined
      nodes.push(level === 1 ? <h1 key={index}>{inline(heading[2])}</h1> : level === 2 ? <h2 id={id} key={index}>{inline(heading[2])}</h2> : <h3 key={index}>{inline(heading[2])}</h3>)
      index++
      continue
    }
    if (line.startsWith('```')) {
      const start = index++
      const code: string[] = []
      while (index < lines.length && !lines[index].startsWith('```')) code.push(lines[index++])
      if (index < lines.length) index++
      nodes.push(<pre key={start}><code>{code.join('\n')}</code></pre>)
      continue
    }
    if (/^\|.+\|$/.test(line) && /^\|[\s:|-]+\|$/.test(lines[index + 1] ?? '')) {
      const start = index
      const cells = (row: string) => row.slice(1, -1).split('|').map(cell => cell.trim())
      const head = cells(line)
      index += 2
      const rows: string[][] = []
      while (index < lines.length && /^\|.+\|$/.test(lines[index])) rows.push(cells(lines[index++]))
      nodes.push(<div className="user-guide__table-scroll" key={start}><table><thead><tr>{head.map((cell, i) => <th key={i}>{inline(cell)}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{inline(cell)}</td>)}</tr>)}</tbody></table></div>)
      continue
    }
    if (/^>\s?/.test(line)) {
      const start = index
      const quote: string[] = []
      while (index < lines.length && /^>\s?/.test(lines[index])) quote.push(lines[index++].replace(/^>\s?/, ''))
      nodes.push(<blockquote key={start}>{quote.map((item, i) => <p key={i}>{inline(item)}</p>)}</blockquote>)
      continue
    }
    if (/^\s*(?:[-*] |\d+\. )/.test(line)) {
      const start = index
      const ordered = /^\s*\d+\. /.test(line)
      const items: ReactNode[] = []
      while (index < lines.length && /^\s*(?:[-*] |\d+\. )/.test(lines[index])) items.push(<li key={index}>{inline(lines[index++].replace(/^\s*(?:[-*] |\d+\. )/, ''))}</li>)
      nodes.push(ordered ? <ol key={start}>{items}</ol> : <ul key={start}>{items}</ul>)
      continue
    }
    const start = index
    const paragraph: string[] = []
    while (index < lines.length && lines[index].trim() && !/^(?:#{1,3}\s|```|>\s?|\|.+\||\s*[-*] |\s*\d+\. )/.test(lines[index])) paragraph.push(lines[index++])
    if (paragraph.length) nodes.push(<p key={start}>{inline(paragraph.join(' '))}</p>)
    else index++
  }
  return nodes
}

export default function UserGuideDialog({ onClose, mapOpen = false }: { onClose: () => void; mapOpen?: boolean }) {
  const dialog = useModalDialog(mapOpen)
  const contents = sections(guide)
  return <dialog ref={dialog} className="user-guide-dialog" aria-labelledby="user-guide-title" onCancel={onClose}>
    <header className="user-guide__header"><div><small>匕首港 · 使用说明</small><h2 id="user-guide-title">匕首港使用指南</h2></div><button type="button" onClick={onClose} aria-label="关闭使用指南">关闭</button></header>
    <div className="user-guide__layout">
      <nav className="user-guide__toc" aria-label="指南目录"><strong>目录</strong>{contents.map(section => <a key={section.id} href={`#${section.id}`}>{section.title}</a>)}</nav>
      <article className="user-guide__body">{renderMarkdown(guide)}</article>
    </div>
  </dialog>
}
