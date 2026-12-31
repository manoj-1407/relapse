/// <reference lib="dom" />
import type {
  Catalog,
  CodingDemo,
  CodingEvent,
  Directive,
  DigestResponse,
  DigestSlackResult,
  CheckoutReport,
  PaymentReport,
  FirewallReport,
  FirewallSample,
  Graph,
  GuardOutcome,
  GuardRequest,
  GuardResult,
  IncidentResponse,
  IncidentSpec,
  Lessons,
  LifecycleReport,
  MemorySnapshot,
  MentalModel,
  Metrics,
  ApprovalEntry,
  Policy,
  ProofReport,
  RedTeamReport,
  RepeatBenchLeaderboard,
  ReplayReport,
  RuntimeConfig,
  ScenarioMeta,
  ScenarioRun,
  Session,
  TrustReport,
} from './types'

/**
 * GET responses that are safe to reuse for a short time. Mutations clear the
 * whole cache so a write never leaves stale data on screen. Auth/session data
 * is never given a TTL; concurrent identical GETs are still deduplicated.
 */
const CACHE_TTL_MS: Record<string, number> = {
  '/api/config': 15_000,
  '/api/catalog': 5 * 60_000,
  '/api/scenarios': 5 * 60_000,
  '/api/policy': 15_000,
  '/api/actions/adapters': 5 * 60_000,
  '/api/firewall/samples': 5 * 60_000,
  '/api/ingest/samples': 5 * 60_000,
}

const DEFAULT_TIMEOUT_MS = 25_000
const responseCache = new Map<string, { expires: number; value: unknown }>()
const inFlightGets = new Map<string, Promise<unknown>>()
// Bumped on every clear. A GET that started before the clear (for example
// before sign-out) must not write its late response into the new cache.
let cacheEpoch = 0

export function clearApiCache(): void {
  cacheEpoch += 1
  responseCache.clear()
  inFlightGets.clear()
}

async function request<T>(path: string, init?: RequestInit, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase()
  const isGet = method === 'GET'
  if (!isGet) clearApiCache()
  const ttl = isGet ? CACHE_TTL_MS[path.split('?')[0] ?? path] : undefined
  if (isGet) {
    const cached = responseCache.get(path)
    if (cached && cached.expires > Date.now()) return cached.value as T
    const pending = inFlightGets.get(path)
    if (pending) return pending as Promise<T>
  }

  const epoch = cacheEpoch
  const controller = new AbortController()
  const callerSignal = init?.signal
  const onAbort = () => controller.abort()
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort()
    else callerSignal.addEventListener('abort', onAbort, { once: true })
  }
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs)

  const run = (async (): Promise<T> => {
    try {
      const res = await fetch(path, {
        ...init,
        signal: controller.signal,
        headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
      })
      if (res.status === 401 && !path.startsWith('/api/auth/') && typeof window !== 'undefined') {
        window.dispatchEvent(new Event('relapse:auth-expired'))
      }
      if (!res.ok) {
        let message = `${res.status} ${res.statusText}`
        try {
          const body = (await res.json()) as { error?: string }
          if (body?.error) message = body.error
        } catch {
          /* non-JSON error body */
        }
        throw new Error(message)
      }
      const data = (await res.json()) as T
      if (isGet && ttl !== undefined && epoch === cacheEpoch) responseCache.set(path, { expires: Date.now() + ttl, value: data })
      return data
    } catch (error) {
      if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        const aborted = callerSignal?.aborted
        throw new Error(aborted ? 'Request was cancelled.' : 'The server took too long to respond. Try again.')
      }
      throw error
    } finally {
      clearTimeout(timer)
      if (callerSignal) callerSignal.removeEventListener('abort', onAbort)
    }
  })()

  if (isGet) {
    inFlightGets.set(path, run)
    run.finally(() => { if (inFlightGets.get(path) === run) inFlightGets.delete(path) }).catch(() => {})
  }
  return run
}

const get = <T,>(path: string) => request<T>(path)
const post = <T,>(path: string, body: unknown, timeoutMs = 30_000) =>
  request<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) }, timeoutMs)

