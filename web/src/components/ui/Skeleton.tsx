import { cn } from '../../lib/format'

const widths = ['100%', '92%', '78%', '85%', '60%', '70%', '88%']

export function SkeletonLine({ w = '100%', h = 12, className }: { w?: string | number; h?: number; className?: string }) {
  return <div className={cn('skeleton', className)} style={{ width: w, height: h }} />
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {Array.from({ length: lines }, (_, i) => (
        <SkeletonLine key={i} w={widths[i % widths.length]} h={11} />
      ))}
    </div>
  )
}

export function SkeletonCard({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn('glass p-5', className)}>
      <div className="mb-4 flex items-center gap-3">
        <SkeletonLine w={34} h={34} className="rounded-[10px]" />
        <div className="flex-1">
          <SkeletonLine w="45%" h={13} />
        </div>
      </div>
      <SkeletonText lines={lines} />
    </div>
  )
}

/** A row of shimmering bars standing in for a not-yet-loaded chart. */
export function SkeletonChart({ bars = 24, height = 160, className }: { bars?: number; height?: number; className?: string }) {
  return (
    <div className={cn('flex items-end gap-1.5', className)} style={{ height }}>
      {Array.from({ length: bars }, (_, i) => (
        <div
          key={i}
          className="skeleton flex-1 rounded-t-[4px]"
          style={{ height: `${28 + ((i * 37) % 64)}%` }}
        />
      ))}
    </div>
  )
}

export function SkeletonGraph({ height = 340, className }: { height?: number; className?: string }) {
  return (
    <div className={cn('relative grid place-items-center overflow-hidden', className)} style={{ height }}>
      <div className="absolute h-[210px] w-[210px] animate-spin-slow rounded-full border border-dashed border-[var(--stroke-2)]" />
      <div className="absolute h-[130px] w-[130px] animate-spin-slow rounded-full border border-dashed border-[var(--stroke-2)]" style={{ animationDirection: 'reverse' }} />
      <div className="absolute h-[54px] w-[54px] rounded-full bg-[var(--panel-3)]" />
    </div>
  )
}
