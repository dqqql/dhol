export const THEME_STORAGE_KEY = 'dhol:theme:v1'

export const presets = {
  classic: {
    name: '经典瑞士纸面', desc: '原版白纸黑墨 · 钴蓝朱红', mode: 'light',
    bg: '#F4F4F0', panel: '#ECECE7', card: '#FFFFFF', line: '#111111', text: '#0A0A0A', muted: '#4A4A45',
    accent: '#004BD6', hope: '#004BD6', fear: '#C5241C', hp: '#C5241C', stress: '#805900', armor: '#475569', ally: '#136C34', enemy: '#C5241C',
  },
  parchment: {
    name: '羊皮卷暖调', desc: '古卷米纸 · 赭石陶红', mode: 'light',
    bg: '#EFE3C8', panel: '#E6D6B2', card: '#F6ECD5', line: '#3B2A1A', text: '#2B1D10', muted: '#5A4635',
    accent: '#8C3B1E', hope: '#244D89', fear: '#963322', hp: '#963322', stress: '#76520B', armor: '#435064', ally: '#235436', enemy: '#963322',
  },
  tactical: {
    name: '战术冷灰蓝', desc: '蓝图冷灰 · 钢铁战术蓝', mode: 'light',
    bg: '#E3E8EE', panel: '#D3DBE4', card: '#F1F4F8', line: '#1F2A37', text: '#14202C', muted: '#475569',
    accent: '#1F6FEB', hope: '#1756AE', fear: '#A32E2E', hp: '#A32E2E', stress: '#76520B', armor: '#435064', ally: '#235436', enemy: '#A32E2E',
  },
  everforest: {
    name: '森屿抹茶纸', desc: 'Everforest 护眼暖绿 · 松墨', mode: 'light',
    bg: '#EFEBD4', panel: '#E6E2CC', card: '#FAF5E4', line: '#3A4B40', text: '#26332B', muted: '#4B5B51',
    accent: '#23684E', hope: '#1F5F8B', fear: '#B5332E', hp: '#B5332E', stress: '#7A5400', armor: '#42525E', ally: '#23684E', enemy: '#B5332E',
  },
  obsidian: {
    name: '黑曜石暗夜', desc: '炭黑暗面 · 鎏金点缀', mode: 'dark',
    bg: '#121316', panel: '#1B1D22', card: '#23262C', line: '#3A3E46', text: '#E8E6E1', muted: '#9A9DA5',
    accent: '#E0B04A', hope: '#8AB4FF', fear: '#FF857B', hp: '#FF857B', stress: '#E8BD69', armor: '#B4C7DE', ally: '#8AD7A7', enemy: '#FF857B',
  },
  tokyonight: {
    name: '东京靛夜', desc: 'Tokyo Night 靛蓝夜色 · 樱红', mode: 'dark',
    bg: '#1A1B26', panel: '#1F2335', card: '#24283B', line: '#565F89', text: '#C8D3F5', muted: '#9AA5CE',
    accent: '#7AA2F7', hope: '#7DCFFF', fear: '#FF7A93', hp: '#FF7A93', stress: '#E0AF68', armor: '#A9B8E8', ally: '#9ECE6A', enemy: '#FF7A93',
  },
  gruvbox: {
    name: '胡桃木书房', desc: 'Gruvbox 复古暖棕 · 琥珀金', mode: 'dark',
    bg: '#1D2021', panel: '#282828', card: '#32302F', line: '#665C54', text: '#EBDBB2', muted: '#BDAE93',
    accent: '#FABD2F', hope: '#83C0B3', fear: '#FB715C', hp: '#FB715C', stress: '#FABD2F', armor: '#C2B8A3', ally: '#B8BB26', enemy: '#FB715C',
  },
  rosepine: {
    name: '绯松暮夜', desc: 'Rosé Pine 紫暮 · 鸢尾绯红', mode: 'dark',
    bg: '#191724', panel: '#1F1D2E', card: '#26233A', line: '#524F67', text: '#E0DEF4', muted: '#A6A2C0',
    accent: '#C4A7E7', hope: '#9CCFD8', fear: '#F27C9E', hp: '#F27C9E', stress: '#F6C177', armor: '#B8B4D4', ally: '#88C9A1', enemy: '#F27C9E',
  },
} as const

export type PresetId = keyof typeof presets

