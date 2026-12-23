import { useEffect, useRef } from 'react'
import { mountDials } from './dials'
import markup from './dashboard.html?raw'
import css from './dashboard.css?inline'
import logo from './tide-blade.svg'

export default function TableDashboard() {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = host.current!
    const shadow = element.shadowRoot ?? element.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = css
    const root = document.createElement('div')
    root.className = 'table-view'
    root.innerHTML = markup
    root.querySelectorAll('img').forEach(img => { img.src = logo })
    shadow.replaceChildren(style, root)
    const dispose = mountDials(root)
    return () => {
      dispose()
      shadow.replaceChildren()
    }
  }, [])
  return <div ref={host} data-table-dashboard="" />
}
