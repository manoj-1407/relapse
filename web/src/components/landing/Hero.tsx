import type { ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, BrainCircuit, Check, CircleX, GitBranch, ShieldCheck, TerminalSquare } from 'lucide-react'
import { Pill } from '../ui/Primitives'

const EVIDENCE = [
  { label: 'restart_pods', detail: 'failed · checkout-api · v2', state: 'BANNED', tone: 'bad' },
  { label: 'raise_pool_size', detail: 'verified · checkout-api · v2', state: 'PROVEN', tone: 'ok' },
  { label: 'kill_long_transactions', detail: 'worked · payments · v1', state: 'STALE', tone: 'warn' },
]

export function Hero({ onConsole, onScroll }: { onConsole: () => void; onScroll: (id: string) => void }) {
  return (
    <section className="relative overflow-hidden pb-16 pt-14 sm:pb-20 sm:pt-20 lg:pt-24">
      <div className="pointer-events-none absolute left-1/2 top-0 h-[520px] w-[900px] -translate-x-1/2 rounded-full opacity-30 blur-3xl" style={{ background: 'radial-gradient(ellipse, color-mix(in oklab, var(--brand-2) 22%, transparent), transparent 68%)' }} />
      <div className="wrap-wide relative grid items-center gap-12 lg:grid-cols-[0.92fr_1.08fr] lg:gap-16">
        <div className="animate-rise">
          <div className="mb-7 flex flex-wrap items-center gap-2">
            <Pill tone="brand" dot>Hindsight-powered incident memory</Pill>
            <span className="eyebrow">SRE / DECISION INTELLIGENCE</span>
          </div>

          <h1 className="balance max-w-[13ch] text-[clamp(42px,6.2vw,76px)] font-semibold leading-[0.99] tracking-[-0.055em]">
            Stop making the <span className="gradient-text">same fix</span> twice.
          </h1>

          <p className="balance mt-7 max-w-[54ch] text-[15.5px] leading-[1.85] text-muted sm:text-[17px]">
            Relapse gives incident-response agents a memory of what actually happened. Failed fixes are blocked, verified fixes are reused, and old evidence is checked against the running version before it influences the next decision.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary h-12 px-5" onClick={onConsole}>
              <TerminalSquare size={16} /> Open operator console <ArrowUpRight size={15} />
            </button>
            <button type="button" className="btn h-12 px-5" onClick={() => onScroll('how')}>
              Explore the decision loop <ArrowRight size={15} />
            </button>
          </div>

          <div className="mt-10 grid max-w-[560px] grid-cols-3 border-y border-[var(--stroke-2)] py-4">
            <div className="pr-3">
              <div className="num text-[22px] font-semibold tracking-tight">04</div>
              <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.13em] text-faint">Evidence states</div>
            </div>
            <div className="border-l border-[var(--stroke)] px-4">
              <div className="num text-[22px] font-semibold tracking-tight">0</div>
              <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.13em] text-faint">LLM calls for proven reuse</div>
            </div>
            <div className="border-l border-[var(--stroke)] pl-4">
              <div className="num text-[22px] font-semibold tracking-tight">1</div>
              <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.13em] text-faint">Closed learning loop</div>
            </div>
          </div>
          <p className="mt-3 text-[10.5px] text-faint">Controlled incident simulation · No live infrastructure changes</p>
        </div>

        <div className="relative mx-auto w-full max-w-[650px] animate-rise" style={{ animationDelay: '120ms' }}>
          <div className="absolute -inset-5 rounded-[32px] opacity-60 blur-2xl" style={{ background: 'linear-gradient(135deg, color-mix(in oklab, var(--brand-2) 18%, transparent), transparent 55%, color-mix(in oklab, var(--brand-1) 14%, transparent))' }} />
          <div className="glass-2 relative overflow-hidden rounded-[22px]">
            <div className="flex items-center justify-between border-b border-[var(--stroke)] px-5 py-4">
              <div className="flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]"><BrainCircuit size={18} /></span>
                <div>
                  <div className="text-[12px] font-semibold">Decision memory</div>
                  <div className="num mt-0.5 text-[10px] text-faint">BANK / SRE-ON-CALL</div>
                </div>
              </div>
              <Pill tone="brand" dot>Policy example</Pill>
            </div>

            <div className="p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="eyebrow">RECURRING INCIDENT</div>
                  <div className="mt-1 text-[17px] font-semibold tracking-tight">Database pool exhaustion</div>
                </div>
                <span className="rounded-lg border border-[var(--stroke-2)] bg-[var(--panel)] px-2.5 py-1.5 num text-[11px] text-muted">checkout-api / v2</span>
              </div>

              <div className="my-6 grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-2">
                <FlowStep icon={<TerminalSquare size={15} />} label="Incident" />
                <ArrowRight size={14} className="text-faint" />
                <FlowStep icon={<BrainCircuit size={15} />} label="Recall" active />
                <ArrowRight size={14} className="text-faint" />
                <FlowStep icon={<ShieldCheck size={15} />} label="Policy" />
              </div>

              <div className="mb-3 flex items-center justify-between">
                <span className="eyebrow">RECALLED EVIDENCE</span>
                <span className="num text-[10px] text-faint">3 EXAMPLE RECORDS</span>
              </div>
              <div className="space-y-2">
                {EVIDENCE.map((item) => (
                  <div key={item.label} className="flex items-center gap-3 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3 py-3">
                    <span className={item.tone === 'bad' ? 'text-[var(--bad)]' : item.tone === 'ok' ? 'text-[var(--ok)]' : 'text-[var(--warn)]'}>
                      {item.tone === 'bad' ? <CircleX size={16} /> : item.tone === 'ok' ? <Check size={16} /> : <GitBranch size={16} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="num truncate text-[11.5px] font-semibold">{item.label}</div>
                      <div className="mt-0.5 truncate text-[10.5px] text-faint">{item.detail}</div>
                    </div>
                    <span className={item.tone === 'bad' ? 'pill pill-bad' : item.tone === 'ok' ? 'pill pill-ok' : 'pill pill-warn'}>{item.state}</span>
                  </div>
                ))}
              </div>

              <div className="mt-5 rounded-xl border border-[color-mix(in_oklab,var(--ok)_30%,transparent)] bg-[var(--ok-bg)] p-4">
                <div className="flex items-center gap-2 text-[var(--ok)]">
                  <ShieldCheck size={15} />
                  <span className="num text-[10px] font-bold tracking-[0.12em]">DECISION POLICY APPLIED</span>
                </div>
                <div className="mt-2 text-[13px] font-semibold">Known failed action removed from choices.</div>
                <p className="mt-1 text-[11px] leading-relaxed text-muted">A version-matched proven action can be reused directly. Otherwise, the agent chooses from the remaining allowed actions.</p>
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--stroke)] px-5 py-3">
              <span className="num text-[10px] text-faint">RELAPSE / MEMORY-TO-POLICY</span>
              <span className="flex items-center gap-1.5 text-[10px] text-faint"><span className="dot" style={{ background: 'var(--ok)' }} /> ILLUSTRATIVE TRACE</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function FlowStep({ icon, label, active = false }: { icon: ReactNode; label: string; active?: boolean }) {
  return (
    <div className={active ? 'flex min-w-0 flex-col items-center gap-1.5 text-[var(--brand-2)]' : 'flex min-w-0 flex-col items-center gap-1.5 text-muted'}>
      <span className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)]">{icon}</span>
      <span className="text-[10px] font-semibold">{label}</span>
    </div>
  )
}
