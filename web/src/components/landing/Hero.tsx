import { useRef, type MouseEvent, type ReactNode } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  BrainCircuit,
  Check,
  CircleX,
  GitBranch,
  Play,
  ReceiptText,
  ShieldCheck,
  TerminalSquare,
} from 'lucide-react'
import { usePrefersReducedMotion } from '../../lib/hooks'
import { Pill } from '../ui/Primitives'

const EVIDENCE = [
  { label: 'restart_pods', detail: 'failed · checkout-api · v2', state: 'BANNED', tone: 'bad' },
  { label: 'raise_pool_size', detail: 'verified · checkout-api · v2', state: 'PROVEN', tone: 'ok' },
  { label: 'kill_long_transactions', detail: 'worked · payments · v1', state: 'STALE', tone: 'warn' },
]

/** A running feed of what the ledger actually stores — shown as a ticker. */
const TICKER = [
  { text: 'restart_pods', meta: 'checkout-api · v2 · failed', tone: 'bad' },
  { text: 'raise_pool_size', meta: 'checkout-api · v2 · verified', tone: 'ok' },
  { text: 'kill_long_transactions', meta: 'payments · v1 · stale on v2', tone: 'warn' },
  { text: 'drain_queue', meta: 'orders · v3 · verified', tone: 'ok' },
  { text: 'flush_cache', meta: 'search · v1 · failed', tone: 'bad' },
  { text: 'scale_replicas', meta: 'gateway · v4 · verified', tone: 'ok' },
  { text: 'rotate_credentials', meta: 'auth · v2 · stale on v3', tone: 'warn' },
  { text: 'backfill_index', meta: 'catalog · v5 · verified', tone: 'ok' },
]

