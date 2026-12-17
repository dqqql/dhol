import type { ReactNode } from 'react'
import { ACTION_TRAIT_ZH, professionFromSheet, summaryFromSheet, type CharacterAttribute, type CharacterResources, type CharacterSheetJson } from '@dhgc/shared/desktop'

type SheetRecord = Record<string, unknown>

function record(value: unknown): SheetRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as SheetRecord : null
}

function scalar(value: unknown): string | null {
  if (typeof value === 'string') {
    const cleaned = value.trim()
    if (!cleaned || /^data:image\//i.test(cleaned)) return null
    return cleaned
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? '是' : '否'
  return null
}

function list(value: unknown): string[] {
  return Array.isArray(value) ? value.map(scalar).filter((item): item is string => item !== null) : []
}

function numberedQuestions(fields: SheetRecord, key: string): string[] {
  const grouped = list(fields[key])
  if (grouped.length) return grouped.slice(0, 3)
  return [1, 2, 3].map(index => scalar(fields[`${key}${index}`])).filter((item): item is string => item !== null)
}

function pbdhMotivationQuestions(sheet: CharacterSheetJson): { motivation: string; entries: { label: string; question: string; answer: string }[] } | null {
  const source = record(sheet.pbdhSource)
  const motivation = scalar(sheet.characterMotivation)
  if (!source || !motivation || !Array.isArray(source.cards)) return null

  const fields = source.cards.map(card => record(record(card)?.fields)).find(fields =>
    fields && numberedQuestions(fields, '背景问题').length === 3 && numberedQuestions(fields, '关系问题').length === 3
  )
  if (!fields) return null
  const questions = [...numberedQuestions(fields, '背景问题'), ...numberedQuestions(fields, '关系问题')]
  const characters = [...motivation.matchAll(/\S/g)]
  const compact = characters.map(match => match[0]).join('')
  const locations: { start: number; end: number }[] = []
  let cursor = 0
  for (const question of questions) {
    const start = compact.indexOf(question.replace(/\s+/gu, ''), cursor)
    if (start < 0) return null
    const end = start + question.replace(/\s+/gu, '').length
    locations.push({ start: characters[start].index!, end: characters[end - 1].index! + characters[end - 1][0].length })
    cursor = end
  }

  const opening = motivation.lastIndexOf('（', locations[0].start)
  const closing = motivation.lastIndexOf('）')
  if (opening < 0 || closing < locations[5].end || motivation.slice(closing + 1).trim()) return null
  return {
    motivation: motivation.slice(0, opening).trim(),
    entries: questions.map((question, index) => ({
      label: `${index < 3 ? '背景问题' : '关系问题'} ${index % 3 + 1}`,
      question,
      answer: motivation.slice(locations[index].end, index < 5 ? locations[index + 1].start : closing).trim(),
    })),
  }
}

// ===== SAFE INLINE MARKDOWN PARSER =====
function renderInlineMarkdown(text: string): ReactNode[] {
  const parts: ReactNode[] = []
  const regex = /(\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|\*([^*]+)\*)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let key = 0

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index))
    }
    if (match[2]) {
      parts.push(<strong key={key++}><em>{match[2]}</em></strong>)
    } else if (match[3]) {
      parts.push(<strong key={key++}>{match[3]}</strong>)
    } else if (match[4]) {
      parts.push(<em key={key++}>{match[4]}</em>)
    }
    lastIndex = regex.lastIndex
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex))
  }
  return parts
}

export function MarkdownContent({ content }: { content: string }) {
  if (!content) return null
  const blocks = content.trim().split(/\n\s*\n/)
  return (
    <div className="sheet-md-content">
      {blocks.map((block, bIdx) => {
        const lines = block.split('\n').map(l => l.trim()).filter(Boolean)
        const isList = lines.length > 0 && lines.every(l => l.startsWith('- ') || l.startsWith('* '))
        if (isList) {
          return (
            <ul key={bIdx}>
              {lines.map((l, lIdx) => (
                <li key={lIdx}>{renderInlineMarkdown(l.replace(/^[-*]\s+/, ''))}</li>
              ))}
            </ul>
          )
        }
        return (
          <p key={bIdx}>
            {lines.map((l, lIdx) => (
              <span key={lIdx}>
                {lIdx > 0 && <br />}
                {renderInlineMarkdown(l)}
              </span>
            ))}
          </p>
        )
      })}
    </div>
  )
}

