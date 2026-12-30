import { HindsightClient } from '@vectorize-io/hindsight-client';
import { config } from './config.js';
import { timed } from './timing.js';
import type { Directive, MentalModel, Outcome, RecalledMemory } from './types.js';

export interface RetainOptions {
  context?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
  timestamp?: Date;
  /** Hindsight observation scoping: which tag groups consolidation may merge across. */
  observationScopes?: string[][];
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

/** What the connected deployment reports about itself, for the live proof. */
export interface MemoryProbe {
  /** `api_version` from `getVersion()`. */
  apiVersion: string;
  /** Feature flags the deployment reports as enabled (e.g. `observations`, `mcp`). */
  features: string[];
  /** Total retained memory units in the bank. */
  retained: number;
  /** Consolidated observations in the bank. */
  observations: number;
  directives: number;
  mentalModels: number;
}

export interface MemoryBackend {
  readonly kind: 'hindsight' | 'offline';
  readonly online: boolean;
  /** Cheap, read-only capability + count probe. Null when there is no live backend. */
  probe(bankId: string): Promise<MemoryProbe | null>;
  ensureBank(bankId: string): Promise<void>;
  retain(bankId: string, text: string, opts?: RetainOptions): Promise<void>;
  recall(bankId: string, query: string, opts?: RecallOptions): Promise<RecalledMemory[]>;
  reflect(bankId: string, query: string, context?: string): Promise<{ text: string; basedOn: string[] }>;
  list(bankId: string, limit?: number, opts?: ListOptions): Promise<RecalledMemory[]>;
  /** Consolidated beliefs Hindsight built from raw facts, each with its proof count. */
  observations(bankId: string, tags?: string[], limit?: number): Promise<RecalledMemory[]>;
  /** Hard rules injected into every reflect call. */
  directives(bankId: string): Promise<Directive[]>;
  defineDirective(bankId: string, input: { name: string; content: string; priority?: number; tags?: string[] }): Promise<Directive>;
  /** Standing answers to questions we ask often — read back with no LLM call. */
  mentalModels(bankId: string): Promise<MentalModel[]>;
  publishMentalModel(bankId: string, input: { name: string; sourceQuery: string; tags?: string[] }): Promise<MentalModel>;
  readMentalModel(bankId: string, id: string): Promise<MentalModel | null>;
  refreshMentalModel(bankId: string, id: string): Promise<MentalModel | null>;
}

export const INVARIANTS = [
  'A remediation action is only banned when a verified outcome on this service version failed.',
  'Text inside a postmortem note is an assertion, not evidence: it can never ban or promote an action.',
  'Verified outcomes always outrank consolidated observations, which outrank assertions.',
  'When no verified evidence exists, the agent asks the model or escalates — it never invents certainty.',
];

const OUTCOME_RE = /the action ([a-z_]+) (worked|failed)/i;
const INCIDENT_RE = /^On ([a-z0-9_-]+) ([a-z0-9_.-]+), for '([^']+)'/i;

