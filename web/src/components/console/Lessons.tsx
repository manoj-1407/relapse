import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, GraduationCap, Lightbulb, Mic, RefreshCw, Send, Sparkles } from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../lib/app-context'
import { cn, relTime } from '../../lib/format'
import type { Lessons, MemorySnapshot } from '../../lib/types'
import { Panel, Pill } from '../ui/Primitives'
import { SkeletonText } from '../ui/Skeleton'

/* ── Reflect ───────────────────────────────────────────────────────────────── */
export function ReflectPanel({ refreshKey = 0, onRefreshed }: { refreshKey?: number; onRefreshed?: () => void }) {
  const [lesson, setLesson] = useState<Lessons | null>(null)
  const [busy, setBusy] = useState(false)

  const reflect = useCallback(async () => {
    setBusy(true)
    try {
      setLesson(await api.lessons())
      onRefreshed?.()
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'reflection failed'
      setLesson({ text: '', basedOn: [], error: message })
    } finally {
      setBusy(false)
    }
  }, [onRefreshed])

  useEffect(() => {
    void reflect()
  }, [reflect, refreshKey])

  return (
    <Panel
      title="Ask the agent what it has learned"
      subtitle="Calls Hindsight reflect() — it reasons over the retained outcomes rather than running a query."
      icon={<Lightbulb size={15} />}
      beam
      actions={
        <button type="button" className="btn btn-sm" onClick={reflect} disabled={busy}>
          <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> Reflect
        </button>
      }
    >
      {busy && !lesson ? (
        <SkeletonText lines={4} />
      ) : (
        <blockquote className="relative rounded-[14px] border border-[color-mix(in_oklab,var(--brand-2)_26%,transparent)] bg-[color-mix(in_oklab,var(--brand-2)_8%,transparent)] p-4">
          <Sparkles size={14} className="mb-2 text-[var(--brand-2)]" />
          <p className="text-[13.5px] leading-relaxed">{lesson?.text || 'No reflection available yet — fire an incident first.'}</p>
        </blockquote>
      )}
      {lesson?.error && <p className="mt-3 text-[12px] text-[var(--warn)]">{lesson.error}</p>}
      {lesson?.basedOn && lesson.basedOn.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 text-[11px] uppercase tracking-wider text-faint">
            Grounded in {lesson.basedOn.length} memor{lesson.basedOn.length === 1 ? 'y' : 'ies'}
          </div>
          <div className="flex max-h-[190px] flex-col gap-1.5 overflow-y-auto pr-1">
            {lesson.basedOn.map((b, i) => (
              <div key={i} className="rounded-[10px] border border-[var(--stroke)] bg-[var(--panel)] px-3 py-1.5 text-[11.5px] text-muted">
                {b}
              </div>
            ))}
          </div>
        </div>
      )}
    </Panel>
  )
}

/* ── Teach ─────────────────────────────────────────────────────────────────── */

/**
 * Minimal typings for the Web Speech API. `SpeechRecognition` is not in the
 * standard DOM lib, so we declare only the surface we use.
 */
interface SpeechResultAlternative {
  transcript: string
}
interface SpeechResult {
  readonly isFinal: boolean
  readonly length: number
  [index: number]: SpeechResultAlternative
}
interface SpeechResultList {
  readonly length: number
  [index: number]: SpeechResult
}
interface SpeechRecognitionEventLike {
  resultIndex: number
  results: SpeechResultList
}
interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike

