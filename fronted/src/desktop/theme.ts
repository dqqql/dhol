export const THEME_STORAGE_KEY = 'dhol:theme:v1'

export const presets = {
  classic: {
    name: '瑞士纸墨',
    tag: '中性经典',
    desc: '温润米白 · 纯黑描边 · 钴蓝朱红',
    mode: 'light',
    bg: '#F5F4F0',
    panel: '#ECEAE3',
    card: '#FFFFFF',
    line: '#111111',
    text: '#0A0A0A',
    muted: '#4A4A45',
    accent: '#004BD6',
    hope: '#004BD6',
    fear: '#C5241C',
    hp: '#C5241C',
    stress: '#7A5400',
    armor: '#435064',
    ally: '#136C34',
    enemy: '#C5241C',
  },
  parchment: {
    name: '羊皮古卷',
    tag: '暖调书卷',
    desc: '古书羊皮黄 · 深褐墨 · 赭石古铜',
    mode: 'light',
    bg: '#F3E7C9',
    panel: '#E7D4AB',
    card: '#FAF3E0',
    line: '#352315',
    text: '#2A1A0E',
    muted: '#573F2B',
    accent: '#9A3D17',
    hope: '#1F4E79',
    fear: '#9E2A1C',
    hp: '#9E2A1C',
    stress: '#734B08',
    armor: '#3E4C5E',
    ally: '#1E5B3A',
    enemy: '#9E2A1C',
  },
  harbor: {
    name: '海港青图',
    tag: '冷调工坊',
    desc: '清透薄荷纸 · 深松墨 · 松石珊瑚',
    mode: 'light',
    bg: '#E3F0EC',
    panel: '#CEE2DC',
    card: '#F1F8F6',
    line: '#0F2A26',
    text: '#0F2A26',
    muted: '#33524C',
    accent: '#0A6266',
    hope: '#0A5E7A',
    fear: '#B32E24',
    hp: '#B32E24',
    stress: '#744D00',
    armor: '#384C5A',
    ally: '#146243',
    enemy: '#B32E24',
  },
  obsidian: {
    name: '黑曜夜港',
    tag: '中性纯黑',
    desc: '深邃炭黑 · 锐利亮白 · 电光钴蓝',
    mode: 'dark',
    bg: '#111214',
    panel: '#1A1C20',
    card: '#24272D',
    line: '#4A4F5A',
    text: '#F2F2EE',
    muted: '#A3A8B3',
    accent: '#6BA0FF',
    hope: '#6BA0FF',
    fear: '#FF756B',
    hp: '#FF756B',
    stress: '#F2BF5E',
    armor: '#B5C4D8',
    ally: '#6FE09B',
    enemy: '#FF756B',
  },
  deepsea: {
    name: '深海蓝调',
    tag: '冷调靛夜',
    desc: '深靛蓝夜海 · 冰蓝白 · 天青绯红',
    mode: 'dark',
    bg: '#0D1628',
    panel: '#14213A',
    card: '#1D2E4F',
    line: '#476294',
    text: '#E4F0FF',
    muted: '#9DB7DB',
    accent: '#56CCF8',
    hope: '#56CCF8',
    fear: '#FF7892',
    hp: '#FF7892',
    stress: '#F5C469',
    armor: '#B5C9E8',
    ally: '#6EE2A8',
    enemy: '#FF7892',
  },
  tavern: {
    name: '绯夜酒馆',
    tag: '暖调酒红',
    desc: '黑樱桃酒红 · 暖象牙 · 鎏金猩红',
    mode: 'dark',
    bg: '#1B1116',
    panel: '#271820',
    card: '#36212C',
    line: '#734B5E',
    text: '#F5E6D3',
    muted: '#CBB2A4',
    accent: '#F0BC2E',
    hope: '#F0BC2E',
    fear: '#FF7E6B',
    hp: '#FF7E6B',
    stress: '#F5C451',
    armor: '#D4BEC9',
    ally: '#8CE09B',
    enemy: '#FF7E6B',
  },
} as const

export type PresetId = keyof typeof presets
export const LIGHT_PRESET_IDS: PresetId[] = ['classic', 'parchment', 'harbor']
export const DARK_PRESET_IDS: PresetId[] = ['obsidian', 'deepsea', 'tavern']

