import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useModalDialog } from '../components/useModalDialog'
import '../actions/action-guide.css'

const STATUS_GUIDE_SECTIONS = [
  { id: 'sg-main', title: '1. 主积木与基础属性' },
  { id: 'sg-modifiers', title: '2. 永久修正' },
  { id: 'sg-triggers', title: '3. 触发器' },
  { id: 'sg-vfx', title: '4. 持续状态特效' },
  { id: 'sg-automation', title: '5. 自动化与地图联动' },
] as const

export function StatusGuideDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useModalDialog()
  const contentRef = useRef<HTMLDivElement>(null)
  const [activeId, setActiveId] = useState<string>(STATUS_GUIDE_SECTIONS[0].id)
  const [closing, setClosing] = useState(false)

  const close = useEffectEvent(onClose)
  const requestClose = () => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? onClose() : setClosing(true))
  useEffect(() => {
    if (!closing) return
    const timer = window.setTimeout(() => close(), 150)
    return () => window.clearTimeout(timer)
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
    let current: string = STATUS_GUIDE_SECTIONS[0].id
    for (const sec of STATUS_GUIDE_SECTIONS) {
      const el = container.querySelector<HTMLElement>(`#${sec.id}`)
      if (el && el.offsetTop <= threshold) current = sec.id
    }
    setActiveId(current)
  }

  return (
    <dialog
      ref={dialogRef}
      className={`ae-guide-dialog${closing ? ' is-closing' : ''}`}
      onCancel={e => {
        e.preventDefault()
        requestClose()
      }}
      aria-labelledby="se-guide-title"
    >
      <div className="ae-guide-bar">
        <h2 id="se-guide-title">状态编辑器使用指南</h2>
        <div className="ae-guide-bar__actions">
          <button type="button" className="ae-btn" onClick={requestClose}>
            关闭
          </button>
        </div>
      </div>

      <div className="ae-guide-body">
        <nav className="ae-guide-toc" aria-label="状态指南目录">
          <div className="ae-guide-toc__group">
            {STATUS_GUIDE_SECTIONS.map(sec => (
              <button
                key={sec.id}
                type="button"
                className={`ae-guide-toc__item ae-guide-toc__item--chapter ${activeId === sec.id ? 'is-active' : ''}`}
                onClick={() => scrollToSection(sec.id)}
              >
                {sec.title}
              </button>
            ))}
          </div>
        </nav>

        <div ref={contentRef} className="ae-guide-content" onScroll={handleContentScroll}>
          <article className="ae-guide-article">
            <section id="sg-main" className="ae-guide-section">
              <h3>1. 主积木（名称、解除方式、仅 GM 可见）</h3>
              <p>
                每个自定义状态由<strong>主积木</strong>定义基本身份，保存后归入当前房间的共享状态库，可直接在角色卡、敌方棋子或行动积木中选用。
              </p>
              <ul>
                <li><strong>名称与极性</strong>：支持 1–32 字名称，极性分为「增益」「减益」「中性」，决定角色卡标签与地图 Token 徽章的语义配色。</li>
                <li><strong>解除方式与次数</strong>：可选「手动解除」或自动计数解除（场景开始 / 场景结束 / 聚焦开始 / 聚焦结束 / 掷骰后），并可设置持续次数（例如 2 次聚焦结束自动消退）。</li>
                <li><strong>仅 GM 可见</strong>：施加实例时可勾选仅 GM 可见；隐藏状态不会同步给玩家端，也不会出现在公开战报或玩家导出的备份中。</li>
              </ul>
            </section>

            <section id="sg-modifiers" className="ae-guide-section">
              <h3>2. 永久修正</h3>
              <p>状态存在期间持续生效，无需手动触发。每个状态最多挂接多条修正，系统会自动汇总到角色有效面板：</p>
              <ul>
                <li><strong>防御与阈值</strong>：闪避（Evasion）、护甲值、重伤阈值、严重阈值。</li>
                <li><strong>属性与熟练度</strong>：六大属性（敏捷、力量、灵巧、本能、风度、学识）与熟练度。</li>
                <li><strong>检定与伤害加值</strong>：检定加值可限定范围（<strong>全部 / 武器 / 施法</strong>），伤害加值直接叠加到行动伤害结算。</li>
                <li><strong>规则标记</strong>：授予对目标攻击优势、施加对目标攻击劣势、<strong>禁止移动</strong>、<strong>禁止标记护甲槽</strong>（开启后在角色卡与伤害确认框均会拦截标甲）。</li>
              </ul>
            </section>

            <section id="sg-triggers" className="ae-guide-section">
              <h3>3. 触发器</h3>
              <p>在特定战斗节点自动执行一组动作积木，适合实现「持续灼烧」「护盾反伤」「聚焦回压」等效果：</p>
              <ul>
                <li><strong>支持时机</strong>：场景开始、场景结束、聚焦开始、聚焦结束、掷骰时、命中时、受伤时、标记护甲时、施加时。</li>
                <li><strong>支持积木</strong>：<strong>造成伤害</strong>、<strong>增减 / 恢复资源</strong>（生命、压力、护甲、希望、恐惧、指示物）、<strong>调整倒计时</strong>。</li>
                <li>同一事件触发多个状态时，系统会共享同一份资源草稿依次推进，避免重复标记同一格或漏扣。</li>
              </ul>
            </section>

            <section id="sg-vfx" className="ae-guide-section">
              <h3>4. 持续状态特效</h3>
              <p>
                状态可绑定 <strong>20 种自身持续特效</strong>（如火焰光环、寒霜缠绕、圣光护盾等），支持自定义主色调、缩放比例与播放倍速。
              </p>
              <p>
                特效仅在目标持有该状态时环绕其地图棋子循环显示，状态解除或到期后自动消失；若房间关闭了「地图特效」开关，则仅保留文字与徽章，不渲染画布动画。
              </p>
            </section>

            <section id="sg-automation" className="ae-guide-section">
              <h3>5. 与「状态自动化开关」及地图「场景 / 聚焦」的联动</h3>
              <ul>
                <li><strong>状态自动化独立开关</strong>：可在房间「自动化设置」中单独开启或关闭。开启时，永久修正、触发器与自动解除计数全部自动结算；关闭后，所有状态仅作为叙事标签保留，不会自动改写数值或到期清除。</li>
                <li><strong>地图「场景」按钮</strong>：房主在地图工具栏点击开始/结束场景时，会统一推进全房「场景开始 / 场景结束」计数并执行对应触发器。</li>
                <li><strong>地图「聚焦」按钮</strong>：切换聚焦目标或删除当前聚焦棋子时，会自动对离焦目标结算「聚焦结束」、对新聚焦目标结算「聚焦开始」。</li>
                <li><strong>掷骰计数</strong>：「掷骰后」计数与触发绑定在服务器确认的真实非反应掷骰事件上，防止重复扣除或漏跑隐藏触发。</li>
              </ul>
            </section>
          </article>
        </div>
      </div>
    </dialog>
  )
}
