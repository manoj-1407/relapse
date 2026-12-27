import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { AppProvider } from './lib/app-context'
import { usePathname, useSearch, navigate } from './lib/hooks'
import { Background } from './components/Background'
import { Landing } from './components/Landing'
import { Workbench } from './components/Workbench'
import { JudgeTour } from './components/console/JudgeTour'
import { NotFoundPage, ROUTES } from './site/pages'
import { CommandPalette } from './site/CommandPalette'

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

/**
 * Router shell. The operator workbench lives under `/console`, the marketing
 * landing page at `/`, every other URL resolves against the content ROUTES
 * table, and anything unmatched renders the 404 page.
 */
function Shell() {
  const path = usePathname()
  const search = useSearch()
  const tour = /(?:^|[?&])tour=1(?:&|$)/.test(search)
  const route = ROUTES.find((r) => r.path === path)
  let view: ReactNode
  if (path.startsWith('/console')) view = <Workbench />
  else if (route) {
    const Page = route.component
    view = <Page />
  } else if (path === '/') view = <Landing />
  else view = <NotFoundPage />
  return (
    <div className="relative z-10">
      {view}
      {tour && <JudgeTour onClose={() => navigate('/console')} />}
    </div>
  )
}

export default function App() {
  return <ErrorBoundary><AppProvider><Background/><Shell/><CommandPalette/></AppProvider></ErrorBoundary>
}
