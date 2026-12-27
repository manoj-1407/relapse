import { useEffect, useState } from 'react'
import { Activity, BookOpen, GitBranch, Lightbulb, LockKeyhole, LogIn, LogOut, Network, Newspaper, Repeat, ShieldCheck, TerminalSquare } from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../lib/app-context'
import { cn } from '../../lib/format'
import type { Graph, ScenarioRun } from '../../lib/types'
import { DigestSheet } from './DigestSheet'
import { BankInspector, ReflectPanel, TeachPanel } from './Lessons'
import { MemoryGraph } from './MemoryGraph'
import { ScenarioView } from './ScenarioView'
import { Simulator } from './Simulator'
import { Panel, Pill, Segmented } from '../ui/Primitives'
import { SkeletonGraph } from '../ui/Skeleton'

type Tab = 'simulate' | 'scenarios' | 'graph' | 'journal' | 'digest'

const TABS: { value: Tab; label: string; icon: React.ReactNode; title: string }[] = [
  { value: 'simulate', label: 'Live test', icon: <TerminalSquare size={14} />, title: 'Compare the two agent decisions' },
  { value: 'scenarios', label: 'Scenarios', icon: <Repeat size={14} />, title: 'Replay a scripted incident timeline' },
  { value: 'graph', label: 'Memory graph', icon: <Network size={14} />, title: 'Explore retained memories' },
  { value: 'journal', label: 'Learning journal', icon: <BookOpen size={14} />, title: 'Teach and inspect memory' },
  { value: 'digest', label: 'Weekly digest', icon: <Newspaper size={14} />, title: 'Digest and service scorecard from real counters' },
]

