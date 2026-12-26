import { useEffect, useState } from 'react'
import { ArrowUpRight, ExternalLink, Menu, Play, ShieldCheck, X } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { navigate } from '../lib/hooks'
import { Hero } from './landing/Hero'
import { Sections } from './landing/Sections'
import { Logo } from './Logo'
import { ThemeToggle } from './Nav'
import { Pill } from './ui/Primitives'
import { cn } from '../lib/format'

const LINKS: { id: string; label: string }[] = [
  { id: 'problem', label: 'Problem' },
  { id: 'memory', label: 'Memory' },
  { id: 'how', label: 'How it works' },
  { id: 'demo', label: 'Live demo' },
  { id: 'why', label: 'Principles' },
]

export function Landing() {
  const { config } = useApp()
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const toConsole = () => navigate('/console')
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

          <nav className="ml-6 hidden items-center gap-1 lg:flex">
            {LINKS.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => scrollTo(l.id)}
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
              href="https://github.com/manoj-1407/relapse"
              target="_blank"
              rel="noreferrer"
              title="Source on GitHub"
              className="btn-icon hidden sm:grid"
            >
              <ExternalLink size={16} />
            </a>
            <ThemeToggle />
            <button type="button" onClick={toConsole} className="btn btn-primary btn-sm hidden sm:inline-flex">
              Open console <ArrowUpRight size={13} />
            </button>
            <button
              type="button"
              aria-label="Toggle navigation"
              aria-expanded={open}
              className="btn-icon lg:hidden"
              onClick={() => setOpen((v) => !v)}
            >
              {open ? <X size={17} /> : <Menu size={17} />}
            </button>
          </div>
        </div>

        {open && (
          <div className="border-t border-[var(--stroke)] bg-[var(--bg-1)]/95 px-4 py-3 backdrop-blur-2xl lg:hidden">
            <div className="grid gap-1">
              {LINKS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => scrollTo(l.id)}
                  className="rounded-lg px-3 py-2.5 text-left text-sm font-medium text-muted hover:bg-[var(--panel-2)] hover:text-[var(--fg)]"
                >
                  {l.label}
                </button>
              ))}
              <button type="button" onClick={toConsole} className="btn btn-primary mt-1 justify-center">
                Open console <ArrowUpRight size={14} />
              </button>
            </div>
          </div>
        )}
      </header>

      <span id="top" />
      <Hero onConsole={toConsole} onScroll={scrollTo} />
      <Sections onConsole={toConsole} />

      <div className="wrap-wide relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--stroke)] py-6 text-[11px] text-faint">
        <span className="flex items-center gap-2">
          <ShieldCheck size={13} /> Controlled incident simulation · decision support only · no live infrastructure changes
        </span>
        <span className="flex items-center gap-2">
          <Play size={12} /> Hack with Hyderabad 4.0 · Devnovate · powered by Hindsight
        </span>
      </div>
    </div>
  )
}