// ===== CARD TYPE CONFIG =====
const TYPE_CONFIG: Record<string, { label: string; cls: string }> = {
  profession: { label: '职业', cls: 'sheet-card-chip--profession' },
  subclass:   { label: '子职', cls: 'sheet-card-chip--subclass' },
  ancestry:   { label: '种族', cls: 'sheet-card-chip--ancestry' },
  community:  { label: '社群', cls: 'sheet-card-chip--community' },
  domain:     { label: '领域能力', cls: 'sheet-card-chip--domain' },
  variant:    { label: '野兽形态', cls: 'sheet-card-chip--variant' },
}

const MARTIAL_STANCE_NAMES: Record<string, string> = {
  favored: '应手', invigorating: '振奋', quick: '迅捷', reliable: '可靠',
  aggressive: '激进', anchored: '锚定', defensive: '防御', otherworldly: '异界',
  grappling: '擒抱', scary: '可怕', stable: '稳固', vigilant: '警戒',
  crushing: '碾碎', exacting: '严苛', honed: '淬炼', isolating: '孤立',
}

function storyEntries(value: unknown): { question: string; answer: string }[] {
  return Array.isArray(value) ? value.flatMap(item => {
    const entry = record(item)
    const question = scalar(entry?.question) ?? ''
    const answer = scalar(entry?.answer) ?? ''
    return question || answer ? [{ question, answer }] : []
  }) : []
}

function cardType(card: SheetRecord) {
  const type = scalar(card.type) ?? ''
  const real = scalar(record(card.variantSpecial)?.realType ?? card.realType)
  if (type === 'variant' && (real || scalar(card.id)?.startsWith('sheet-custom-'))) {
    return { ...TYPE_CONFIG.variant, label: real || '自定义' }
  }
  return Object.prototype.hasOwnProperty.call(TYPE_CONFIG, type) ? TYPE_CONFIG[type] : { label: '卡牌', cls: '' }
}

function CardMeta({ card }: { card: SheetRecord }) {
  const custom = card.type === 'variant' && cardType(card).label !== '野兽形态'
  if (card.type !== 'domain' && !custom) return null
  const level = scalar(card.level ?? card['等级'])
  const display = record(card.cardSelectDisplay)
  const cost = (value: unknown) => scalar(value)?.match(/^RC\.\s*(\d+)$/i)?.[1]
  const recall = scalar(card.recallCost ?? card.recall ?? card['回想'] ?? card['召回'] ?? card['回想费用'] ?? card['召回费用']
    ?? (custom ? cost(display?.item4) : undefined)
    ?? (scalar(card.id)?.startsWith('sheet-custom-') ? undefined : cost(display?.item3)))
  if (level === null && recall === null) return null
  return (
    <span className="sheet-card-cell__domain-meta">
      {level !== null && <span>等级 {level}</span>}
      {recall !== null && <span>回想费用 {recall}</span>}
    </span>
  )
}

const trainingNames = {
  intelligent: '聪慧', radiantInDarkness: '黑暗中的光', creatureComfort: '生物慰藉',
  armored: '装甲', vicious: '凶猛', resilient: '坚韧', bonded: '羁绊', aware: '警觉',
}

