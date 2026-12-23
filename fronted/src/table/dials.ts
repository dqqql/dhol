import type { TableSession, TableState, TableClock } from '@dhgc/shared/desktop'

type Side = 'prog' | 'cons'
type Segment = { l: SVGElement; g: SVGElement; f: SVGElement }
type SideDial = {
  el: HTMLElement
  kick: string[]
  nm: HTMLElement
  cntB: HTMLElement
  cntT: HTMLElement
  kickEl: HTMLElement
  dyn: SVGElement
  dv: number
  raf: number
  seg: (Segment & { tk: SVGElement })[]
}

import { newTable } from '@dhgc/shared/desktop'
import { enterTable } from './connection'

export function mountDials(root: HTMLElement) {
  const lifetime = new AbortController()
  const listen = <K extends keyof DocumentEventMap>(
    target: Window | Document,
    type: K,
    handler: (e: DocumentEventMap[K]) => void,
    capture = false,
  ) => target.addEventListener(type, handler as EventListener, { capture, signal: lifetime.signal })
  /* ════════════ 工具 ════════════ */
  const $ = (s: string) => root.querySelector<HTMLElement>(s)!
  const NS = 'http://www.w3.org/2000/svg'
  const body = root
  const el = (tag: string, attrs: Record<string, string | number>, parent: Element) => {
    const e = document.createElementNS(NS, tag)
    for (const k in attrs) e.setAttribute(k, String(attrs[k]))
    parent.appendChild(e)
    return e
  }
  const rad = (d: number) => (d * Math.PI) / 180
  const P = (r: number, a: number) => [+(r * Math.sin(rad(a))).toFixed(3), +(-r * Math.cos(rad(a))).toFixed(3)]
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
  function arc(r: number, a0: number, a1: number) {
    if (a1 - a0 < 0.05) return ''
    const [x0, y0] = P(r, a0),
      [x1, y1] = P(r, a1)
    return `M${x0} ${y0}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`
  }
  function sector(r1: number, r2: number, a0: number, a1: number) {
    const [ax, ay] = P(r2, a0),
      [bx, by] = P(r2, a1),
      [cx, cy] = P(r1, a1),
      [dx, dy] = P(r1, a0),
      L = a1 - a0 > 180 ? 1 : 0
    return `M${ax} ${ay}A${r2} ${r2} 0 ${L} 1 ${bx} ${by}L${cx} ${cy}A${r1} ${r1} 0 ${L} 0 ${dx} ${dy}Z`
  }
  const restart = (node: Element, cls: string) => {
    node.classList.remove(cls)
    void node.getBoundingClientRect()
    node.classList.add(cls)
  }
  const buzz = (ms: number | number[]) => {
    try {
      navigator.vibrate?.(ms)
    } catch {
      /* Optional device API. */
    }
  }
  const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2)
  const easeBack = (p: number) => {
    const c1 = 1.05,
      c3 = c1 + 1
    return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2)
  }

  /* ════════════ 状态 ════════════ */
  const initial = newTable('0000', 0)
  const toDials = (s: TableState) => ({ fear: s.fear, prog: { ...s.progress }, cons: { ...s.consequence } })
  const DEFAULT = toDials(initial)
  let state = toDials(initial)
  let role = 'viewer',
    code = '',
    booting = true
  let connection: Awaited<ReturnType<typeof enterTable>> | null = null
  let session: AbortController | undefined
  function commit(key: Side | 'fear', field: keyof TableClock = 'value') {
    if (role !== 'creator' || !connection) return
    if (key === 'fear') connection.send({ fear: state.fear })
    else connection.send({ [key === 'prog' ? 'progress' : 'consequence']: { [field]: state[key][field] } })
  }
  function applyRemote(snapshot: TableSession) {
    role = snapshot.role
    body.classList.toggle('viewer', role === 'viewer')
    if (role === 'viewer') closeEditor()
    const s = toDials(snapshot.state)
    const old = state
    state = s
    if (booting) return
    if (edEl.classList.contains('open')) syncChips()
    if (s.fear !== old.fear) {
      setFearVisual(s.fear, old.fear)
    }
    for (const k of ['prog', 'cons'] as const) {
      if (s[k].total !== old[k].total) buildSideDyn(k)
      if (s[k].name !== old[k].name) renderName(k)
      paintSide(k, s[k].value)
      if (s[k].value !== old[k].value) flashSide(k, old[k].value, s[k].value)
    }
  }

  /* ════════════ 恐惧主表盘 ════════════ */
  const F = { START: -130, SWEEP: 260, MAX: 12 }
  const fa = (v: number) => F.START + (clamp(v, 0, 12) / F.MAX) * F.SWEEP
  const STOPS: [number, number[]][] = [
    [0, [109, 147, 201]],
    [3, [112, 128, 240]],
    [6, [163, 94, 245]],
    [9, [228, 58, 156]],
    [12, [255, 45, 85]],
  ]
  const LEVEL = (v: number): ['calm' | 'stir' | 'near' | 'crit' | 'max', string] =>
    v <= 3
      ? ['calm', '沉寂']
      : v <= 6
        ? ['stir', '躁动']
        : v <= 9
          ? ['near', '逼近']
          : v <= 11
            ? ['crit', '临界']
            : ['max', '满溢']
  function fearColor(v: number) {
    v = clamp(v, 0, 12)
    for (let i = 1; i < STOPS.length; i++)
      if (v <= STOPS[i][0]) {
        const [v0, c0] = STOPS[i - 1],
          [v1, c1] = STOPS[i],
          t = (v - v0) / (v1 - v0)
        return c0.map((c, j) => Math.round(c + (c1[j] - c) * t))
      }
    return STOPS[STOPS.length - 1][1]
  }
  const mixW = (c: number[], t: number) => c.map(x => Math.round(x + (255 - x) * t))

  function buildFear() {
    const ticks: [number, SVGElement][] = []
    const seg: Segment[] = []
    const lbls: SVGElement[] = []
    const svg = $('#dialFear svg')
    el('circle', { r: 198, class: 'bezel2' }, svg)
    el('circle', { r: 197, class: 'bezel' }, svg)
    el('circle', { r: 192, class: 'face' }, svg)
    el('circle', { r: 186, class: 'hair' }, svg)
    // 精细刻度
    const gTk = el('g', {}, svg)
    for (let i = 0; i <= 48; i++) {
      const v = i / 4,
        major = i % 4 === 0,
        a = fa(v)
      const [x1, y1] = P(major ? 176 : 181, a),
        [x2, y2] = P(188, a)
      ticks.push([v, el('line', { x1, y1, x2, y2, class: major ? 'tk major' : 'tk' }, gTk)])
    }
    // 底部缺口的细小装饰
    for (let a = 140; a <= 220; a += 4) {
      const [x1, y1] = P(186, a),
        [x2, y2] = P(189, a)
      el('line', { x1, y1, x2, y2, class: 'tk-mini' }, gTk)
    }
    // 光弧
    el('path', { d: arc(134, fa(0), fa(12)), class: 'arc-trk' }, svg)
    const arcG = el('path', { class: 'arc-glow', filter: 'url(#blur6)' }, svg)
    const arcPath = el('path', { class: 'arc' }, svg)
    // 分段
    const gT = el('g', {}, svg),
      gG = el('g', { class: 'glowL', filter: 'url(#blur8)' }, svg),
      gL = el('g', {}, svg),
      gF = el('g', {}, svg)
    for (let k = 1; k <= 12; k++) {
      const d = sector(146, 170, fa(k - 1) + 1.25, fa(k) - 1.25)
      el('path', { d, class: 'trk' }, gT)
      seg[k] = {
        g: el('path', { d, class: 'seg' }, gG),
        l: el('path', { d, class: 'seg' }, gL),
        f: el('path', { d, class: 'fl' }, gF),
      }
    }
    // 数字刻度
    for (let v = 0; v <= 12; v++) {
      const [x, y] = P(110, fa(v))
      const t = el('text', { x, y, class: 't-lbl' }, svg)
      t.textContent = String(v)
      lbls[v] = t
    }
    // 内圈
    el('circle', { r: 96, class: 'dash spin' }, svg)
    el('circle', { r: 88, class: 'hair' }, svg)
    // 指针
    const tip = el('g', {}, svg)
    el('line', { x1: 0, y1: -127, x2: 0, y2: -193, class: 'tip-glow', filter: 'url(#blur6)' }, tip)
    el('line', { x1: 0, y1: -129, x2: 0, y2: -191, class: 'tip-core' }, tip)
    el('path', { d: 'M0 -121 L-4.2 -129.5 L4.2 -129.5Z', class: 'tip-tri' }, tip)
    // 中心文字
    el('text', { y: -60, class: 't-kicker' }, svg).textContent = '恐惧点'
    const num = el('text', { y: 6, class: 't-big', 'dominant-baseline': 'central' }, svg)
    el('text', { y: 90, class: 't-sub' }, svg).textContent = '/ 12'
    const label = el('text', { y: 158, class: 't-state' }, svg)
    // 点击热区
    el('circle', { r: 92, class: 'hit-center' }, svg)
    const gH = el('g', {}, svg)
    el('path', { d: sector(92, 199, F.START - 26, F.START), class: 'hit', 'data-v': 0 }, gH)
    for (let k = 1; k <= 12; k++) el('path', { d: sector(92, 199, fa(k - 1), fa(k)), class: 'hit', 'data-v': k }, gH)
    return { dv: 0, raf: 0, lastN: -1, seg, ticks, lbls, tip, num, state: label, arc: arcPath, arcG }
  }
  const fear = buildFear()

  function paintFear(dv: number) {
    fear.dv = dv
    const v = clamp(dv, 0, 12),
      c = fearColor(v)
    root.style.setProperty('--fc', `rgb(${c})`)
    root.style.setProperty('--fcrgb', c.join(','))
    root.style.setProperty('--fcl', `rgb(${mixW(c, 0.72 - (v / 12) * 0.42)})`)
    root.style.setProperty('--fi', (0.09 + Math.pow(v / 12, 1.4) * 0.42).toFixed(3))
    const d = arc(134, fa(0), fa(v))
    fear.arc.setAttribute('d', d)
    fear.arcG.setAttribute('d', d)
    fear.tip.setAttribute('transform', `rotate(${fa(v).toFixed(2)})`)
    for (let k = 1; k <= 12; k++) {
      const on = k <= v + 0.02
      fear.seg[k].g.classList.toggle('on', on)
      fear.seg[k].l.classList.toggle('on', on)
    }
    for (const [tv, t] of fear.ticks) t.classList.toggle('lit', tv <= v + 0.001 && v > 0)
    const n = Math.round(v)
    for (let i = 0; i <= 12; i++) fear.lbls[i].classList.toggle('lit', (i <= n && n > 0) || i === n)
    if (n !== fear.lastN) {
      fear.lastN = n
      fear.num.textContent = String(n)
      fear.state.textContent = LEVEL(n)[1]
    }
  }
  function tweenFear(to: number, dur?: number, ease = easeBack) {
    cancelAnimationFrame(fear.raf)
    const from = fear.dv,
      t0 = performance.now()
    dur = dur ?? 420 + Math.abs(to - from) * 60
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / dur)
      paintFear(from + (to - from) * ease(p))
      if (p < 1) fear.raf = requestAnimationFrame(step)
    }
    fear.raf = requestAnimationFrame(step)
  }
  function setLevel(v: number) {
    const lv = LEVEL(v)[0]
    body.classList.remove('lv-calm', 'lv-stir', 'lv-near', 'lv-crit', 'lv-max')
    body.classList.add('lv-' + lv)
    root.style.setProperty('--spin', { calm: '90s', stir: '55s', near: '30s', crit: '16s', max: '7s' }[lv])
  }
  function setFearVisual(v: number, old: number) {
    tweenFear(v)
    setLevel(v)
    restart(fear.num, 'bump')
    const lo = Math.min(v, old) + 1,
      hi = Math.max(v, old)
    for (let k = lo; k <= hi; k++) if (fear.seg[k]) restart(fear.seg[k].f, 'go')
    if (v === 12 && old !== 12) {
      const d = $('#dialFear')
      restart(d, 'jolt')
      window.setTimeout(() => d.classList.remove('jolt'), 600)
      buzz([20, 60, 30])
    }
  }
  function setFear(v: number) {
    v = clamp(v, 0, 12)
    if (v === state.fear) return
    const old = state.fear
    state.fear = v
    setFearVisual(v, old)
    buzz(8)
    commit('fear')
  }

  /* ════════════ 倒计时副表盘 ════════════ */
  const sides = {
    prog: buildSide($('#dialProg'), ['进展倒计时', '进展已达成']),
    cons: buildSide($('#dialCons'), ['后果倒计时', '后果已触发']),
  }
  function buildSide(dial: HTMLElement, kick: string[]): SideDial {
    const svg = dial.querySelector('svg')!
    el('circle', { r: 198, class: 'bezel2' }, svg)
    el('circle', { r: 197, class: 'bezel' }, svg)
    el('circle', { r: 192, class: 'face' }, svg)
    const gm = el('g', {}, svg)
    for (let i = 0; i < 120; i++) {
      const a = i * 3,
        [x1, y1] = P(186, a),
        [x2, y2] = P(189, a)
      el('line', { x1, y1, x2, y2, class: 'tk-mini' }, gm)
    }
    el('circle', { r: 140, class: 'hair' }, svg)
    el('circle', { r: 131, class: 'dash spin rev' }, svg)
    const dyn = el('g', {}, svg)
    const gFlow = el('g', { class: 'flow-ring' }, svg)
    el('circle', { r: 183, class: 'flow-aura', 'stroke-dasharray': '200 374.91', filter: 'url(#blur8)' }, gFlow)
    el('circle', { r: 183, class: 'flow-core', 'stroke-dasharray': '155 419.91', 'stroke-dashoffset': '-45' }, gFlow)
    el('circle', { r: 183, class: 'flow-tip', 'stroke-dasharray': '34 540.91', 'stroke-dashoffset': '-166' }, gFlow)
    el(
      'circle',
      {
        r: 195,
        class: 'flow-rim-glow',
        'stroke-dasharray': '150 462.61',
        'stroke-dashoffset': '-70',
        filter: 'url(#blur6)',
      },
      gFlow,
    )
    el('circle', { r: 195, class: 'flow-rim', 'stroke-dasharray': '130 482.61', 'stroke-dashoffset': '-90' }, gFlow)
    el('circle', { r: 118, class: 'lp-glow', transform: 'rotate(-90)', filter: 'url(#blur6)' }, svg)
    el('circle', { r: 118, class: 'lp', transform: 'rotate(-90)' }, svg)
    el('circle', { r: 123, class: 'hit-center' }, svg)
    return {
      el: dial,
      kick,
      dyn,
      dv: 0,
      raf: 0,
      seg: [],
      nm: dial.querySelector('.nm')!,
      cntB: dial.querySelector('.cnt b')!,
      cntT: dial.querySelector('.cnt em')!,
      kickEl: dial.querySelector('.kick')!,
    }
  }
  function buildSideDyn(key: Side) {
    const D = sides[key],
      N = state[key].total
    D.dyn.innerHTML = ''
    const step = 360 / N,
      gap = N <= 4 ? 2.2 : N <= 8 ? 1.7 : 1.35
    const gTk = el('g', {}, D.dyn),
      gT = el('g', {}, D.dyn),
      gG = el('g', { class: 'glowL', filter: 'url(#blur8)' }, D.dyn),
      gL = el('g', {}, D.dyn),
      gF = el('g', {}, D.dyn),
      gH = el('g', {}, D.dyn)
    D.seg = []
    for (let k = 1; k <= N; k++) {
      const a0 = (k - 1) * step,
        a1 = k * step,
        d = sector(148, 174, a0 + gap, a1 - gap)
      const [x1, y1] = P(179, a0),
        [x2, y2] = P(190, a0)
      const tk = el('line', { x1, y1, x2, y2, class: 'tk major' }, gTk)
      el('path', { d, class: 'trk' }, gT)
      D.seg[k] = {
        tk,
        g: el('path', { d, class: 'seg' }, gG),
        l: el('path', { d, class: 'seg' }, gL),
        f: el('path', { d, class: 'fl' }, gF),
      }
      el('path', { d: sector(123, 199, a0, a1), class: 'hit', 'data-v': k }, gH)
    }
    D.cntT.textContent = String(N)
    paintSide(key, Math.min(D.dv, N))
  }
  function paintSide(key: Side, dv: number) {
    const D = sides[key],
      s = state[key]
    D.dv = dv
    for (let k = 1; k < D.seg.length; k++) {
      const on = k <= dv
      D.seg[k].g.classList.toggle('on', on)
      D.seg[k].l.classList.toggle('on', on)
      D.seg[k].tk.classList.toggle('lit', on)
    }
    D.cntB.textContent = String(dv)
    const full = !booting && s.value === s.total
    D.el.classList.toggle('full', full)
    D.kickEl.textContent = D.kick[full ? 1 : 0]
    const ratio = s.value / s.total
    root.style.setProperty(key === 'prog' ? '--pi' : '--ci', full ? '.17' : (0.025 + ratio * 0.055).toFixed(3))
  }
  function flashSide(key: Side, a: number, b: number) {
    const D = sides[key]
    for (let k = Math.min(a, b) + 1; k <= Math.max(a, b); k++) if (D.seg[k]) restart(D.seg[k].f, 'go')
    restart(D.cntB, 'bump')
  }
  function setSide(key: Side, v: number) {
    const s = state[key]
    v = clamp(v, 0, s.total)
    if (v === s.value) return
    const old = s.value
    s.value = v
    paintSide(key, v)
    flashSide(key, old, v)
    buzz(8)
    if (v === s.total) buzz([15, 50, 15])
    commit(key, 'value')
  }
  function renderName(key: Side) {
    const D = sides[key],
      name = state[key].name.trim() || '未命名'
    D.nm.textContent = name
    let w = 0
    for (const ch of name) w += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? 1 : 0.58
    const perLine = w <= 5 ? w : Math.ceil(w / 2)
    D.nm.style.setProperty('--pl', perLine.toFixed(2))
    D.nm.style.setProperty('--nf', Math.min(0.15, 0.56 / Math.max(perLine, 1.6)).toFixed(4))
  }
  function sweepSide(key: Side, to: number, dur: number, ease = easeInOut) {
    const D = sides[key]
    cancelAnimationFrame(D.raf)
    const from = D.dv,
      t0 = performance.now()
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / dur),
        v = Math.round(from + (to - from) * ease(p))
      if (v !== D.dv) paintSide(key, v)
      if (p < 1) D.raf = requestAnimationFrame(step)
      else paintSide(key, to)
    }
    D.raf = requestAnimationFrame(step)
  }

  /* ════════════ 交互：点击刻度 / 点击中心+1 / 悬停预览 / 长按中心编辑 ════════════ */
  const canEdit = () =>
    !lifetime.signal.aborted && role === 'creator' && !booting && !$('#editor').classList.contains('open')
  function clearPreview(segs: Segment[]) {
    for (const s of segs)
      if (s) {
        s.l.classList.remove('pv', 'pvoff')
        s.g.classList.remove('pv', 'pvoff')
      }
  }
  function preview(segs: Segment[], value: number, k: number) {
    clearPreview(segs)
    const target = k === value ? k - 1 : k
    for (let j = 1; j < segs.length; j++) {
      const pv = j > value && j <= target,
        off = j > target && j <= value
      segs[j].l.classList.toggle('pv', pv)
      segs[j].g.classList.toggle('pv', pv)
      segs[j].l.classList.toggle('pvoff', off)
      segs[j].g.classList.toggle('pvoff', off)
    }
  }
  function previewCenter(segs: Segment[], value: number, max: number) {
    clearPreview(segs)
    if (value >= max) return
    const s = segs[value + 1]
    if (s) {
      s.l.classList.add('pv')
      s.g.classList.add('pv')
    }
  }
  let suppressBackClick = false
  root.querySelectorAll<SVGSVGElement>('.dial svg').forEach(svg => {
    const key = svg.dataset.key as Side | 'fear'
    const segs = () => (key === 'fear' ? fear.seg : sides[key].seg)
    const val = () => (key === 'fear' ? state.fear : state[key].value)
    const maxVal = () => (key === 'fear' ? 12 : state[key].total)
    let fearDown: number | undefined
    if (key === 'fear') {
      svg.addEventListener('pointerdown', e => {
        fearDown = (e.target as Element).matches('.hit-center') ? e.timeStamp : undefined
      })
      svg.addEventListener('pointercancel', () => {
        fearDown = undefined
      })
    }
    svg.addEventListener('click', e => {
      if (!canEdit()) return
      const h = (e.target as Element).closest<HTMLElement>('.hit')
      if (h) {
        const k = Number(h.dataset.v),
          cur = val(),
          next = k === 0 ? 0 : k === cur ? k - 1 : k
        if (key === 'fear') setFear(next)
        else setSide(key, next)
        if (e.pointerType !== 'touch') preview(segs(), val(), k)
        return
      }
      if (key === 'fear' && (e.target as Element).closest<HTMLElement>('.hit-center')) {
        const held = fearDown !== undefined && e.timeStamp - fearDown >= 200
        fearDown = undefined
        if (held) return
        setFear(state.fear + 1)
        if (e.pointerType !== 'touch') previewCenter(segs(), val(), maxVal())
      }
    })
    svg.addEventListener('pointerover', e => {
      if (e.pointerType !== 'mouse' || !canEdit()) return
      const h = (e.target as Element).closest<HTMLElement>('.hit')
      if (h) {
        preview(segs(), val(), Number(h.dataset.v))
        return
      }
      if ((e.target as Element).closest<HTMLElement>('.hit-center')) previewCenter(segs(), val(), maxVal())
    })
    svg.addEventListener('pointerout', e => {
      if ((e.target as Element).closest<HTMLElement>('.hit, .hit-center')) clearPreview(segs())
    })

    if (key === 'fear') return
    // 副表盘中心：短按(<200ms) +1 且绝不显示蓄力条；按住 >200ms 开始蓄力，再持续 350ms 打开编辑浮层
    const dial = sides[key].el
    let chargeTimer = 0,
      editTimer = 0,
      activeId: number | null = null,
      pressedAt = 0
    const resetPress = () => {
      clearTimeout(chargeTimer)
      clearTimeout(editTimer)
      chargeTimer = 0
      editTimer = 0
      activeId = null
      dial.classList.remove('charging')
    }
    const isInCenter = (e: PointerEvent) => {
      if (!(e.target as Element).classList.contains('hit-center')) return false
      if (e.clientX || e.clientY) {
        const elAt = (root.getRootNode() as ShadowRoot).elementFromPoint?.(e.clientX, e.clientY)
        if (elAt && !elAt.classList.contains('hit-center')) return false
      }
      return true
    }
    svg.addEventListener('pointerdown', e => {
      if (!(e.target as Element).classList.contains('hit-center') || !canEdit()) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      e.preventDefault()
      resetPress()
      activeId = e.pointerId
      pressedAt = e.timeStamp
      chargeTimer = window.setTimeout(() => {
        chargeTimer = 0
        if (!canEdit()) {
          resetPress()
          return
        }
        dial.classList.add('charging')
        buzz(4)
        editTimer = window.setTimeout(() => {
          editTimer = 0
          activeId = null
          dial.classList.remove('charging')
          if (!canEdit()) return
          suppressBackClick = true
          buzz(18)
          openEditor(key)
        }, 350)
      }, 200)
    })
    svg.addEventListener('pointermove', e => {
      if (activeId !== e.pointerId) return
      if (!isInCenter(e)) resetPress()
    })
    svg.addEventListener('pointerup', e => {
      if (activeId !== e.pointerId) return
      const held = dial.classList.contains('charging') || e.timeStamp - pressedAt >= 200
      resetPress()
      if (held || !canEdit() || !isInCenter(e)) return
      setSide(key, state[key].value + 1)
      if (e.pointerType !== 'touch') previewCenter(segs(), val(), maxVal())
    })
    ;(['pointerleave', 'pointercancel'] as const).forEach(t =>
      svg.addEventListener(t, e => {
        if (activeId === e.pointerId) resetPress()
      }),
    )
  })
  listen(
    window,
    'pointerup',
    () => {
      if (suppressBackClick)
        window.setTimeout(() => {
          suppressBackClick = false
        }, 60)
    },
    true,
  )
  root.addEventListener('contextmenu', e => {
    if (e.target !== edName) e.preventDefault()
  })

  /* ════════════ 编辑浮层 ════════════ */
  const ed: { key: Side } = { key: 'prog' }
  const edEl = $('#editor'),
    edPanel = $('.ed-panel'),
    edName = $('#edName') as HTMLInputElement,
    edChips = $('#edChips')
  for (let n = 3; n <= 12; n++) {
    const b = document.createElement('button')
    b.className = 'chip'
    b.textContent = String(n)
    b.dataset.n = String(n)
    edChips.appendChild(b)
  }
  function syncChips() {
    const t = state[ed.key].total
    edChips.querySelectorAll<HTMLElement>('.chip').forEach(c => c.classList.toggle('on', Number(c.dataset.n) === t))
  }
  function openEditor(key: Side) {
    ed.key = key
    const D = sides[key]
    edEl.style.setProperty('--tc', `var(--${key === 'prog' ? 'pc' : 'cc'})`)
    edEl.style.setProperty('--tcrgb', `var(--${key === 'prog' ? 'pcrgb' : 'ccrgb'})`)
    edName.value = state[key].name
    syncChips()
    clearPreview(D.seg)
    edEl.classList.add('open')
    body.classList.add('editing')
    D.el.classList.add('editing')
    // 浮层停靠在表盘内侧，让被编辑的表盘保持可见、实时预览
    const r = D.el.getBoundingClientRect(),
      pw = edPanel.offsetWidth,
      ph = edPanel.offsetHeight
    let left = key === 'prog' ? r.right + 16 : r.left - pw - 16
    if (left < 12 || left + pw > innerWidth - 12) left = r.left + r.width / 2 - pw / 2
    edPanel.style.left = clamp(left, 12, innerWidth - pw - 12) + 'px'
    edPanel.style.top = clamp(r.top + r.height / 2 - ph / 2, 12, innerHeight - ph - 12) + 'px'
    if (matchMedia('(pointer:fine)').matches)
      window.setTimeout(() => {
        edName.focus()
        edName.select()
      }, 60)
  }
  function closeEditor() {
    if (!edEl.classList.contains('open')) return
    edName.blur()
    edEl.classList.remove('open')
    body.classList.remove('editing')
    for (const k of ['prog', 'cons'] as const) sides[k].el.classList.remove('editing')
    if (!state[ed.key].name.trim()) {
      state[ed.key].name = DEFAULT[ed.key].name
      renderName(ed.key)
      commit(ed.key, 'name')
    }
  }
  edName.addEventListener('input', () => {
    if (!edEl.classList.contains('open') || role !== 'creator') return
    state[ed.key].name = edName.value.slice(0, 12)
    renderName(ed.key)
    commit(ed.key, 'name')
  })
  edName.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === 'Escape') closeEditor()
  })
  edChips.addEventListener('click', e => {
    const c = (e.target as Element).closest<HTMLElement>('.chip')
    if (!c || !edEl.classList.contains('open') || role !== 'creator') return
    const s = state[ed.key],
      n = Number(c.dataset.n)
    if (n === s.total) return
    s.total = n
    s.value = Math.min(s.value, n)
    buildSideDyn(ed.key)
    paintSide(ed.key, s.value)
    syncChips()
    buzz(6)
    commit(ed.key, 'total')
  })
  $('.ed-back').addEventListener('pointerdown', () => {
    suppressBackClick = false
  })
  $('.ed-back').addEventListener('click', () => {
    if (!suppressBackClick) closeEditor()
  })

  /* ════════════ 常亮（静默） & 横屏 ════════════ */
  let wakeLock: WakeLockSentinel | null = null
  async function requestWake() {
    if (!('wakeLock' in navigator)) return
    try {
      const lock = await navigator.wakeLock.request('screen')
      if (code) wakeLock = lock
      else await lock.release()
    } catch {
      /* Optional device API. */
    }
  }
  listen(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible' && code && (!wakeLock || wakeLock.released)) requestWake()
  })
  async function lockLandscape(forceFs: boolean) {
    try {
      if ((forceFs || matchMedia('(pointer:coarse)').matches) && !document.fullscreenElement && root.requestFullscreen)
        await root.requestFullscreen({ navigationUI: 'hide' })
    } catch {
      /* Optional device API. */
    }
    try {
      await (screen.orientation as ScreenOrientation & { lock?: (mode: string) => Promise<void> })?.lock?.('landscape')
    } catch {
      /* Optional device API. */
    }
  }
  $('#fsBtn').addEventListener('click', async () => {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen()
      } catch {
        /* Optional device API. */
      }
    } else await lockLandscape(true)
  })

  /* ════════════ 入场：四位口令 ════════════ */
  let entryCode = '',
    entering = false
  const slots = [...root.querySelectorAll('.slot')]
  function renderSlots() {
    slots.forEach((s, i) => {
      s.textContent = entryCode[i] || ''
      s.classList.toggle('fill', i < entryCode.length)
      s.classList.toggle('cur', i === entryCode.length)
    })
  }
  function pressKey(k: string) {
    if (entering) return
    const keyEl = root.querySelector(`.key[data-k="${k}"]`)
    if (keyEl) {
      restart(keyEl, 'press')
      window.setTimeout(() => keyEl.classList.remove('press'), 140)
    }
    if (k === 'del') {
      entryCode = entryCode.slice(0, -1)
      renderSlots()
      return
    }
    if (entryCode.length >= 4) return
    entryCode = (entryCode + k).slice(0, 4)
    buzz(5)
    renderSlots()
    if (entryCode.length === 4) {
      entering = true
      lockLandscape(false)
      $('#slots').classList.add('ok')
      window.setTimeout(() => {
        if (!lifetime.signal.aborted) enter(entryCode)
      }, 520)
    }
  }
  $('#pad').addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('.key')
    if (b) pressKey(b.dataset.k!)
  })
  listen(document, 'keydown', e => {
    if (!$('#entry').classList.contains('out')) {
      if (/^[0-9]$/.test(e.key)) pressKey(e.key)
      else if (e.key === 'Backspace') pressKey('del')
      return
    }
    if ((root.getRootNode() as ShadowRoot).activeElement === edName) return
    if (canEdit() && (e.key === 'ArrowUp' || e.key === 'ArrowRight')) setFear(state.fear + 1)
    if (canEdit() && (e.key === 'ArrowDown' || e.key === 'ArrowLeft')) setFear(state.fear - 1)
    if (e.key === 'Escape') closeEditor()
  })

  async function enter(pin: string) {
    session = new AbortController()
    const { signal } = session
    try {
      connection = await enterTable(pin, signal, applyRemote, leave)
    } catch {
      if (!signal.aborted) leave()
      return
    }
    if (signal.aborted) return
    code = pin
    booting = true
    applyRemote(connection.initial)
    $('#hudCode').textContent = pin
    requestWake()
    $('#entry').classList.add('out')
    boot()
  }
  function leave() {
    closeEditor()
    session?.abort()
    connection = null
    code = ''
    role = 'viewer'
    booting = true
    bootTimers.forEach(clearTimeout)
    for (const dial of [fear, sides.prog, sides.cons]) cancelAnimationFrame(dial.raf)
    body.classList.remove('in')
    entryCode = ''
    entering = false
    renderSlots()
    $('#slots').classList.remove('ok')
    $('#entry').classList.remove('out')
    wakeLock?.release().catch(() => {})
    wakeLock = null
    try {
      screen.orientation?.unlock?.()
    } catch {
      /* Optional device API. */
    }
    if ((root.getRootNode() as ShadowRoot).fullscreenElement === root) document.exitFullscreen().catch(() => {})
  }
  $('#hudBrand').addEventListener('click', leave)

  /* ════════════ 点火自检（汽车仪表开机扫表） ════════════ */
  let bootTimers: number[] = []
  function boot() {
    bootTimers.forEach(clearTimeout)
    bootTimers = []
    booting = true
    body.classList.remove('lv-calm', 'lv-stir', 'lv-near', 'lv-crit', 'lv-max')
    for (const k of ['prog', 'cons'] as const) {
      buildSideDyn(k)
      renderName(k)
      paintSide(k, 0)
    }
    cancelAnimationFrame(fear.raf)
    paintFear(0)
    body.classList.remove('in')
    void body.offsetWidth
    body.classList.add('in')
    bootTimers.push(
      window.setTimeout(() => {
        tweenFear(12, 1050, easeInOut)
        sweepSide('prog', state.prog.total, 950)
        sweepSide('cons', state.cons.total, 950)
      }, 650),
    )
    bootTimers.push(
      window.setTimeout(() => {
        tweenFear(state.fear, 950, easeInOut)
        sweepSide('prog', state.prog.value, 800)
        sweepSide('cons', state.cons.value, 800)
      }, 1850),
    )
    bootTimers.push(
      window.setTimeout(() => {
        booting = false
        paintFear(state.fear)
        setLevel(state.fear)
        restart(fear.num, 'bump')
        for (const k of ['prog', 'cons'] as const) {
          buildSideDyn(k)
          renderName(k)
          paintSide(k, state[k].value)
        }
      }, 2900),
    )
  }

  /* ════════════ 初始化 ════════════ */

  buildSideDyn('prog')
  buildSideDyn('cons')
  renderName('prog')
  renderName('cons')
  paintFear(0)
  renderSlots()
  return () => {
    lifetime.abort()
    leave()
  }
}