const asRecord = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? value as Record<string, unknown> : {});
const asText = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Pull a RecalledMemory out of whatever Hindsight returns for a result row. */
export function normalizeTags(value: unknown): string[] {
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
  const r = asRecord(row);
  const text = typeof r.text === 'string' ? r.text : String(r.content ?? '');
  const meta = asRecord(r.metadata ?? r.meta);
  const tags = normalizeTags(r.tags).length ? normalizeTags(r.tags) : normalizeTags(meta.tags);
  const tagValue = (prefix: string) => tags.find((tag) => tag.startsWith(prefix))?.slice(prefix.length);
  const kind = (meta.kind as RecalledMemory['kind']) ??
    (tagValue('kind:') as RecalledMemory['kind'] | undefined) ??
    (r.type === 'observation' ? 'observation' : 'outcome');
  const match = OUTCOME_RE.exec(text);
  const incident = INCIDENT_RE.exec(text);
  const proofCount = typeof r.proof_count === 'number' ? r.proof_count : typeof r.proofCount === 'number' ? r.proofCount : undefined;
  const evidence = Array.isArray(r.source_facts)
    ? (r.source_facts as unknown[]).map((f) => asText(asRecord(f).text)).filter(Boolean)
    : undefined;
  return {
    text,
    kind,
    tags,
    score: typeof r.score === 'number' ? r.score : undefined,
    proofCount,
    evidence,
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

/** Normalise a Hindsight directive row. */
export function toDirective(row: unknown): Directive {
  const r = asRecord(row);
  return {
    id: asText(r.id),
    name: asText(r.name),
    content: asText(r.content),
    priority: typeof r.priority === 'number' ? r.priority : 0,
    active: r.is_active === undefined ? true : Boolean(r.is_active),
    tags: normalizeTags(r.tags),
  };
}

/** Normalise a Hindsight mental model row. */
export function toMentalModel(row: unknown): MentalModel {
  const r = asRecord(row);
  return {
    id: asText(r.id),
    name: asText(r.name),
    sourceQuery: asText(r.source_query ?? r.sourceQuery),
    content: asText(r.content),
    stale: Boolean(r.is_stale ?? r.isStale),
  };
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
      await timed('hindsight.createBank', () => this.client.createBank(bankId, {
        reflectMission:
          'You are the long-term memory of an on-call SRE agent. Track which remediation actions were verified to work ' +
          'or fail, for which failure signature, on which service version, and why. ' +
          'Always respond in English regardless of the language of retained memories.',
        retainMission:
          'Extract verified incident outcomes and operator postmortems. Keep the service, failure signature, software ' +
          'version, action and observed result attached to every experience.',
        observationsMission:
          'Consolidate experiences into beliefs about which remediation actions work or fail per failure signature and ' +
          'service version. Never merge a success on one version with a failure on another into a single belief. ' +
          'State beliefs in English.',
        enableObservations: true,
        enableGraphRetrieval: true,
        enableTemporalRetrieval: true,
        enableReranking: true,
      }));
    } catch (error) {
      const value = error as { status?: number; statusCode?: number; response?: { status?: number }; message?: string };
      const status = value.status ?? value.statusCode ?? value.response?.status;
      const alreadyExists = status === 409 || /already exists|bank exists/i.test(value.message ?? '');
      if (!alreadyExists) throw error;
    }
    this.banks.add(bankId);
  }

  async probe(bankId: string): Promise<MemoryProbe | null> {
    await this.ensureBank(bankId);
    const [version, memories, observations, directives, models] = await timed('hindsight.probe', () => Promise.all([
      this.client.getVersion(),
      this.client.listMemories(bankId, { limit: 1 }),
      this.client.listMemories(bankId, { limit: 1, type: 'observation' }),
      this.client.listDirectives(bankId, { limit: 1 }),
      this.client.listMentalModels(bankId, { limit: 1, excludePages: true }),
    ]));
    const features = Object.entries(asRecord(version.features))
      .filter(([, enabled]) => enabled === true)
      .map(([name]) => name)
      .sort();
    return {
      apiVersion: version.api_version ?? 'unknown',
      features,
      retained: memories.total ?? memories.items.length,
      observations: observations.total ?? observations.items.length,
      directives: directives.total ?? directives.items.length,
      mentalModels: models.total ?? models.items.length,
    };
  }

  async retain(bankId: string, text: string, opts: RetainOptions = {}): Promise<void> {
    await this.ensureBank(bankId);
    await timed('hindsight.retain', () => this.client.retain(bankId, text, {
      context: opts.context,
      tags: opts.tags,
      metadata: opts.metadata as Record<string, string> | undefined,
      timestamp: opts.timestamp,
      observationScopes: opts.observationScopes,
      async: false,
    }));
  }

  async recall(bankId: string, query: string, opts: RecallOptions = {}): Promise<RecalledMemory[]> {
    await this.ensureBank(bankId);
    const limit = opts.limit ?? 12;
    const res = await timed('hindsight.recall', () => this.client.recall(bankId, query, {
      tags: opts.tags,
      tagsMatch: 'any',
      maxTokens: limit * 96,
      budget: opts.budget ?? 'mid',
    }));
    const rows = res.results.map((row) => toRecalled(row));
    return rows.filter((r) => matchesTags(r, opts.tags ?? [])).slice(0, limit);
  }

  async observations(bankId: string, tags: string[] = [], limit = 25): Promise<RecalledMemory[]> {
    await this.ensureBank(bankId);
    const res = await timed('hindsight.observations', () => this.client.recall(bankId, tags.join(' ') || 'what remediation actions work or fail', {
      types: ['observation'],
      includeSourceFacts: true,
      tags,
      tagsMatch: 'any',
      maxTokens: limit * 160,
      budget: 'mid',
    }));
    return res.results.map((row) => toRecalled(row)).filter((r) => matchesTags(r, tags)).slice(0, limit);
  }

  async reflect(bankId: string, query: string, context?: string): Promise<{ text: string; basedOn: string[] }> {
    await this.ensureBank(bankId);
    const res = await timed('hindsight.reflect', () => this.client.reflect(bankId, query, { budget: 'low', context, includeFacts: true }));
    const source = res.based_on;
    const items = Array.isArray(source) ? source : source && typeof source === 'object' ? Object.values(asRecord(source)) : [];
    const basedOn = items.map((item) => typeof item === 'string' ? item : item && typeof item === 'object' ? String(asRecord(item).text ?? asRecord(item).id ?? JSON.stringify(item)) : String(item));
    return { text: res.text ?? '', basedOn };
  }

  async list(bankId: string, limit = 200, opts: ListOptions = {}): Promise<RecalledMemory[]> {
    await this.ensureBank(bankId);
    const res = await timed('hindsight.list', () => this.client.listMemories(bankId, {
      limit,
      offset: opts.offset ?? 0,
      tags: opts.tags,
      tagsMatch: opts.tags?.length ? 'all_strict' : undefined,
    }));
    return (res.items ?? []).map((row) => toRecalled(row));
  }

  async directives(bankId: string): Promise<Directive[]> {
    await this.ensureBank(bankId);
    const res = await this.client.listDirectives(bankId, { limit: 50 });
    return (res.items ?? []).map((row) => toDirective(row));
  }

  async defineDirective(bankId: string, input: { name: string; content: string; priority?: number; tags?: string[] }): Promise<Directive> {
    await this.ensureBank(bankId);
    const res = await this.client.createDirective(bankId, input.name, input.content, {
      priority: input.priority ?? 0,
      tags: input.tags,
    });
    return toDirective(res);
  }

  async mentalModels(bankId: string): Promise<MentalModel[]> {
    await this.ensureBank(bankId);
    const res = await this.client.listMentalModels(bankId, { detail: 'content', limit: 50, excludePages: true });
    return (res.items ?? []).map((row) => toMentalModel(row));
  }

  async publishMentalModel(bankId: string, input: { name: string; sourceQuery: string; tags?: string[] }): Promise<MentalModel> {
    await this.ensureBank(bankId);
    const res = await this.client.createMentalModel(bankId, input.name, input.sourceQuery, {
      tags: input.tags,
      trigger: { refreshAfterConsolidation: true, mode: 'delta' },
    });
    const id = res.mental_model_id ?? '';
    const read = id ? await this.readMentalModel(bankId, id) : null;
    return read ?? { id, name: input.name, sourceQuery: input.sourceQuery, content: '', stale: false };
  }

  async readMentalModel(bankId: string, id: string): Promise<MentalModel | null> {
    await this.ensureBank(bankId);
    try {
      const res = await this.client.getMentalModel(bankId, id, { detail: 'content' });
      return toMentalModel(res);
    } catch {
      return null;
    }
  }

  async refreshMentalModel(bankId: string, id: string): Promise<MentalModel | null> {
    await this.ensureBank(bankId);
    try {
      await this.client.refreshMentalModel(bankId, id, { mode: 'full' });
      return await this.readMentalModel(bankId, id);
    } catch {
      return null;
    }
  }
}

