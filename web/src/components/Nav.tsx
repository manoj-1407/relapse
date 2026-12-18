import { Moon, Sun, TerminalSquare, BookOpen } from 'lucide-react'
import { cn } from '../lib/format'
import { useTheme } from '../lib/theme'
import { useApp } from '../lib/app-context'
import { Logo } from './Logo'
import { Pill } from './ui/Primitives'

export type View = 'story' | 'console'

export function ThemeToggle({ className }: { className?: string }) {
  const [theme, toggle] = useTheme()
  const dark = theme === 'dark'
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Switch to ${dark ? 'light' : 'dark'} mode`}
      title={`Switch to ${dark ? 'light' : 'dark'} mode`}
      className={cn(
        'relative grid h-9 w-9 place-items-center overflow-hidden rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] transition-colors hover:border-[var(--stroke-3)]',
        className,
      )}
    >
      <Sun
        size={16}
        className="absolute transition-all duration-500"
        style={{ opacity: dark ? 0 : 1, transform: dark ? 'rotate(-90deg) scale(.5)' : 'none' }}
      />
      <Moon
        size={16}
        className="absolute transition-all duration-500"
        style={{ opacity: dark ? 1 : 0, transform: dark ? 'none' : 'rotate(90deg) scale(.5)' }}
      />
    </button>
  )
}

export function Nav({ view, onView }: { view: View; onView: (v: View) => void }) {
  const { config } = useApp()

  const jump = (id: string) => {
    onView('story')
    requestAnimationFrame(() => {
      const el = document.getElementById(id)
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  return (
    <header className="sticky top-0 z-40">
      <div className="border-b border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_72%,transparent)] backdrop-blur-xl">
        <div className="wrap-wide flex h-[58px] items-center gap-4">
          <button type="button" onClick={() => onView('story')} className="flex-none" aria-label="Relapse home">
            <Logo />
          </button>

          <nav className="ml-2 hidden items-center gap-1 md:flex">
            <NavLink onClick={() => jump('problem')}>The problem</NavLink>
            <NavLink onClick={() => jump('memory')}>Memory</NavLink>
            <NavLink onClick={() => jump('how')}>How it works</NavLink>
            <NavLink onClick={() => jump('why')}>Why it wins</NavLink>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            {config && (
              <Pill
                tone={config.offline ? 'warn' : 'ok'}
                dot
                live={!config.offline}
                className="hidden sm:inline-flex"
                title={
                  config.offline
                    ? 'No API keys configured — running on the built-in deterministic engine'
                    : `Hindsight memory live · model ${config.model}`
                }
              >
                {config.offline ? 'Offline engine' : 'Hindsight live'}
              </Pill>
            )}

            <div className="seg hidden sm:inline-flex">
              <button type="button" className="seg-item" data-active={view === 'story'} onClick={() => onView('story')}>
                <span className="flex items-center gap-1.5">
                  <BookOpen size={13} /> Story
                </span>
              </button>
              <button type="button" className="seg-item" data-active={view === 'console'} onClick={() => onView('console')}>
                <span className="flex items-center gap-1.5">
                  <TerminalSquare size={13} /> Console
                </span>
              </button>
            </div>

            <ThemeToggle />
          </div>
        </div>
      </div>
    </header>
  )
}

function NavLink({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-lg px-3 py-1.5 text-[13px] font-medium text-dim transition-colors hover:bg-[var(--panel-2)] hover:text-[var(--fg)]"
    >
      {children}
    </button>
  )
}
