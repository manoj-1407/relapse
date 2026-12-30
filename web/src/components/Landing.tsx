import { useEffect, useState } from 'react'
import { ArrowUpRight, ExternalLink, LogIn, LogOut, Menu, Play, X } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { navigate } from '../lib/hooks'
import { preloadRoute } from '../lib/preload'
import { Hero } from './landing/Hero'
import { Sections } from './landing/Sections'
import { Showcase } from './landing/Showcase'
import { Logo } from './Logo'
import { ThemeToggle } from './Nav'
import { Pill } from './ui/Primitives'
import { SiteFooter } from '../site/SiteFooter'
import { GITHUB_URL, PRIMARY_NAV } from '../site/nav'
import { cn } from '../lib/format'

/** In-page section anchors for the narrative scroll. */
const SECTIONS: { id: string; label: string }[] = [
  { id: 'showcase', label: 'Inside the product' },
  { id: 'problem', label: 'Problem' },
  { id: 'memory', label: 'Memory' },
  { id: 'how', label: 'How it works' },
  { id: 'demo', label: 'Live demo' },
  { id: 'firewall', label: 'Firewall' },
  { id: 'why', label: 'Principles' },
]

/** Real pages reachable from the front door, derived from the shared nav so the
 *  two never drift apart. */
const HEADER_PATHS = ['/product', '/compare', '/how-it-works', '/trust', '/benchmark', '/docs']
const HEADER_NAV = PRIMARY_NAV.filter((l) => HEADER_PATHS.includes(l.to))

export function Landing() {
  const { config, session, signOut } = useApp()
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const publicDemo = session?.publicDemo ?? false
  const signedIn = (session?.authenticated ?? false) && !publicDemo

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const toConsole = () => navigate('/console')
  const toTour = () => navigate('/?tour=1')
  const toLogin = () => navigate('/login')
  const go = (to: string) => {
    setOpen(false)
    navigate(to)
  }
  const scrollTo = (id: string) => {
    setOpen(false)
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="relative min-h-screen">
      <header
        className={cn(
          'sticky top-0 z-40 border-b transition-colors duration-300',
          scrolled
            ? 'border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_82%,transparent)] backdrop-blur-2xl'
            : 'border-transparent',
        )}
      >
        <div className="wrap-wide flex h-[68px] items-center gap-3">
          <button type="button" onClick={() => scrollTo('top')} className="flex items-center">
            <Logo />
          </button>

          <nav className="ml-6 hidden items-center gap-1 xl:flex">
            {HEADER_NAV.map((l) => (
              <button
                key={l.to}
                type="button"
                onClick={() => go(l.to)}
                onMouseEnter={() => preloadRoute(l.to)}
                onFocus={() => preloadRoute(l.to)}
                className="rounded-lg px-3 py-2 text-[12.5px] font-medium text-muted transition-colors hover:bg-[var(--panel-2)] hover:text-[var(--fg)]"
              >
                {l.label}
              </button>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <Pill tone={config?.memoryOnline ? 'ok' : 'warn'} dot className="hidden sm:inline-flex">
              {config?.memoryOnline ? 'Hindsight connected' : 'Offline engine'}
            </Pill>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              title="Source on GitHub"
              className="btn-icon hidden sm:grid"
            >
              <ExternalLink size={16} />
            </a>
            <ThemeToggle />
            {publicDemo ? null : signedIn ? (
              <button type="button" onClick={() => void signOut()} title={session?.email ?? 'Sign out'} className="btn btn-sm hidden md:inline-flex">
                <LogOut size={13} /> Sign out
              </button>
            ) : (
              <button type="button" onClick={toLogin} className="btn btn-sm hidden md:inline-flex">
                <LogIn size={13} /> Sign in
              </button>
            )}
            <button type="button" onClick={toTour} className="btn btn-sm hidden xl:inline-flex">
              <Play size={13} /> Watch the story
            </button>
            <button type="button" onClick={toConsole} onMouseEnter={() => preloadRoute('/console')} onFocus={() => preloadRoute('/console')} className="btn btn-primary btn-sm hidden sm:inline-flex">
              Open console <ArrowUpRight size={13} />
            </button>
            <button
              type="button"
              aria-label="Toggle navigation"
              aria-expanded={open}
              className="btn-icon xl:hidden"
              onClick={() => setOpen((v) => !v)}
            >
              {open ? <X size={17} /> : <Menu size={17} />}
            </button>
          </div>
        </div>

        {open && (
          <div className="border-t border-[var(--stroke)] bg-[var(--bg-1)]/95 px-4 py-3 backdrop-blur-2xl xl:hidden">
            <div className="grid gap-1">
              {HEADER_NAV.map((l) => (
                <button
                  key={l.to}
                  type="button"
                  onClick={() => go(l.to)}
                onMouseEnter={() => preloadRoute(l.to)}
                onFocus={() => preloadRoute(l.to)}
                  className="rounded-lg px-3 py-2.5 text-left text-sm font-medium text-muted hover:bg-[var(--panel-2)] hover:text-[var(--fg)]"
                >
                  {l.label}
                </button>
              ))}
              <div className="eyebrow mt-3 px-3">On this page</div>
              {SECTIONS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => scrollTo(l.id)}
                  className="rounded-lg px-3 py-2 text-left text-[13px] font-medium text-dim hover:bg-[var(--panel-2)] hover:text-[var(--fg)]"
                >
                  {l.label}
                </button>
              ))}
              <button type="button" onClick={toTour} className="btn mt-2 justify-center">
                <Play size={14} /> Watch the 90-second story
              </button>
              {publicDemo ? null : signedIn ? (
                <button type="button" onClick={() => void signOut()} className="btn justify-center">
                  <LogOut size={14} /> Sign out
                </button>
              ) : (
                <button type="button" onClick={toLogin} className="btn justify-center">
                  <LogIn size={14} /> Sign in
                </button>
              )}
              <button type="button" onClick={toConsole} className="btn btn-primary justify-center">
                Open console <ArrowUpRight size={14} />
              </button>
            </div>
          </div>
        )}
      </header>

      <span id="top" />
      <Hero onConsole={toConsole} onTour={toTour} />
      <Showcase onConsole={toConsole} />
      <Sections onConsole={toConsole} />
      <SiteFooter />
    </div>
  )
}
