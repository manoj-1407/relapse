export function Background() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <div className="absolute inset-0" style={{ background: 'radial-gradient(100% 70% at 50% -20%, var(--bg-2) 0%, var(--bg-1) 48%, var(--bg-0) 100%)' }} />
      <div className="grid-bg absolute inset-0 opacity-50" />
      <div className="aura absolute -left-48 -top-48 h-[520px] w-[520px]" style={{ background: 'radial-gradient(circle, color-mix(in oklab, var(--brand-2) 18%, transparent), transparent 70%)' }} />
      <div className="aura absolute -right-52 top-40 h-[480px] w-[480px]" style={{ background: 'radial-gradient(circle, color-mix(in oklab, var(--brand-1) 12%, transparent), transparent 70%)' }} />
      <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, transparent 0%, transparent 72%, var(--bg-0) 100%)' }} />
    </div>
  )
}
