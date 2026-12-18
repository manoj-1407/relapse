import { useEffect, useRef } from 'react'
import { ArrowRight, Brain, Play, Sparkles } from 'lucide-react'
import { usePrefersReducedMotion } from '../../lib/hooks'
import { Pill } from '../ui/Primitives'

const CHIPS: { label: string; ok: boolean }[] = [
  { label: 'raise_pool_size', ok: true },
  { label: 'restart_pods', ok: false },
  { label: 'kill_long_transactions', ok: true },
  { label: 'rollback_deploy', ok: false },
  { label: 'warm_cache', ok: true },
  { label: 'rotate_cert', ok: true },
  { label: 'add_pgbouncer', ok: true },
  { label: 'restart_pods', ok: false },
]

const MEMO = [
  { text: 'raise_pool_size worked on checkout-api v1', tone: 'ok' as const },
  { text: 'restart_pods failed on edge-gateway v2', tone: 'bad' as const },
  { text: 'kill_long_transactions worked on payments v2', tone: 'brand' as const },
]

export function Hero({ onConsole, onScroll }: { onConsole: () => void; onScroll: (id: string) => void }) {
  return (
    <section className="relative overflow-hidden pt-14 pb-10 sm:pt-20">
      <div className="wrap-wide grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr]">
        {/* Copy */}
        <div className="animate-rise">
          <Pill tone="brand" dot className="mb-6">
            <Sparkles size={12} /> Hindsight memory · Band AI · SRE on-call
          </Pill>

          <h1 className="balance max-w-[19ch] text-[clamp(38px,5.4vw,66px)] font-semibold leading-[1.02] tracking-[-0.035em]">
            The on-call agent that <span className="gradient-text animate-gradient">remembers</span> which fixes failed.
          </h1>

          <p className="balance mt-6 max-w-[56ch] text-[16px] leading-relaxed text-muted">
            Every SRE team has the same scar: the same incident, the same wrong fix, the same 3&nbsp;a.m. page. Relapse gives
            your on-call agent a <span className="font-medium text-[var(--fg)]">longitudinal memory</span> — it records what
            actually happened, refuses to repeat a fix that already failed on that service and version, reuses the fix that
            worked, and hands that knowledge to every other service for free.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary" onClick={onConsole}>
              <Play size={15} /> Open the live console
            </button>
            <button type="button" className="btn" onClick={() => onScroll('demo')}>
              See the learning curve <ArrowRight size={15} />
            </button>
          </div>

          <div className="mt-9 flex flex-wrap gap-x-8 gap-y-4">
            <MiniStat value="−57%" label="less MTTR on the same 20 incidents" />
            <MiniStat value="0 tokens" label="to reuse a proven fix from memory" />
            <MiniStat value="4 verbs" label="retain · recall · reflect · bank" />
          </div>
        </div>

        {/* 3D memory core */}
        <MemoryCore />
      </div>
    </section>
  )
}

function MiniStat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <div className="num text-[20px] font-semibold tracking-tight gradient-text">{value}</div>
      <div className="mt-0.5 max-w-[22ch] text-[11.5px] leading-snug text-faint">{label}</div>
    </div>
  )
}

