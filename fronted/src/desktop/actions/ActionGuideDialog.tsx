import { useCallback, useEffect, useRef, useState } from 'react'
import { GUIDE_AI_PROMPT, GUIDE_CHAPTERS } from './action-guide-content'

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
      className={`notes-dialog ae-guide-dialog${closing ? ' is-closing' : ''}`}
      onCancel={e => {
        e.preventDefault()
        requestClose()
      }}
      aria-labelledby="ae-guide-title"
    >
      <div className="notes-dialog__bar ae-guide-bar">
        <h2 id="ae-guide-title">行动编辑器使用指南</h2>
        <div className="notes-dialog__actions">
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

        <div ref={contentRef} className="notes-editor ae-guide-content" onScroll={handleContentScroll}>
          <article className="ae-guide-article">
            <section id="guide-ch1" className="ae-guide-chapter">
              <h2>第一章：新手使用指南</h2>

              <section id="guide-1-1" className="ae-guide-section">
                <h3>1.1 快速上手</h3>
                <ul>
                  <li>
                    <strong>装配区 vs 草稿区</strong>：左侧分为<strong>装配区</strong>与<strong>草稿区</strong>。装配区最多可放 <strong>6 个</strong>行动，战斗时在地图对应棋子（Token）上右键即可直接施放；草稿区则相当于你的领域卡与自制技能备选库，可随时与装配区互相切换。
                  </li>
                  <li>
                    <strong>本地暂存与一次性同步</strong>：编辑过程中的每一步修改都会先自动暂存到本机浏览器，切换行动或意外刷新也不会丢；当你全部调好后，点击右上角<strong>「保存并关闭」</strong>才会一次性同步给房间内的所有人。
                  </li>
                </ul>
              </section>

              <section id="guide-1-2" className="ae-guide-section">
                <h3>1.2 13 种积木速查</h3>
                <p>上方积木面板按颜色分成 4 大类，按顺序往下拼即可自动执行：</p>
                <div className="ae-guide-cat-grid">
                  <div className="ae-guide-cat-card ae-guide-cat-card--blue">
                    <h4>触发与检定（蓝）</h4>
                    <ul>
                      <li><strong>消耗资源</strong>：先扣希望、恐惧、压力或自定义指示物；余额不够可设为直接中止后续动作。</li>
                      <li><strong>投掷检定</strong>：用主手/副手武器、施法属性或六维属性掷双十二面骰；选「目标难度」会自动逐一比对每个目标的闪避。</li>
                      <li><strong>发起反应检定</strong>：让目标角色掷反应骰，常配合「如果…否则…」做减半伤害或豁免判定。</li>
                    </ul>
                  </div>
                  <div className="ae-guide-cat-card ae-guide-cat-card--red">
                    <h4>伤害与资源（红）</h4>
                    <ul>
                      <li><strong>造成伤害</strong>：支持引用武器公式、按熟练度/施法等属性缩放骰数、直接标血或半伤；展开<strong>「条件增伤」</strong>可按目标各自判定（例如目标有「脆弱」状态时额外 +1d8）。</li>
                      <li><strong>增减/恢复资源</strong>：对自身或已选目标恢复/标记生命、压力、护甲、希望、恐惧或指示物。</li>
                    </ul>
                  </div>
                  <div className="ae-guide-cat-card ae-guide-cat-card--yellow">
                    <h4>状态与分支（黄）</h4>
                    <ul>
                      <li><strong>施加 / 移除状态</strong>：内置「脆弱」「束缚」「隐匿」三种常用状态，也支持自定义标签与到期规则。</li>
                      <li><strong>如果…否则…</strong>：根据上次掷骰（命中/重击/希望/恐惧/反应结果）、目标状态、生命状态或资源数量分流执行。</li>
                      <li><strong>分支选择</strong>：施放时弹出按钮让玩家挑一种效果；勾选「允许跳过」后哪怕只配 1 个选项也能当成「可选追加效果」。</li>
                    </ul>
                  </div>
                  <div className="ae-guide-cat-card ae-guide-cat-card--slate">
                    <h4>目标与世界（灰）</h4>
                    <ul>
                      <li><strong>选择目标</strong>：支持自身、单体、多体、自身周围，以及<strong>「目标及其周围」</strong>——先在地图上点选 1 个中心目标，系统再自动把该目标身边爆炸半径内的同阵营单位一起框进来，最适合火球术这类定点范围法术。</li>
                      <li><strong>移动棋子</strong>：可把敌人击退/拉近，也能选「自身」冲向目标或后撤；距离支持固定格数，或直接<strong>「至射程」</strong>（例如一键冲到近战贴脸、击退至远距离）。</li>
                      <li><strong>调整倒计时 / 播报叙事卡</strong>：创建或推进场景倒计时条，或在房间战报中播报一段效果说明。</li>
                    </ul>
                  </div>
                </div>
                <div className="ae-guide-callout">
                  <strong>常用进阶小技巧</strong>
                  <ul>
                    <li><strong>动态属性「数 / 属」与保底</strong>：数量框右侧点「数」切为「属」后，可实时引用角色当前的敏捷、力量、熟练度或施法属性，并可用旁边的下拉框设定「至少 1」「至少 2」或「不设保底」。</li>
                    <li><strong>3 层嵌套与可跳过分支</strong>：「如果…否则…」和「分支选择」内部可以继续拖入积木，最多支持 3 层嵌套，足以拼出连击、变招与二段触发。</li>
                  </ul>
                </div>
              </section>

              <section id="guide-1-3" className="ae-guide-section">
                <h3>1.3 试跑、指示物联动与导入导出</h3>
                <ul>
                  <li>
                    <strong>演练沙盘试跑</strong>：点击右侧<strong>「▶ 模拟运行」</strong>即可用当前数值试跑一遍，不用担心弄脏真实房间；需要测试走位或范围法术时，点<strong>「▸ 展开演练沙盘」</strong>可在 7×7 小地图上自由增减友方/敌人棋子并拖拽站位。
                  </li>
                  <li>
                    <strong>同名指示物自动新建与联动</strong>：使用「增减/恢复资源」选择「指示物」并填入名称（如「剑意」），在「增加」或「恢复」模式下如果角色卡上还没有这个指示物，系统会自动在角色卡上新建同名指示物并写入初始层数，后续步骤（消耗指示物或条件检查）也能立刻读到。
                  </li>
                  <li>
                    <strong>JSON 批量导入导出</strong>：左上角「导出 JSON」可备份或分享整套行动，「导入 JSON」支持粘贴单条行动或行动数组；单角色最多保存 <strong>64 条</strong>行动、总容量上限 <strong>128KB</strong>。
                  </li>
                </ul>
              </section>
            </section>

            <section id="guide-ch2" className="ae-guide-chapter">
              <h2>第二章：AI 帮写提示词（复制即用）</h2>

              <section id="guide-2-1" className="ae-guide-section">
                <h3>2.1 使用步骤</h3>
                <ol>
                  <li>点击下方 2.2 小节的<strong>「一键复制提示词」</strong>按钮。</li>
                  <li>打开任意大模型聊天窗口，先粘贴这段提示词，再在末尾附上你想拼的领域卡原文或自制技能想法。</li>
                  <li>等模型返回纯 JSON 后，全选复制它的输出结果。</li>
                  <li>回到本编辑器左侧顶部，点<strong>「导入 JSON」</strong>粘贴并导入，即可落入草稿区再微调与试跑。</li>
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
