import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { retireLegacyBrowserStorage } from './legacy-session-cleanup'
import { applyTheme, readTheme, reportPresetContrast } from './desktop/theme'

try { retireLegacyBrowserStorage(window.localStorage) } catch { /* storage may be unavailable */ }
applyTheme(readTheme())
reportPresetContrast()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