function MemoryCore() {
  const stage = useRef<HTMLDivElement | null>(null)
  const reduced = usePrefersReducedMotion()

  // Cursor-driven parallax, applied straight to the DOM node so following the
  // pointer never re-renders the hero.
  useEffect(() => {
    if (reduced) return
    const el = stage.current
    if (!el) return
    let raf = 0
    let tx = 0
    let ty = 0
    const flush = () => {
      raf = 0
      el.style.transform = `rotateX(${-ty * 8}deg) rotateY(${tx * 14}deg)`
    }
    const on = (e: PointerEvent) => {
      tx = (e.clientX / window.innerWidth) * 2 - 1
      ty = (e.clientY / window.innerHeight) * 2 - 1
      if (!raf) raf = requestAnimationFrame(flush)
    }
    window.addEventListener('pointermove', on, { passive: true })
    return () => {
      window.removeEventListener('pointermove', on)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [reduced])

  return (
    <div className="relative grid place-items-center" style={{ perspective: '1200px' }}>
      {/* ambient glow */}
      <div
        className="pointer-events-none absolute h-[360px] w-[360px] rounded-full"
        style={{ background: 'radial-gradient(circle, color-mix(in oklab, var(--brand-2) 34%, transparent), transparent 68%)', filter: 'blur(30px)' }}
      />

      <div
        ref={stage}
        className="relative grid h-[420px] w-full max-w-[460px] place-items-center"
        style={{ transformStyle: 'preserve-3d', transition: 'transform .3s ease-out', willChange: 'transform' }}
      >
        {/* tilted orbit rings */}
        {[
          { size: 300, rot: 74, dur: 22, opacity: 0.55 },
          { size: 232, rot: 68, dur: 15, opacity: 0.4 },
          { size: 158, rot: 80, dur: 30, opacity: 0.3 },
        ].map((r, i) => (
          <div
            key={i}
            className="absolute rounded-full border"
            style={{
              width: r.size,
              height: r.size,
              borderColor: `color-mix(in oklab, var(--brand-${(i % 3) + 1}) ${r.opacity * 100}%, transparent)`,
              transform: `rotateX(${r.rot}deg) rotateZ(${i * 22}deg)`,
              animation: `spin-slow ${r.dur}s linear infinite`,
              boxShadow: '0 0 40px -12px color-mix(in oklab, var(--brand-2) 45%, transparent)',
            }}
          />
        ))}

        {/* rotating 3D chip carousel */}
        <div
          className="absolute"
          style={{ transformStyle: 'preserve-3d', animation: 'spin-slow 34s linear infinite' }}
        >
          {CHIPS.map((chip, i) => {
            const angle = (i * 360) / CHIPS.length
            return (
              <div
                key={`${chip.label}-${i}`}
                className="absolute left-1/2 top-1/2"
                style={{ transform: `translate(-50%,-50%) rotateY(${angle}deg) translateZ(196px)` }}
              >
                <span
                  className="num whitespace-nowrap rounded-full border px-2.5 py-[3px] text-[10.5px] font-medium backdrop-blur"
                  style={{
                    borderColor: chip.ok ? 'color-mix(in oklab, var(--ok) 45%, transparent)' : 'color-mix(in oklab, var(--bad) 45%, transparent)',
                    background: chip.ok ? 'var(--ok-bg)' : 'var(--bad-bg)',
                    color: chip.ok ? 'var(--ok)' : 'var(--bad)',
                    transform: `rotateY(${-angle}deg)`,
                  }}
                >
                  {chip.ok ? '✓' : '✗'} {chip.label}
                </span>
              </div>
            )
          })}
        </div>

        {/* core orb */}
        <div
          className="glass-2 relative z-10 grid h-[150px] w-[150px] place-items-center rounded-full text-center"
          style={{ transform: 'translateZ(46px)', boxShadow: '0 0 60px -10px color-mix(in oklab, var(--brand-2) 60%, transparent)' }}
        >
          <div className="absolute inset-2 animate-spin-slow rounded-full border border-dashed border-[var(--stroke-2)]" />
          <div className="relative">
            <Brain size={22} className="mx-auto mb-1 text-[var(--brand-2)]" />
            <div className="num text-[10px] font-semibold tracking-[0.2em] text-dim">HINDSIGHT</div>
            <div className="mt-1 text-[11px] font-semibold">Memory bank</div>
          </div>
        </div>
      </div>

      {/* floating memory cards */}
      <div className="pointer-events-none absolute inset-0 hidden sm:block" style={{ transformStyle: 'preserve-3d' }}>
        {MEMO.map((m, i) => {
          const pos = [
            { left: '2%', top: '12%' },
            { right: '0%', top: '38%' },
            { left: '8%', bottom: '6%' },
          ][i]
          return (
            <div
              key={m.text}
              className="glass animate-float absolute max-w-[230px] px-3 py-2 text-[11px] leading-snug"
              style={{
                ...pos,
                borderRadius: 14,
                animationDelay: `${i * -1.7}s`,
                borderColor:
                  m.tone === 'ok'
                    ? 'color-mix(in oklab, var(--ok) 32%, transparent)'
                    : m.tone === 'bad'
                      ? 'color-mix(in oklab, var(--bad) 32%, transparent)'
                      : 'color-mix(in oklab, var(--brand-2) 32%, transparent)',
              }}
            >
              <span className="num text-[10px] text-faint">{m.tone === 'ok' ? 'RETAIN · worked' : m.tone === 'bad' ? 'RETAIN · failed' : 'RECALL · transfer'}</span>
              <div className="mt-0.5 text-[11.5px] text-muted">{m.text}</div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
