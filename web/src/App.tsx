import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { AppProvider, useApp } from './lib/app-context'
import { Background } from './components/Background'
import { Nav, type View } from './components/Nav'
import { Hero } from './components/landing/Hero'
import { Sections } from './components/landing/Sections'
import { ConsoleView } from './components/console/ConsoleView'

function Shell() {
  const { error, loading } = useApp()
  const [view, setView] = useState<View>('story')
  const [refreshKey, setRefreshKey] = useState(0)

  const bump = useCallback(() => setRefreshKey((k) => k + 1), [])
  const goConsole = useCallback(() => setView('console'), [])

  const scrollTo = useCallback((id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  // Land at the top whenever the top-level view changes.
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
  // The landing page is fully static and the console degrades gracefully, so a
  // missing API is a notice, not a wall.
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
            {message} — start the server with <span className="num">npm run dev</span> at the repo root, then reload.
          </p>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  )
}
