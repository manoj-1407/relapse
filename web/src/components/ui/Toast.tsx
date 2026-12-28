import { useEffect, useState } from 'react'
import { Check, Info, TriangleExclamationPoint, X } from 'lucide-react'

export type ToastTone = 'ok' | 'warn' | 'bad' | 'info'

interface ToastItem {
  id: number
  message: string
  detail?: string
  tone: ToastTone
}

type Listener = (item: ToastItem) => void
const listeners = new Set<Listener>()
let nextId = 1

/**
 * Fire a transient confirmation. Retain and recall are the two moments an
 * operator has to be able to trust, so this reports the outcome and how long
 * the round trip actually took.
 */
export function toast(message: string, options: { tone?: ToastTone; detail?: string } = {}): void {
  const item: ToastItem = { id: nextId++, message, detail: options.detail, tone: options.tone ?? 'ok' }
  for (const listener of listeners) listener(item)
}

const TONE_ICON = { ok: Check, warn: TriangleExclamationPoint, bad: TriangleExclamationPoint, info: Info } as const
const TONE_COLOR: Record<ToastTone, string> = {
  ok: 'var(--ok)',
  warn: 'var(--warn)',
  bad: 'var(--bad)',
  info: 'var(--info)',
}

/** Mount once (in App). The container is the polite live region that announces toasts. */
export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([])
  useEffect(() => {
    const listener: Listener = (item) => {
      setItems((current) => [...current, item].slice(-4))
      window.setTimeout(() => setItems((current) => current.filter((entry) => entry.id !== item.id)), 5000)
    }
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }, [])

  const dismiss = (id: number) => setItems((current) => current.filter((entry) => entry.id !== id))

  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(92vw,340px)] flex-col gap-2"
      role="status"
      aria-live="polite"
    >
      {items.map((item) => {
        const Icon = TONE_ICON[item.tone]
        return (
          <div
            key={item.id}
            className="pointer-events-auto flex items-start gap-3 rounded-xl border border-[var(--stroke-2)] bg-[var(--panel)] px-4 py-3 shadow-[var(--shadow-lg)] backdrop-blur-xl"
          >
            <Icon size={15} className="mt-0.5 flex-none" style={{ color: TONE_COLOR[item.tone] }} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-medium leading-snug">{item.message}</div>
              {item.detail && <div className="num mt-0.5 text-[11px] text-faint">{item.detail}</div>}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Dismiss notification"
              className="flex-none text-faint transition-colors hover:text-[var(--fg)]"
            >
              <X size={13} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