function Companion({ sheet }: { sheet: SheetRecord }) {
  const options = record(sheet.trainingOptions)
  const training = Object.entries(trainingNames).flatMap(([key, label]) => {
    const marks = options?.[key]
    const count = Array.isArray(marks) ? marks.filter(mark => mark === true).length : 0
    return count ? [label + (count > 1 ? ' × ' + count : '')] : []
  })
  const bonuses = Array.isArray(sheet.companionExperienceValue) ? sheet.companionExperienceValue : []
  const experiences = Array.isArray(sheet.companionExperience) ? sheet.companionExperience.flatMap((item, i) => {
    const name = scalar(item)
    return name ? [[name, scalar(bonuses[i])].filter(Boolean).join(' ')] : []
  }) : []
  const limit = Number(sheet.companionStressMax)
  const max = Number.isInteger(limit) && limit > 0 ? limit : 3
  const used = Array.isArray(sheet.companionStress) ? sheet.companionStress.slice(0, max).filter(Boolean).length : 0
  const fields = [
    ['名称', scalar(sheet.companionName)], ['描述', scalar(sheet.companionDescription)],
    ['攻击与射程', scalar(sheet.companionWeapon)], ['攻击骰', scalar(sheet.companionRange)],
    ['闪避', scalar(sheet.companionEvasion)], ['经历', experiences.join(' · ')], ['训练', training.join(' · ')],
  ].filter(([, value]) => value)
  if (!fields.length && !used && !(limit > 0)) return null
  fields.push(['压力', used + ' / ' + max])
  return <section className="sheet-block">
    <header className="sheet-block__head"><h3 className="sheet-block__title">游侠伙伴</h3></header>
    <div className="sheet-block__body">
      <div className="sheet-backstory-questions">
        {fields.map(([label, value]) => <div key={label} className="sheet-backstory-col">
          <header className="sheet-backstory-head"><span className="sheet-backstory-title">{label}</span></header>
          <div className="sheet-backstory-body"><p>{value}</p></div>
        </div>)}
      </div>
    </div>
  </section>
}

// ===== WEAPON / ARMOR CARDS =====
function WeaponCard({ slot, name, trait, damage, feature }: { slot: string; name?: unknown; trait?: unknown; damage?: unknown; feature?: unknown }) {
  const weaponName = scalar(name)
  if (!weaponName) {
    return (
      <article className="sheet-weapon-card sheet-weapon-card--empty">
        <header className="sheet-weapon-card__bar">
          <span className="sheet-weapon-card__name">未装备</span>
          <span className="sheet-weapon-card__slot">{slot}</span>
        </header>
        <div className="sheet-weapon-card__content">
          <span>— 无{slot}配置 —</span>
        </div>
      </article>
    )
  }

  const traitStr = scalar(trait)
  const damageStr = scalar(damage)
  const featureStr = scalar(feature)

  return (
    <article className="sheet-weapon-card">
      <header className="sheet-weapon-card__bar">
        <span className="sheet-weapon-card__name">{weaponName}</span>
        <span className="sheet-weapon-card__slot">{slot}</span>
      </header>
      <div className="sheet-weapon-card__content">
        {traitStr && (
          <div className="sheet-weapon-meta-row">
            <span className="sheet-weapon-meta-key">属性特征</span>
            <span className="sheet-weapon-meta-val">{traitStr}</span>
          </div>
        )}
        {damageStr && (
          <div className="sheet-weapon-meta-row">
            <span className="sheet-weapon-meta-key">伤害值</span>
            <span className="sheet-weapon-meta-val sheet-weapon-meta-val--damage">{damageStr}</span>
          </div>
        )}
        {featureStr && (
          <div className="sheet-weapon-feature-box">
            <MarkdownContent content={featureStr} />
          </div>
        )}
      </div>
    </article>
  )
}

