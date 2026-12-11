// Light or dark. The page follows the system until the person chooses; `?theme=dark` or `?theme=light` in
// the address sets it for that visit.
export type Theme = 'light' | 'dark'
const KEY = 'vos-music-studio:theme'

export function startingTheme(): Theme {
  const asked = new URLSearchParams(location.search).get('theme')
  if (asked === 'light' || asked === 'dark') return asked
  try { const kept = localStorage.getItem(KEY); if (kept === 'light' || kept === 'dark') return kept } catch { /* no storage: follow the system */ }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(theme: Theme) { document.documentElement.dataset.theme = theme }

export function keepTheme(theme: Theme) {
  applyTheme(theme)
  try { localStorage.setItem(KEY, theme) } catch { /* it holds for this visit */ }
}

export const currentTheme = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
