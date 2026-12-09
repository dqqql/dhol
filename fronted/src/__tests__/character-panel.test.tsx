import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { CharacterSummary } from '@dhgc/shared/desktop'
import { charactersOnPage, pageCount } from '../desktop/components/character-panel/pagination'
import CharacterSummaryCard from '../desktop/components/character-panel/CharacterSummaryCard'

function character(name: string, position: number): CharacterSummary {
  return { name, position, generation: position + 1, ruleSetId: 'daggerheart', resources: { hope: 1, hopeMax: 6, hp: [false], stress: [false], armor: [false] }, level: null, profession: null, evasion: null, armorValue: null, minorThreshold: null, majorThreshold: null, attributes: { agility: null, strength: null, finesse: null, instinct: null, presence: null, knowledge: null }, primaryWeaponName: null, primaryWeaponTrait: null, primaryWeaponRange: null, primaryWeaponDamage: null, secondaryWeaponName: null, secondaryWeaponTrait: null, secondaryWeaponRange: null, secondaryWeaponDamage: null }
}

describe('character panel pagination', () => {
  it('keeps a stable four-character page ordered by server position', () => {
    const characters = [character('五', 4), character('三', 2), character('一', 0), character('四', 3), character('二', 1)]
    expect(pageCount(characters.length)).toBe(2)
    expect(charactersOnPage(characters, 0).map(item => item.name)).toEqual(['一', '二', '三', '四'])
    expect(charactersOnPage(characters, 1).map(item => item.name)).toEqual(['五'])
  })
  it('shows weapon identity and six roll controls using the sheet values', () => {
    const item = character('阿岚', 0)
    item.attributes.agility = '+2'
    item.primaryWeaponName = '短弓'
    item.primaryWeaponTrait = '敏捷'
    item.primaryWeaponRange = '远距离'
    item.primaryWeaponDamage = '敏捷: 1d8+2'
    item.secondaryWeaponName = '短剑'
    item.secondaryWeaponDamage = '灵巧：1d6'
    const html = renderToStaticMarkup(<CharacterSummaryCard character={item} ready onHope={() => undefined} onMark={() => undefined} onDetail={() => undefined} onNotes={() => undefined} onDelete={() => undefined} onAddIndicator={() => undefined} onAdjustIndicator={() => undefined} onQuickRollStat={() => undefined} />)
    expect(html).toContain('阿岚 敏捷+2，掷二元骰')
    expect(html.match(/掷二元骰/g)).toHaveLength(6)
    expect(html).toContain('短弓')
    expect(html).toContain('敏捷 · 远距离')
    expect(html).toContain('class="weapon-info__stats"><span class="weapon-info__damage">1d8+2</span><span class="weapon-info__details">敏捷 · 远距离</span>')
    expect(html).toContain('class="weapon-info__stats"><span class="weapon-info__damage">1d6</span><span class="weapon-info__details">属性 / 攻击距离未填写</span>')
    expect(html).not.toContain('weapon-info__damage">敏捷')
    expect(html).not.toContain('weapon-info__damage">灵巧')
    expect(html).not.toContain('主武器伤害')
  })
  it('renders one row for each named experience directly below the primary weapon', () => {
    const item = character('阿岚', 0)
    item.primaryWeaponName = '短弓'
    item.experiences = [
      { name: '身经百战', bonus: '+2', kind: 'standard' },
      { name: '走遍大陆', bonus: '+3', kind: 'standard' },
    ]
    const html = renderToStaticMarkup(<CharacterSummaryCard character={item} ready onHope={() => undefined} onMark={() => undefined} onDetail={() => undefined} onNotes={() => undefined} onDelete={() => undefined} onAddIndicator={() => undefined} onAdjustIndicator={() => undefined} onQuickRollStat={() => undefined} />)
    expect(html.match(/class="experience-info"/g)).toHaveLength(2)
    expect(html.indexOf('短弓')).toBeLessThan(html.indexOf('身经百战'))
    expect(html).toContain('身经百战</strong><span>+2</span>')
    expect(html).toContain('走遍大陆</strong><span>+3</span>')
  })
  it('uses a custom, labelled tooltip for each indicator', () => {
    const item = character('阿岚', 0)
    item.resources.indicators = [{ id: 'hope-die', name: '守护之光', value: 2 }]
    const html = renderToStaticMarkup(<CharacterSummaryCard character={item} ready onHope={() => undefined} onMark={() => undefined} onDetail={() => undefined} onNotes={() => undefined} onDelete={() => undefined} onAddIndicator={() => undefined} onAdjustIndicator={() => undefined} onQuickRollStat={() => undefined} />)
    expect(html).toContain('aria-describedby="indicator-tip-1-hope-die"')
    expect(html).toContain('class="character-indicator-tooltip" role="tooltip"')
    expect(html).toContain('守护之光 · 2')
    expect(html).toContain('左键增加 · 右键减少')
    expect(html).not.toContain('title="守护之光')
  })
  it('renders 2 footer buttons when actionEditor is OFF and 3 buttons with count badge when ON', () => {
    const item = character('阿岚', 0)
    const offHtml = renderToStaticMarkup(<CharacterSummaryCard character={item} ready onHope={() => undefined} onMark={() => undefined} onDetail={() => undefined} onActions={() => undefined} onNotes={() => undefined} onDelete={() => undefined} onAddIndicator={() => undefined} onAdjustIndicator={() => undefined} onQuickRollStat={() => undefined} actionEditorEnabled={false} equippedActionCount={3} />)
    expect(offHtml).not.toContain('btn-actions')
    expect(offHtml).toContain('完整信息')
    expect(offHtml).toContain('笔记')

    const onHtml = renderToStaticMarkup(<CharacterSummaryCard character={item} ready onHope={() => undefined} onMark={() => undefined} onDetail={() => undefined} onActions={() => undefined} onNotes={() => undefined} onDelete={() => undefined} onAddIndicator={() => undefined} onAdjustIndicator={() => undefined} onQuickRollStat={() => undefined} actionEditorEnabled={true} equippedActionCount={3} statuses={[{ id: 's1', actorKey: 'pc:阿岚', statusId: 'vulnerable', label: '易伤', polarity: 'debuff', stacks: 2, visibility: 'public', expiresOn: 'manual' }]} />)
    expect(onHtml).toContain('character-card__footer--3col')
    expect(onHtml).toContain('btn-actions')
    expect(onHtml).toContain('btn-actions__count">3</span>')
    expect(onHtml).toContain('易伤 ×2')
  })
})
