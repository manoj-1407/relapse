import { HindsightClient } from '@vectorize-io/hindsight-client';
import { config } from './config.js';
import type { Outcome, RecalledMemory } from './types.js';

export interface RetainOptions {
  context?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
  timestamp?: Date;
}

export interface RecallOptions {
  tags?: string[];
  limit?: number;
  budget?: 'low' | 'mid' | 'high';
}

export interface ListOptions {
  tags?: string[];
  offset?: number;
}

export interface MemoryBackend {
  readonly kind: 'hindsight' | 'offline';
  readonly online: boolean;
  ensureBank(bankId: string): Promise<void>;
  retain(bankId: string, text: string, opts?: RetainOptions): Promise<void>;
  recall(bankId: string, query: string, opts?: RecallOptions): Promise<RecalledMemory[]>;
  reflect(bankId: string, query: string, context?: string): Promise<{ text: string; basedOn: string[] }>;
  list(bankId: string, limit?: number, opts?: ListOptions): Promise<RecalledMemory[]>;
}

const OUTCOME_RE = /the action ([a-z_]+) (worked|failed)/i;
const INCIDENT_RE = /^On ([a-z0-9_-]+) ([a-z0-9_.-]+), for '([^']+)'/i;

/** Pull a RecalledMemory out of whatever Hindsight returns for a result row. */
function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item === 'string') return [item];
    if (!item || typeof item !== 'object') return [];
    const tag = item as Record<string, unknown>;
    const candidate = tag.tag ?? tag.name ?? tag.value;
    return typeof candidate === 'string' ? [candidate] : [];
  });
}

export function toRecalled(row: unknown): RecalledMemory {
  const r = (row ?? {}) as Record<string, unknown>;
  const text = typeof r.text === 'string' ? r.text : String(r.content ?? '');
  const meta = (r.metadata ?? r.meta ?? {}) as Record<string, unknown>;
  const tags = normalizeTags(r.tags).length ? normalizeTags(r.tags) : normalizeTags(meta.tags);
  const tagValue = (prefix: string) => tags.find((tag) => tag.startsWith(prefix))?.slice(prefix.length);
  const kind = (meta.kind as RecalledMemory['kind']) ??
    (tagValue('kind:') as RecalledMemory['kind'] | undefined) ??
    (r.type === 'observation' ? 'observation' : 'outcome');
  const match = OUTCOME_RE.exec(text);
  const incident = INCIDENT_RE.exec(text);
  return {
    text,
    kind,
    tags,
    score: typeof r.score === 'number' ? r.score : undefined,
    action: (meta.action as string) ?? tagValue('action:') ?? match?.[1],
    version: (meta.version as string) ?? tagValue('version:') ?? incident?.[2],
    outcome: (meta.outcome as Outcome) ?? (tagValue('outcome:') as Outcome | undefined) ?? (match?.[2]?.toLowerCase() as Outcome | undefined),
    serviceId: (meta.service as string) ?? tagValue('service:') ?? incident?.[1],
    signatureId: (meta.signature as string) ?? tagValue('sig:') ?? incident?.[3],
    at: typeof meta.at === 'string'
      ? meta.at
      : typeof r.timestamp === 'string'
        ? r.timestamp
        : typeof r.mentioned_at === 'string'
          ? r.mentioned_at
          : typeof r.date === 'string'
            ? r.date
            : typeof r.occurred_start === 'string'
              ? r.occurred_start
              : typeof r.timestamp === 'number'
                ? new Date(r.timestamp).toISOString()
                : undefined,
  };
}

