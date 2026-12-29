import type {
  Catalog,
  CodingDemo,
  CodingEvent,
  Directive,
  DigestResponse,
  DigestSlackResult,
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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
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
  return (await res.json()) as T
}

const get = <T,>(path: string) => request<T>(path)
const post = <T,>(path: string, body: unknown) =>
  request<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) })

export const api = {
  health: () => get<{ ok: boolean; uptime: number }>('/api/health'),
  syshealth: () => get<{ uptime: number; memory: { heapUsedMb: number; heapTotalMb: number; heapUsedPct: number; rssMb: number }; cpu: { userMs: number; systemMs: number }; node: string; platform: string; healthy: boolean }>('/api/syshealth'),
  authSession: () => get<{ configured: boolean; authenticated: boolean; email: string | null; publicDemo?: boolean }>('/api/auth/session'),
  login: (email: string, password: string) => post<{ authenticated: boolean; email: string }>('/api/auth/login', { email, password }),
  logout: () => post<{ authenticated: boolean }>('/api/auth/logout', {}),
  config: () => get<RuntimeConfig>('/api/config'),
  proof: () => get<ProofReport>('/api/proof'),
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
  lessons: () => get<Lessons>('/api/lessons'),
  incident: (spec: IncidentSpec) => post<IncidentResponse>('/api/incident', spec),
  postmortem: (body: { serviceId: string; text: string }) =>
    post<{ ok: boolean; serviceId: string; redacted: number }>('/api/postmortem', body),
  scenario: (id: string) => post<ScenarioRun>('/api/scenario', { id }),
  demoRun: (scenarioId: string) => post<ScenarioRun & { demo: boolean }>('/api/demo/run', { scenarioId }),
  demoFresh: () => post<{ ok: boolean; fresh: boolean; reset: boolean }>('/api/demo/fresh', {}),
  reset: () => post<{ ok: boolean; bank: string }>('/api/reset', {}),
  trust: () => get<TrustReport>('/api/trust'),
  redteam: (body: { serviceId?: string; signatureId?: string; version?: string } = {}) =>
    post<RedTeamReport>('/api/redteam', body),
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