export const customFields = [
  { key: 'topbarBg', label: '背景', group: '顶部栏' },
  { key: 'topbarBorder', label: '边框线', group: '顶部栏' },
  { key: 'topbarText', label: '文字', group: '顶部栏' },
  { key: 'topbarStatus', label: '状态角标', group: '顶部栏' },
  { key: 'sidebarBg', label: '面板底色', group: '侧边栏 / 角色卡' },
  { key: 'sidebarCard', label: '卡片底色', group: '侧边栏 / 角色卡' },
  { key: 'sidebarBorder', label: '分割线', group: '侧边栏 / 角色卡' },
  { key: 'sidebarText', label: '文字', group: '侧边栏 / 角色卡' },
  { key: 'mapBg', label: '画布底色', group: '地图画布' },
  { key: 'mapGrid', label: '网格线', group: '地图画布' },
  { key: 'mapHighlight', label: 'Token 高亮', group: '地图画布' },
  { key: 'diceBg', label: '面板底色', group: '骰子 / 日志' },
  { key: 'diceCard', label: '日志卡片', group: '骰子 / 日志' },
  { key: 'diceAccent', label: '强调边线', group: '骰子 / 日志' },
  { key: 'buttonBg', label: '主按钮', group: '按钮 / 强调色' },
  { key: 'accent', label: '全局强调', group: '按钮 / 强调色' },
] as const

export type CustomKey = typeof customFields[number]['key']
export type ThemeSettings = { preset: PresetId; custom: Partial<Record<CustomKey, string>> }
const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)

export function readTheme(): ThemeSettings {
  try {
    const parsed = JSON.parse(localStorage.getItem(THEME_STORAGE_KEY) ?? 'null') as Partial<ThemeSettings> | null
    const preset = parsed?.preset && Object.hasOwn(presets, parsed.preset) ? parsed.preset : 'classic'
    const custom = Object.fromEntries(customFields.filter(field => isHex(parsed?.custom?.[field.key])).map(field => [field.key, parsed!.custom![field.key]])) as ThemeSettings['custom']
    return { preset, custom }
  } catch { return { preset: 'classic', custom: {} } }
}

export function defaultColor(preset: PresetId, key: CustomKey): string {
  const p = presets[preset]
  const defaults: Record<CustomKey, string> = {
    topbarBg: p.card, topbarBorder: p.line, topbarText: p.text, topbarStatus: p.accent,
    sidebarBg: p.card, sidebarCard: p.card, sidebarBorder: p.line, sidebarText: p.text,
    mapBg: preset === 'classic' ? '#F9F9F6' : p.bg,
    mapGrid: preset === 'classic' ? '#DCDCD4' : p.line,
    mapHighlight: preset === 'tactical' ? '#1756AE' : p.accent,
    diceBg: p.card, diceCard: p.card, diceAccent: preset === 'classic' ? p.line : p.accent,
    buttonBg: p.text, accent: p.accent,
  }
  return defaults[key]
}

export function applyTheme(settings: ThemeSettings): void {
  document.documentElement.dataset.theme = settings.preset
  document.documentElement.style.removeProperty('background-color')
  document.documentElement.style.removeProperty('color')
  for (const field of customFields) {
    const value = settings.custom[field.key]
    if (isHex(value)) document.documentElement.style.setProperty(`--theme-${field.key}`, value)
    else document.documentElement.style.removeProperty(`--theme-${field.key}`)
  }
  const accent = settings.custom.accent
  if (isHex(accent)) document.documentElement.style.setProperty('--blue', accent)
  else document.documentElement.style.removeProperty('--blue')
  const grid = settings.custom.mapGrid
  if (isHex(grid)) document.documentElement.style.setProperty('--theme-mapGridMajor', `color-mix(in srgb, ${grid} 70%, var(--theme-line))`)
  else document.documentElement.style.removeProperty('--theme-mapGridMajor')
  const topbarBorder = settings.custom.topbarBorder
  if (isHex(topbarBorder)) document.documentElement.style.setProperty('--theme-topbarDivider', topbarBorder)
  else document.documentElement.style.removeProperty('--theme-topbarDivider')
}

export function saveTheme(settings: ThemeSettings): void {
  applyTheme(settings)
  try { localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(settings)) } catch { /* private storage */ }
}

export function contrastRatio(first: string, second: string): number {
  const luminance = (hex: string) => {
    const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
    const [r, g, b] = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const a = luminance(first), b = luminance(second)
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
