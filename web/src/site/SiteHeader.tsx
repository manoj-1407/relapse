import { useState } from 'react'
import { ArrowUpRight, ExternalLink, LogOut, Menu, Search, TerminalSquare, X } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { cn } from '../lib/format'
import { navigate, usePathname } from '../lib/hooks'
import { preloadRoute } from '../lib/preload'
import { Logo } from '../components/Logo'
import { ThemeToggle } from '../components/Nav'
import { Pill } from '../components/ui/Primitives'
import { GITHUB_URL, PRIMARY_NAV } from './nav'
import { openPalette } from './palette-bus'

/** Header shared by every content page (product, pricing, docs, …). */
export function SiteHeader() {
  const path = usePathname()
  const { config, session, signOut } = useApp()
  const [open, setOpen] = useState(false)
  const publicDemo = session?.publicDemo ?? false
  const signedIn = (session?.authenticated ?? false) && !publicDemo

  const go = (to: string) => {
    setOpen(false)
    navigate(to)
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_82%,transparent)] backdrop-blur-2xl">
      <div className="wrap-wide flex h-[68px] items-center gap-3">
        <button type="button" onClick={() => go('/')} className="flex items-center" aria-label="Relapse home">
          <Logo />
        </button>

        <nav className="ml-6 hidden items-center gap-0.5 xl:flex">
          {PRIMARY_NAV.map((link) => (
            <button
              key={link.to}
              type="button"
              onClick={() => go(link.to)} onMouseEnter={() => preloadRoute(link.to)} onFocus={() => preloadRoute(link.to)}
              aria-current={path === link.to ? 'page' : undefined}
              className={cn(
                'rounded-lg px-3 py-2 text-[12.5px] font-medium transition-colors',
                path === link.to
                  ? 'bg-[var(--panel-2)] text-[var(--fg)]'
                  : 'text-muted hover:bg-[var(--panel-2)] hover:text-[var(--fg)]',
              )}
            >
              {link.label}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {config && (
            <Pill tone={config.offline ? 'warn' : 'ok'} dot live={!config.offline} className="hidden md:inline-flex">
              {config.offline ? 'Offline engine' : 'Hindsight live'}
            </Pill>
          )}
          <button
            type="button"
            onClick={() => openPalette()}
            title="Search (Ctrl/Cmd+K)"
            className="hidden h-9 items-center gap-2 rounded-xl border border-[var(--stroke-2)] bg-[var(--bg-1)] px-3 text-muted transition-colors hover:text-[var(--fg)] md:flex"
          >
            <Search size={15} aria-hidden="true" />
            <span className="sr-only">Search — open the command palette</span>
            <kbd className="num text-[10px] text-faint">⌘K</kbd>
          </button>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            title="Source on GitHub"
            aria-label="Source on GitHub"
            className="hidden h-9 w-9 place-items-center rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] text-muted transition-colors hover:text-[var(--fg)] sm:grid"
          >
            <ExternalLink size={16} />
          </a>
          <ThemeToggle />
          {publicDemo ? null : signedIn ? (
            <button type="button" onClick={() => void signOut()} title={session?.email ?? 'Sign out'} className="btn btn-ghost btn-sm hidden sm:inline-flex">
              <LogOut size={13} /> Sign out
            </button>
          ) : (
            <button type="button" onClick={() => go('/login')} className="btn btn-ghost btn-sm hidden sm:inline-flex">
              Sign in
            </button>
          )}
          <button type="button" onClick={() => go('/console')} onMouseEnter={() => preloadRoute('/console')} onFocus={() => preloadRoute('/console')} className="btn btn-primary btn-sm hidden sm:inline-flex">
            <TerminalSquare size={13} /> Open console <ArrowUpRight size={12} />
          </button>
          <button
            type="button"
            aria-label="Toggle navigation"
            aria-expanded={open}
            className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] text-muted xl:hidden"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X size={17} /> : <Menu size={17} />}
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-[var(--stroke)] bg-[var(--bg-1)]/95 px-4 py-3 backdrop-blur-2xl xl:hidden">
          <div className="grid gap-1">
            {PRIMARY_NAV.map((link) => (
              <button
                key={link.to}
                type="button"
                onClick={() => go(link.to)} onMouseEnter={() => preloadRoute(link.to)} onFocus={() => preloadRoute(link.to)}
                className={cn(
                  'rounded-lg px-3 py-2.5 text-left text-sm font-medium',
                  path === link.to ? 'bg-[var(--panel-2)] text-[var(--fg)]' : 'text-muted hover:bg-[var(--panel-2)] hover:text-[var(--fg)]',
                )}
              >
                {link.label}
              </button>
            ))}
            {publicDemo ? null : signedIn ? (
              <button type="button" onClick={() => void signOut()} className="btn mt-1 justify-center">
                <LogOut size={14} /> Sign out
              </button>
            ) : (
              <>
                <button type="button" onClick={() => go('/login')} className="btn mt-1 justify-center">
                  Sign in
                </button>
                <button type="button" onClick={() => go('/signup')} className="btn btn-ghost justify-center">
                  Get access
                </button>
              </>
            )}
            <button type="button" onClick={() => go('/console')} className="btn btn-primary justify-center">
              Open console <ArrowUpRight size={14} />
            </button>
          </div>
        </div>
      )}
    </header>
  )
}
