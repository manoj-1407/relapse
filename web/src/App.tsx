import { Component, useCallback, useEffect, useState, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { AppProvider, useApp } from './lib/app-context'
import { Background } from './components/Background'
import { Nav, type View } from './components/Nav'
import { Hero } from './components/landing/Hero'
import { Sections } from './components/landing/Sections'
import { ConsoleView } from './components/console/ConsoleView'

interface BoundaryState {
  error: Error | null
}

class ErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ui] application render failed', error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      return (
        <main className="grid min-h-screen place-items-center px-6 py-12">
          <div className="glass-2 w-full max-w-lg rounded-2xl p-6">
            <AlertTriangle className="mb-3 text-[var(--warn)]" size={22} />
            <h1 className="text-xl font-semibold">The application encountered an error</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Your current work may still be saved on the server. Reload the application to restore the interface.
            </p>
            <button
              type="button"
              className="btn btn-primary mt-5"
              onClick={() => window.location.reload()}
            >
              <RefreshCw size={14} /> Reload application
            </button>
          </div>
        </main>
      )
    }

    return this.props.children
  }
}

function Shell() {
  const { error, loading } = useApp()
  const [view, setView] = useState<View>('story')
  const [refreshKey, setRefreshKey] = useState(0)

  const bump = useCallback(() => setRefreshKey((k) => k + 1), [])
  const goConsole = useCallback(() => setView('console'), [])

  const scrollTo = useCallback((id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [view])

  return (
    <>
      <Background />
      <div className="relative z-10 flex min-h-screen flex-col">
        <Nav view={view} onView={setView} />

        {view === 'story' ? (
          <main className="flex-1">
            <Hero onConsole={goConsole} onScroll={scrollTo} />
            <Sections onConsole={goConsole} />
          </main>
        ) : (
          <main className="wrap-wide flex-1" style={{ paddingTop: 36, paddingBottom: 96 }}>
            <ConsoleView refreshKey={refreshKey} onCommitted={bump} />
          </main>
        )}
      </div>

      {error && <ErrorBanner message={error} loading={loading} />}
    </>
  )
}

function ErrorBanner({ message, loading }: { message: string; loading: boolean }) {
  if (loading) return null
  return (
    <div className="fixed bottom-4 left-1/2 z-50 w-[min(92vw,560px)] -translate-x-1/2">
      <div className="glass-2 flex items-start gap-3 px-4 py-3">
        <span className="mt-0.5 text-[var(--warn)]">
          <AlertTriangle size={15} />
        </span>
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold">The API is not reachable</p>
          <p className="mt-0.5 text-[11.5px] leading-snug text-dim">
            {message}. Check the service status and retry from the application.
          </p>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <Shell />
      </AppProvider>
    </ErrorBoundary>
  )
}