export function ConsoleView({ refreshKey, onCommitted }: { refreshKey: number; onCommitted: () => void }) {
  const { config, loading, error } = useApp()
  const [auth, setAuth] = useState<{ configured: boolean; authenticated: boolean; email: string | null } | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [tab, setTab] = useState<Tab>('simulate')
  const [seen, setSeen] = useState<Set<Tab>>(() => new Set<Tab>(['simulate']))

  useEffect(() => {
    let active = true
    api.authSession().then((result) => { if (active) setAuth(result) }).catch(() => { if (active) setAuth({ configured: false, authenticated: false, email: null }) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    setSeen((current) => new Set(current).add(tab))
  }, [tab])

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAuthBusy(true)
    setAuthError('')
    try {
      const result = await api.login(email, password)
      setAuth({ configured: true, authenticated: true, email: result.email })
      setPassword('')
    } catch (cause) {
      setAuthError(cause instanceof Error ? cause.message : 'Sign in failed.')
    } finally {
      setAuthBusy(false)
    }
  }

  const signOut = async () => {
    await api.logout()
    setAuth({ configured: true, authenticated: false, email: null })
  }

  if (!auth) return <div className="mx-auto grid min-h-[55vh] max-w-xl place-items-center"><div className="glass-2 w-full rounded-2xl p-6"><div className="h-2 w-28 animate-pulse rounded bg-[var(--panel-3)]" /><div className="mt-4 h-7 w-3/4 animate-pulse rounded bg-[var(--panel-3)]" /><div className="mt-3 h-3 w-full animate-pulse rounded bg-[var(--panel-3)]" /></div></div>

  if (!auth.authenticated) return <section className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 pb-10">
    <div className="relative overflow-hidden rounded-[28px] border border-[var(--stroke-2)] bg-[var(--panel-2)] p-6 sm:p-9">
      <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-[var(--brand-bg)] blur-3xl" />
      <div className="relative grid gap-8 lg:grid-cols-[1.1fr_.9fr] lg:items-center">
        <div>
          <div className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--brand-bg)] text-[var(--brand-2)]"><ShieldCheck size={18} /></span><span className="eyebrow">RELAPSE / SECURE WORKSPACE</span></div>
          <h1 className="mt-5 max-w-[14ch] text-[clamp(32px,5vw,52px)] font-semibold leading-[1.02] tracking-[-.05em]">Incident memory, with an operator boundary.</h1>
          <p className="mt-4 max-w-[58ch] text-[14px] leading-7 text-muted">The shared public demo is read-only. Sign in to run interactive incidents, teach postmortems, inspect retained memory and manage your operator session.</p>
          <div className="mt-6 flex flex-wrap gap-2"><Pill tone="ok" dot>Public scenario lab available</Pill><Pill tone="brand">Operator access protected</Pill></div>
        </div>
        {auth.configured ? <form onSubmit={signIn} className="glass-2 rounded-2xl p-5 sm:p-6">
          <div className="flex items-center gap-2 text-[var(--brand-2)]"><LockKeyhole size={17} /><span className="text-sm font-semibold text-[var(--fg)]">Operator sign in</span></div>
          <label className="mt-5 block text-xs font-semibold text-muted" htmlFor="operator-email">Email</label>
          <input id="operator-email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-[var(--stroke-2)] bg-[var(--bg-0)] px-3 text-sm outline-none focus:border-[var(--brand-2)]" placeholder="operator@company.com" />
          <label className="mt-4 block text-xs font-semibold text-muted" htmlFor="operator-password">Password</label>
          <input id="operator-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-[var(--stroke-2)] bg-[var(--bg-0)] px-3 text-sm outline-none focus:border-[var(--brand-2)]" placeholder="Enter operator password" />
          {authError && <p role="alert" className="mt-3 text-xs text-[var(--bad)]">{authError}</p>}
          <button className="btn btn-primary mt-5 h-11 w-full justify-center" type="submit" disabled={authBusy}>{authBusy ? 'Authenticating…' : 'Sign in'} <LogIn size={15} /></button>
          <p className="mt-3 text-[10.5px] leading-relaxed text-faint">Access is provisioned by the deployment owner. There is no public self-registration.</p>
        </form> : <div className="glass-2 rounded-2xl p-5 sm:p-6">
          <div className="flex items-center gap-2 text-[var(--warn)]"><LockKeyhole size={17} /><span className="text-sm font-semibold text-[var(--fg)]">Operator access not provisioned</span></div>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">Private incident controls are disabled until the deployment owner configures operator credentials and a signing secret. You can still explore isolated scenario replays below.</p>
          <div className="mt-4 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-3"><div className="eyebrow">PUBLIC MODE</div><div className="mt-1 text-sm font-semibold">Read-only scenario lab</div><p className="mt-1 text-xs text-dim">Each replay uses a fresh scenario memory bank and does not expose the shared operator memory.</p></div>
        </div>}
      </div>
    </div>
    {!auth.configured && <ScenariosTab />}
  </section>

  const reset = async () => {
    try {
      await api.reset()
    } finally {
      onCommitted()
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 pb-8">
      <section className="relative overflow-hidden rounded-[22px] border border-[var(--stroke-2)] bg-[var(--panel-2)] px-5 py-6 sm:px-7 sm:py-7">
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full opacity-50 blur-3xl" style={{ background: 'radial-gradient(circle, color-mix(in oklab,var(--brand-2) 24%,transparent),transparent 68%)' }} />
        <div className="relative flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-[720px]">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone="brand" dot>RELAPSE / OPERATOR WORKSPACE</Pill>
              <span className="num text-[10px] tracking-[0.13em] text-faint">INCIDENT INTELLIGENCE</span>
            </div>
            <h1 className="mt-4 text-[clamp(28px,4vw,42px)] font-semibold leading-[1.04] tracking-[-0.045em]">See what memory changes.</h1>
            <p className="mt-3 max-w-[66ch] text-[13.5px] leading-[1.8] text-muted sm:text-[14px]">
              Run the same incident through a stateless agent and Relapse. Inspect the evidence, compare their decisions, and see when prior outcomes change what the agent is allowed to do.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <StatusItem label="Memory" value={config?.memoryMode === 'hindsight' ? 'Hindsight' : config ? 'Offline' : loading ? 'Checking' : 'Unknown'} tone={config?.memoryMode === 'hindsight' ? 'ok' : 'warn'} />
            <StatusItem label="Model" value={config?.model ?? '—'} />
            <StatusItem label="Persistence" value={config?.database?.online ? 'PostgreSQL' : config?.database?.enabled ? 'DB unavailable' : 'Process-local'} tone={config?.database?.online ? 'ok' : 'warn'} />
            <StatusItem label="Mode" value="Simulation" tone="brand" />
            <button type="button" className="btn btn-sm col-span-2 justify-center sm:col-span-4" onClick={() => void signOut()}><LogOut size={13} /> Sign out</button>
          </div>
        </div>
        {error && <div className="relative mt-4 rounded-xl border border-[var(--stroke-2)] bg-[var(--panel)] px-3 py-2 text-[12px] text-[var(--warn)]">Runtime connection: {error}</div>}
      </section>

      <div className="sticky top-[66px] z-30 -mx-2 flex items-center gap-3 overflow-x-auto border-b border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_90%,transparent)] px-2 py-2 backdrop-blur-xl">
        <Segmented
          className="flex-none"
          options={TABS.map((t) => ({ value: t.value, title: t.title, label: <span className="flex items-center gap-2">{t.icon}<span>{t.label}</span></span> }))}
          value={tab}
          onChange={setTab}
        />
        <span className="ml-auto hidden items-center gap-1.5 whitespace-nowrap pr-2 text-[10.5px] text-faint md:flex"><Activity size={12} /> Controlled incident environment</span>
      </div>

      <div className={cn(tab === 'simulate' ? '' : 'hidden')}>
        <Simulator onCommitted={onCommitted} onReset={reset} />
      </div>
      {seen.has('scenarios') && <div className={cn(tab === 'scenarios' ? '' : 'hidden')}><ScenariosTab /></div>}
      {seen.has('graph') && <div className={cn(tab === 'graph' ? '' : 'hidden')}><GraphTab refreshKey={refreshKey} /></div>}
      {seen.has('journal') && <div className={cn(tab === 'journal' ? '' : 'hidden')}><JournalTab refreshKey={refreshKey} onCommitted={onCommitted} /></div>}
      {seen.has('digest') && <div className={cn(tab === 'digest' ? '' : 'hidden')}><DigestSheet refreshKey={refreshKey} /></div>}
      <div className="flex flex-col gap-2 border-t border-[var(--stroke)] pt-4 text-[10.5px] leading-relaxed text-faint sm:flex-row sm:items-center sm:justify-between">
        <span>Relapse · Hindsight-powered incident memory</span>
        <span>Simulation only · No live infrastructure changes are performed</span>
      </div>
    </div>
  )
}