export const customFields = [
  { key: 'pageBg', label: '页面底色', group: '页面与基础' },
  { key: 'panelBg', label: '次级底色与表头', group: '页面与基础' },
  { key: 'text', label: '正文文字', group: '页面与基础' },
  { key: 'line', label: '全局边框', group: '页面与基础' },
  { key: 'topbarBg', label: '顶部栏底色', group: '顶部导航栏' },
  { key: 'topbarBorder', label: '顶部栏边框', group: '顶部导航栏' },
  { key: 'topbarText', label: '顶部栏文字', group: '顶部导航栏' },
  { key: 'topbarStatus', label: '状态角标', group: '顶部导航栏' },
  { key: 'sidebarBg', label: '状态面板底色', group: '角色与状态面板' },
  { key: 'sidebarCard', label: '卡片底色', group: '角色与状态面板' },
  { key: 'sidebarBorder', label: '面板分割线', group: '角色与状态面板' },
  { key: 'sidebarText', label: '面板文字', group: '角色与状态面板' },
  { key: 'mapBg', label: '画布底色', group: '地图画布' },
  { key: 'mapGrid', label: '网格线', group: '地图画布' },
  { key: 'mapHighlight', label: 'Token 高亮', group: '地图画布' },
  { key: 'diceBg', label: '面板底色', group: '骰子与日志区' },
  { key: 'diceCard', label: '日志卡片', group: '骰子与日志区' },
  { key: 'diceAccent', label: '强调边线', group: '骰子与日志区' },
  { key: 'hope', label: '希望强调色', group: '语义与按钮' },
  { key: 'fear', label: '恐惧警示色', group: '语义与按钮' },
  { key: 'buttonBg', label: '主按钮底色', group: '语义与按钮' },
  { key: 'accent', label: '全局强调色', group: '语义与按钮' },
] as const

export type CustomKey = typeof customFields[number]['key']
export type ThemeSettings = { preset: PresetId; custom: Partial<Record<CustomKey, string>> }

export const isHexColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)

export function readTheme(): ThemeSettings {
  try {
    const parsed = JSON.parse(localStorage.getItem(THEME_STORAGE_KEY) ?? 'null') as Partial<ThemeSettings> | null
    const preset: PresetId = parsed?.preset && Object.hasOwn(presets, parsed.preset) ? parsed.preset as PresetId : 'classic'
    const custom = Object.fromEntries(
      customFields
        .filter(field => isHexColor(parsed?.custom?.[field.key]))
        .map(field => [field.key, parsed!.custom![field.key]])
    ) as ThemeSettings['custom']
    return { preset, custom }
  } catch {
    return { preset: 'classic', custom: {} }
  }
}

export function defaultColor(preset: PresetId, key: CustomKey): string {
  const p = presets[preset]
  const defaults: Record<CustomKey, string> = {
    pageBg: p.bg,
    panelBg: p.panel,
    text: p.text,
    line: p.line,
    topbarBg: p.card,
    topbarBorder: p.line,
    topbarText: p.text,
    topbarStatus: p.accent,
    sidebarBg: p.card,
    sidebarCard: p.card,
    sidebarBorder: p.line,
    sidebarText: p.text,
    mapBg: preset === 'classic' ? '#F9F9F6' : p.bg,
    mapGrid: preset === 'classic' ? '#DCDCD4' : p.line,
    mapHighlight: p.accent,
    diceBg: p.card,
    diceCard: p.card,
    diceAccent: preset === 'classic' ? p.line : p.accent,
    hope: p.hope,
    fear: p.fear,
    buttonBg: p.text,
    accent: p.accent,
  }
  return defaults[key]
}

export function resolveColor(settings: ThemeSettings, key: CustomKey): string {
  const direct = settings.custom[key]
  if (isHexColor(direct)) return direct
  if ((key === 'topbarStatus' || key === 'mapHighlight') && isHexColor(settings.custom.accent)) {
    return settings.custom.accent
  }
  return defaultColor(settings.preset, key)
}

export function hasCustomTheme(settings: ThemeSettings): boolean {
  return Object.keys(settings.custom).length > 0
}

export function cloneThemeSettings(settings: ThemeSettings): ThemeSettings {
  return { preset: settings.preset, custom: { ...settings.custom } }
}