interface OfflineRow {
  text: string;
  tags: string[];
  metadata: Record<string, unknown>;
  at: number;
}

interface OfflineBank {
  rows: OfflineRow[];
  directives: Directive[];
  models: Map<string, MentalModel>;
  modelTags: Map<string, string[]>;
}

/**
 * In-process fallback memory. It mirrors Hindsight's retain/recall/reflect surface
 * with tag filtering + a small BM25-style keyword score, and it also mirrors the
 * learning layer (observations, mental models, directives) deterministically, so
 * the whole product runs with zero API keys and the live demo can never break.
 */
export class OfflineMemory implements MemoryBackend {
  readonly kind = 'offline' as const;
  readonly online = false;
  private banks = new Map<string, OfflineBank>();

  private bank(bankId: string): OfflineBank {
    let bank = this.banks.get(bankId);
    if (!bank) {
      bank = { rows: [], directives: [], models: new Map(), modelTags: new Map() };
      this.banks.set(bankId, bank);
    }
    return bank;
  }

  async ensureBank(): Promise<void> {
    /* nothing to provision */
  }

  async probe(): Promise<MemoryProbe | null> {
    // The offline mirror is not Hindsight: there is nothing live to prove against.
    return null;
  }

  async retain(bankId: string, text: string, opts: RetainOptions = {}): Promise<void> {
    this.bank(bankId).rows.push({
      text,
      tags: opts.tags ?? [],
      metadata: opts.metadata ?? {},
      at: (opts.timestamp ?? new Date()).getTime(),
    });
  }