function ArmorCard({ name, baseScore, threshold, feature }: { name?: unknown; baseScore?: unknown; threshold?: unknown; feature?: unknown }) {
  const armorName = scalar(name)
  if (!armorName) {
    return (
      <article className="sheet-weapon-card sheet-weapon-card--empty">
        <header className="sheet-weapon-card__bar">
          <span className="sheet-weapon-card__name">未装备</span>
          <span className="sheet-weapon-card__slot">护甲</span>
        </header>
        <div className="sheet-weapon-card__content">
          <span>— 未装备身体防具 —</span>
        </div>
      </article>
    )
  }

  const baseStr = scalar(baseScore)
  const threshStr = scalar(threshold)
  const featureStr = scalar(feature)

  return (
    <article className="sheet-weapon-card">
      <header className="sheet-weapon-card__bar">
        <span className="sheet-weapon-card__name">{armorName}</span>
        <span className="sheet-weapon-card__slot">护甲</span>
      </header>
      <div className="sheet-weapon-card__content">
        {baseStr && (
          <div className="sheet-weapon-meta-row">
            <span className="sheet-weapon-meta-key">护甲基础值</span>
            <span className="sheet-weapon-meta-val">{baseStr}</span>
          </div>
        )}
        {threshStr && (
          <div className="sheet-weapon-meta-row">
            <span className="sheet-weapon-meta-key">伤害阈值</span>
            <span className="sheet-weapon-meta-val sheet-weapon-meta-val--damage">{threshStr}</span>
          </div>
        )}
        {featureStr ? (
          <div className="sheet-weapon-feature-box">
            <MarkdownContent content={featureStr} />
          </div>
        ) : (
          <div className="sheet-weapon-feature-box sheet-muted-text">无特殊护甲特性</div>
        )}
      </div>
    </article>
  )
}

// ===== GOLD CONTROLLER (Vehicle Sheet 3 Tiers) =====
function GoldInteractive({ gold: savedGold, initialGold, onChange, disabled }: { gold?: boolean[]; initialGold?: unknown; onChange?: (index: number, marked: boolean) => void; disabled: boolean }) {
  const source = savedGold ?? (Array.isArray(initialGold) ? initialGold : [])
  const gold = Array.from({ length: 21 }, (_, index) => Boolean(source[index]))
  const toggle = (index: number) => onChange?.(index, !gold[index])

  const handfulChecked = gold.slice(0, 10).filter(Boolean).length
  const bagChecked = gold.slice(10, 20).filter(Boolean).length
  const chest = gold[20]

  return (
    <div className="sheet-gold-container">
      {/* 把 (10个圆孔) */}
      <div className="sheet-gold-row">
        <span className="sheet-gold-tier-badge">把</span>
        <div className="sheet-gold-grid">
          {gold.slice(0, 10).map((checked, i) => (
            <button
              type="button"
              key={`handful-${i}`}
              className={`sheet-gold-chk ${checked ? 'checked' : ''}`}
              onClick={() => toggle(i)}
              disabled={disabled || !onChange}
              aria-pressed={checked}
              aria-label={`金币（把）${i + 1}`}
            />
          ))}
        </div>
        <span className="sheet-gold-count">{handfulChecked} / 10</span>
      </div>

      {/* 袋 (10个方孔) */}
      <div className="sheet-gold-row">
        <span className="sheet-gold-tier-badge sheet-gold-tier-badge--bag">袋</span>
        <div className="sheet-gold-grid">
          {gold.slice(10, 20).map((checked, i) => (
            <button
              type="button"
              key={`bag-${i}`}
              className={`sheet-gold-chk sheet-gold-chk--bag ${checked ? 'checked' : ''}`}
              onClick={() => toggle(10 + i)}
              disabled={disabled || !onChange}
              aria-pressed={checked}
              aria-label={`金币（袋）${i + 1}`}
            />
          ))}
        </div>
        <span className="sheet-gold-count">{bagChecked} / 10</span>
      </div>

      {/* 箱 (1个大宝箱孔) */}
      <div className="sheet-gold-row">
        <span className="sheet-gold-tier-badge sheet-gold-tier-badge--chest">箱</span>
        <div className="sheet-gold-grid">
          <button
            type="button"
            className={`sheet-gold-chk sheet-gold-chk--chest ${chest ? 'checked' : ''}`}
            onClick={() => toggle(20)}
            disabled={disabled || !onChange}
            aria-pressed={chest}
            aria-label="金币（箱）"
          />
        </div>
        <span className="sheet-gold-count">{chest ? 1 : 0} / 1</span>
      </div>
    </div>
  )
}