export function matchesTags(mem: RecalledMemory, tags: string[]): boolean {
  if (!tags.length) return true;
  const returnedTags = mem.tags ?? [];
  const hay = `${mem.text} ${mem.action ?? ''} ${mem.version ?? ''} ${mem.serviceId ?? ''} ${mem.signatureId ?? ''} ${mem.kind}`;
  return tags.every((tag) => {
    if (returnedTags.includes(tag)) return true;
    const [key, value] = tag.split(':');
    if (key === 'kind') return mem.kind === value;
    if (key === 'service') return mem.serviceId === value || hay.includes(value ?? '');
    if (key === 'sig') return mem.signatureId === value || hay.includes(value ?? '');
    return hay.includes(value ?? '');
  });
}

class HindsightMemory implements MemoryBackend {
  readonly kind = 'hindsight' as const;
  readonly online = true;
  private client: HindsightClient;
  private banks = new Set<string>();

  constructor() {
    this.client = new HindsightClient({ baseUrl: config.hindsight.baseUrl, apiKey: config.hindsight.apiKey });
  }

  async ensureBank(bankId: string): Promise<void> {
    if (this.banks.has(bankId)) return;
    try {
      await this.client.createBank(bankId, {
        name: 'Relapse On-Call',
        background:
          'Long-term memory for an on-call SRE agent. Remember which remediation actions worked ' +
          'and which failed, on which service version, so the agent avoids repeating failed fixes.',
        disposition: { skepticism: 4, literalism: 5, empathy: 2 },
      });
    } catch (error) {
      const value = error as { status?: number; statusCode?: number; response?: { status?: number }; message?: string };
      const status = value.status ?? value.statusCode ?? value.response?.status;
      const alreadyExists = status === 409 || /already exists|bank exists/i.test(value.message ?? '');
      if (!alreadyExists) throw error;
    }
    this.banks.add(bankId);
  }

  async retain(bankId: string, text: string, opts: RetainOptions = {}): Promise<void> {
    await this.ensureBank(bankId);
    await this.client.retain(bankId, text, {
      context: opts.context,
      tags: opts.tags,
      metadata: opts.metadata,
      timestamp: opts.timestamp,
      async: false,
    } as never);
  }

  async recall(bankId: string, query: string, opts: RecallOptions = {}): Promise<RecalledMemory[]> {
    await this.ensureBank(bankId);
    const res = (await this.client.recall(bankId, query, {
      tags: opts.tags,
      tagsMatch: 'any',
      limit: opts.limit ?? 12,
      budget: opts.budget ?? 'mid',
    } as never)) as { results?: unknown[] };
    const rows = (res.results ?? []).map(toRecalled);
    return rows.filter((r) => matchesTags(r, opts.tags ?? []));
  }

  async reflect(bankId: string, query: string, context?: string): Promise<{ text: string; basedOn: string[] }> {
    await this.ensureBank(bankId);
    const res = (await this.client.reflect(bankId, query, { budget: 'low', context } as never)) as {
      text?: string;
      based_on?: unknown;
    };
    const source = res.based_on;
    const items = Array.isArray(source) ? source : source && typeof source === 'object' ? Object.values(source as Record<string, unknown>) : [];
    const basedOn = items.map((item) => typeof item === 'string' ? item : item && typeof item === 'object' ? String((item as Record<string, unknown>).text ?? (item as Record<string, unknown>).id ?? JSON.stringify(item)) : String(item));
    return { text: res.text ?? '', basedOn };
  }

  async list(bankId: string, limit = 200, opts: ListOptions = {}): Promise<RecalledMemory[]> {
    await this.ensureBank(bankId);
    const res = (await this.client.listMemories(bankId, {
      limit,
      offset: opts.offset ?? 0,
      tags: opts.tags,
      tagsMatch: opts.tags?.length ? 'all_strict' : undefined,
    } as never)) as { items?: unknown[] };
    return (res.items ?? []).map(toRecalled);
  }
}

interface OfflineRow {
  text: string;
  tags: string[];
  metadata: Record<string, unknown>;
  at: number;
}

/**
 * In-process fallback memory. It mirrors Hindsight's retain/recall/reflect surface
 * with tag filtering + a small BM25-style keyword score, so the whole product runs
 * with zero API keys (and the live demo can never break on stage).
 */