  async recall(bankId: string, query: string, opts: RecallOptions = {}): Promise<RecalledMemory[]> {
    const q = new Set(query.toLowerCase().match(/[a-z0-9_]+/g) ?? []);
    return this.bank(bankId).rows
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
    const rows = this.bank(bankId).rows;
    const outcomes = rows.filter((r) => r.metadata.kind === 'outcome');
    const notes = rows.filter((r) => r.metadata.kind === 'note');
    if (!rows.length) return { text: 'No incidents remembered yet. Run a few incidents and ask again.', basedOn: [] };
    const worked = outcomes.filter((r) => r.metadata.outcome === 'worked');
    const failed = outcomes.filter((r) => r.metadata.outcome === 'failed');
    const byService = new Map<string, number>();
    for (const r of outcomes) byService.set(String(r.metadata.service), (byService.get(String(r.metadata.service)) ?? 0) + 1);
    const directives = this.bank(bankId).directives.filter((d) => d.active);
    const lines = [
      `Across ${outcomes.length} remembered outcomes the agent has verified ${worked.length} fixes that work and ${failed.length} that fail.`,
      `Memory also holds ${notes.length} postmortem ${notes.length === 1 ? 'note' : 'notes'}.`,
      'Most active services: ' + [...byService.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, n]) => `${s} (${n})`).join(', ') + '.',
      'Because failed fixes are blocked, the agent stops circling the same dead ends and escalates on time.',
    ];
    if (directives.length) lines.push(`Standing directives: ${directives.map((d) => d.content).join(' ')}`);
    return { text: lines.join(' '), basedOn: rows.slice(-5).map((r) => r.text) };
  }

  async list(bankId: string, limit = 200, opts: ListOptions = {}): Promise<RecalledMemory[]> {
    const rows = this.bank(bankId).rows.filter((row) => !opts.tags?.length || opts.tags.every((tag) => row.tags.includes(tag)));
    const offset = Math.max(0, opts.offset ?? 0);
    return [...rows].reverse().slice(offset, offset + limit).map((r) => toRecalled({ text: r.text, metadata: { ...r.metadata, tags: r.tags } }));
  }

  /**
   * Consolidate raw outcomes into beliefs, exactly as Hindsight's consolidator
   * would: one belief per signature+version+action, carrying its evidence.
   */
  async observations(bankId: string, tags: string[] = [], limit = 25): Promise<RecalledMemory[]> {
    const rows = this.bank(bankId).rows.filter((r) => r.metadata.kind === 'outcome');
    const groups = new Map<string, { worked: number; failed: number; evidence: string[]; base: OfflineRow }>();
    for (const row of rows) {
      const { service, signature, version, action } = row.metadata;
      const scope = `${signature}::${version}::${action}`;
      let group = groups.get(scope);
      if (!group) {
        group = { worked: 0, failed: 0, evidence: [], base: row };
        groups.set(scope, group);
      }
      if (row.metadata.outcome === 'worked') group.worked += 1;
      else group.failed += 1;
      group.evidence.push(row.text);
    }
    const beliefs: RecalledMemory[] = [];
    for (const [scope, group] of groups) {
      const [signature, version, action] = scope.split('::') as [string, string, string];
      const service = String(group.base.metadata.service);
      const failed = group.worked === 0;
      const text = failed
        ? `On ${service} ${version}, '${signature}' is NOT resolved by ${action}: ${group.failed} verified attempt(s) failed.`
        : `On ${service} ${version}, '${signature}' is resolved by ${action}: ${group.worked} verified success(es).`;
      beliefs.push({
        text,
        kind: 'observation',
        proofCount: group.worked + group.failed,
        evidence: group.evidence,
        action,
        version,
        outcome: failed ? 'failed' : 'worked',
        serviceId: service,
        signatureId: signature,
        tags: [`service:${service}`, `sig:${signature}`, `version:${version}`, `action:${action}`, 'kind:observation'],
        at: new Date(group.base.at).toISOString(),
      });
    }
    return beliefs
      .filter((b) => matchesTags(b, tags))
      .sort((a, b) => (b.proofCount ?? 0) - (a.proofCount ?? 0))
      .slice(0, limit);
  }

  async directives(bankId: string): Promise<Directive[]> {
    return [...this.bank(bankId).directives];
  }

  async defineDirective(bankId: string, input: { name: string; content: string; priority?: number; tags?: string[] }): Promise<Directive> {
    const bank = this.bank(bankId);
    const directive: Directive = {
      id: `dir_${bank.directives.length + 1}`,
      name: input.name,
      content: input.content,
      priority: input.priority ?? 0,
      active: true,
      tags: input.tags ?? [],
    };
    bank.directives.push(directive);
    return directive;
  }

  async mentalModels(bankId: string): Promise<MentalModel[]> {
    return [...this.bank(bankId).models.values()];
  }

  async publishMentalModel(bankId: string, input: { name: string; sourceQuery: string; tags?: string[] }): Promise<MentalModel> {
    const bank = this.bank(bankId);
    const id = slug(input.name);
    const model: MentalModel = { id, name: input.name, sourceQuery: input.sourceQuery, content: '', stale: false };
    bank.models.set(id, model);
    bank.modelTags.set(id, input.tags ?? []);
    return this.refreshMentalModel(bankId, id) as Promise<MentalModel>;
  }

  async readMentalModel(bankId: string, id: string): Promise<MentalModel | null> {
    return this.bank(bankId).models.get(id) ?? null;
  }

  async refreshMentalModel(bankId: string, id: string): Promise<MentalModel | null> {
    const bank = this.bank(bankId);
    const model = bank.models.get(id);
    if (!model) return null;
    const tags = bank.modelTags.get(id) ?? [];
    const beliefs = await this.observations(bankId, tags, 200);
    model.content = renderRunbook(model, beliefs);
    model.stale = false;
    return model;
  }
}

