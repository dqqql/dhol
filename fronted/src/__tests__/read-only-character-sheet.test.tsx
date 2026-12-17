import browserDelivery from '../../../packages/shared/src/__tests__/fixtures/p85-browser.json'
import delivery from '../../../packages/shared/src/__tests__/fixtures/p7-v2.json'
import { parseCharacterDelivery, resourcesFromSheet, summaryFromSheet } from '@dhgc/shared/desktop'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import ReadOnlyCharacterSheet from '../desktop/components/character-panel/ReadOnlyCharacterSheet'
import latestSrd from '../../../packages/shared/src/__tests__/fixtures/latest-srd-sheet.json'
import type { CharacterSheetJson } from '@dhgc/shared/desktop'

describe('read-only character sheet', () => {
  it('shows the latest SRD profession questions and martial stance state', () => {
    const html = renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={latestSrd as CharacterSheetJson} resources={{ hope: 5, hopeMax: 6, hp: latestSrd.hp, stress: latestSrd.stress, armor: latestSrd.armorBoxes }} />)
    expect(html).toContain('你为何拿起武器？')
    expect(html).toContain('为了守护故乡。')
    expect(html).toContain('谁信任你？')
    expect(html).toContain('阿凯。')
    expect(html).toContain('专注点：3 / 6')
    expect(html).toContain('当前架势：迅捷')
    expect(html).toContain('已掌握：应手、迅捷')
  })
  it('renders long card text as escaped read-only content and current resources', () => {
    const html = renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={{ ruleSetId: 'daggerheart', name: '阿岚', hope: 3, characterImage: 'data:image/jpeg;base64,SECRET', ancestry1: '人类', cards: [{ name: '能力', description: '<script>alert(1)</script>完整正文' }], adventureNotes: { characterProfile: { birthplace: '群山' }, backstory: '守护故乡。' } }} resources={{ hope: 2, hopeMax: 6, hp: [true, false], stress: [false], armor: [true] }} />)
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;完整正文')
    expect(html).toContain('熟练度与经历')
    expect(html).toContain('金币存量')
    expect(html).toContain('武器与护甲配置')
    expect(html).not.toContain('完整角色字段')
    expect(html).not.toContain('characterImage')
    expect(html).not.toContain('base64')
    expect(html).not.toContain('<pre')
    expect(html).not.toContain('<input')
    expect(html).not.toContain('contenteditable')
  })
  it('shows the saved chest mark and count from room resources', () => {
    const gold = Array(21).fill(false)
    gold[20] = true
    const html = renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={{ ruleSetId: 'daggerheart', name: '阿岚', hope: 3, gold: Array(20).fill(false) }} resources={{ hope: 3, hopeMax: 6, hp: [], stress: [], armor: [], gold }} onGoldChange={() => undefined} />)
    expect(html).toMatch(/sheet-gold-chk--chest checked[^>]*aria-pressed="true"/)
    expect(html).toContain('金币（箱）')
    expect(html).toContain('1 / 1')
  })
  it('shows domain level and recall cost, including zero, in equipped and vault cards', () => {
    const html = renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={{
      ruleSetId: 'daggerheart', name: '阿岚', hope: 3,
      cards: [{ id: 'domain-1', type: 'domain', name: '伊利亚特之书', level: 2, recallCost: 0 }],
      inventory_cards: [{ id: 'domain-2', type: 'domain', name: '符文护符', 等级: 1, 回想: 2 }],
    }} resources={{ hope: 3, hopeMax: 6, hp: [], stress: [], armor: [] }} />)
    expect(html).toContain('等级 2</span><span>回想费用 0')
    expect(html).toContain('等级 1</span><span>回想费用 2')
  })
  it('shows formatted background without a raw source field list', () => {
    const html = renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={{
      ruleSetId: 'daggerheart', name: '阿岚', hope: 3, cards: [], minorThreshold: '9', characterBackground: '刚修改的背景',
      desktopView: { version: 1, evasion: '11', armorValue: '2', minorThreshold: '17', majorThreshold: '28',
        attributes: { agility: '+2', strength: '+1', finesse: '0', instinct: '0', presence: '0', knowledge: '0' },
        hpMax: 7, stressMax: 7, armorMax: 2, primaryWeaponAttribute: '', primaryWeaponRange: '', secondaryWeaponAttribute: '', secondaryWeaponRange: '' },
    }} resources={{ hope: 3, hopeMax: 6, hp: Array(7).fill(false), stress: Array(7).fill(false), armor: [false, false] }} />)
    expect(html).toContain('刚修改的背景')
    expect(html).not.toContain('完整角色字段')
    expect(html).not.toContain('sheet-source-details')
  })
  it('moves PBDH background and relationship answers into six separate cells', () => {
    const questions = {
      背景问题: ['你来自哪里？', '你在寻找什么？', '谁是你的对手？'],
      关系问题: ['谁帮助过你？', '你信任谁？', '你想保护谁？'],
    }
    const characterMotivation = '我要找到古书。（你来自哪里？ 山村。 你在寻找什么？ 一本古书。 谁是你的对手？ 旧日导师。 谁帮助过你？ 我的朋友。 你信任谁？ 同伴。 你想保护谁？ 家人。）'
    const base = { ruleSetId: 'daggerheart' as const, name: '阿岚', hope: 3, characterMotivation }
    const resources = { hope: 3, hopeMax: 6, hp: [], stress: [], armor: [] }
    const pbdhHtml = renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={{ ...base, pbdhSource: { cards: [{ fields: questions }] } }} resources={resources} />)
    expect(pbdhHtml).toContain('class="sheet-backstory-questions"')
    expect(pbdhHtml.match(/class="sheet-backstory-title">(?:背景|关系)问题 [123]/g)).toHaveLength(6)
    expect(pbdhHtml).toContain('<p>我要找到古书。</p>')
    expect(pbdhHtml).toContain('<strong>你在寻找什么？</strong><p>一本古书。</p>')
    expect(pbdhHtml).not.toContain('家人。）')

    const srdHtml = renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={base} resources={resources} />)
    expect(srdHtml).not.toContain('sheet-backstory-questions')
    expect(srdHtml).toContain('家人。）')
  })
  it('permanently displays parsed spellcast trait or fallback dash', () => {
    const resources = { hope: 2, hopeMax: 6, hp: [], stress: [], armor: [] }
    const withTrait = renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={{ ruleSetId: 'daggerheart', name: '法师', hope: 2, spellcastTrait: 'knowledge' }} resources={resources} />)
    expect(withTrait).toContain('施法属性')
    expect(withTrait).toContain('sheet-spellcast-val">知识</span>')

    const withoutTrait = renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={{ ruleSetId: 'daggerheart', name: '战士', hope: 2 }} resources={resources} />)
    expect(withoutTrait).toContain('施法属性')
    expect(withoutTrait).toContain('sheet-spellcast-val">—</span>')
  })
})

