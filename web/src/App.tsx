import { Component, lazy, Suspense, useEffect, type ComponentType, type ErrorInfo, type LazyExoticComponent, type ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { AppProvider } from './lib/app-context'
import { usePathname, useSearch, navigate } from './lib/hooks'
import { Background } from './components/Background'
import { Landing } from './components/Landing'
import { Toaster } from './components/ui/Toast'
import { loaders, preloadOnIdle } from './lib/preload'

// The landing page is the front door and ships eagerly. Everything behind a
// click — the operator console, the marketing content pages, the guided tour
// and the command palette — is split into its own chunk so the first paint on
// `/` stays small (the console alone pulls in the d3 memory graph and charts).
const Workbench = lazy(loaders.workbench)
const RouteView = lazy(loaders.pages) as unknown as LazyExoticComponent<ComponentType<{ path: string }>>
const JudgeTour = lazy(loaders.tour)
const CommandPalette = lazy(loaders.palette)

interface BoundaryState { error: Error | null }

class ErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null }
  static getDerivedStateFromError(error: Error): BoundaryState { return { error } }
  componentDidCatch(error: Error, info: ErrorInfo): void { console.error('[ui] application render failed', error, info.componentStack) }
  render() {
    if (this.state.error) return <main className="grid min-h-screen place-items-center px-6 py-12"><div className="glass-2 w-full max-w-lg rounded-2xl p-6"><AlertTriangle className="mb-3 text-[var(--warn)]" size={22}/><h1 className="text-xl font-semibold">The application encountered an error</h1><p className="mt-2 text-sm leading-relaxed text-muted">Reload the application to restore the interface.</p><button type="button" className="btn btn-primary mt-5" onClick={()=>window.location.reload()}><RefreshCw size={14}/> Reload application</button></div></main>
    return this.props.children
  }
}

function RouteFallback() {
  return (
    <div className="min-h-screen" role="status" aria-live="polite" aria-label="Loading page">
      <div className="wrap-wide flex h-[68px] items-center justify-between border-b border-[var(--stroke)]">
        <div className="skeleton h-7 w-32" />
        <div className="skeleton h-9 w-28 rounded-xl" />
      </div>
      <div className="mx-auto grid max-w-[1320px] gap-5 px-5 py-8 sm:px-7">
        <div className="skeleton h-8 w-64" />
        <div className="skeleton h-4 w-full max-w-xl" />
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="skeleton h-28 rounded-2xl" />
          <div className="skeleton h-28 rounded-2xl" />
          <div className="skeleton h-28 rounded-2xl" />
        </div>
        <span className="sr-only">Loading…</span>
      </div>
    </div>
  )
}

/**
 * Router shell. The operator workbench lives under `/console`, the marketing
 * landing page at `/`, every other URL resolves against the content ROUTES
 * table (lazily), and anything unmatched renders the 404 page.
 *
 * When ?tour=1 is present the Judge Tour renders as a full-screen takeover
 * rather than an overlay — this prevents the page behind it bleeding through
 * the semi-transparent glass card and avoids auth-redirect races when the tour
 * is launched from the landing page on a public demo.
 */
function Shell() {
  useEffect(() => {
    preloadOnIdle()
  }, [])

  const path = usePathname()
  const search = useSearch()
  const tour = /(?:^|[?&])tour=1(?:&|$)/.test(search)

  // If the tour is active render it as the entire page, not an overlay.
  // This avoids: (a) the console showing behind transparent glass, (b) auth
  // redirects stripping ?tour=1 and dropping the user on the login page.
  if (tour) {
    return (
      <div className="relative z-10">
        <Suspense fallback={<RouteFallback />}>
          <JudgeTour onClose={() => navigate('/')} />
        </Suspense>
      </div>
    )
  }

  let view: ReactNode
  if (path.startsWith('/console')) view = <Workbench />
  else if (path === '/') view = <Landing />
  else view = <RouteView path={path} />
  return (
    <div className="relative z-10">
      <Suspense fallback={<RouteFallback />}>{view}</Suspense>
    </div>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <Background />
        <Shell />
        <Suspense fallback={null}><CommandPalette /></Suspense>
        <Toaster />
      </AppProvider>
    </ErrorBoundary>
  )
}