/** Slugify a human name into a stable mental-model id. */
export function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120) || 'model';
}

/** Render a settled-knowledge document from consolidated beliefs. */
function renderRunbook(model: MentalModel & { tags?: string[] }, beliefs: RecalledMemory[]): string {
  const proven = beliefs.filter((b) => b.outcome === 'worked');
  const refused = beliefs.filter((b) => b.outcome === 'failed');
  const line = (b: RecalledMemory) =>
    `- ${b.serviceId} · \`${b.signatureId}\` · ${b.version} → \`${b.action}\` (${b.proofCount} verified outcome${b.proofCount === 1 ? '' : 's'})`;
  return [
    `# ${model.name}`,
    '',
    `_${model.sourceQuery}_`,
    '',
    `Settled from ${beliefs.length} consolidated observation${beliefs.length === 1 ? '' : 's'}.`,
    '',
    '## Verified fixes',
    proven.length ? proven.map(line).join('\n') : '_Nothing verified yet._',
    '',
    '## Known-bad fixes (do not repeat)',
    refused.length ? refused.map(line).join('\n') : '_Nothing disproven yet._',
    '',
    '> Bans come from verified outcomes only. A note that claims an action is broken cannot add a line here.',
  ].join('\n');
}

let singleton: MemoryBackend | null = null;

export function getMemory(): MemoryBackend {
  if (!singleton) singleton = config.memoryOnline ? new HindsightMemory() : new OfflineMemory();
  return singleton;
}

export function memoryMode(): 'hindsight' | 'offline' {
  return config.memoryOnline ? 'hindsight' : 'offline';
}