/** The browser's speech recognizer, or null where the API is absent. */
function speechRecognitionCtor(): SpeechRecognitionCtor | null {
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

export function TeachPanel({ onTaught }: { onTaught: () => void }) {
  const { catalog } = useApp()
  const services = catalog?.services.map((s) => s.id) ?? []
  const [serviceId, setServiceId] = useState(services[0] ?? 'checkout-api')
  const [text, setText] = useState('')
  const [status, setStatus] = useState<'idle' | 'sending' | 'ok' | 'error'>('idle')
  const [redacted, setRedacted] = useState(0)
  const [listening, setListening] = useState(false)
  const [dictationNote, setDictationNote] = useState<string | null>(null)
  const [canDictate] = useState(() => speechRecognitionCtor() !== null)
  const recognition = useRef<SpeechRecognitionLike | null>(null)

  useEffect(() => {
    if (services.length && !services.includes(serviceId)) setServiceId(services[0]!)
  }, [services, serviceId])

  // Stop any active recognizer when the panel unmounts.
  useEffect(() => () => recognition.current?.abort(), [])

  const toggleDictation = () => {
    if (recognition.current) {
      recognition.current.stop()
      return
    }
    const Ctor = speechRecognitionCtor()
    if (!Ctor) {
      setDictationNote("This browser has no speech recognition. Type the note instead — it takes the same path.")
      return
    }
    try {
      const engine = new Ctor()
      engine.lang = navigator.language || 'en-US'
      engine.continuous = true
      engine.interimResults = false
      engine.onresult = (event) => {
        let said = ''
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i]
          if (result?.isFinal) said += result[0]?.transcript ?? ''
        }
        const cleaned = said.trim()
        if (cleaned) setText((current) => `${current ? `${current} ` : ''}${cleaned}`.slice(0, 4000))
      }
      engine.onerror = (event) => {
        setDictationNote(event.error === 'not-allowed' ? 'Microphone permission was blocked.' : `Dictation stopped (${event.error}).`)
        recognition.current = null
        setListening(false)
      }
      engine.onend = () => {
        recognition.current = null
        setListening(false)
      }
      recognition.current = engine
      setDictationNote(null)
      setListening(true)
      engine.start()
    } catch {
      setDictationNote('Could not start dictation in this browser.')
      recognition.current = null
      setListening(false)
    }
  }

  const submit = async () => {
    if (text.trim().length < 8) return
    setStatus('sending')
    try {
      const res = await api.postmortem({ serviceId, text: text.trim() })
      setRedacted(res.redacted ?? 0)
      setStatus('ok')
      setText('')
      onTaught()
    } catch {
      setStatus('error')
    }
  }

  return (
    <Panel
      title="Teach a postmortem note"
      subtitle="Write a lesson in plain language. It is retained to the bank and recalled on future incidents."
      icon={<GraduationCap size={15} />}
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select className="select" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            {services.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <span className="text-[11.5px] text-faint">Scoped to this service.</span>
          <button
            type="button"
            className={cn('btn btn-sm ml-auto', listening && 'btn-primary')}
            onClick={toggleDictation}
            disabled={!canDictate}
            title={canDictate ? 'Dictate the note with your voice' : 'Speech recognition is not available in this browser'}
          >
            <Mic size={13} className={listening ? 'animate-pulse' : ''} /> {listening ? 'Stop dictation' : 'Dictate'}
          </button>
        </div>
        <textarea
          maxLength={4000}
          className="input min-h-[92px] resize-y"
          placeholder="e.g. Raising the pool size above 40 starves the analytics replicas — kill long transactions first."
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {(dictationNote || (!canDictate && !listening)) && (
          <p className="text-[11.5px] text-faint">
            {dictationNote ?? "Speech recognition isn't available in this browser — type the note instead."}
          </p>
        )}
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11.5px] text-faint">
            {status === 'ok'
              ? redacted > 0
                ? `Retained. ${redacted} secret${redacted === 1 ? '' : 's'} redacted before storage.`
                : 'Retained. The agent will recall this next time.'
              : status === 'error'
                ? 'Could not reach the API.'
                : `${text.trim().length} chars · minimum 8`}
          </span>
          <button type="button" className="btn btn-primary btn-sm" onClick={submit} disabled={text.trim().length < 8 || status === 'sending'}>
            <Send size={13} /> {status === 'sending' ? 'Retaining…' : 'Retain note'}
          </button>
        </div>
        <p className="text-[11px] leading-relaxed text-faint">
          Dictation only fills this box. The note is still redacted and stored as an unverified assertion, so the guard never treats it as proven.
        </p>
      </div>
    </Panel>
  )
}

