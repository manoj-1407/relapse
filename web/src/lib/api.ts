import type {
  Catalog,
  Graph,
  IncidentResponse,
  IncidentSpec,
  Lessons,
  MemorySnapshot,
  Metrics,
  RuntimeConfig,
  ScenarioMeta,
  ScenarioRun,
  Session,
} from './types'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  })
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
  config: () => get<RuntimeConfig>('/api/config'),
  catalog: () => get<Catalog>('/api/catalog'),
  scenarios: () => get<ScenarioMeta[]>('/api/scenarios'),
  memory: () => get<MemorySnapshot>('/api/memory'),
  graph: () => get<Graph>('/api/graph'),
  session: () => get<Session>('/api/session'),
  lessons: () => get<Lessons>('/api/lessons'),
  incident: (spec: IncidentSpec) => post<IncidentResponse>('/api/incident', spec),
  postmortem: (body: { serviceId: string; text: string }) =>
    post<{ ok: boolean; serviceId: string }>('/api/postmortem', body),
  scenario: (id: string) => post<ScenarioRun>('/api/scenario', { id }),
  reset: () => post<{ ok: boolean; bank: string }>('/api/reset', {}),
}

/* ── Live incident stream (SSE over POST) ──────────────────────────────────── */

export interface StreamHandlers {
  onStage?: (stage: { stage: string; label: string }) => void
  onOff?: (result: IncidentResponse['off']) => void
  onOn?: (result: IncidentResponse['on']) => void
  onDone?: (payload: { metrics: Metrics }) => void
  onError?: (payload: { message: string }) => void
}

/**
 * The backend streams Server-Sent Events, but EventSource cannot issue a POST.
 * So we read the response body ourselves and parse the SSE frames by hand.
 */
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

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true }).replace(/\\r\\n/g, '\\n')

    let sep = buffer.indexOf('\n\n')
    while (sep >= 0) {
      const frame = buffer.slice(0, sep)
      buffer = buffer.slice(sep + 2)
      sep = buffer.indexOf('\n\n')

      let event = 'message'
      let data = ''
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) data += line.slice(5).trim()
      }
      if (!data) continue

      let payload: unknown
      try {
        payload = JSON.parse(data)
      } catch {
        continue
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
          handlers.onDone?.(payload as { metrics: Metrics })
          break
        case 'error': {
          const error = payload as { message: string }
          handlers.onError?.(error)
          throw new Error(error.message)
        }
        default:
          break
      }
    }
  }
  buffer += decoder.decode().replace(/\\r\\n/g, '\\n')
  if (buffer.trim()) {
    const lines = buffer.split('\\n')
    const event = lines.find((line) => line.startsWith('event:'))?.slice(6).trim()
    const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('')
    if (event === 'error' && data) {
      const payload = JSON.parse(data) as { message: string }
      handlers.onError?.(payload)
      throw new Error(payload.message)
    }
  }
}
