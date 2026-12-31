const KEY = 'theme'
const systemDark = matchMedia('(prefers-color-scheme: dark)')

/** Uses what the user chose in this browser, or else what the system uses. */
function applyTheme() {
  const chosen = localStorage.getItem(KEY)
  const isDark = chosen ? chosen === 'dark' : systemDark.matches
  document.documentElement.classList.toggle('dark', isDark)
}

export function startTheme() {
  systemDark.addEventListener('change', applyTheme)
  applyTheme()
}

export function toggleTheme() {
  const isDark = !document.documentElement.classList.contains('dark')
  // The same as the system: follow it again.
  if (isDark === systemDark.matches) localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, isDark ? 'dark' : 'light')
  applyTheme()
}
