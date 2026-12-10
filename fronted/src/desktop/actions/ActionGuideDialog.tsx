import { useCallback, useEffect, useRef, useState } from 'react'
import {
  GUIDE_ADVANCED_MINI_TIPS,
  GUIDE_AI_PROMPT,
  GUIDE_AI_STEPS,
  GUIDE_BLOCK_CATEGORIES,
  GUIDE_CHAPTERS,
  GUIDE_EXAMPLE_CARDS,
  GUIDE_FAQ_ITEMS,
} from './action-guide-content'

const ALL_SECTION_IDS = GUIDE_CHAPTERS.flatMap(ch => [ch.id, ...ch.subsections.map(sub => sub.id)])
const CLOSE_ANIMATION_FALLBACK_MS = 180

export function ActionGuideDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const promptPreRef = useRef<HTMLPreElement>(null)
  const copyTimerRef = useRef<number | null>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])
  const [activeId, setActiveId] = useState<string>(GUIDE_CHAPTERS[0].subsections[0].id)
  const [copyStatus, setCopyStatus] = useState<{ kind: 'ok' | 'fallback'; text: string } | null>(null)
  const [closing, setClosing] = useState(false)

  const requestClose = useCallback(() => {
    setClosing(prev => (prev ? prev : true))
  }, [])

  useEffect(() => {
    const node = dialogRef.current
    if (!node) return
    if (typeof node.showModal === 'function' && !node.open) {
      node.showModal()
    } else if (!node.open) {
      node.setAttribute('open', '')
    }
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      if (typeof node.close === 'function' && node.open) node.close()
    }
  }, [])

  useEffect(() => {
    if (!closing) return
    const node = dialogRef.current
    const prefersReduced =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const computed = node && typeof window.getComputedStyle === 'function' ? window.getComputedStyle(node) : null
    const durationSec = computed ? parseFloat(computed.animationDuration || '0') : 0
    const hasAnimation = Boolean(
      !prefersReduced &&
        node &&
        computed &&
        computed.animationName &&
        computed.animationName !== 'none' &&
        Number.isFinite(durationSec) &&
        durationSec > 0
    )
    if (!hasAnimation || !node) {
      onCloseRef.current()
      return
    }
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      node.removeEventListener('animationend', handleAnimationEnd)
      window.clearTimeout(fallbackTimer)
      onCloseRef.current()
    }
    const handleAnimationEnd = (event: AnimationEvent) => {
      if (event.target === node) finish()
    }
    node.addEventListener('animationend', handleAnimationEnd)
    const fallbackTimer = window.setTimeout(finish, Math.max(CLOSE_ANIMATION_FALLBACK_MS, Math.ceil(durationSec * 1000) + 40))
    return () => {
      node.removeEventListener('animationend', handleAnimationEnd)
      window.clearTimeout(fallbackTimer)
    }
  }, [closing])

  const scrollToSection = (id: string) => {
    setActiveId(id)
    const target = contentRef.current?.querySelector<HTMLElement>(`#${id}`)
    if (!target) return
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else if (contentRef.current) {
      contentRef.current.scrollTop = target.offsetTop
    }
  }

  const handleContentScroll = () => {
    const container = contentRef.current
    if (!container) return
    const threshold = container.scrollTop + 48
    let current = ALL_SECTION_IDS[0]
    for (const id of ALL_SECTION_IDS) {
      const el = container.querySelector<HTMLElement>(`#${id}`)
      if (el && el.offsetTop <= threshold) {
        current = id
      }
    }
    setActiveId(current)
  }

  const handleCopyPrompt = async () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error('CLIPBOARD_UNAVAILABLE')
      await navigator.clipboard.writeText(GUIDE_AI_PROMPT)
      setCopyStatus({ kind: 'ok', text: '已复制到剪贴板' })
      copyTimerRef.current = window.setTimeout(() => setCopyStatus(null), 2600)
    } catch {
      const pre = promptPreRef.current
      if (pre && typeof window.getSelection === 'function') {
        const selection = window.getSelection()
        if (selection) {
          const range = document.createRange()
          range.selectNodeContents(pre)
          selection.removeAllRanges()
          selection.addRange(range)
        }
      }
      setCopyStatus({ kind: 'fallback', text: '无法自动写入剪贴板，请按 Ctrl+C 手动全选复制下方提示词' })
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={`ae-guide-dialog${closing ? ' is-closing' : ''}`}
      onCancel={e => {
        e.preventDefault()
        requestClose()
      }}
      aria-labelledby="ae-guide-title"
    >
      <div className="ae-guide-bar">
        <h2 id="ae-guide-title">行动编辑器使用指南</h2>
        <div className="ae-guide-bar__actions">
          <button type="button" className="ae-btn" onClick={requestClose}>
            关闭
          </button>
        </div>
      </div>

      <div className="ae-guide-body">
        <nav className="ae-guide-toc" aria-label="指南目录">
          {GUIDE_CHAPTERS.map(chapter => (
            <div key={chapter.id} className="ae-guide-toc__group">
              <button
                type="button"
                className={`ae-guide-toc__item ae-guide-toc__item--chapter ${activeId === chapter.id ? 'is-active' : ''}`}
                onClick={() => scrollToSection(chapter.id)}
              >
                {chapter.title}
              </button>
              {chapter.subsections.map(sub => (
                <button
                  key={sub.id}
                  type="button"
                  className={`ae-guide-toc__item ae-guide-toc__item--sub ${activeId === sub.id ? 'is-active' : ''}`}
                  onClick={() => scrollToSection(sub.id)}
                >
                  {sub.title}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div ref={contentRef} className="ae-guide-content" onScroll={handleContentScroll}>
          <article className="ae-guide-article">
            <section id="guide-ch1" className="ae-guide-chapter">
              <h2>第一章：零基础新手入门</h2>

              <section id="guide-1-1" className="ae-guide-section">
                <h3>1.1 行动编辑器是什么？（1 分钟搞懂）</h3>
                <p>
                  不用懂任何编程！把行动编辑器当成<strong>「把一张领域卡拆成从上到下的出招步骤」</strong>就行：就像你平时跑团报招一样，按顺序往下拼——<strong>先花点数 → 选打谁 → 掷骰子 → 打中了就扣血或上状态</strong>。
                </p>
                <div className="ae-guide-flow" aria-label="行动执行顺序示意">
                  <span>1. 花点数</span>
                  <span className="ae-guide-flow__arrow" aria-hidden="true">→</span>
                  <span>2. 选打谁</span>
                  <span className="ae-guide-flow__arrow" aria-hidden="true">→</span>
                  <span>3. 掷骰子</span>
                  <span className="ae-guide-flow__arrow" aria-hidden="true">→</span>
                  <span>4. 命中就扣血 / 上状态</span>
                </div>
                <ul>
                  <li>
                    <strong>草稿区 vs 装配区</strong>：左侧列表分成上下两块。<strong>草稿区</strong>就像你的「牌库」，单角色最多可随便存 <strong>64 张</strong>自制技能和领域卡；<strong>装配区</strong>就像「手牌」，最多放 <strong>6 张</strong>——<strong>只有放进装配区的行动，才会在地图右键菜单里出现</strong>。想换技能时，直接点卡片上的「装配」或「移回草稿」就行。
                  </li>
                  <li>
                    <strong>自动暂存 &amp; 什么时候同步全房间</strong>：你每改一步，编辑器都会先自动暂存在当前浏览器里，切换别的行动或不小心刷新网页都不会丢；等你全部拼完，点右上角<strong>「保存并关闭」</strong>或<strong>「×」</strong>，才会一次性同步给房间里的所有人。
                  </li>
                </ul>
              </section>

              <section id="guide-1-2" className="ae-guide-section">
                <h3>1.2 手把手实战：从零拼出你的第一张卡</h3>
                <p>跟着下面两个真实领域卡例子走一遍，3 分钟就能上手拼出自己的技能：</p>
                <div className="ae-guide-examples">
                  {GUIDE_EXAMPLE_CARDS.map(example => (
                    <div key={example.title} className="ae-guide-example-card">
                      <div className="ae-guide-example-card__head">
                        <span className="ae-guide-example-card__badge">{example.badge}</span>
                        <h4>{example.title}</h4>
                      </div>
                      <p className="ae-guide-example-card__summary">{example.summary}</p>
                      <p className="ae-guide-example-card__setup">
                        <strong>开局填好顶部：</strong>
                        {example.setup}
                      </p>
                      <ol className="ae-guide-steps">
                        {example.steps.map(item => (
                          <li key={item.step} className={item.highlight ? 'is-highlight' : undefined}>
                            <strong>{item.step}</strong>：{item.detail}
                          </li>
                        ))}
                      </ol>
                      {example.pitfall && (
                        <div className="ae-guide-warning">
                          <strong>{example.pitfall.title}</strong>
                          <p>{example.pitfall.body}</p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="ae-guide-callout">
                  <strong>小进阶：按射程击退 &amp; 动态属性</strong>
                  <ul>
                    {GUIDE_ADVANCED_MINI_TIPS.map(tip => (
                      <li key={tip.title}>
                        <strong>{tip.title}</strong>：{tip.body}
                      </li>
                    ))}
                  </ul>
                </div>
              </section>

              <section id="guide-1-3" className="ae-guide-section">
                <h3>1.3 常见积木大白话速查</h3>
                <p>编辑器上方的积木按钮按颜色分成 4 大类，忘了哪块干嘛用时来这里瞄一眼就行：</p>
                <div className="ae-guide-cat-grid">
                  {GUIDE_BLOCK_CATEGORIES.map(category => (
                    <div key={category.title} className={`ae-guide-cat-card ae-guide-cat-card--${category.tone}`}>
                      <h4>{category.title}</h4>
                      <ul>
                        {category.items.map(item => (
                          <li key={item.name}>
                            <strong>{item.name}</strong>：{item.desc}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>

              <section id="guide-1-4" className="ae-guide-section">
                <h3>1.4 试跑验证与新手问答</h3>
                <ul>
                  <li>
                    <strong>先看右侧「中文转译」验算</strong>：你每加一块积木，右侧「中文转译」都会实时把它翻译成一段大白话流程。顺序对不对、效果有没有放进「如果命中」里面，扫一眼就能查出来。
                  </li>
                  <li>
                    <strong>点「▶ 模拟运行」和「▸ 展开演练沙盘」提前试跑</strong>：点击右侧<strong>「▶ 模拟运行」</strong>可以直接跑一遍战报，完全不会弄脏真实房间；想测走位、击退或范围法术时，再点<strong>「▸ 展开演练沙盘」</strong>，就能在 7×7 小地图里自由增减敌人和盟友、拖着棋子试效果。
                  </li>
                  <li>
                    <strong>地图里怎么放技能</strong>：把拼好的行动点「装配」放进装配区，再点右上角「保存并关闭」。回到战斗地图后，在自己角色的棋子上<strong>右键</strong>，就能看到最多 6 个装配好的行动，点一下立刻施放。
                  </li>
                  <li>
                    <strong>指示物自动新建与联动</strong>：如果行动里用「增减/恢复资源」给角色增加或恢复某个名字的指示物（比如「剑意」），就算角色卡上原本还没建过这个名字，系统也会自动帮你新建并记好层数，后续步骤或下次出招都能直接联动扣减。
                  </li>
                </ul>

                <div className="ae-guide-faq-list">
                  {GUIDE_FAQ_ITEMS.map((item, index) => (
                    <div key={item.q} className="ae-guide-faq-item">
                      <h4>
                        问 {index + 1}：{item.q}
                      </h4>
                      <p>答：{item.a}</p>
                    </div>
                  ))}
                </div>
              </section>
            </section>

            <section id="guide-ch2" className="ae-guide-chapter">
              <h2>第二章：AI 帮写提示词（复制即用）</h2>

              <section id="guide-2-1" className="ae-guide-section">
                <h3>2.1 零基础 4 步用法</h3>
                <p>不想自己一块块拖积木？直接把领域卡文字丢给 AI，让它替你拼好再导进来：</p>
                <ol>
                  {GUIDE_AI_STEPS.map(step => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </section>

              <section id="guide-2-2" className="ae-guide-section">
                <div className="ae-guide-prompt-head">
                  <h3>2.2 完整系统提示词</h3>
                  <div className="ae-guide-prompt-actions">
                    {copyStatus && (
                      <span
                        className={`ae-guide-copy-status ae-guide-copy-status--${copyStatus.kind}`}
                        role="status"
                      >
                        {copyStatus.text}
                      </span>
                    )}
                    <button type="button" className="ae-btn ae-btn--primary" onClick={() => void handleCopyPrompt()}>
                      一键复制提示词
                    </button>
                  </div>
                </div>
                <pre ref={promptPreRef} className="ae-guide-prompt">
                  {GUIDE_AI_PROMPT}
                </pre>
              </section>
            </section>
          </article>
        </div>
      </div>
    </dialog>
  )
}
