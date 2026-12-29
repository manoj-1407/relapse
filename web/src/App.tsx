import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react'
import { AppProvider } from './lib/app-context'
import { usePathname, useSearch, navigate } from './lib/hooks'
import { Background } from './components/Background'
import { Landing } from './components/Landing'
import { Toaster } from './components/ui/Toast'

// The landing page is the front door and ships eagerly. Everything behind a
// click — the operator console, the marketing content pages, the guided tour
// and the command palette — is split into its own chunk so the first paint on
// `/` stays small (the console alone pulls in the d3 memory graph and charts).
const Workbench = lazy(() => import('./components/Workbench').then((m) => ({ default: m.Workbench })))
const RouteView = lazy(() => import('./site/pages').then((m) => ({ default: m.RouteView })))
const JudgeTour = lazy(() => import('./components/console/JudgeTour').then((m) => ({ default: m.JudgeTour })))
const CommandPalette = lazy(() => import('./site/CommandPalette').then((m) => ({ default: m.CommandPalette })))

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
    <div className="grid min-h-screen place-items-center" role="status" aria-live="polite">
      <span className="flex items-center gap-2 text-sm text-faint"><Loader2 size={16} className="animate-spin" /> Loading…</span>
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
