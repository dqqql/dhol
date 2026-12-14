import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ActorStatus, MapToken } from '@dhgc/shared/desktop'
import TokenStatusBadges from '../desktop/map/TokenStatusBadges'

const token: MapToken = { id: 't1', image: 'guardian', name: '守护者', labelColor: '#263950', x: 2, y: 2 }

function status(overrides: Partial<ActorStatus> & { id: string; statusId: string; label: string }): ActorStatus {
  return {
    actorKey: 'pc:守护者',
    polarity: 'debuff',
    stacks: 1,
    visibility: 'public',
    expiresOn: 'manual',
    ...overrides,
  }
}

describe('TokenStatusBadges', () => {
  it('renders up to 3 micro-stamps with polarity colors, stacks, and +N overflow', () => {
    const statuses: ActorStatus[] = [
      status({ id: 's1', statusId: 'vulnerable', label: '脆弱', polarity: 'debuff', stacks: 2 }),
      status({ id: 's2', statusId: 'restrained', label: '束缚', polarity: 'debuff' }),
      status({ id: 's3', statusId: 'hidden', label: '隐匿', polarity: 'neutral' }),
      status({ id: 's4', statusId: 'custom_shield', label: '护盾', polarity: 'buff' }),
      status({ id: 's5', statusId: 'custom_burn', label: '灼烧', polarity: 'debuff' }),
    ]
    const svg = renderToStaticMarkup(createElement(TokenStatusBadges, { token, statuses }))
    expect(svg.match(/data-status-badge="/g)).toHaveLength(3)
    expect(svg).toContain('fill="var(--red)"')
    expect(svg).toContain('>脆<')
    expect(svg).toContain('fill="var(--yellow)"')
    expect(svg).toContain('>束<')
    expect(svg).toContain('fill="var(--slate)"')
    expect(svg).toContain('>隐<')
    expect(svg).toContain('>2<')
    expect(svg).toContain('data-status-overflow="2"')
    expect(svg).toContain('>+2<')
  })

  it('renders custom neutral and gm_only dashed gray stamps', () => {
    const statuses: ActorStatus[] = [
      status({ id: 's1', statusId: 'custom_mark', label: '印记', polarity: 'neutral' }),
      status({ id: 's2', statusId: 'custom_secret', label: '诅咒', polarity: 'debuff', visibility: 'gm_only' }),
    ]
    const svg = renderToStaticMarkup(createElement(TokenStatusBadges, { token, statuses }))
    expect(svg).toContain('fill="var(--slate)"')
    expect(svg).toContain('>印<')
    expect(svg).toContain('fill="var(--ink-secondary)"')
    expect(svg).toContain('stroke-dasharray="0.045 0.03"')
    expect(svg).toContain('>诅<')
    expect(svg).not.toContain('data-status-overflow')
  })
})
