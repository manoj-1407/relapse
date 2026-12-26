import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, Lock, Play, RefreshCw, Unlock } from 'lucide-react'
import { cn } from '../lib/format'
import { Pill } from '../components/ui/Primitives'
import { Band, Callout, CtaBand, PageHero, Prose } from './blocks'
import { MarketingPage } from './chrome'

interface OpenAPIOperation {
  tags?: string[]
  summary?: string
  description?: string
  security?: unknown[]
  requestBody?: { required?: boolean; content?: Record<string, { schema?: JsonSchema }> }
  responses?: Record<string, { description?: string }>
}
interface JsonSchema {
  type?: string
  properties?: Record<string, JsonSchema>
  required?: string[]
  enum?: unknown[]
  items?: JsonSchema
  description?: string
}
interface OpenAPISpec {
  openapi: string
  info: { title: string; version: string; description?: string }
  paths: Record<string, Record<string, OpenAPIOperation>>
}
interface Operation {
  path: string
  method: string
  op: OpenAPIOperation
  tag: string
  isPublic: boolean
}

/** Realistic request defaults so "Send" is useful without hand-editing JSON. */
const BODY_DEFAULTS: Record<string, unknown> = {
  '/api/incident': { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' },
  '/api/incident/stream': { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' },
  '/api/scenario': { id: 'migration' },
  '/api/demo/run': { scenarioId: 'migration' },
  '/api/postmortem': { serviceId: 'checkout-api', text: 'Pool size must scale with the replica count after the v2 deploy.' },
  '/api/directives': { name: 'never-restart-db', content: 'Never restart the primary database to clear a connection pool.', priority: 1 },
  '/api/mental-models': { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion' },
}

/** Minimal JSON template generator from an OpenAPI schema. */
function templateFor(schema: JsonSchema | undefined): unknown {
  if (!schema) return {}
  if (schema.enum?.length) return schema.enum[0]
  switch (schema.type) {
    case 'object': {
      const out: Record<string, unknown> = {}
      for (const [key, value] of Object.entries(schema.properties ?? {})) out[key] = templateFor(value)
      return out
    }
    case 'array':
      return [templateFor(schema.items)]
    case 'integer':
    case 'number':
      return 0
    case 'boolean':
      return false
    default:
      return ''
  }
}

function bodyFor(operation: Operation): string {
  if (!operation.op.requestBody) return ''
  const preset = BODY_DEFAULTS[operation.path]
  if (preset) return JSON.stringify(preset, null, 2)
  const schema = operation.op.requestBody.content?.['application/json']?.schema
  return JSON.stringify(templateFor(schema), null, 2)
}

const methodTone: Record<string, string> = {
  GET: 'text-[var(--info)] border-[color-mix(in_oklab,var(--info)_40%,var(--stroke))] bg-[var(--info-bg)]',
  POST: 'text-[var(--ok)] border-[color-mix(in_oklab,var(--ok)_40%,var(--stroke))] bg-[var(--ok-bg)]',
  DELETE: 'text-[var(--bad)] border-[color-mix(in_oklab,var(--bad)_40%,var(--stroke))] bg-[color-mix(in_oklab,var(--bad)_12%,transparent)]',
}

export function ApiExplorerPage() {
  const [spec, setSpec] = useState<OpenAPISpec | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string>('GET /api/health')
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [response, setResponse] = useState<{ status: number; ms: number; text: string; ok: boolean } | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/openapi.json')
      .then((res) => res.json() as Promise<OpenAPISpec>)
      .then((data) => {
        if (alive) setSpec(data)
      })
      .catch(() => {
        if (alive) setError('The API contract could not be loaded.')
      })
    return () => {
      alive = false
    }
  }, [])

  const operations = useMemo<Operation[]>(() => {
    if (!spec) return []
    return Object.entries(spec.paths).flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, op]) => {
        const verb = method.toUpperCase()
        const isPublic = Array.isArray(op.security) && op.security.length === 0
        return { path, method: verb, op, tag: op.tags?.[0] ?? 'other', isPublic }
      }),
    )
  }, [spec])

  const grouped = useMemo(() => {
    const map = new Map<string, Operation[]>()
    for (const op of operations) {
      const list = map.get(op.tag) ?? []
      list.push(op)
      map.set(op.tag, list)
    }
    return map
  }, [operations])

  const current = operations.find((op) => `${op.method} ${op.path}` === selected) ?? operations[0]

  useEffect(() => {
    if (current) setBody(bodyFor(current))
    setResponse(null)
  }, [selected])

  const send = async () => {
    if (!current) return
    setSending(true)
    setResponse(null)
    const started = performance.now()
    try {
      const init: RequestInit = { method: current.method, headers: { 'content-type': 'application/json' } }
      if (current.method !== 'GET' && body.trim()) init.body = body
      const res = await fetch(current.path, init)
      const text = await res.text()
      let pretty = text
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2)
      } catch {
        /* text/plain responses such as /api/metrics stay as-is */
      }
      setResponse({ status: res.status, ms: Math.round(performance.now() - started), text: pretty, ok: res.ok })
    } catch (err) {
      setResponse({ status: 0, ms: Math.round(performance.now() - started), text: err instanceof Error ? err.message : 'Request failed', ok: false })
    } finally {
      setSending(false)
    }
  }

  const endpointCount = operations.length

  return (
    <MarketingPage
      title="API explorer"
      description="Explore and call the live Relapse API from the browser. Reads the OpenAPI 3.1 contract the service publishes."
    >
      <PageHero
        eyebrow="Developer docs"
        title={<>The whole API, <span className="gradient-text">callable right here.</span></>}
        lead="Relapse publishes a machine-readable OpenAPI 3.1 contract at /api/openapi.json. This page reads it and lets you send real requests against the running service — no Postman required."
        meta={
          <div className="flex flex-wrap items-center gap-3">
            <Pill tone="brand" dot>{endpointCount || '…'} endpoints</Pill>
            <span className="text-[12px] text-faint">Public reads work now; operator routes reuse your signed-in session.</span>
          </div>
        }
      />

      <Band>
        {error && (
          <Callout tone="warn" title="Not available">
            {error}
          </Callout>
        )}

        {!spec && !error && (
          <div className="flex items-center gap-3 rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] px-5 py-6 text-[13px] text-muted">
            <RefreshCw size={15} className="animate-spin text-[var(--brand-2)]" /> Loading the API contract…
          </div>
        )}

        {spec && (
          <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
            {/* Endpoint list */}
            <div className="scroll-x max-h-[640px] overflow-y-auto rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] p-2">
              {[...grouped.entries()].map(([tag, ops]) => (
                <div key={tag} className="mb-2">
                  <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-[.16em] text-faint">{tag}</div>
                  {ops.map((op) => {
                    const key = `${op.method} ${op.path}`
                    const active = current && key === `${current.method} ${current.path}`
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSelected(key)}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left transition-colors',
                          active ? 'bg-[var(--panel-2)]' : 'hover:bg-[var(--panel-2)]',
                        )}
                      >
                        <span className={cn('rounded-md border px-1.5 py-0.5 text-[9.5px] font-bold', methodTone[op.method] ?? 'text-dim border-[var(--stroke)]')}>
                          {op.method}
                        </span>
                        <span className={cn('truncate text-[12px]', active ? 'text-[var(--fg)]' : 'text-muted')}>{op.path}</span>
                        {!op.isPublic && <Lock size={11} className="ml-auto shrink-0 text-faint" />}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>

            {/* Detail + response */}
            <div className="flex flex-col gap-4">
              {current && (
                <div className="rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] p-5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={cn('rounded-md border px-2 py-1 text-[11px] font-bold', methodTone[current.method] ?? 'text-dim border-[var(--stroke)]')}>
                      {current.method}
                    </span>
                    <code className="mono text-[13px] text-[var(--fg)]">{current.path}</code>
                    {current.isPublic ? (
                      <Pill tone="ok" ><Unlock size={11} /> public</Pill>
                    ) : (
                      <Pill tone="warn"><Lock size={11} /> session</Pill>
                    )}
                  </div>
                  <h2 className="mt-3 text-[17px] font-semibold">{current.op.summary}</h2>
                  {current.op.description && <p className="mt-2 text-[13px] leading-relaxed text-muted">{current.op.description}</p>}

                  {current.op.requestBody && (
                    <div className="mt-4">
                      <label className="text-[11px] font-semibold uppercase tracking-[.14em] text-faint">Request body (JSON)</label>
                      <textarea
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        spellCheck={false}
                        rows={Math.min(12, Math.max(4, body.split('\n').length))}
                        className="mono mt-2 w-full resize-y rounded-[12px] border border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_60%,transparent)] p-3 text-[11.5px] leading-relaxed text-[var(--fg-2)] outline-none focus:border-[var(--brand-2)]"
                      />
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <button type="button" className="btn btn-primary" onClick={() => void send()} disabled={sending}>
                      {sending ? <RefreshCw size={14} className="animate-spin" /> : <Play size={14} />}
                      {sending ? 'Sending…' : 'Send request'}
                    </button>
                    {!current.isPublic && (
                      <span className="text-[11.5px] text-faint">Needs the operator session — sign in at <button type="button" className="text-[var(--brand-2)] underline" onClick={() => (window.location.href = '/console')}>/console</button> first.</span>
                    )}
                  </div>
                </div>
              )}

              {response && (
                <div className="rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] p-5">
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] font-semibold uppercase tracking-[.14em] text-faint">Response</span>
                    <Pill tone={response.ok ? 'ok' : response.status === 0 ? 'bad' : 'warn'}>{response.status || 'network error'}</Pill>
                    <span className="num text-[12px] text-faint">{response.ms} ms</span>
                  </div>
                  <pre className="mono mt-3 max-h-[420px] overflow-auto rounded-[12px] border border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_60%,transparent)] p-4 text-[11.5px] leading-relaxed text-[var(--fg-2)]">
                    {response.text}
                  </pre>
                </div>
              )}

              {!response && current && (
                <div className="flex items-center gap-2 px-1 text-[12px] text-faint">
                  <ChevronRight size={13} /> Send a request to see the live response here.
                </div>
              )}
            </div>
          </div>
        )}
      </Band>

      <Band eyebrow="Also available" title="Point your own tooling at it">
        <Prose>
          <p>
            The contract is served live at <code>/api/openapi.json</code>. Import it into Postman, Insomnia, an SDK generator or an
            API gateway; the running service is the source of truth and updates with every deploy.
          </p>
          <p>
            Operational endpoints round it out: <code>/api/health</code> for liveness, <code>/api/ready</code> for readiness and{' '}
            <code>/api/metrics</code> for Prometheus scraping.
          </p>
        </Prose>
      </Band>

      <CtaBand
        title="Prefer the guided path?"
        body="The live proof page runs a full incident comparison for you, and the console exposes the same API with the memory views built in."
        primary={{ label: 'Run the live proof', to: '/demo', primary: true }}
        secondary={{ label: 'Open the console', to: '/console' }}
      />
    </MarketingPage>
  )
}