export interface ScenarioJobTiming {
  totalMs: number
  operations: Record<string, { count: number; totalMs: number; maxMs: number; errors: number }>
  slowest: Array<{ name: string; startMs: number; ms: number; ok: boolean }>
}

export interface ScenarioJobSnapshot {
  id: string
  scenarioId: string
  scenarioName: string
  demo: boolean
  state: 'running' | 'done' | 'error'
  total: number
  progress: {
    phase: 'without-memory' | 'with-memory'
    completed: number
    total: number
    serviceId?: string
    signatureId?: string
    version?: string
    decision?: { action: string; source: string; verdict: string; ok: boolean; repeatedMistake: boolean }
  } | null
  firstDecisionMs?: number | null
  timing?: ScenarioJobTiming
  createdAt: number
  finishedAt: number | null
  error: string | null
  result?: ScenarioRun
}

export const api = {
  health: () => get<{ ok: boolean; uptime: number }>('/api/health'),
  syshealth: () => get<{ uptime: number; memory: { heapUsedMb: number; heapTotalMb: number; heapUsedPct: number; rssMb: number }; cpu: { userMs: number; systemMs: number }; node: string; platform: string; healthy: boolean }>('/api/syshealth'),
  authSession: () => get<{ configured: boolean; authenticated: boolean; email: string | null; publicDemo?: boolean }>('/api/auth/session'),
  login: (email: string, password: string) => post<{ authenticated: boolean; email: string }>('/api/auth/login', { email, password }),
  logout: () => post<{ authenticated: boolean }>('/api/auth/logout', {}),
  config: () => get<RuntimeConfig>('/api/config'),
  proof: (bank?: string) => get<ProofReport>(`/api/proof${bank ? `?bank=${encodeURIComponent(bank)}` : ''}`),
  catalog: () => get<Catalog>('/api/catalog'),
  scenarios: () => get<ScenarioMeta[]>('/api/scenarios'),
  repeatbench: () => get<RepeatBenchLeaderboard>('/api/repeatbench'),
  replay: (body: { csv?: string; rows?: unknown[]; minutesPerAttempt?: number; hourlyCost?: number } = {}) =>
    post<ReplayReport>('/api/replay', body),
  firewallSamples: () => get<{ samples: FirewallSample[] }>('/api/firewall/samples'),
  firewallScan: (text: string) => post<FirewallReport>('/api/firewall/scan', { text }),
  memory: () => get<MemorySnapshot>('/api/memory'),
  graph: () => get<Graph>('/api/graph'),
  lifecycle: () => get<LifecycleReport>('/api/lifecycle'),
  reverify: (id: string) => post<{ ok: boolean; id: string }>('/api/lifecycle/reverify', { id }),
  digest: () => get<DigestResponse>('/api/digest'),
  digestSlack: () => post<DigestSlackResult>('/api/digest/slack', {}),
  policy: () => get<Policy>('/api/policy'),
  guard: (body: GuardRequest) => post<GuardResult>('/api/guard', body),
  guardOutcome: (body: GuardOutcome) => post<{ ok: boolean; redacted: number }>('/api/outcome', body),
  approvals: () => get<{ pending: ApprovalEntry[]; entries: ApprovalEntry[] }>('/api/approvals'),
  decideApproval: (body: { id: string; decision: 'approve' | 'deny'; approver: string; reason: string }) =>
    post<{ ok: boolean; entry: ApprovalEntry }>('/api/approvals/decide', body),
  session: () => get<Session>('/api/session'),
  lessons: (bank?: string) => get<Lessons>(`/api/lessons${bank ? `?bank=${encodeURIComponent(bank)}` : ''}`),
  incident: (spec: IncidentSpec) => post<IncidentResponse>('/api/incident', spec),
  postmortem: (body: { serviceId: string; text: string }) =>
    post<{ ok: boolean; serviceId: string; redacted: number }>('/api/postmortem', body),
  scenario: (id: string) => post<ScenarioRun>('/api/scenario', { id }),
  demoRun: (scenarioId: string) => post<ScenarioRun & { demo: boolean }>('/api/demo/run', { scenarioId }),
  demoFresh: () => post<{ ok: boolean; fresh: boolean; reset: boolean }>('/api/demo/fresh', {}),
  reset: () => post<{ ok: boolean; bank: string }>('/api/reset', {}),
  trust: () => get<TrustReport>('/api/trust'),
  redteam: (body: { serviceId?: string; signatureId?: string; version?: string } = {}) =>
    post<RedTeamReport>('/api/redteam', body, 60_000),
  startScenarioJob: (id: string) =>
    request<ScenarioJobSnapshot>('/api/scenario/jobs', { method: 'POST', body: JSON.stringify({ id }) }, 30_000),
  startDemoJob: (scenarioId: string) =>
    request<ScenarioJobSnapshot>('/api/demo/jobs', { method: 'POST', body: JSON.stringify({ scenarioId }) }, 30_000),
  scenarioJob: (jobId: string) => get<ScenarioJobSnapshot>(`/api/scenario/jobs/${encodeURIComponent(jobId)}`),
  tourRecording: () => get<TourRecording>('/api/tour/recording'),
  experimentsCheckout: () => get<CheckoutReport>('/api/experiments/checkout'),
  experimentsPayment: () => get<PaymentReport>('/api/experiments/payment'),
  defineDirective: (body: { name: string; content: string; priority?: number }) =>
    post<Directive>('/api/directives', body),
  publishRunbook: (body: { serviceId: string; signatureId?: string }) =>
    post<MentalModel>('/api/mental-models', body),
  codingRecording: () => get<CodingRecording>('/api/coding/recording'),
}

