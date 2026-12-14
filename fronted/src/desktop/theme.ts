export const THEME_STORAGE_KEY = 'dhol:theme:v1'

export const presets = {
  classic: { name: '经典瑞士纸面', bg: '#F4F4F0', panel: '#ECECE7', card: '#FFFFFF', line: '#111111', text: '#0A0A0A', muted: '#4A4A45', accent: '#004BD6', hope: '#004BD6', fear: '#C5241C', hp: '#C5241C', stress: '#805900', armor: '#475569', ally: '#136C34', enemy: '#C5241C' },
  obsidian: { name: '黑曜石暗夜', bg: '#121316', panel: '#1B1D22', card: '#23262C', line: '#3A3E46', text: '#E8E6E1', muted: '#9A9DA5', accent: '#E0B04A', hope: '#8AB4FF', fear: '#FF857B', hp: '#FF857B', stress: '#E8BD69', armor: '#B4C7DE', ally: '#8AD7A7', enemy: '#FF857B' },
  parchment: { name: '羊皮卷暖调', bg: '#EFE3C8', panel: '#E6D6B2', card: '#F6ECD5', line: '#3B2A1A', text: '#2B1D10', muted: '#5A4635', accent: '#8C3B1E', hope: '#244D89', fear: '#963322', hp: '#963322', stress: '#76520B', armor: '#435064', ally: '#235436', enemy: '#963322' },
  tactical: { name: '战术冷灰蓝', bg: '#E3E8EE', panel: '#D3DBE4', card: '#F1F4F8', line: '#1F2A37', text: '#14202C', muted: '#475569', accent: '#1F6FEB', hope: '#1756AE', fear: '#A32E2E', hp: '#A32E2E', stress: '#76520B', armor: '#435064', ally: '#235436', enemy: '#A32E2E' },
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
