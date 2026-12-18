import { PhysicsField } from './PhysicsField'

/** Fixed, layered backdrop: gradient wash, grid, physics field, and glow auras. */
export function Background() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <div
        className="absolute inset-0"
        style={{ background: 'radial-gradient(120% 80% at 50% -10%, var(--bg-2) 0%, var(--bg-1) 42%, var(--bg-0) 100%)' }}
      />
      <div className="grid-bg absolute inset-0 opacity-80" />

      <PhysicsField className="absolute inset-0 h-full w-full" />

      <div
        className="aura animate-float h-[520px] w-[520px]"
        style={{ left: '-8%', top: '-14%', background: 'radial-gradient(circle, var(--brand-2), transparent 68%)' }}
      />
      <div
        className="aura h-[460px] w-[460px] animate-float"
        style={{ right: '-10%', top: '6%', background: 'radial-gradient(circle, var(--brand-1), transparent 68%)', animationDelay: '-2.4s' }}
      />
      <div
        className="aura h-[420px] w-[420px] animate-float"
        style={{ left: '34%', bottom: '-18%', background: 'radial-gradient(circle, var(--brand-3), transparent 70%)', animationDelay: '-4.1s' }}
      />

      <div
        className="absolute inset-0"
        style={{ background: 'linear-gradient(180deg, transparent 0%, transparent 62%, var(--bg-0) 100%)' }}
      />
    </div>
  )
}
