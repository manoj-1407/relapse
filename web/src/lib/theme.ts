import { useSyncExternalStore } from 'react'

export type Theme = 'dark' | 'light'

const KEY = 'relapse.theme'
const listeners = new Set<() => void>()

function current(): Theme {
  if (typeof document === 'undefined') return 'dark'
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'
}

function apply(theme: Theme) {
  const root = document.documentElement
  root.setAttribute('data-theme', theme)
  root.classList.toggle('dark', theme === 'dark')
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    /* storage blocked — the theme still applies for this session */
  }
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#04060c' : '#e9edf6')
  listeners.forEach((l) => l())
}

export const theme = {
  get: current,
  set: apply,
  toggle: () => apply(current() === 'dark' ? 'light' : 'dark'),
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

export function useTheme(): [Theme, () => void, (t: Theme) => void] {
  const value = useSyncExternalStore(theme.subscribe, theme.get, () => 'dark' as Theme)
  return [value, theme.toggle, theme.set]
}
