import { useEffect, useRef, useState } from 'react'
import { applyTheme, contrastRatio, customFields, defaultColor, presets, readTheme, saveTheme, type CustomKey, type PresetId, type ThemeSettings } from '../theme'
import './theme-control.css'

export default function ThemeControl() {
  const [open, setOpen] = useState(false)
  const [settings, setSettings] = useState<ThemeSettings>(readTheme)
  const [message, setMessage] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [open])

  function update(next: ThemeSettings) {
    setSettings(next)
    saveTheme(next)
    setMessage('')
  }

  function importJson(fileToRead?: File) {
    if (!fileToRead) return
    void fileToRead.text().then(text => {
      const parsed = JSON.parse(text) as ThemeSettings
      if (!parsed || !Object.hasOwn(presets, parsed.preset) || !parsed.custom || typeof parsed.custom !== 'object' || Array.isArray(parsed.custom)) throw new Error('无效主题')
      const custom: ThemeSettings['custom'] = {}
      for (const field of customFields) {
        const value = parsed.custom[field.key]
        if (value !== undefined) {
          if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error('无效颜色')
          custom[field.key] = value
        }
      }
      update({ preset: parsed.preset, custom })
      setMessage('主题已导入。')
    }).catch(() => setMessage('导入失败：请检查 JSON 格式与色值。'))
  }

  function exportJson() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `dhol-theme-${settings.preset}.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const color = (key: CustomKey) => settings.custom[key] ?? (key === 'topbarStatus' || (key === 'mapHighlight' && settings.preset !== 'tactical') ? settings.custom.accent : undefined) ?? defaultColor(settings.preset, key)
  const warnings = [
    ['顶部栏文字', color('topbarText'), color('topbarBg')],
    ['侧边栏文字', color('sidebarText'), color('sidebarBg')],
    ['Token 高亮', color('mapHighlight'), color('mapBg')],
    ['主按钮文字', presets[settings.preset].card, color('buttonBg')],
    ...(settings.custom.accent ? [['全局强调色', color('accent'), presets[settings.preset].card]] : []),
  ].filter(([, foreground, background]) => contrastRatio(foreground, background) < 4.5)

  return <>
    <button type="button" className="button button--ghost theme-entry" onClick={() => { const current = readTheme(); setSettings(current); applyTheme(current); setOpen(true) }}>主题</button>
    {open && <dialog ref={dialog} className="theme-dialog" aria-labelledby="theme-dialog-title" onCancel={() => setOpen(false)}>
      <div className="theme-dialog__head"><div><small>APPEARANCE / 本地设置</small><h2 id="theme-dialog-title">界面主题</h2></div><button type="button" onClick={() => setOpen(false)} aria-label="关闭主题设置">✕</button></div>
      <div className="theme-dialog__body">
        <p className="theme-dialog__intro">你的配色只保存在本机浏览器，不会同步给房间成员。</p>
        <fieldset className="theme-presets"><legend>预设（8 套）</legend><div className="theme-presets__grid">
          {(Object.entries(presets) as [PresetId, typeof presets[PresetId]][]).map(([id, preset]) => <button key={id} type="button" className={settings.preset === id ? 'is-active' : ''} onClick={() => update({ preset: id, custom: {} })} aria-pressed={settings.preset === id}>
            <span className="theme-preset-swatch" style={{ background: preset.bg, borderColor: preset.line, color: preset.line }}><i style={{ background: preset.panel }} /><i style={{ background: preset.card }} /><i style={{ background: preset.accent }} /><i style={{ background: preset.fear }} /></span>
            <strong>{preset.name}</strong>
            <small className="theme-preset-desc">{preset.desc}</small>
          </button>)}
        </div></fieldset>
        {Array.from(new Set(customFields.map(field => field.group))).map(group => <fieldset className="theme-group" key={group}><legend>{group}</legend><div className="theme-group__grid">
          {customFields.filter(field => field.group === group).map(field => <label key={field.key}><span>{field.label}</span><input type="color" value={color(field.key)} onChange={event => update({ ...settings, custom: { ...settings.custom, [field.key]: event.target.value } })} /><code>{color(field.key).toUpperCase()}</code></label>)}
        </div></fieldset>)}
        {warnings.length > 0 && <p className="theme-warning" role="alert">对比度不足（低于 4.5:1）：{warnings.map(([name]) => name).join('、')}。请调整颜色以保证可读性。</p>}
        {message && <p role="status" className="theme-dialog__message">{message}</p>}
      </div>
      <div className="theme-dialog__actions">
        <button type="button" onClick={() => update({ preset: settings.preset, custom: {} })}>恢复当前预设</button>
        <button type="button" onClick={() => update({ preset: 'classic', custom: {} })}>恢复经典</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={event => { importJson(event.target.files?.[0]); event.target.value = '' }} />
        <button type="button" onClick={() => file.current?.click()}>导入 JSON</button>
        <button type="button" onClick={exportJson}>导出 JSON</button>
      </div>
    </dialog>}
  </>
}