// ===== MAIN COMPONENT =====
export default function ReadOnlyCharacterSheet({ sheet: originalSheet, resources, spellcastTrait: explicitSpellcastTrait, onGoldChange, disabled = false }: { sheet: CharacterSheetJson; resources: CharacterResources; spellcastTrait?: CharacterAttribute | null; onGoldChange?: (index: number, marked: boolean) => void; disabled?: boolean }) {
  const view = originalSheet.desktopView
  const sheet = view ? {
    ...originalSheet,
    evasion: view.evasion,
    armorValue: view.armorValue,
    minorThreshold: view.minorThreshold,
    majorThreshold: view.majorThreshold,
    ...Object.fromEntries(Object.entries(view.attributes ?? {}).map(([key, value]) => [key, { ...(record(originalSheet[key]) ?? {}), value }])),
    primaryWeaponRange: view.primaryWeaponRange,
    secondaryWeaponRange: view.secondaryWeaponRange,
  } : originalSheet
  // 1. Tags
  const professionName = professionFromSheet(sheet)
  const subclassName = scalar(sheet.subclassRef && typeof sheet.subclassRef === 'object' && 'name' in sheet.subclassRef ? sheet.subclassRef.name : sheet.subclass)
  const ancestry1 = scalar(sheet.ancestry1Ref && typeof sheet.ancestry1Ref === 'object' && 'name' in sheet.ancestry1Ref ? sheet.ancestry1Ref.name : sheet.ancestry1)
  const ancestry2 = sheet.mixedAncestryEnabled ? scalar(record(sheet.ancestry2Ref)?.name ?? sheet.ancestry2) : null
  const community = scalar(sheet.communityRef && typeof sheet.communityRef === 'object' && 'name' in sheet.communityRef ? sheet.communityRef.name : sheet.community)
  const levelNum = scalar(sheet.level) ?? '1'

  // 2. Proficiency, Spellcast Trait & Experience
  const profArray: boolean[] = Array.isArray(sheet.proficiency) ? sheet.proficiency.map(Boolean) : []
  const resolvedSpellcast = explicitSpellcastTrait !== undefined
    ? explicitSpellcastTrait
    : (() => { try { return summaryFromSheet(originalSheet, resources, 1, 0).spellcastTrait ?? null } catch { return null } })()
  const spellcastLabel = resolvedSpellcast ? ACTION_TRAIT_ZH[resolvedSpellcast] : '—'
  const bonuses = Array.isArray(sheet.experienceValues) ? sheet.experienceValues : []
  const experiences = Array.isArray(sheet.experience) ? sheet.experience.flatMap((item, index) => {
    const name = scalar(item)
    const value = scalar(bonuses[index]) ?? '0'
    return name ? [{ name, bonus: /^\d+$/.test(value) ? '+' + value : value }] : []
  }) : []

  // 3. Hope Feature Extraction
  let hopeContent: string | null = null
  if (Array.isArray(sheet.cards)) {
    const profCard = sheet.cards.find(c => c && typeof c === 'object' && 'type' in c && c.type === 'profession') as SheetRecord | undefined
    if (profCard) {
      const special = record(profCard.professionSpecial)
      if (special && special['希望特性']) {
        hopeContent = scalar(special['希望特性'])
      }
    }
  }

  // 4. Cards
  const filterValidCards = (raw: unknown) => {
    if (!Array.isArray(raw)) return []
    return raw.map(record).filter((c): c is SheetRecord => {
      if (!c) return false
      const id = String(c.id ?? '')
      const name = scalar(c.name)
      return !id.startsWith('empty-') && Boolean(name)
    })
  }

  const activeCards = filterValidCards(sheet.cards)
  const vaultCards = filterValidCards(sheet.inventory_cards)

  // 5. Inventory Items
  const inventoryItems = list(sheet.inventory).filter(Boolean)
  const pbdhQuestions = pbdhMotivationQuestions(sheet)
  const motivation = pbdhQuestions?.motivation ?? scalar(sheet.characterMotivation)
  const professionStory = record(sheet.professionStory)
  const backgroundQuestions = professionStory?.backgroundMode === 'free' || (!professionStory?.backgroundMode && scalar(sheet.characterBackground))
    ? [] : storyEntries(professionStory?.background)
  const connectionQuestions = professionStory?.connectionsMode === 'profile' || (!professionStory?.connectionsMode && scalar(sheet.characterAppearance))
    ? [] : storyEntries(professionStory?.connections)
  const martialStances = record(sheet.martialStances)
  const knownStances = Array.isArray(martialStances?.known)
    ? martialStances.known.filter((id): id is string => typeof id === 'string').map(id => MARTIAL_STANCE_NAMES[id] ?? id)
    : []
  const activeStance = typeof martialStances?.active === 'string' ? MARTIAL_STANCE_NAMES[martialStances.active] ?? martialStances.active : null
  const focus = typeof martialStances?.focus === 'number' ? martialStances.focus : null

  return (
    <article className="sheet-swiss-root">
      {/* 头部身份区 */}
      <section className="sheet-hero-box">
        <h2 className="sheet-hero-name">{sheet.name}</h2>
        <div className="sheet-hero-tags">
          {professionName && <span className="sheet-tag">{professionName}</span>}
          {subclassName && <span className="sheet-tag">{subclassName}</span>}
          {ancestry1 && <span className="sheet-tag">{ancestry1}</span>}
          {ancestry2 && <span className="sheet-tag">{ancestry2}</span>}
          {community && <span className="sheet-tag">{community}</span>}
          <span className="sheet-tag sheet-tag--level">{levelNum} 级</span>
        </div>
      </section>

      {/* 熟练度与金币 (双列) */}
      <div className="sheet-grid-2">
        {/* 熟练度与经历 */}
        <section className="sheet-block">
          <header className="sheet-block__head">
            <h3 className="sheet-block__title">熟练度与经历</h3>
          </header>
          <div className="sheet-block__body">
            <div className="sheet-prof-container">
              <div className="sheet-prof-row">
                <span className="sheet-prof-title">熟练值</span>
                <div className="sheet-prof-slots">
                  {[1, 2, 3, 4, 5, 6].map((lvl, idx) => {
                    const active = profArray[idx] ?? (typeof sheet.proficiency === 'number' && sheet.proficiency >= lvl)
                    return (
                      <div key={lvl} className={`sheet-prof-slot ${active ? 'active' : ''}`}>
                        {lvl}
                      </div>
                    )
                  })}
                </div>
              </div>
              <div className="sheet-prof-row">
                <span className="sheet-prof-title">施法属性</span>
                <span className="sheet-spellcast-val">{spellcastLabel}</span>
              </div>
              <table className="sheet-exp-table">
                <thead>
                  <tr>
                    <th>经历</th>
                    <th style={{ textAlign: 'right' }}>加值</th>
                  </tr>
                </thead>
                <tbody>
                  {experiences.length > 0 ? (
                    experiences.map((exp, i) => (
                      <tr key={i}>
                        <td className="sheet-exp-name">{exp.name}</td>
                        <td className="sheet-exp-val">{exp.bonus}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={2} className="sheet-muted-text">无登记经历</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* 金币存量 */}
        <section className="sheet-block">
          <header className="sheet-block__head">
            <h3 className="sheet-block__title">金币存量</h3>
          </header>
          <div className="sheet-block__body">
            <GoldInteractive gold={resources.gold} initialGold={sheet.gold} onChange={onGoldChange} disabled={disabled} />
          </div>
        </section>
      </div>

      {/* 武器与护甲配置 */}
      <section className="sheet-block">
        <header className="sheet-block__head">
          <h3 className="sheet-block__title">武器与护甲配置</h3>
        </header>
        <div className="sheet-block__body">
          <div className="sheet-weapons-grid">
            <WeaponCard slot="主手" name={sheet.primaryWeaponName} trait={sheet.primaryWeaponTrait} damage={sheet.primaryWeaponDamage} feature={sheet.primaryWeaponFeature} />
            <WeaponCard slot="副手" name={sheet.secondaryWeaponName} trait={sheet.secondaryWeaponTrait} damage={sheet.secondaryWeaponDamage} feature={sheet.secondaryWeaponFeature} />
            <ArmorCard name={sheet.armorName} baseScore={sheet.armorBaseScore} threshold={sheet.armorThreshold} feature={sheet.armorFeature} />
          </div>

          {Boolean(scalar(sheet.inventoryWeapon1Name) || scalar(sheet.inventoryWeapon2Name)) && (
            <div className="sheet-backup-wrapper">
              <h4 className="sheet-backup-heading">备用武器栏位</h4>
              <div className="sheet-backup-grid">
                {scalar(sheet.inventoryWeapon1Name) && (
                  <WeaponCard slot="备用 1" name={sheet.inventoryWeapon1Name} trait={sheet.inventoryWeapon1Trait} damage={sheet.inventoryWeapon1Damage} feature={sheet.inventoryWeapon1Feature} />
                )}
                {scalar(sheet.inventoryWeapon2Name) && (
                  <WeaponCard slot="备用 2" name={sheet.inventoryWeapon2Name} trait={sheet.inventoryWeapon2Trait} damage={sheet.inventoryWeapon2Damage} feature={sheet.inventoryWeapon2Feature} />
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 库存物品栏 */}
      <section className="sheet-block">
        <header className="sheet-block__head">
          <h3 className="sheet-block__title">库存物品栏</h3>
        </header>
        <div className="sheet-block__body">
          {inventoryItems.length > 0 ? (
            <div className="sheet-inv-grid">
              {inventoryItems.map((item, idx) => (
                <div key={idx} className="sheet-inv-item">
                  <span className="sheet-inv-num">{String(idx + 1).padStart(2, '0')}</span>
                  <span className="sheet-inv-text">{item}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="sheet-muted-text">暂无库存物品</div>
          )}
        </div>
      </section>

      {/* 背景设定 (三列) */}
      <section className="sheet-block">
        <header className="sheet-block__head">
          <h3 className="sheet-block__title">背景设定</h3>
        </header>
        <div className="sheet-block__body" style={{ padding: 0 }}>
          <div className="sheet-backstory-grid">
            <div className="sheet-backstory-col">
              <header className="sheet-backstory-head">
                <span className="sheet-backstory-title">背景</span>
              </header>
              <div className="sheet-backstory-body">
                {scalar(sheet.characterBackground) ? <p>{scalar(sheet.characterBackground)}</p> : <span className="sheet-muted-text">（未填写背景）</span>}
              </div>
            </div>
            <div className="sheet-backstory-col">
              <header className="sheet-backstory-head">
                <span className="sheet-backstory-title">外貌</span>
              </header>
              <div className="sheet-backstory-body">
                {scalar(sheet.characterAppearance) ? <p>{scalar(sheet.characterAppearance)}</p> : <span className="sheet-muted-text">（未填写外貌）</span>}
              </div>
            </div>
            <div className="sheet-backstory-col">
              <header className="sheet-backstory-head">
                <span className="sheet-backstory-title">动机</span>
              </header>
              <div className="sheet-backstory-body">
                {motivation ? <p>{motivation}</p> : <span className="sheet-muted-text">（未填写动机）</span>}
              </div>
            </div>
          </div>
          {pbdhQuestions && <div className="sheet-backstory-questions">
            {pbdhQuestions.entries.map(entry => <div className="sheet-backstory-col" key={entry.label}>
              <header className="sheet-backstory-head"><span className="sheet-backstory-title">{entry.label}</span></header>
              <div className="sheet-backstory-body"><strong>{entry.question}</strong><p>{entry.answer || '（未填写）'}</p></div>
            </div>)}
          </div>}
          {(backgroundQuestions.length > 0 || connectionQuestions.length > 0) && <div className="sheet-backstory-questions">
            {([['背景问题', backgroundQuestions], ['关系问题', connectionQuestions]] as const).flatMap(([label, entries]) =>
              entries.map((entry, index) => <div className="sheet-backstory-col" key={`${label}-${index}`}>
                <header className="sheet-backstory-head"><span className="sheet-backstory-title">{label} {index + 1}</span></header>
                <div className="sheet-backstory-body"><strong>{entry.question}</strong><p>{entry.answer || '（未填写）'}</p></div>
              </div>))}
          </div>}
        </div>
      </section>

      {sheet.ruleSetId === 'daggerheart' && <Companion sheet={sheet} />}
      {martialStances && <section className="sheet-block">
        <header className="sheet-block__head"><h3 className="sheet-block__title">武术架势</h3></header>
        <div className="sheet-block__body">
          <p>专注点：{focus ?? '—'} / 6 当前架势：{activeStance ?? '无'}</p>
          <p>已掌握：{knownStances.length ? knownStances.join('、') : '无'}</p>
        </div>
      </section>}

      {/* 希望特性 */}
      {hopeContent && (
        <section className="sheet-block">
          <header className="sheet-block__head">
            <h3 className="sheet-block__title">希望特性</h3>
          </header>
          <div className="sheet-block__body">
            <div className="sheet-hope-card">
              <MarkdownContent content={hopeContent} />
            </div>
          </div>
        </section>
      )}

      {/* 配置卡组 */}
      <section className="sheet-block">
        <header className="sheet-block__head">
          <h3 className="sheet-block__title">配置卡组</h3>
        </header>
        <div className="sheet-block__body">
          {activeCards.length > 0 ? (
            <div className="sheet-cards-grid">
              {activeCards.map((card, i) => {
                const typeConf = cardType(card)
                const classStr = scalar(card.class)
                const descStr = scalar(card.description)
                return (
                  <article key={i} className="sheet-card-cell">
                    <header className="sheet-card-cell__head">
                      <h4 className="sheet-card-cell__title">{scalar(card.name)}</h4>
                      <div className="sheet-card-cell__head-meta">
                        <CardMeta card={card} />
                        <span className={`sheet-card-chip ${typeConf.cls}`}>{typeConf.label}</span>
                      </div>
                    </header>
                    {classStr && <div className="sheet-card-cell__sub">{classStr}</div>}
                    <div className="sheet-card-cell__body">
                      {descStr && <MarkdownContent content={descStr} />}
                    </div>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="sheet-muted-text">配置卡组为空</div>
          )}
        </div>
      </section>

      {/* 宝库卡组 */}
      <section className="sheet-block">
        <header className="sheet-block__head">
          <h3 className="sheet-block__title">宝库卡组</h3>
        </header>
        <div className="sheet-block__body">
          {vaultCards.length > 0 ? (
            <div className="sheet-cards-grid">
              {vaultCards.map((card, i) => {
                const typeConf = cardType(card)
                const classStr = scalar(card.class)
                const descStr = scalar(card.description)
                return (
                  <article key={i} className="sheet-card-cell">
                    <header className="sheet-card-cell__head">
                      <h4 className="sheet-card-cell__title">{scalar(card.name)}</h4>
                      <div className="sheet-card-cell__head-meta">
                        <CardMeta card={card} />
                        <span className={`sheet-card-chip ${typeConf.cls}`}>{typeConf.label}</span>
                      </div>
                    </header>
                    {classStr && <div className="sheet-card-cell__sub">{classStr}</div>}
                    <div className="sheet-card-cell__body">
                      {descStr && <MarkdownContent content={descStr} />}
                    </div>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="sheet-empty-vault">— 宝库卡组暂无待命卡牌 —</div>
          )}
        </div>
      </section>

    </article>
  )
}
