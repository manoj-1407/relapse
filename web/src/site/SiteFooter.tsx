import { GitBranch, ShieldCheck } from 'lucide-react'
import { navigate } from '../lib/hooks'
import { Logo } from '../components/Logo'
import { FOOTER_GROUPS, GITHUB_URL, isExternal } from './nav'

/** Multi-column footer shared by the landing page and every content page. */
export function SiteFooter() {
  const go = (to: string) => {
    if (isExternal(to)) window.open(to, '_blank', 'noreferrer')
    else navigate(to)
  }

  return (
    <footer className="relative z-10 border-t border-[var(--stroke)]">
      <div className="wrap-wide py-14">
        <div className="grid gap-10 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
          <div className="max-w-[34ch]">
            <button type="button" onClick={() => go('/')} aria-label="Relapse home" className="flex items-center">
              <Logo />
            </button>
            <p className="mt-4 text-[12.5px] leading-relaxed text-muted">
              Operational memory for incident-response agents. Failed fixes are blocked, verified fixes are reused, and old
              evidence is checked against the running version before it changes the next decision.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <span className="pill pill-brand"><ShieldCheck size={12} /> Evidence over assertion</span>
              <span className="pill"><GitBranch size={12} /> Hindsight memory</span>
            </div>
          </div>

          {FOOTER_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="text-[10px] font-bold uppercase tracking-[.18em] text-faint">{group.title}</div>
              <ul className="mt-3 space-y-2">
                {group.links.map((link) => (
                  <li key={`${group.title}-${link.label}`}>
                    <button
                      type="button"
                      onClick={() => go(link.to)}
                      className="text-[12.5px] text-muted transition-colors hover:text-[var(--fg)]"
                    >
                      {link.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-[var(--stroke)] pt-6 text-[11px] text-faint sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-2">
            <ShieldCheck size={13} /> Relapse · controlled incident simulation · decision support only · no live infrastructure changes
          </span>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button type="button" onClick={() => go('/privacy')} className="transition-colors hover:text-[var(--fg)]">Privacy</button>
            <button type="button" onClick={() => go('/terms')} className="transition-colors hover:text-[var(--fg)]">Terms</button>
            <button type="button" onClick={() => go('/status')} className="transition-colors hover:text-[var(--fg)]">Status</button>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="transition-colors hover:text-[var(--fg)]">GitHub</a>
            <span className="num">Built on Hindsight</span>
          </div>
        </div>
      </div>
    </footer>
  )
}