export function applyTheme(settings: ThemeSettings): void {
  const root = document.documentElement
  root.dataset.theme = settings.preset
  root.style.removeProperty('background-color')
  root.style.removeProperty('color')

  const setOrClear = (prop: string, value: string | undefined) => {
    if (value) root.style.setProperty(prop, value)
    else root.style.removeProperty(prop)
  }

  for (const field of customFields) {
    const value = settings.custom[field.key]
    setOrClear(`--theme-${field.key}`, isHexColor(value) ? value : undefined)
  }

  const pageBg = isHexColor(settings.custom.pageBg) ? settings.custom.pageBg : undefined
  setOrClear('--theme-page', pageBg)
  setOrClear('--bg', pageBg)

  const panelBg = isHexColor(settings.custom.panelBg) ? settings.custom.panelBg : undefined
  setOrClear('--theme-panel', panelBg)

  const text = isHexColor(settings.custom.text) ? settings.custom.text : undefined
  setOrClear('--ink', text)

  const line = isHexColor(settings.custom.line) ? settings.custom.line : undefined
  setOrClear('--border', line)

  const accent = isHexColor(settings.custom.accent) ? settings.custom.accent : undefined
  setOrClear('--blue', accent)

  const hope = isHexColor(settings.custom.hope) ? settings.custom.hope : undefined
  setOrClear('--semantic-hope', hope)
  setOrClear('--hope-subtle', hope ? `color-mix(in srgb, ${hope} 14%, var(--theme-card))` : undefined)

  const fear = isHexColor(settings.custom.fear) ? settings.custom.fear : undefined
  setOrClear('--semantic-fear', fear)
  setOrClear('--red', fear)
  setOrClear('--fear-subtle', fear ? `color-mix(in srgb, ${fear} 14%, var(--theme-card))` : undefined)

  const grid = isHexColor(settings.custom.mapGrid) ? settings.custom.mapGrid : undefined
  setOrClear('--theme-mapGridMajor', grid ? `color-mix(in srgb, ${grid} 70%, var(--theme-line))` : undefined)

  const topbarBorder = isHexColor(settings.custom.topbarBorder) ? settings.custom.topbarBorder : undefined
  setOrClear('--theme-topbarDivider', topbarBorder)
}

export function saveTheme(settings: ThemeSettings): void {
  applyTheme(settings)
  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(settings))
  } catch {
    /* private storage */
  }
}