function StatusItem({ label, value, tone = 'muted' }: { label: string; value: string; tone?: 'ok' | 'warn' | 'brand' | 'muted' }) {
  return <div className="min-w-[100px] rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3 py-2.5"><div className="text-[10px] uppercase tracking-[0.12em] text-faint">{label}</div><div className={cn('mt-1 truncate text-[12px] font-semibold', tone === 'ok' && 'text-[var(--ok)]', tone === 'warn' && 'text-[var(--warn)]', tone === 'brand' && 'text-[var(--brand-2)]')}>{value}</div></div>
}

function ScenariosTab() {
  const { scenarios } = useApp()
  const [id, setId] = useState('')
  const [run, setRun] = useState<ScenarioRun | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { if (!id && scenarios[0]) setId(scenarios[0].id) }, [scenarios, id])

  const execute = async () => {
    if (!id || busy) return
    setBusy(true); setError(null); setRun(null)
    try { setRun(await api.scenario(id)) }
    catch (e: unknown) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }

  return <div className="flex flex-col gap-5">
    <Panel title="Choose an incident timeline" subtitle="Each scenario replays the same sequence against both agents so you can compare how memory changes later decisions." icon={<Repeat size={15} />}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {scenarios.map((s) => <button key={s.id} type="button" onClick={() => setId(s.id)} className={cn('group rounded-xl border p-4 text-left transition-all', id === s.id ? 'border-[color-mix(in_oklab,var(--brand-2)_60%,transparent)] bg-[var(--brand-bg)] shadow-[0_0_0_1px_var(--ring)]' : 'border-[var(--stroke)] bg-[var(--panel)] hover:border-[var(--stroke-2)]')}>
          <div className="flex items-center justify-between gap-2"><span className="text-[13px] font-semibold">{s.name}</span><Pill tone={id === s.id ? 'brand' : 'muted'}>{s.size}</Pill></div>
          <p className="mt-2 text-[12px] leading-relaxed text-dim">{s.tagline}</p>
        </button>)}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--stroke)] pt-4">
        <p className="max-w-[58ch] text-[11.5px] leading-relaxed text-faint">A replay runs the scripted incidents and writes simulated outcomes to the selected memory bank.</p>
        <button type="button" className="btn btn-primary" onClick={() => void execute()} disabled={!id || busy}>{busy ? <Repeat size={14} className="animate-spin" /> : <Repeat size={14} />}{busy ? 'Running scenario…' : 'Run scenario'}</button>
      </div>
    </Panel>
    {error && <Panel className="text-center"><p className="text-[13px] text-[var(--bad)]">{error}</p></Panel>}
    {run && <ScenarioView run={run} detailed />}
    {!run && !busy && !error && <Panel title="Ready when you are" subtitle="Select a scenario above to inspect how the two agents behave over time." icon={<GitBranch size={15} />} />}
  </div>
}

function GraphTab({ refreshKey }: { refreshKey: number }) {
  const [graph, setGraph] = useState<Graph | null>(null)
  useEffect(() => {
    let alive = true
    api.graph().then((g) => { if (alive) setGraph(g) }).catch(() => { if (alive) setGraph({ nodes: [], links: [] }) })
    return () => { alive = false }
  }, [refreshKey])
  if (!graph) return <Panel title="Memory graph" subtitle="Services, failure signatures and remediation outcomes retained by the memory system." icon={<Network size={15} />} bodyClassName="px-3 pb-3 pt-0"><SkeletonGraph height={520} /></Panel>
  return <MemoryGraph graph={graph} />
}

function JournalTab({ refreshKey, onCommitted }: { refreshKey: number; onCommitted: () => void }) {
  return <div className="flex flex-col gap-5">
    <div className="grid gap-5 xl:grid-cols-2"><ReflectPanel refreshKey={refreshKey} /><TeachPanel onTaught={onCommitted} /></div>
    <Panel title="The memory lifecycle" subtitle="Four Hindsight operations give the agent a way to store, retrieve and consolidate experience." icon={<Lightbulb size={15} />}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Lifecycle title="createBank()" body="Creates the SRE memory bank that holds incident experience." />
        <Lifecycle title="retain()" body="Stores observed outcomes and operator postmortem notes." />
        <Lifecycle title="recall()" body="Retrieves relevant experience before a new decision." />
        <Lifecycle title="reflect()" body="Consolidates recurring patterns into lessons for operators." />
      </div>
    </Panel>
    <BankInspector refreshKey={refreshKey} />
  </div>
}

function Lifecycle({ title, body }: { title: string; body: string }) {
  return <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4"><div className="num text-[12px] font-semibold text-[var(--brand-2)]">{title}</div><p className="mt-2 text-[12px] leading-relaxed text-muted">{body}</p></div>
}
