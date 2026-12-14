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