it('shows only populated companion data and handles custom cards in both decks',()=>{
  const render=(data:Record<string,unknown>)=>renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={{ruleSetId:'daggerheart',name:'阿岚',hope:1,...data}} resources={{hope:1,hopeMax:6,hp:[],stress:[],armor:[]}}/>)
  expect(render({companionStressMax:0,companionStress:[false],trainingOptions:{aware:[false]}})).not.toContain('游侠伙伴')
  const custom={id:'v',name:'星图',type:'variant',variantSpecial:{realType:'星象'},level:2}
  const html=render({cards:[{...custom,cardSelectDisplay:{item3:'RC.0'}}],inventory_cards:[{...custom,召回:2}],
    companionName:'星河',companionDescription:'银色',companionStress:[true,false],companionStressMax:2,trainingOptions:{aware:[true]}})
  expect(html.match(/星象/g)).toHaveLength(2)
  for(const text of ['回想费用 0','回想费用 2','游侠伙伴','星河','银色','1 / 2','警觉']) expect(html).toContain(text)
  expect(html).not.toContain('野兽形态')
  expect(render({cards:[{name:'狼',type:'variant'}]})).toContain('野兽形态')
})

it('keeps both ancestries, pairs sparse experience rows and matches the current room summary',()=>{
  const sheet=delivery.sheet as CharacterSheetJson
  const resources=resourcesFromSheet(sheet)
  const summary=summaryFromSheet(sheet,resources,1,0)
  expect(summary.spellcastTrait).toBeNull()
  const html=renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={sheet} resources={resources} spellcastTrait={summary.spellcastTrait}/>)
  for (const text of ['人类','精灵','引路者','>-1<','阿云','星图','星象','回想费用 0','sheet-spellcast-val">—']) expect(html).toContain(text)
})

it('reads the fourth private-card field without relabeling legacy beasts', () => {
  const sheet = { ruleSetId: 'daggerheart' as const, name: '小禾', hope: 1,
    cards: [{ id: 'sheet-custom-private-123-test', type: 'variant', name: '长明灯',
      level: 3, variantSpecial: { realType: '' }, cardSelectDisplay: { item3: '标签', item4: 'RC.4' } }],
    inventory_cards: [{ type: 'variant', name: '狼' }] }
  const html = renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={sheet} resources={resourcesFromSheet(sheet)} />)
  expect(html).toContain('自定义')
  expect(html).toContain('回想费用 4')
  expect(html.match(/野兽形态/g)).toHaveLength(1)
})

// Captured locally after using DHSheet's private card editor and its Send dialog.
it('parses and renders an untyped card created by the browser, including the actual fee', () => {
  const { sheet } = parseCharacterDelivery(JSON.stringify(browserDelivery))
  const resources = resourcesFromSheet(sheet)
  const summary = summaryFromSheet(sheet, resources, 1, 0)
  expect(summary.spellcastTrait).toBe('knowledge')
  const html = renderToStaticMarkup(<ReadOnlyCharacterSheet sheet={sheet} resources={resources} spellcastTrait={summary.spellcastTrait} />)
  for (const label of ['长明灯', '自定义', '等级 3', '回想费用 4', '照亮']) expect(html).toContain(label)
  expect(html).not.toContain('野兽形态')
})
