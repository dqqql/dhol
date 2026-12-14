import { useEffectEvent, useLayoutEffect, useRef } from 'react'
import './room-entry-transition.css'

const clamp = (x: number) => Math.min(1, Math.max(0, x))
const ease = (x: number) => 1 - (1 - clamp(x)) ** 3
// Times in milliseconds, measured from room readiness.
const collapse = 90,
  rush = 110,
  hold = 180,
  strike = 120,
  split = 260
const finish = collapse + rush + hold + strike + split
const smooth = (x: number) => x * x * (3 - 2 * x)
function draw(nodes: Record<string, HTMLElement | SVGElement>, t: number, after: number, fail: boolean) {
  const move = (id: string, s: string) => (nodes[id].style.transform = s)
  const fade = (id: string, x: number) => (nodes[id].style.opacity = String(clamp(x)))
  const unit = Math.min(innerWidth, innerHeight) / 100
  const bladeTime = after - collapse
  const burst = bladeTime - rush - hold
  const opening = fail ? clamp((after - 140) / 220) : clamp((burst - strike) / split)
  const pull = fail ? opening ** 2 : 1 - (1 - opening ** 1.65) ** 1.6
  const pressure = fail ? 0 : clamp((bladeTime - rush) / hold) * (1 - clamp(burst / 45))
  for (const [s, id] of [
    [-1, 'left'],
    [1, 'right'],
  ] as const) {
    const u = clamp((t - (s + 1) * 10) / 240)
    const entry = (1 - u) ** 2.5 - 0.026 * Math.sin(Math.PI * u) ** 4
    const dx = s * (entry + pull) * 100,
      dy = s * (entry * 15 + pull * (fail ? 15 : -19))
    move(id, 'translate(calc(' + dx + '% - ' + s * pressure * 1.7 + 'px),' + dy + '%)')
  }
  fade('stamp', clamp((t - 190) / 80) * (1 - clamp(after / 100)))

  // Sample the same continuous orbit at four times. No keyframe wrap or timers.
  const shrink = clamp(after / (fail ? 165 : collapse))
  const scale = 1 - smooth(shrink) + (fail ? 0.22 * Math.sin(Math.PI * 2 * shrink) * (1 - shrink) : 0)
  nodes.pair.style.display = shrink === 1 ? 'none' : ''
  if (shrink < 1) {
    const clock = t - after + (fail ? 45 * (1 - Math.exp(-after / 45)) : after)
    const enter = ease((t - 145) / 135)
    fade('pair', enter * (1 - shrink ** 3))
    for (let k = 3; k >= 0; k--) {
      const phase = ((clock - 260 - k * 39) * 2 * Math.PI) / 2475
      const angle = phase - 0.09 * Math.sin(phase * 2)
      const radius = (13.8 + 1.8 * Math.sin(phase * 2) ** 2 + 20 * (1 - enter)) * scale
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1,
          spin = s * (2 * phase + 0.13 * Math.sin(4 * phase))
        const tilt = Math.sin(phase * 4 + (i * Math.PI) / 2)
        const size = scale * (0.65 + 0.35 * enter)
        move(
          'd' + i + k,
          'translate(' +
            s * radius * Math.cos(angle) +
            'vmin,' +
            s * radius * Math.sin(angle) +
            'vmin) rotate(' +
            spin +
            'rad) skewY(' +
            tilt * 6 +
            'deg) scale(' +
            size * (1 - 0.11 * tilt ** 2) +
            ',' +
            size * (1 + 0.035 * tilt ** 2) +
            ')',
        )
      }
    }
  }

  const cutting = !fail && bladeTime >= 0 && burst < strike
  nodes.blade.style.visibility = cutting ? 'visible' : 'hidden'
  const flash = !fail && burst >= 0 && burst < strike + 86
  nodes.slash.style.display = flash ? '' : 'none'
  if (!cutting && !flash) return

  // Axis is 32 degrees clockwise from vertical. Clear the edge by half a blade.
  const a = (32 * Math.PI) / 180
  const edge = Math.min(innerHeight / Math.cos(a), innerWidth / Math.sin(a)) / 2
  const travel = edge + 23 * unit,
    slowSpeed = (11 * unit) / hold
  let y
  if (bladeTime < rush) {
    const u = bladeTime / rush
    y = -travel + (travel - 6 * unit - slowSpeed * rush) * (1 - (1 - u) ** 3) + slowSpeed * bladeTime
  } else if (burst < 0) {
    y = -6 * unit + slowSpeed * (bladeTime - rush)
  } else {
    const u = clamp(burst / strike)
    y = 5 * unit + slowSpeed * strike * u + (travel - 5 * unit - slowSpeed * strike) * u * u
  }
  move('blade', 'translateY(' + y + 'px)')
  if (flash) {
    // Keep the flash behind the tip until the blade clears the viewport.
    const length =
      ((85 * Math.max(innerWidth, innerHeight)) / 100 + y + 18 * unit) /
      (1.7 * Math.max(innerWidth, innerHeight))
    move(
      'slash',
      'scale(' + (0.5 + 1.6 * Math.sin(Math.PI * clamp(burst / strike))) + ',' + clamp(length) + ')',
    )
    fade('slash', 1 - clamp((burst - strike) / 86))
  }
}

interface Props {
  status: 'waiting' | 'ready' | 'failed'
  code?: string
  onCovered: () => void
  onFinish: () => void
}

