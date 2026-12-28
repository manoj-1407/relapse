import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BrainCircuit,
  Check,
  KeyRound,
  LockKeyhole,
  MailCheck,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
} from 'lucide-react'
import { useApp } from '../lib/app-context'
import { navigate, useSearch } from '../lib/hooks'
import { Logo } from '../components/Logo'
import { ThemeToggle } from '../components/Nav'
import { Pill } from '../components/ui/Primitives'
import { GITHUB_URL } from './nav'
import { usePageMeta } from './usePageMeta'

/* ── Shared split layout ────────────────────────────────────────────────────── */

const PROMISES: { icon: ReactNode; title: string; body: string }[] = [
  {
    icon: <ShieldCheck size={16} />,
    title: 'Evidence-graded memory',
    body: 'Bans and reuse come only from verified outcomes — never from an unverified note.',
  },
  {
    icon: <BrainCircuit size={16} />,
    title: 'Version-aware policy',
    body: 'A fix proven on one build does not silently carry authority to the next.',
  },
  {
    icon: <Sparkles size={16} />,
    title: 'Human in the loop',
    body: 'Anything risky escalates to an approval queue with the decision retained as evidence.',
  },
]

function AuthShell({
  eyebrow,
  title,
  lead,
  children,
  aside,
}: {
  eyebrow: string
  title: ReactNode
  lead: string
  children: ReactNode
  aside?: ReactNode
}) {
  return (
    <div className="relative min-h-screen overflow-hidden lg:grid lg:grid-cols-[1.05fr_0.95fr]">
      <div className="pointer-events-none absolute inset-0 grid-bg opacity-60" aria-hidden />
      <div className="pointer-events-none absolute -left-24 top-10 hidden h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--brand-1)_38%,transparent),transparent_68%)] blur-[90px] lg:block" aria-hidden />
      <div className="pointer-events-none absolute bottom-0 right-10 hidden h-[360px] w-[360px] rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--brand-3)_30%,transparent),transparent_70%)] blur-[100px] lg:block" aria-hidden />

      {/* Brand / story panel */}
      <aside className="relative hidden flex-col justify-between p-10 xl:p-14 lg:flex">
        <div className="flex items-center gap-4">
          <button type="button" onClick={() => navigate('/')} aria-label="Relapse home">
            <Logo />
          </button>
        </div>

        <div className="max-w-[34rem]">
          <div className="eyebrow">{eyebrow}</div>
          <h1 className="balance mt-5 text-[clamp(34px,3.4vw,52px)] font-semibold leading-[1.02] tracking-[-.055em]">{title}</h1>
          <p className="mt-5 max-w-lg text-sm leading-7 text-muted">{lead}</p>

          <div className="mt-9 grid gap-3">
            {PROMISES.map((p) => (
              <div key={p.title} className="flex items-start gap-3 rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] p-4 backdrop-blur-xl">
                <span className="mt-0.5 grid h-9 w-9 flex-none place-items-center rounded-xl bg-[var(--brand-bg)] text-[var(--brand-2)]">{p.icon}</span>
                <div>
                  <b className="text-[13px]">{p.title}</b>
                  <p className="mt-1 text-[12px] leading-6 text-muted">{p.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Pill tone="brand">Scar tissue for AI agents</Pill>
          <Pill tone="ok" dot>Deterministic · auditable</Pill>
        </div>
      </aside>

      {/* Form / action panel */}
      <main className="relative flex min-h-screen flex-col">
        <header className="flex items-center justify-between px-5 py-5 sm:px-9">
          <div className="flex items-center gap-3 lg:invisible">
            <button type="button" onClick={() => navigate('/')} aria-label="Relapse home">
              <Logo />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>
              <ArrowLeft size={13} /> Back to site
            </button>
            <ThemeToggle />
          </div>
        </header>

        <div className="grid flex-1 place-items-center px-5 pb-12 sm:px-9">
          <div className="w-full max-w-md">
            {children}
            {aside}
          </div>
        </div>

        <footer className="px-5 pb-6 text-center text-[11px] text-faint sm:px-9">
          Relapse · incident intelligence platform
        </footer>
      </main>
    </div>
  )
}

/* ── /login ─────────────────────────────────────────────────────────────────── */

export function LoginPage() {
  usePageMeta('Sign in', 'Sign in to the Relapse operator workspace.')
  const { config, session, signIn } = useApp()
  const search = useSearch()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const requestedReturn = new URLSearchParams(search).get('returnTo')
  const returnTo = requestedReturn?.startsWith('/console') && !requestedReturn.startsWith('//')
    ? requestedReturn
    : '/console'
  const publicDemo = session?.publicDemo ?? config?.publicDemo ?? false

  useEffect(() => {
    if (session?.authenticated) navigate(returnTo)
  }, [returnTo, session?.authenticated])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await signIn(email, password)
      navigate(returnTo)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed. Check your credentials and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      eyebrow="Operator access"
      title={<>Sign in to the <span className="gradient-text">operator workspace.</span></>}
      lead="The workspace holds incidents, retained outcomes, the memory graph, integrity lab and analytics. Access is provisioned by the deployment owner."
    >
      <div className="glass-2 rounded-[26px] p-7 sm:p-9">
        <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--brand-bg)] text-[var(--brand-2)]">
          <LockKeyhole size={21} />
        </div>
        <h2 className="mt-6 text-2xl">Welcome back</h2>
        <p className="mt-2 text-sm leading-6 text-muted">Enter your operator credentials to continue.</p>

        {session === null ? (
          <div className="mt-7 space-y-3">
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-12 w-full" />
          </div>
        ) : publicDemo ? (
          <div className="mt-7 rounded-2xl border border-[var(--stroke-2)] bg-[var(--panel)] p-5">
            <Pill tone="ok" dot live>Open demo mode</Pill>
            <p className="mt-3 text-[13px] leading-6 text-muted">
              This deployment runs an open per-visitor demo. No sign-in is required — you get an isolated sandbox to explore the console.
            </p>
            <button type="button" className="btn btn-primary mt-5 w-full justify-center" onClick={() => navigate('/console')}>
              <TerminalSquare size={15} /> Enter the demo console <ArrowUpRight size={14} />
            </button>
          </div>
        ) : session.configured ? (
          <form onSubmit={submit} className="mt-7">
            <label className="block text-xs font-semibold text-muted" htmlFor="login-email">
              Email
            </label>
            <input
              id="login-email"
              required
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input mt-2 h-12 w-full"
              placeholder="operator@company.com"
            />
            <label className="mt-4 block text-xs font-semibold text-muted" htmlFor="login-password">
              Password
            </label>
            <input
              id="login-password"
              required
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input mt-2 h-12 w-full"
              placeholder="Password"
            />
            {error && (
              <p role="alert" className="mt-3 text-xs text-[var(--bad)]">
                {error}
              </p>
            )}
            <button disabled={busy} className="btn btn-primary mt-6 h-12 w-full justify-center">
              {busy ? 'Verifying…' : 'Enter workspace'} <ArrowUpRight size={15} />
            </button>
            <p className="mt-4 text-center text-[11px] text-faint">Signed session · HttpOnly cookie · 8-hour expiry</p>
          </form>
        ) : (
          <div className="mt-7 rounded-2xl border border-[var(--stroke-2)] bg-[var(--panel)] p-5">
            <Pill tone="warn">Operator access not configured</Pill>
            <p className="mt-3 text-[13px] leading-6 text-muted">
              This deployment has not configured operator credentials yet. Use the demo console, or request access from the owner.
            </p>
            <div className="mt-5 grid gap-2">
              <button type="button" className="btn btn-primary justify-center" onClick={() => navigate('/console')}>
                <TerminalSquare size={15} /> Open the console
              </button>
              <button type="button" className="btn justify-center" onClick={() => navigate('/signup')}>
                <KeyRound size={14} /> Request access
              </button>
            </div>
          </div>
        )}
      </div>

      {!publicDemo && (
        <p className="mt-6 text-center text-[12.5px] text-muted">
          No account yet?{' '}
          <button type="button" className="font-semibold text-[var(--brand-2)] hover:underline" onClick={() => navigate('/signup')}>
            Request access
          </button>
        </p>
      )}
    </AuthShell>
  )
}

/* ── /signup ────────────────────────────────────────────────────────────────── */

/** Preserve old bookmarks while keeping one canonical sign-in URL. */
export function SignInRedirect() {
  useEffect(() => {
    navigate('/login')
  }, [])
  return <div className="grid min-h-screen place-items-center text-sm text-faint" role="status">Redirecting to sign in…</div>
}

export function SignUpPage() {
  usePageMeta('Get access', 'Request access to the Relapse operator workspace, or try the open demo.')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [org, setOrg] = useState('')
  const [useCase, setUseCase] = useState('')
  const [drafted, setDrafted] = useState(false)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const title = encodeURIComponent(`[Relapse] Access request — ${org || name || 'operator'}`)
    const body = encodeURIComponent(
      `Name: ${name}\nEmail: ${email}\nOrganisation: ${org}\n\nWhat we want to use Relapse for:\n${useCase}`,
    )
    window.open(`${GITHUB_URL}/issues/new?title=${title}&body=${body}`, '_blank', 'noreferrer')
    setDrafted(true)
  }

  return (
    <AuthShell
      eyebrow="Get access"
      title={<>Two ways in: <span className="gradient-text">demo or operator.</span></>}
      lead="Try the console immediately in an isolated demo sandbox, or ask the deployment owner to provision an operator identity for the login-gated workspace."
    >
      <div className="grid gap-4">
        <div className="glass-2 rounded-[26px] p-6 sm:p-7">
          <div className="flex items-center justify-between">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[var(--brand-bg)] text-[var(--brand-2)]">
              <TerminalSquare size={19} />
            </div>
            <Pill tone="ok" dot live>No account needed</Pill>
          </div>
          <h2 className="mt-5 text-xl">Try the open demo</h2>
          <p className="mt-2 text-[13px] leading-6 text-muted">
            Jump straight into an isolated per-visitor sandbox. Run incidents, inspect the memory graph and watch the guard refuse a known-bad fix.
          </p>
          <button type="button" className="btn btn-primary mt-5 w-full justify-center" onClick={() => navigate('/console')}>
            Open the demo console <ArrowUpRight size={14} />
          </button>
        </div>

        <div className="glass-2 rounded-[26px] p-6 sm:p-7">
          <div className="flex items-center justify-between">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[var(--brand-bg)] text-[var(--brand-2)]">
              <KeyRound size={19} />
            </div>
            <Pill tone="brand">Login-gated</Pill>
          </div>
          <h2 className="mt-5 text-xl">Request operator access</h2>
          <p className="mt-2 text-[13px] leading-6 text-muted">
            Operator identities are provisioned by the deployment owner — there is no self-serve registration on a private instance. Draft a request and it opens pre-filled on GitHub.
          </p>

          <form onSubmit={submit} className="mt-5 grid gap-3">
            <label className="block text-[12px] font-semibold text-muted" htmlFor="su-name">
              Name
              <input id="su-name" required value={name} onChange={(e) => setName(e.target.value)} className="input mt-2" placeholder="Your name" />
            </label>
            <label className="block text-[12px] font-semibold text-muted" htmlFor="su-email">
              Work email
              <input id="su-email" required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input mt-2" placeholder="you@company.com" />
            </label>
            <label className="block text-[12px] font-semibold text-muted" htmlFor="su-org">
              Organisation
              <input id="su-org" value={org} onChange={(e) => setOrg(e.target.value)} className="input mt-2" placeholder="Where you work" />
            </label>
            <label className="block text-[12px] font-semibold text-muted" htmlFor="su-use">
              What do you want to use it for?
              <textarea id="su-use" required minLength={10} rows={3} value={useCase} onChange={(e) => setUseCase(e.target.value)} className="input mt-2 resize-y" placeholder="e.g. evaluate version-aware incident memory for our on-call agents" />
            </label>
            <button type="submit" className="btn justify-center">
              <ArrowUpRight size={14} /> Draft the access request
            </button>
            {drafted && (
              <p className="flex items-center gap-2 text-[12px] text-[var(--ok)]">
                <MailCheck size={14} /> A tab opened with your request pre-filled. Review and submit it on GitHub.
              </p>
            )}
          </form>
        </div>

        <div className="rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] p-5">
          <div className="eyebrow">What you get as an operator</div>
          <ul className="mt-3 grid gap-2">
            {['Persistent incident ledger and memory graph', 'Integrity lab, approvals queue and analytics', 'Agent Guard contract and MCP/SDK access'].map((x) => (
              <li key={x} className="flex items-start gap-2 text-[12.5px] leading-6 text-muted">
                <Check size={14} className="mt-1 flex-none text-[var(--ok)]" /> {x}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-center text-[12.5px] text-muted">
          Already have access?{' '}
          <button type="button" className="font-semibold text-[var(--brand-2)] hover:underline" onClick={() => navigate('/login')}>
            Sign in
          </button>{' '}
          <ArrowRight size={12} className="inline align-middle text-[var(--brand-2)]" />
        </p>
      </div>
    </AuthShell>
  )
}