export class OfflineMemory implements MemoryBackend {
  readonly kind = 'offline' as const;
  readonly online = false;
  private banks = new Map<string, OfflineRow[]>();

  private rows(bankId: string): OfflineRow[] {
    let rows = this.banks.get(bankId);
    if (!rows) {
      rows = [];
      this.banks.set(bankId, rows);
    }
    return rows;
  }

  async ensureBank(): Promise<void> {
    /* nothing to provision */
  }

  async retain(bankId: string, text: string, opts: RetainOptions = {}): Promise<void> {
    this.rows(bankId).push({
      text,
      tags: opts.tags ?? [],
      metadata: opts.metadata ?? {},
      at: (opts.timestamp ?? new Date()).getTime(),
    });
  }

  async recall(bankId: string, query: string, opts: RecallOptions = {}): Promise<RecalledMemory[]> {
    const q = new Set(query.toLowerCase().match(/[a-z0-9_]+/g) ?? []);
    return this.rows(bankId)
      .filter((r) => (opts.tags ?? []).every((t) => r.tags.includes(t) || r.tags.some((rt) => rt.endsWith(t))))
      .map((r) => {
        const words = new Set(r.text.toLowerCase().match(/[a-z0-9_]+/g) ?? []);
        let overlap = 0;
        for (const w of q) if (words.has(w)) overlap++;
        const recency = 1 / (1 + (Date.now() - r.at) / 6e6);
        return { row: r, score: overlap * 2 + recency };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, opts.limit ?? 12)
      .map(({ row, score }) => ({ ...toRecalled({ text: row.text, metadata: { ...row.metadata, tags: row.tags } }), score }));
  }

  async reflect(bankId: string, query: string): Promise<{ text: string; basedOn: string[] }> {
    const rows = this.rows(bankId);
    const outcomes = rows.filter((r) => r.metadata.kind === 'outcome');
    const notes = rows.filter((r) => r.metadata.kind === 'note');
    if (!rows.length) return { text: 'No incidents remembered yet. Run a few incidents and ask again.', basedOn: [] };
    const worked = outcomes.filter((r) => r.metadata.outcome === 'worked');
    const failed = outcomes.filter((r) => r.metadata.outcome === 'failed');
    const byService = new Map<string, number>();
    for (const r of outcomes) byService.set(String(r.metadata.service), (byService.get(String(r.metadata.service)) ?? 0) + 1);
    const lines = [
      `Across ${outcomes.length} remembered outcomes the agent has verified ${worked.length} fixes that work and ${failed.length} that fail.`,
      `Memory also holds ${notes.length} postmortem ${notes.length === 1 ? 'note' : 'notes'}.`,
      'Most active services: ' + [...byService.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, n]) => `${s} (${n})`).join(', ') + '.',
      'Because failed fixes are blocked, the agent stops circling the same dead ends and escalates on time.',
    ];
    return { text: lines.join(' '), basedOn: rows.slice(-5).map((r) => r.text) };
  }

  async list(bankId: string, limit = 200, opts: ListOptions = {}): Promise<RecalledMemory[]> {
    const rows = this.rows(bankId).filter((row) => !opts.tags?.length || opts.tags.every((tag) => row.tags.includes(tag)));
    const offset = Math.max(0, opts.offset ?? 0);
    return [...rows].reverse().slice(offset, offset + limit).map((r) => toRecalled({ text: r.text, metadata: { ...r.metadata, tags: r.tags } }));
  }
}

let singleton: MemoryBackend | null = null;

export function getMemory(): MemoryBackend {
  if (!singleton) singleton = config.memoryOnline ? new HindsightMemory() : new OfflineMemory();
  return singleton;
}

export function memoryMode(): 'hindsight' | 'offline' {
  return config.memoryOnline ? 'hindsight' : 'offline';
}
