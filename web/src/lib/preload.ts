/**
 * Route-level code splitting with intent preloading. Each loader caches the
 * dynamic import so hovering or focusing a link fetches the chunk once, and
 * navigating afterwards resolves instantly. Idle preloading runs only after
 * the page is interactive, so it never competes with first paint.
 */
import type { ComponentType } from 'react'

export const loaders = {
  workbench: () => import('../components/Workbench').then((m) => ({ default: m.Workbench as ComponentType })),
  pages: () => import('../site/pages').then((m) => ({ default: m.RouteView as ComponentType<{ path: string }> })),
  tour: () => import('../components/console/JudgeTour').then((m) => ({ default: m.JudgeTour as ComponentType<{ onClose: () => void }> })),
  palette: () => import('../site/CommandPalette').then((m) => ({ default: m.CommandPalette as ComponentType })),
}

const wrapped = new Map<string, Promise<unknown>>()
function load(name: keyof typeof loaders): void {
  let pending = wrapped.get(name)
  if (!pending) {
    pending = loaders[name]().catch(() => undefined) as Promise<unknown>
    wrapped.set(name, pending)
  }
}

/** Prefetch the chunk(s) needed for a path the user is about to open. */
export function preloadRoute(path: string): void {
  if (path.startsWith('/console')) load('workbench')
  else if (path !== '/' && path !== '') load('pages')
  if (path.includes('tour=1')) load('tour')
}

/** Warm the two main route chunks during idle time after first paint. */
export function preloadOnIdle(): void {
  const warm = () => {
    load('pages')
    load('workbench')
  }
  if (typeof window === 'undefined') return
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback
  if (idle) idle(warm, { timeout: 3000 })
  else setTimeout(warm, 1500)
}
