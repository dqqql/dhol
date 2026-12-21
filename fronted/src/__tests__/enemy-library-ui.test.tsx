// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EnemyLibraryDialog from '../desktop/combat/EnemyLibraryDialog'
import EnemyHandDock from '../desktop/combat/EnemyHandDock'
import EnemyFeatureModal from '../desktop/combat/EnemyFeatureModal'
import MapContextMenu from '../desktop/map/MapContextMenu'
import {
  createHandCardFromTemplate,
  hasMigratedEnemyLibrary,
  loadEnemyHand,
  loadEnemyLibrary,
  markMigratedEnemyLibrary,
  saveEnemyHand,
  saveEnemyLibrary,
} from '../desktop/combat/enemy-storage'
import type { EnemyHandCard, EnemyTemplate } from '../desktop/combat/enemy-types'

function ensureDialogPolyfill() {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute('open', '')
    }
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute('open')
    }
  }
}

function setControlValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  setter?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() { return store.size },
    clear: () => store.clear(),
    getItem: key => store.get(key) ?? null,
    key: index => [...store.keys()][index] ?? null,
    removeItem: key => { store.delete(key) },
    setItem: (key, value) => { store.set(key, value) },
  }
}

const samplePbdhTemplate: EnemyTemplate = {
  id: 'tpl-acid-1',
  name: '酸液钻地虫',
  subtitle: 'Acid Burrower',
  tier: '1',
  enemyType: '集群',
  description: '潜伏于地下的甲壳掠食者。',
  motives: '伏击孤立目标并喷吐腐蚀酸液',
  hpMax: 8,
  stressMax: 3,
  majorThreshold: 7,
  severeThreshold: 14,
  difficulty: 13,
  attackModifier: 2,
  attackWeapon: '酸液喷吐',
  attackRange: '近距离',
  damageFormula: '1d10+3',
  attackDamageType: '物理',
  experiences: '掘地 +2',
  features: [
    {
      name: '酸液甲壳',
      originalName: 'Acidic Carapace',
      kind: '被动',
      description: '当近战攻击命中时，攻击者标记 1 点护甲槽。',
    },
  ],
  source: 'pbdh',
  sourceId: 'acid-burrower-1',
  createdAt: 1000,
}

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  ensureDialogPolyfill()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => { root.unmount() })
  host.remove()
})