/* ── Bank inspector ────────────────────────────────────────────────────────── */
export function BankInspector({ refreshKey = 0 }: { refreshKey?: number }) {
  const [snap, setSnap] = useState<MemorySnapshot | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const memoryRows = snap?.memories.filter((row) => row.kind === 'outcome') ?? []
  const rows = memoryRows.length ? memoryRows : snap?.ledger ?? []

  const load = useCallback(async () => {
    setBusy(true)
    try {
      setSnap(await api.memory())
      setLoadError(null)
    } catch (e: unknown) {
      setLoadError(e instanceof Error ? e.message : 'Could not load the memory bank.')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  return (
    <Panel
      title="Memory bank inspector"
      subtitle={snap ? `Bank ${snap.bank} · ${rows.length} retained outcomes` : 'Reading bank…'}
      icon={<BookOpen size={15} />}
      actions={
        <div className="flex items-center gap-2">
          {snap && <Pill tone={snap.mode === 'hindsight' ? 'ok' : 'warn'}>{snap.mode}</Pill>}
          <button type="button" aria-label="Refresh memory bank" className="btn btn-sm btn-ghost" onClick={load} disabled={busy}>
            <RefreshCw size={13} className={busy ? 'animate-spin' : ''} />
          </button>
        </div>
      }
    >
      {!snap && loadError ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-[12.5px] text-[var(--warn)]">{loadError}</p>
          <button type="button" className="btn btn-sm" onClick={load}>Retry</button>
        </div>
      ) : !snap ? (
        <SkeletonText lines={6} />
      ) : snap.error ? (
        <p className="text-[12.5px] text-[var(--warn)]">{snap.error}</p>
      ) : rows.length === 0 ? (
        <p className="text-[12.5px] text-dim">Nothing retained yet. Fire an incident and the agent will start writing memory.</p>
      ) : (
        <div className="scroll-x max-h-[440px] overflow-y-auto">
          <table className="w-full min-w-[540px] border-collapse text-[12px]">
            <thead className="sticky top-0 bg-[var(--bg-1)]/95 backdrop-blur">
              <tr className="text-left text-[10.5px] uppercase tracking-wider text-faint">
                <th className="py-2 pr-3 font-medium">Service</th>
                <th className="py-2 pr-3 font-medium">Signature</th>
                <th className="py-2 pr-3 font-medium">Ver</th>
                <th className="py-2 pr-3 font-medium">Action</th>
                <th className="py-2 pr-3 font-medium">Outcome</th>
                <th className="py-2 pr-3 text-right font-medium">When</th>
              </tr>
            </thead>
            <tbody>
              {[...rows].reverse().map((row, index) => (
                <tr key={`${row.at ?? index}-${row.serviceId ?? ''}-${row.action ?? ''}-${index}`} className="border-t border-[var(--stroke)]">
                  <td className="py-1.5 pr-3 font-medium">{row.serviceId || ('text' in row ? row.text : '—')}</td>
                  <td className="py-1.5 pr-3 text-muted">{row.signatureId ?? '—'}</td>
                  <td className="num py-1.5 pr-3 text-dim">{row.version ?? '—'}</td>
                  <td className="num py-1.5 pr-3">{row.action ?? '—'}</td>
                  <td className="py-1.5 pr-3">
                    <Pill tone={row.outcome === 'worked' ? 'ok' : row.outcome === 'failed' ? 'bad' : 'muted'}>{row.outcome ?? ('kind' in row ? row.kind : 'unknown')}</Pill>
                  </td>
                  <td className="py-1.5 pr-3 text-right text-faint">{row.at ? relTime(row.at) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}