export default function RoomEntryTransition({ status, code, onCovered, onFinish }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const current = useEffectEvent(() => status)
  const covered = useEffectEvent(onCovered)
  const done = useEffectEvent(onFinish)
  useLayoutEffect(() => {
    const stage = root.current!
    const nodes = Object.fromEntries(
      Array.from(stage.querySelectorAll<HTMLElement | SVGElement>('[id]'), (el) => [el.id.slice(6), el]),
    )
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const start = performance.now()
    let frame: number,
      exit: number | undefined,
      closed = false
    function tick(now: number) {
      const t = Math.max(0, now - start)
      const reduced = motion.matches
      const state = current()
      const fail = state === 'failed'
      if (!closed && t >= 260) {
        closed = true
        covered()
      }
      if (state !== 'waiting' && t >= 480) exit ??= now
      const after = exit === undefined ? 0 : now - exit
      if (after >= (reduced ? 110 : fail ? 360 : finish)) {
        done()
        return
      }
      stage.style.opacity = String(reduced ? Math.min(t / 110, 1 - after / 110) : 1)
      draw(nodes, reduced ? 300 : t, reduced ? 0 : after, fail)
      frame = requestAnimationFrame(tick)
    }
    tick(start)
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <div ref={root} className="room-entry" aria-hidden="true">
      <div id="entry-axis" className="center">
        <div className="page" id="entry-left"></div>
        <div className="page" id="entry-right"></div>
        <svg id="entry-blade" className="center" viewBox="-150 -150 300 300">
          <path
            fill="var(--entry-blade)"
            stroke="var(--entry-blade)"
            strokeWidth="12"
            d="M0-130L13-117 7-104V-58L60-44L21-30L16 58L0 134L-16 58L-21-30L-60-44L-7-58V-104L-13-117Z"
          />
          <path
            fill="var(--entry-blade-surface)"
            d="M0-136L15-119 7-106H-7L-15-119ZM-7-101H7V-64H-7ZM0-63L69-45L0-25L-69-45ZM-20-26L0-19L20-26L15 61L0 138L-15 61Z"
          />
          <path fill="var(--entry-blade)" d="M0-55L20-45L0-35L-20-45ZM0-14L15-20L10 60L0 118Z" />
          <path fill="var(--red)" d="M0-51L11-45L0-39L-11-45Z" />
        </svg>
        <div id="entry-slash" className="center"></div>
      </div>
      <div id="entry-pair">
        <svg width="0" height="0">
          <defs>
            <polygon
              id="entry-outline"
              points="0,-96 56,-78 91,-30 91,30 56,78 0,96 -56,78 -91,30 -91,-30 -56,-78"
            />
            <g id="entry-solid" strokeWidth="4" strokeLinejoin="bevel">
              <use href="#entry-outline" fill="currentColor" stroke="var(--entry-blade)" />
              <polygon
                points="0,-52 0,-96 56,-78 91,-30 49,-16"
                fill="white"
                fillOpacity="0.24"
                stroke="white"
              />
              <polygon
                points="49,-16 91,-30 91,30 56,78 31,42"
                fill="black"
                fillOpacity="0.18"
                stroke="white"
              />
              <polygon
                points="31,42 56,78 0,96 -56,78 -31,42"
                fill="black"
                fillOpacity="0.4"
                stroke="white"
              />
              <polygon
                points="-31,42 -56,78 -91,30 -91,-30 -49,-16"
                fill="black"
                fillOpacity="0.09"
                stroke="white"
              />
              <polygon
                points="-49,-16 -91,-30 -56,-78 0,-96 0,-52"
                fill="white"
                fillOpacity="0.37"
                stroke="white"
              />
              <polygon points="0,-52 49,-16 31,42 -31,42 -49,-16" fill="currentColor" stroke="white" />
              <path d="M0-29L20 4L0 26L-20 4ZM0-12L-8 3L0 13L8 3Z" fillRule="evenodd" fill="white" />
              <use href="#entry-outline" fill="none" stroke="var(--entry-blade-surface)" strokeWidth="5" />
            </g>
          </defs>
        </svg>
        <svg className="center die" id="entry-d03" viewBox="-100 -100 200 200" style={{ color: 'var(--entry-d03)' }}>
          <use href="#entry-outline" fill="currentColor" />
        </svg>
        <svg className="center die" id="entry-d13" viewBox="-100 -100 200 200" style={{ color: 'var(--entry-d13)' }}>
          <use href="#entry-outline" fill="currentColor" />
        </svg>
        <svg className="center die" id="entry-d02" viewBox="-100 -100 200 200" style={{ color: 'var(--entry-d02)' }}>
          <use href="#entry-outline" fill="currentColor" />
        </svg>
        <svg className="center die" id="entry-d12" viewBox="-100 -100 200 200" style={{ color: 'var(--entry-d12)' }}>
          <use href="#entry-outline" fill="currentColor" />
        </svg>
        <svg className="center die" id="entry-d01" viewBox="-100 -100 200 200" style={{ color: 'var(--entry-d01)' }}>
          <use href="#entry-outline" fill="currentColor" />
        </svg>
        <svg className="center die" id="entry-d11" viewBox="-100 -100 200 200" style={{ color: 'var(--entry-d11)' }}>
          <use href="#entry-outline" fill="currentColor" />
        </svg>
        <svg className="center die" id="entry-d00" viewBox="-100 -100 200 200" style={{ color: 'var(--entry-d00)' }}>
          <use href="#entry-solid" fill="currentColor" />
        </svg>
        <svg className="center die" id="entry-d10" viewBox="-100 -100 200 200" style={{ color: 'var(--entry-d10)' }}>
          <use href="#entry-solid" fill="currentColor" />
        </svg>
      </div>
      <span id="entry-stamp" className="stamp" hidden={!code || !/^[A-Z0-9]{6}$/i.test(code)}>
        {code}
      </span>
    </div>
  )
}