export interface CodingRecording {
  recorded: true
  file: string
  demo: CodingDemo
}

export interface TourRecording {
  recorded: true
  file: string
  capturedAt: string
  commit: string
  model: string
  memoryMode: string
  note: string
  steps: {
    'scenario-migration'?: ScenarioRun
    'scenario-onboarding'?: ScenarioRun
    redteam?: RedTeamReport
    lessons?: Lessons
    proof?: ProofReport
  }
}

export interface StreamHandlers {
  onStage?: (stage: { stage: string; label: string }) => void
  onOff?: (result: IncidentResponse['off']) => void
  onOn?: (result: IncidentResponse['on']) => void
  onDone?: (payload: { metrics: Metrics }) => void
  onError?: (payload: { message: string }) => void
}

export async function streamIncident(
  spec: IncidentSpec,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch('/api/incident/stream', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(spec),
    signal,
  })
  if (!res.ok || !res.body) {
    let message = `stream failed: ${res.status}`
    try {
      const body = await res.json() as { error?: string }
      if (body.error) message = body.error
    } catch {
      message = `${res.status} ${res.statusText}`
    }
    throw new Error(message)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let completed = false

  const handleFrame = (frame: string) => {
    let event = 'message'
    let data = ''
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data += line.slice(5).trim()
    }
    if (!data) return

    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      throw new Error('The incident stream returned invalid data.')
    }

    switch (event) {
      case 'stage':
        handlers.onStage?.(payload as { stage: string; label: string })
        break
      case 'off':
        handlers.onOff?.(payload as IncidentResponse['off'])
        break
      case 'on':
        handlers.onOn?.(payload as IncidentResponse['on'])
        break
      case 'done':
        completed = true
        handlers.onDone?.(payload as { metrics: Metrics })
        break
      case 'error': {
        const error = payload as { message: string }
        handlers.onError?.(error)
        throw new Error(error.message || 'Incident processing failed.')
      }
      default:
        break
    }
  }

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')

      let sep = buffer.indexOf('\n\n')
      while (sep >= 0) {
        handleFrame(buffer.slice(0, sep))
        buffer = buffer.slice(sep + 2)
        sep = buffer.indexOf('\n\n')
      }
    }

    buffer += decoder.decode().replace(/\r\n/g, '\n')
    if (buffer.trim()) handleFrame(buffer)
    if (!completed) throw new Error('The incident stream ended before the server confirmed completion. Refresh the session and retry.')
  } finally {
    reader.releaseLock()
  }
}

