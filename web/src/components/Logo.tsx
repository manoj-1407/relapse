export function Logo({ size = 30, withText = true }: { size?: number; withText?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <svg width={size} height={size} viewBox="0 0 64 64" className="flex-none">
        <defs>
          <linearGradient id="logo-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--brand-1)" />
            <stop offset="0.55" stopColor="var(--brand-2)" />
            <stop offset="1" stopColor="var(--brand-3)" />
          </linearGradient>
        </defs>
        <g className="animate-spin-slow" style={{ transformOrigin: '32px 32px' }}>
          <path d="M32 8a24 24 0 1 0 0 48" fill="none" stroke="url(#logo-g)" strokeWidth="4.6" strokeLinecap="round" />
          <path d="M32 19a13 13 0 1 1 0 26" fill="none" stroke="url(#logo-g)" strokeWidth="4.6" strokeLinecap="round" opacity="0.6" />
        </g>
        <circle cx="32" cy="32" r="4.6" fill="url(#logo-g)" />
      </svg>
      {withText && (
        <span className="flex flex-col leading-none">
          <span className="text-[15.5px] font-semibold tracking-tight" style={{ fontFamily: 'var(--font-display)' }}>
            Relapse
          </span>
        </span>
      )}
    </span>
  )
}