export function Hero({ onConsole, onTour }: { onConsole: () => void; onTour: () => void }) {
  const reduced = usePrefersReducedMotion()
  const sceneRef = useRef<HTMLDivElement>(null)

  /** Pointer-driven tilt. Falls back to a still card under reduced motion. */
  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    if (reduced) return
    const el = sceneRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const px = (e.clientX - r.left) / r.width - 0.5
    const py = (e.clientY - r.top) / r.height - 0.5
    el.style.transform = `rotateX(${(-py * 8).toFixed(2)}deg) rotateY(${(px * 10).toFixed(2)}deg)`
    el.style.setProperty('--mx', `${((px + 0.5) * 100).toFixed(1)}%`)
    el.style.setProperty('--my', `${((py + 0.5) * 100).toFixed(1)}%`)
  }
  const reset = () => {
    const el = sceneRef.current
    if (el) el.style.transform = ''
  }

  return (
    <section className="relative overflow-hidden pb-16 pt-12 sm:pt-16 lg:pt-20">
      {/* Atmosphere */}
      <div className="aurora" aria-hidden="true">
        <span
          className="aurora-blob left-[-6%] top-[-18%] h-[420px] w-[520px]"
          style={{ background: 'radial-gradient(circle, var(--brand-2), transparent 68%)' }}
        />
        <span
          className="aurora-blob right-[2%] top-[-6%] h-[380px] w-[460px]"
          style={{ background: 'radial-gradient(circle, var(--brand-1), transparent 68%)', animationDelay: '-9s' }}
        />
        <span
          className="aurora-blob left-[32%] top-[14%] h-[360px] w-[520px]"
          style={{ background: 'radial-gradient(circle, var(--brand-3), transparent 70%)', animationDelay: '-17s' }}
        />
      </div>
      <div className="grid-bg pointer-events-none absolute inset-x-0 top-0 h-[560px] opacity-60" aria-hidden="true" />

      <div className="wrap-wide relative z-10 grid items-center gap-12 lg:grid-cols-[0.94fr_1.06fr] lg:gap-16">
        <div className="animate-rise">
          <div className="mb-7 flex flex-wrap items-center gap-2">
            <Pill tone="brand" dot>Hindsight-powered incident memory</Pill>
            <span className="eyebrow">SRE / DECISION INTELLIGENCE</span>
          </div>

          <h1 className="balance max-w-[13ch] text-[clamp(42px,6.2vw,78px)] font-semibold leading-[0.98] tracking-[-0.055em]">
            Stop making the <span className="gradient-text">same fix</span> twice.
          </h1>

          <p className="balance mt-7 max-w-[54ch] text-[15.5px] leading-[1.85] text-muted sm:text-[17px]">
            Relapse gives incident-response agents a memory of what actually happened. Failed fixes are blocked, verified fixes
            are reused, and old evidence is checked against the running version before it influences the next decision.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary sheen h-12 px-6" onClick={onTour}>
              <Play size={16} /> Watch the 90-second story <ArrowUpRight size={15} />
            </button>
            <button type="button" className="btn h-12 px-5" onClick={onConsole}>
              <TerminalSquare size={16} /> Open the incident lab <ArrowRight size={15} />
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

        {/* 3D decision-memory scene */}
        <div className="scene relative mx-auto w-full max-w-[662px] animate-rise" style={{ animationDelay: '120ms' }}>
          <div
            className="pointer-events-none absolute -inset-6 rounded-[36px] opacity-70 blur-2xl"
            style={{
              background:
                'linear-gradient(135deg, color-mix(in oklab, var(--brand-2) 20%, transparent), transparent 55%, color-mix(in oklab, var(--brand-1) 16%, transparent))',
            }}
          />

          {/* Floating telemetry badges that live in front of the card. */}
          <span className="tilt-pop pointer-events-none absolute -left-5 top-16 z-20 hidden animate-float md:flex">
            <FloatBadge icon={<ReceiptText size={14} />} title="Audit trail" sub="every decision logged" tone="brand" />
          </span>
          <span
            className="tilt-pop pointer-events-none absolute -right-4 top-[38%] z-20 hidden animate-float md:flex"
            style={{ animationDelay: '-2.4s' }}
          >
            <FloatBadge icon={<ShieldCheck size={14} />} title="v2-scoped" sub="stale fixes excluded" tone="ok" />
          </span>
          <span
            className="tilt-pop-sm pointer-events-none absolute -bottom-5 left-10 z-20 hidden animate-float md:flex"
            style={{ animationDelay: '-4.1s' }}
          >
            <FloatBadge icon={<BrainCircuit size={14} />} title="0 tokens" sub="proven fix reused" tone="warn" />
          </span>

          <div
            ref={sceneRef}
            onMouseMove={onMove}
            onMouseLeave={reset}
            className="tilt spotlight glass-2 edge relative overflow-hidden rounded-[24px]"
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-40 opacity-70" style={{ background: 'radial-gradient(60% 100% at 50% 0%, color-mix(in oklab, var(--brand-2) 18%, transparent), transparent 72%)' }} />
            <div className="relative flex items-center justify-between border-b border-[var(--stroke)] px-5 py-4">
              <div className="flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]">
                  <BrainCircuit size={18} />
                </span>
                <div>
                  <div className="text-[12px] font-semibold">Decision memory</div>
                  <div className="num mt-0.5 text-[10px] text-faint">BANK / SRE-ON-CALL</div>
                </div>
              </div>
              <Pill tone="brand" dot>Policy example</Pill>
            </div>

            <div className="relative p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="eyebrow">RECURRING INCIDENT</div>
                  <div className="mt-1 text-[17px] font-semibold tracking-tight">Database pool exhaustion</div>
                </div>
                <span className="num rounded-lg border border-[var(--stroke-2)] bg-[var(--panel)] px-2.5 py-1.5 text-[11px] text-muted">
                  checkout-api / v2
                </span>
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
                  <div
                    key={item.label}
                    className="flex items-center gap-3 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3 py-3 transition-transform duration-300 hover:translate-x-1"
                  >
                    <span className={item.tone === 'bad' ? 'text-[var(--bad)]' : item.tone === 'ok' ? 'text-[var(--ok)]' : 'text-[var(--warn)]'}>
                      {item.tone === 'bad' ? <CircleX size={16} /> : item.tone === 'ok' ? <Check size={16} /> : <GitBranch size={16} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="num truncate text-[11.5px] font-semibold">{item.label}</div>
                      <div className="mt-0.5 truncate text-[10.5px] text-faint">{item.detail}</div>
                    </div>
                    <span className={item.tone === 'bad' ? 'pill pill-bad' : item.tone === 'ok' ? 'pill pill-ok' : 'pill pill-warn'}>
                      {item.state}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-5 rounded-xl border border-[color-mix(in_oklab,var(--ok)_30%,transparent)] bg-[var(--ok-bg)] p-4">
                <div className="flex items-center gap-2 text-[var(--ok)]">
                  <ShieldCheck size={15} />
                  <span className="num text-[10px] font-bold tracking-[0.12em]">DECISION POLICY APPLIED</span>
                </div>
                <div className="mt-2 text-[13px] font-semibold">Known failed action removed from choices.</div>
                <p className="mt-1 text-[11px] leading-relaxed text-muted">
                  A version-matched proven action can be reused directly. Otherwise, the agent chooses from the remaining allowed actions.
                </p>
              </div>
            </div>
            <div className="relative flex items-center justify-between border-t border-[var(--stroke)] px-5 py-3">
              <span className="num text-[10px] text-faint">RELAPSE / MEMORY-TO-POLICY</span>
              <span className="flex items-center gap-1.5 text-[10px] text-faint">
                <span className="dot" style={{ background: 'var(--ok)' }} /> ILLUSTRATIVE TRACE
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Evidence ledger ticker */}
      <div className="marquee-wrap clip-fade relative z-10 mt-16 border-y border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-1)_55%,transparent)] py-3.5">
        <div className="marquee marquee-slow gap-3">
          {[...TICKER, ...TICKER].map((t, i) => (
            <span key={`${t.text}-${i}`} className="flex items-center gap-2.5 whitespace-nowrap px-3">
              <span
                className="dot"
                style={{ background: t.tone === 'bad' ? 'var(--bad)' : t.tone === 'ok' ? 'var(--ok)' : 'var(--warn)' }}
              />
              <span className="num text-[11.5px] font-semibold text-[var(--fg-2)]">{t.text}</span>
              <span className="text-[11px] text-faint">{t.meta}</span>
            </span>
          ))}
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

function FloatBadge({ icon, title, sub, tone }: { icon: ReactNode; title: string; sub: string; tone: 'ok' | 'warn' | 'brand' }) {
  const color = tone === 'ok' ? 'var(--ok)' : tone === 'warn' ? 'var(--warn)' : 'var(--brand-2)'
  return (
    <span className="glass flex items-center gap-2.5 rounded-2xl px-3 py-2 shadow-[var(--shadow-lg)]">
      <span className="grid h-7 w-7 place-items-center rounded-lg border border-[var(--stroke-2)] bg-[var(--panel-2)]" style={{ color }}>
        {icon}
      </span>
      <span className="leading-tight">
        <span className="block text-[11.5px] font-semibold">{title}</span>
        <span className="block text-[10px] text-faint">{sub}</span>
      </span>
    </span>
  )
}