export interface CodingStreamHandlers {
  onEvent?: (event: CodingEvent) => void
  onError?: (message: string) => void
}

export interface ScenarioJobHandlers {
  onProgress?: (snapshot: ScenarioJobSnapshot) => void
  onDone?: (snapshot: ScenarioJobSnapshot) => void
  onError?: (message: string) => void
  /** Called when the connection closes without a terminal event (the job may still be running). */
  onDisconnect?: () => void
}

/**
 * Follow a scenario job over Server-Sent Events. Progress is emitted after
 * every finished incident. When the stream ends without a terminal event the
 * caller can poll `api.scenarioJob()` or reconnect — the job keeps running on
 * the server either way.
 */
export async function streamScenarioJob(
  jobId: string,
  handlers: ScenarioJobHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`/api/scenario/jobs/${encodeURIComponent(jobId)}/events`, { signal })
  if (!res.ok || !res.body) {
    let message = `stream failed: ${res.status}`
    try {
      const body = (await res.json()) as { error?: string }
      if (body.error) message = body.error
    } catch {
      message = `${res.status} ${res.statusText}`
    }
    throw new Error(message)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let terminal = false

  const handleFrame = (frame: string) => {
    let event = 'message'
    let data = ''
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data += line.slice(5).trim()
    }
    if (!data) return
    let payload: ScenarioJobSnapshot
    try {
      payload = JSON.parse(data) as ScenarioJobSnapshot
    } catch {
      throw new Error('The scenario stream returned invalid data.')
    }
    if (event === 'progress' || event === 'state') handlers.onProgress?.(payload)
    else if (event === 'done') {
      terminal = true
      handlers.onDone?.(payload)
    } else if (event === 'error') {
      terminal = true
      const message = payload.error ?? 'The scenario job failed.'
      handlers.onError?.(message)
    }
  }

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      let sep = buffer.indexOf('\n\n')
      while (sep >= 0) {
        handleFrame(buffer.slice(0, sep))
        buffer = buffer.slice(sep + 2)
        sep = buffer.indexOf('\n\n')
      }
    }
    buffer += decoder.decode().replace(/\r\n/g, '\n')
    if (buffer.trim()) handleFrame(buffer)
    if (!terminal) handlers.onDisconnect?.()
  } finally {
    reader.releaseLock()
  }
}

/**
 * Stream a live coding-agent run. Each SSE frame is one `CodingEvent`, so the
 * caller sees every mode, repository, attempt, episode and final total as they
 * happen. A `done` event carries the full run for the summary tables.
 */
export async function streamCodingDemo(
  spec: { repos?: string[]; sessions?: number },
  handlers: CodingStreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch('/api/coding/demo', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(spec),
    signal,
  })
  if (!res.ok || !res.body) {
    let message = `stream failed: ${res.status}`
    try {
      const body = await res.json() as { error?: string }
      if (body.error) message = body.error
    } catch {
      message = `${res.status} ${res.statusText}`
    }
    throw new Error(message)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let completed = false

  const handleFrame = (frame: string) => {
    let event = 'message'
    let data = ''
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data += line.slice(5).trim()
    }
    if (!data) return
    let payload: CodingEvent
    try {
      payload = JSON.parse(data) as CodingEvent
    } catch {
      throw new Error('The coding stream returned invalid data.')
    }
    if (event === 'error') {
      const message = (payload as unknown as { message?: string }).message ?? 'The coding run failed.'
      handlers.onError?.(message)
      throw new Error(message)
    }
    if (event === 'done') completed = true
    handlers.onEvent?.(payload)
  }

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      let sep = buffer.indexOf('\n\n')
      while (sep >= 0) {
        handleFrame(buffer.slice(0, sep))
        buffer = buffer.slice(sep + 2)
        sep = buffer.indexOf('\n\n')
      }
    }
    buffer += decoder.decode().replace(/\r\n/g, '\n')
    if (buffer.trim()) handleFrame(buffer)
    if (!completed) throw new Error('The coding stream ended before the run finished.')
  } finally {
    reader.releaseLock()
  }
}