export function contrastRatio(first: string, second: string): number {
  const luminance = (hex: string) => {
    const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
    const [r, g, b] = channels.map(value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const a = luminance(first)
  const b = luminance(second)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

export function reportPresetContrast(): void {
  for (const [id, preset] of Object.entries(presets)) {
    for (const role of ['hope', 'fear', 'hp', 'stress', 'armor', 'ally', 'enemy'] as const) {
      const ratio = contrastRatio(preset[role], preset.card)
      console.info(`[theme] ${id} ${role}: ${ratio.toFixed(2)}:1 ${ratio >= 4.5 ? '✓' : '⚠'}`)
    }
  }
}

export function computePopoverPosition(
  anchor: { left: number; top: number; width: number; height: number } | null,
  viewport = { width: window.innerWidth || 1280, height: window.innerHeight || 800 },
  popover = { width: 312, height: 292 },
  barBottom = 68,
) {
  const vw = viewport.width
  const vh = viewport.height
  const popW = Math.min(popover.width, vw - 24)
  const popH = Math.min(popover.height, vh - 24)
  const pad = 12
  const topBarSafe = Math.max(pad, barBottom + pad)
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))
  const maxTop = Math.max(topBarSafe, vh - popH - pad)

  if (!anchor) {
    return {
      left: Math.max(pad, vw - popW - pad),
      top: maxTop,
    }
  }

  const right = anchor.left + anchor.width
  const bottom = anchor.top + anchor.height
  const sideTop = clamp(anchor.top, topBarSafe, maxTop)
  const verticalLeft = clamp(anchor.left, pad, vw - popW - pad)
  const candidates = [
    { left: right + pad, top: sideTop, fits: vw - pad - right >= popW + pad },
    { left: anchor.left - popW - pad, top: sideTop, fits: anchor.left - pad >= popW + pad },
    { left: verticalLeft, top: bottom + pad, fits: vh - pad - bottom >= popH + pad },
    { left: verticalLeft, top: anchor.top - popH - pad, fits: anchor.top - topBarSafe >= popH + pad },
  ]
  const outside = candidates.find(candidate => candidate.fits)
  if (outside) return { left: outside.left, top: outside.top }

  // A page-sized target cannot have an outside position; choose the visible corner
  // with the least overlap while keeping the control bar clear.
  const corners = [
    { left: vw - popW - pad, top: maxTop },
    { left: pad, top: maxTop },
    { left: vw - popW - pad, top: topBarSafe },
    { left: pad, top: topBarSafe },
  ]
  const overlap = (position: { left: number; top: number }) =>
    Math.max(0, Math.min(position.left + popW, right) - Math.max(position.left, anchor.left)) *
    Math.max(0, Math.min(position.top + popH, bottom) - Math.max(position.top, anchor.top))
  return corners.reduce((best, candidate) => overlap(candidate) < overlap(best) ? candidate : best)
}

export interface ThemeZoneSlot {
  key: CustomKey
  label: string
  landingLabel?: string
}

export type PillPlacement =
  | 'inside-tl'
  | 'inside-tr'
  | 'inside-bl'
  | 'inside-br'
  | 'bar-left'
  | 'bar-right'
  | 'border-top-left'
  | 'border-top-right'
  | 'outside-top-left'
  | 'outside-top-center'
  | 'outside-top-right'
  | 'outside-bottom-left'
  | 'outside-bottom-center'
  | 'outside-bottom-right'
  | 'outside-right-center'
  | 'outside-left-center'

export interface ThemeZoneSpec {
  id: string
  label: string
  landingLabel?: string
  selectors: string[]
  slots: ThemeZoneSlot[]
  isPage?: boolean
  placements?: PillPlacement[]
  compactPlacements?: PillPlacement[]
  landingPlacements?: PillPlacement[]
  priority?: number
}

export function zoneDisplayLabel(spec: Pick<ThemeZoneSpec, 'label' | 'landingLabel'>, isLanding = false): string {
  return isLanding && spec.landingLabel ? spec.landingLabel : spec.label
}

export const THEME_ZONES: ThemeZoneSpec[] = [
  { id: 'topbar', label: '顶部导航底色', selectors: ['.room-toolbar', '.landing-window__head'], slots: [{ key: 'topbarBg', label: '顶部导航底色' }], placements: ['outside-bottom-right', 'outside-top-right', 'border-top-right', 'outside-bottom-left', 'inside-tr'], landingPlacements: ['outside-top-center', 'outside-bottom-right', 'outside-top-right'], priority: 2 },
  { id: 'topbarText', label: '导航文字', selectors: ['.room-toolbar__brand', '.landing-window__head h1'], slots: [{ key: 'topbarText', label: '导航文字' }], placements: ['outside-top-left', 'outside-right-center', 'outside-bottom-left', 'border-top-left'], landingPlacements: ['outside-top-left', 'outside-left-center', 'outside-right-center'], priority: 1 },
  { id: 'topbarBorder', label: '导航分隔线', selectors: ['.room-toolbar__actions', '.landing-window__head'], slots: [{ key: 'topbarBorder', label: '导航分隔线' }], placements: ['outside-bottom-center', 'outside-top-center', 'outside-bottom-left', 'border-top-left', 'inside-tr'], landingPlacements: ['outside-bottom-center', 'outside-bottom-right', 'inside-tr'], priority: 2 },
  { id: 'topbarStatus', label: '连接状态', selectors: ['.connection-badge'], slots: [{ key: 'topbarStatus', label: '连接状态' }], compactPlacements: ['outside-bottom-center', 'outside-right-center', 'outside-left-center', 'outside-top-center'], priority: 1 },
  { id: 'panelBg', label: '次级底色与表头', selectors: ['.section-head', '.landing-announcements__head', '.landing-window__body'], slots: [{ key: 'panelBg', label: '次级底色' }], placements: ['bar-right', 'outside-bottom-right', 'inside-br', 'inside-tr'], landingPlacements: ['outside-top-right', 'outside-bottom-right', 'outside-right-center'], priority: 2 },
  { id: 'status', label: '状态面板底色', landingLabel: '称呼栏底色', selectors: ['.status-grid > :first-child', '.landing-identity-bar'], slots: [{ key: 'sidebarBg', label: '状态面板底色', landingLabel: '称呼栏底色' }], placements: ['border-top-left', 'outside-top-right', 'outside-top-left', 'inside-tl'], landingPlacements: ['border-top-left', 'outside-top-left', 'inside-tl'], priority: 2 },
  { id: 'sidebarText', label: '面板文字', selectors: ['.character-card__identity', '.status-grid h3', '.landing-grid > :nth-child(3)', '.landing-action-cell'], slots: [{ key: 'sidebarText', label: '面板文字' }], placements: ['border-top-right', 'outside-top-right', 'inside-tr'], landingPlacements: ['outside-bottom-center', 'outside-top-left', 'outside-top-center'], priority: 1 },
  { id: 'characters', label: '角色卡底色', landingLabel: '操作卡片底色', selectors: ['.character-card', '.landing-grid > :nth-child(1)', '.landing-action-cell'], slots: [{ key: 'sidebarCard', label: '角色卡底色', landingLabel: '操作卡片底色' }], placements: ['border-top-left', 'outside-top-left', 'inside-tl'], landingPlacements: ['outside-top-left', 'border-top-left', 'inside-tl'], priority: 2 },
  { id: 'sidebarBorder', label: '角色卡分隔线', landingLabel: '卡片分隔线', selectors: ['.character-card__attributes', '.landing-grid > :nth-child(2)', '.landing-action-cell'], slots: [{ key: 'sidebarBorder', label: '卡片分隔线' }], placements: ['outside-bottom-left', 'border-top-right', 'outside-top-right', 'inside-tr'], landingPlacements: ['outside-bottom-center', 'outside-top-center', 'outside-right-center'], priority: 2 },
  { id: 'map', label: '地图画布', selectors: ['.room-map-board'], slots: [{ key: 'mapBg', label: '地图画布底色' }], placements: ['border-top-left', 'inside-tl'], priority: 2 },
  { id: 'mapGrid', label: '地图网格线', selectors: ['.room-map-board svg'], slots: [{ key: 'mapGrid', label: '网格线' }], placements: ['border-top-right', 'inside-tr'], priority: 2 },
  { id: 'mapHighlight', label: '地图 Token 高亮', selectors: ['.room-map-tokens'], slots: [{ key: 'mapHighlight', label: 'Token 高亮' }], placements: ['inside-bl', 'inside-br'], priority: 2 },
  { id: 'dice', label: '骰子面板底色', landingLabel: '公告面板底色', selectors: ['.dice-box', '.landing-announcements'], slots: [{ key: 'diceBg', label: '骰子面板底色', landingLabel: '公告面板底色' }], placements: ['border-top-left', 'outside-top-left', 'inside-tl'], landingPlacements: ['outside-top-left', 'outside-top-center', 'outside-bottom-left'], priority: 2 },
  { id: 'diceCard', label: '日志卡片底色', selectors: ['.history-item'], slots: [{ key: 'diceCard', label: '日志卡片底色' }], compactPlacements: ['outside-top-right', 'outside-top-center', 'inside-br', 'outside-bottom-center'], placements: ['outside-top-right', 'inside-br'], priority: 1 },
  { id: 'diceAccent', label: '日志边线', selectors: ['.history-card'], slots: [{ key: 'diceAccent', label: '日志边线' }], placements: ['border-top-left', 'outside-top-left', 'outside-top-right', 'inside-tr'], priority: 2 },
  { id: 'hope', label: '希望强调色', selectors: ['.duality-card--hope', '.hope-control'], slots: [{ key: 'hope', label: '希望强调色' }], compactPlacements: ['outside-top-center', 'outside-top-right', 'outside-bottom-center', 'outside-right-center'], placements: ['border-top-left', 'inside-tl', 'outside-top-left'], priority: 1 },
  { id: 'fear', label: '恐惧警示色', selectors: ['.duality-card--fear', '.fear-val-row'], slots: [{ key: 'fear', label: '恐惧警示色' }], compactPlacements: ['outside-right-center', 'outside-bottom-center', 'outside-top-center', 'outside-left-center'], placements: ['border-top-left', 'inside-tl', 'outside-top-left'], priority: 1 },
  { id: 'primaryBtn', label: '主按钮底色', selectors: ['.button--primary', '.landing-btn-submit:not(.landing-btn-submit--outline)', '.btn-roll-main', '.btn-combat-entry'], slots: [{ key: 'buttonBg', label: '主按钮底色' }], compactPlacements: ['outside-bottom-center', 'outside-right-center', 'outside-left-center', 'outside-top-center'], placements: ['outside-bottom-center', 'outside-top-center'], priority: 1 },
  { id: 'accent', label: '全局强调色', selectors: ['.theme-entry', '.section-title'], slots: [{ key: 'accent', label: '全局强调色' }], compactPlacements: ['outside-bottom-center', 'outside-top-center', 'outside-right-center', 'outside-left-center'], placements: ['outside-top-center', 'outside-bottom-center'], priority: 1 },
  { id: 'text', label: '正文文字', selectors: ['.section-title', '.landing-window__body'], slots: [{ key: 'text', label: '正文文字' }], compactPlacements: ['outside-right-center', 'outside-bottom-left', 'outside-top-left'], placements: ['outside-bottom-left', 'inside-bl', 'outside-top-left'], landingPlacements: ['outside-bottom-left', 'outside-left-center', 'inside-bl'], priority: 1 },
  { id: 'line', label: '全局边框', selectors: ['.character-card__weapons', '.landing-window'], slots: [{ key: 'line', label: '全局边框' }], compactPlacements: ['outside-top-right', 'outside-right-center', 'outside-top-left'], placements: ['outside-top-right', 'border-top-right', 'outside-bottom-right'], landingPlacements: ['outside-top-right', 'outside-right-center', 'border-top-right'], priority: 2 },
  { id: 'page', label: '页面画布底色', selectors: [], isPage: true, slots: [{ key: 'pageBg', label: '页面底色' }] },
]

export interface RectBox {
  left: number
  top: number
  width: number
  height: number
}

export interface MeasuredZone {
  spec: ThemeZoneSpec
  rect: RectBox
  clippedTop?: boolean
  isLanding?: boolean
  pillAnchorRect?: RectBox
}

const DEFAULT_FALLBACK_PLACEMENTS: PillPlacement[] = [
  'outside-top-left',
  'outside-top-right',
  'outside-bottom-left',
  'outside-bottom-right',
  'outside-right-center',
  'outside-left-center',
  'border-top-left',
  'border-top-right',
  'inside-tl',
  'inside-tr',
  'inside-bl',
  'inside-br',
]

function placementPoint(
  placement: PillPlacement,
  rect: RectBox,
  pw: number,
  ph: number,
): { left: number; top: number } {
  switch (placement) {
    case 'inside-tl':
      return { left: rect.left + 6, top: rect.top + 6 }
    case 'inside-tr':
      return { left: rect.left + rect.width - pw - 6, top: rect.top + 6 }
    case 'inside-bl':
      return { left: rect.left + 6, top: rect.top + rect.height - ph - 6 }
    case 'inside-br':
      return { left: rect.left + rect.width - pw - 6, top: rect.top + rect.height - ph - 6 }
    case 'bar-left':
      return { left: rect.left + 8, top: rect.top + (rect.height - ph) / 2 }
    case 'bar-right':
      return { left: rect.left + rect.width - pw - 8, top: rect.top + (rect.height - ph) / 2 }
    case 'border-top-left':
      return { left: rect.left + 8, top: rect.top - ph / 2 }
    case 'border-top-right':
      return { left: rect.left + rect.width - pw - 8, top: rect.top - ph / 2 }
    case 'outside-top-left':
      return { left: rect.left, top: rect.top - ph - 5 }
    case 'outside-top-center':
      return { left: rect.left + (rect.width - pw) / 2, top: rect.top - ph - 5 }
    case 'outside-top-right':
      return { left: rect.left + rect.width - pw, top: rect.top - ph - 5 }
    case 'outside-bottom-left':
      return { left: rect.left, top: rect.top + rect.height + 9 }
    case 'outside-bottom-center':
      return { left: rect.left + (rect.width - pw) / 2, top: rect.top + rect.height + 9 }
    case 'outside-bottom-right':
      return { left: rect.left + rect.width - pw, top: rect.top + rect.height + 9 }
    case 'outside-right-center':
      return { left: rect.left + rect.width + 6, top: rect.top + (rect.height - ph) / 2 }
    case 'outside-left-center':
      return { left: rect.left - pw - 6, top: rect.top + (rect.height - ph) / 2 }
  }
}

function boxesOverlap(a: RectBox, b: RectBox, gap = 4): boolean {
  return (
    a.left < b.left + b.width + gap &&
    a.left + a.width + gap > b.left &&
    a.top < b.top + b.height + gap &&
    a.top + a.height + gap > b.top
  )
}

export function computePillPositions(
  zones: MeasuredZone[],
  pillSizes: Record<string, { width: number; height: number }>,
  obstacles: RectBox[],
  viewport: { width: number; height: number },
): Record<string, { left: number; top: number }> {
  const vw = viewport.width || 1280
  const vh = viewport.height || 800
  const margin = 6
  const placed: RectBox[] = obstacles.map(box => ({ ...box }))
  const result: Record<string, { left: number; top: number }> = {}

  const ordered = [...zones].sort((a, b) => (a.spec.priority ?? 2) - (b.spec.priority ?? 2))

  for (const { spec, rect, clippedTop, isLanding, pillAnchorRect } of ordered) {
    const anchorRect = pillAnchorRect ?? rect
    const size = pillSizes[spec.id] ?? {
      width: Math.max(72, spec.label.length * 11 + 26),
      height: 22,
    }
    const pw = size.width
    const ph = size.height
    const isCompact = anchorRect.width < 160 || anchorRect.height < 52
    const preferred = isLanding && spec.landingPlacements
      ? spec.landingPlacements
      : isCompact && spec.compactPlacements
        ? spec.compactPlacements
        : (spec.placements ?? [])
    const candidates = Array.from(new Set<PillPlacement>([...preferred, ...DEFAULT_FALLBACK_PLACEMENTS]))
      .filter(p => !(anchorRect.height > 80 && (p === 'bar-left' || p === 'bar-right')))
      .filter(p => !(clippedTop && (p.startsWith('outside-top') || p.startsWith('border-top'))))

    const clampBox = (x: number, y: number): RectBox => ({
      left: Math.max(margin, Math.min(x, vw - pw - margin)),
      top: Math.max(margin, Math.min(y, vh - ph - margin)),
      width: pw,
      height: ph,
    })

    const isFree = (box: RectBox) => placed.every(other => !boxesOverlap(box, other, 4))

    let chosen: RectBox | null = null

    for (const placement of candidates) {
      const pt = placementPoint(placement, anchorRect, pw, ph)
      if (placement.startsWith('outside-bottom')) {
        for (const obs of obstacles) {
          if (obs.top <= 20 && pt.left < obs.left + obs.width + 4 && pt.left + pw + 4 > obs.left && pt.top < obs.top + obs.height + 4) {
            pt.top = obs.top + obs.height + 5
          }
        }
      }
      if (pt.left < margin || pt.top < margin || pt.left + pw > vw - margin || pt.top + ph > vh - margin) continue
      const box: RectBox = { left: pt.left, top: pt.top, width: pw, height: ph }
      if (isFree(box)) {
        chosen = box
        break
      }
    }

    if (!chosen) {
      for (const placement of candidates) {
        const pt = placementPoint(placement, anchorRect, pw, ph)
        const box = clampBox(pt.left, pt.top)
        if (isFree(box)) {
          chosen = box
          break
        }
      }
    }

    if (!chosen) {
      const anchor = placementPoint(candidates[0], anchorRect, pw, ph)
      const stepY = 6
      const stepX = 20
      outer: for (let ring = 1; ring <= 14; ring++) {
        for (const dy of [ring * stepY, -ring * stepY, 0]) {
          for (const dx of [0, ring * stepX, -ring * stepX]) {
            const box = clampBox(anchor.left + dx, anchor.top + dy)
            if (isFree(box)) {
              chosen = box
              break outer
            }
          }
        }
      }
    }

    if (!chosen) {
      const anchor = placementPoint(candidates[0], anchorRect, pw, ph)
      chosen = clampBox(anchor.left, anchor.top)
    }

    placed.push(chosen)
    result[spec.id] = {
      left: Math.round(chosen.left - rect.left),
      top: Math.round(chosen.top - rect.top),
    }
  }

  return result
}