describe('enemy library PBDH layout, manual feature editing, and hand inspect modal', () => {
  it('renders elongated PBDH enemy card layout in EnemyLibraryDialog and supports adding/editing features manually', () => {
    const onSaveTemplate = vi.fn()
    const onAddToHand = vi.fn()
    const onDuplicateTemplate = vi.fn()
    const onDeleteTemplate = vi.fn()

    act(() => {
      root.render(
        <EnemyLibraryDialog
          library={[samplePbdhTemplate]}
          handCount={0}
          onClose={vi.fn()}
          onSaveTemplate={onSaveTemplate}
          onDuplicateTemplate={onDuplicateTemplate}
          onDeleteTemplate={onDeleteTemplate}
          onAddToHand={onAddToHand}
          onClearHand={vi.fn()}
        />,
      )
    })

    // Verifies PBDH card layout fields & feature block render cleanly
    expect(host.textContent).toContain('酸液钻地虫')
    expect(host.textContent).toContain('Acid Burrower')
    expect(host.textContent).toContain('位阶 1')
    expect(host.textContent).toContain('集群')
    expect(host.textContent).toContain('潜伏于地下的甲壳掠食者。')
    expect(host.textContent).toContain('伏击孤立目标并喷吐腐蚀酸液')
    expect(host.textContent).toContain('酸液喷吐')
    expect(host.textContent).toContain('近距离')
    expect(host.textContent).toContain('掘地 +2')
    expect(host.textContent).toContain('酸液甲壳')
    expect(host.textContent).toContain('被动')
    expect(host.textContent).toContain('当近战攻击命中时，攻击者标记 1 点护甲槽。')

    // Open "+ 添加敌人" form and add a custom enemy with a feature
    const addEnemyBtn = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('+ 添加敌人'))!
    act(() => { addEnemyBtn.click() })

    const nameInput = host.querySelector('#enemy-editor input[placeholder="例如：蛮力丧尸"]') as HTMLInputElement
    act(() => { setControlValue(nameInput, '哨兵石像') })

    const addFeatureBtn = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('+ 添加特性'))!
    act(() => { addFeatureBtn.click() })

    const fNameInput = host.querySelector('input[aria-label="特性 1 名称"]') as HTMLInputElement
    const fKindInput = host.querySelector('input[aria-label="特性 1 类型"]') as HTMLInputElement
    const fDescInput = host.querySelector('textarea[aria-label="特性 1 描述"]') as HTMLTextAreaElement
    act(() => {
      setControlValue(fNameInput, '石肤护体')
      setControlValue(fKindInput, '被动')
      setControlValue(fDescInput, '物理伤害减半。')
    })

    const saveAndAddBtn = [...host.querySelectorAll('button')].find(b => b.textContent === '保存并加入手牌')!
    act(() => { saveAndAddBtn.click() })

    expect(onSaveTemplate).toHaveBeenCalledTimes(1)
    expect(onSaveTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        name: '哨兵石像',
        features: [{ name: '石肤护体', kind: '被动', description: '物理伤害减半。' }],
      }),
      null,
      true,
    )

    // Edit existing PBDH template keeps features editable and supports deletion
    const editBtn = [...host.querySelectorAll('button')].find(b => b.textContent === '编辑')!
    act(() => { editBtn.click() })
    const delFeatBtn = host.querySelector('button[aria-label="删除特性 1"]') as HTMLButtonElement
    act(() => { delFeatBtn.click() })
    const saveOnlyBtn = [...host.querySelectorAll('button')].find(b => b.textContent === '保存到库')!
    act(() => { saveOnlyBtn.click() })

    expect(onSaveTemplate).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ features: expect.anything() }),
      'tpl-acid-1',
      false,
    )
  })

  it('keeps EnemyHandDock compact, exposes restrained 查看特性 button, and opens top-layer native <dialog> EnemyFeatureModal', () => {
    const handCard = createHandCardFromTemplate(samplePbdhTemplate, [])
    const onInspectFeatures = vi.fn()

    act(() => {
      root.render(
        <EnemyHandDock
          hand={[handCard]}
          selectedId={handCard.instanceId}
          defeatingIds={new Set()}
          targetCharacter={null}
          advantage="normal"
          attacking={false}
          ready
          onSelectCard={vi.fn()}
          onChangeAdvantage={vi.fn()}
          onUpdateMark={vi.fn()}
          onRemoveCard={vi.fn()}
          onInspectFeatures={onInspectFeatures}
          onConfirmAttack={vi.fn()}
          onCancel={vi.fn()}
          onSelectedAnchorChange={vi.fn()}
          onMeasureCardRect={vi.fn()}
        />,
      )
    })

    // Hand card itself must NOT dump full feature descriptions inline
    expect(host.textContent).not.toContain('当近战攻击命中时，攻击者标记 1 点护甲槽。')

    const inspectBtn = [...host.querySelectorAll('button')].find(b => b.textContent === '查看特性')!
    expect(inspectBtn).toBeTruthy()
    act(() => { inspectBtn.click() })
    expect(onInspectFeatures).toHaveBeenCalledWith(handCard)

    // Render native <dialog> modal and verify read-only feature card & close handling
    const onClose = vi.fn()
    act(() => {
      root.render(<EnemyFeatureModal enemy={handCard} mapOpen onClose={onClose} />)
    })

    const dialog = host.querySelector('dialog.enemy-feature-dialog') as HTMLDialogElement
    expect(dialog).toBeTruthy()
    expect(dialog.hasAttribute('open')).toBe(true)
    expect(dialog.textContent).toContain('酸液钻地虫 · 特性卡面')
    expect(dialog.textContent).toContain('酸液甲壳')
    expect(dialog.textContent).toContain('当近战攻击命中时，攻击者标记 1 点护甲槽。')

    const closeBtn = dialog.querySelector('button[aria-label="关闭敌人特性"]') as HTMLButtonElement
    act(() => { closeBtn.click() })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('adds 查看特性 action to MapContextMenu for enemy tokens', () => {
    const onInspectEnemyFeatures = vi.fn()
    act(() => {
      root.render(
        <MapContextMenu
          menu={{ kind: 'enemy', tokenId: 'tok-1', x: 100, y: 120, closing: false }}
          onAttack={vi.fn()}
          onInspectEnemyFeatures={onInspectEnemyFeatures}
          onAction={vi.fn()}
          onDismiss={vi.fn()}
        />,
      )
    })

    const inspectBtn = [...host.querySelectorAll('button')].find(b => b.textContent === '查看特性')!
    expect(inspectBtn).toBeTruthy()
    act(() => { inspectBtn.click() })
    expect(onInspectEnemyFeatures).toHaveBeenCalledTimes(1)
  })

  it('preserves PBDH fields in enemy-storage and tracks per-room legacy migration', () => {
    const storage = createMemoryStorage()
    saveEnemyLibrary(storage, [samplePbdhTemplate])
    const loadedLib = loadEnemyLibrary(storage)
    expect(loadedLib).toHaveLength(1)
    expect(loadedLib[0]).toMatchObject({
      id: 'tpl-acid-1',
      name: '酸液钻地虫',
      subtitle: 'Acid Burrower',
      features: samplePbdhTemplate.features,
    })

    const card: EnemyHandCard = createHandCardFromTemplate(loadedLib[0], [])
    saveEnemyHand(storage, 'room-1', [card])
    const loadedHand = loadEnemyHand(storage, 'room-1')
    expect(loadedHand).toHaveLength(1)
    expect(loadedHand[0].features).toEqual(samplePbdhTemplate.features)

    expect(hasMigratedEnemyLibrary(storage, 'room-1')).toBe(false)
    markMigratedEnemyLibrary(storage, 'room-1')
    expect(hasMigratedEnemyLibrary(storage, 'room-1')).toBe(true)
  })
})
