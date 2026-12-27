import OpenAI from 'openai';
import { config } from './config.js';
import { redact } from './redact.js';

export interface LlmChoice {
  action: string;
  reason: string;
  tokens: number;
  model: string;
  source: 'model' | 'offline' | 'fallback';
  /** Secrets/PII removed from the prompt before it was sent to the provider. */
  redactions: number;
}

export interface LlmContext {
  service: string;
  version: string;
  signature: string;
  symptom: string;
  errorPattern: string;
  allowed: Record<string, string>;
  banned: string[];
  stale: string[];
  notes: string[];
  naive?: string;
}

let client: OpenAI | null = null;

function openai(): OpenAI {
  if (!client) client = new OpenAI({ apiKey: config.llm.apiKey, baseURL: config.llm.baseUrl, timeout: 20_000, maxRetries: 1 });
  return client;
}

function buildPrompt(ctx: LlmContext): { prompt: string; redactions: number } {
  const symptom = redact(ctx.symptom);
  const errorPattern = redact(ctx.errorPattern);
  const notes = ctx.notes.map((note) => redact(note));
  const redactions = symptom.count + errorPattern.count + notes.reduce((sum, note) => sum + note.count, 0);
  const prompt = [
    'You are the decision core of an on-call SRE agent. Choose exactly one remediation action.',
    '',
    `Service: ${ctx.service} (version ${ctx.version})`,
    `Signature: ${ctx.signature}`,
    `Symptom: ${symptom.text}`,
    `Representative log: ${errorPattern.text}`,
    '',
    'Allowed actions (id: description):',
    ...Object.entries(ctx.allowed).map(([id, description]) => `- ${id}: ${description}`),
    '',
    ctx.banned.length ? `FORBIDDEN actions: ${ctx.banned.join(', ')}. Never select one.` : 'No actions are currently forbidden.',
    ctx.stale.length ? `Previously worked on older versions only: ${ctx.stale.join(', ')}.` : '',
    notes.length ? `Postmortem notes:\n${notes.map((note) => `- ${note.text}`).join('\n')}` : '',
    '',
    'Return strict JSON: {"action":"<allowed action id>","reason":"<one sentence>"}.',
  ].filter(Boolean).join('\n');
  return { prompt, redactions };
}

function offlineChoose(ctx: LlmContext, source: LlmChoice['source'] = 'offline'): LlmChoice {
  const allowed = Object.keys(ctx.allowed);
  const available = allowed.filter((action) => !ctx.banned.includes(action));
  const hasMemory = ctx.banned.length > 0 || ctx.stale.length > 0 || ctx.notes.length > 0;
  const previouslySuccessful = available.filter((action) => ctx.stale.includes(action));
  const untried = available.filter((action) => !ctx.stale.includes(action));
  const ordered = hasMemory
    ? [...previouslySuccessful, ...untried]
    : ctx.naive && available.includes(ctx.naive)
      ? [ctx.naive, ...available.filter((action) => action !== ctx.naive)]
      : available;
  const action = ordered[0] ?? 'escalate';
  const label = ctx.allowed[action] ?? action;
  const reason = action === 'escalate'
    ? 'No permitted remediation actions remain. Escalating to a human.'
    : !hasMemory
      ? `No memory of '${ctx.signature}' on ${ctx.version}; selecting the default response (${label}).`
      : previouslySuccessful.includes(action)
        ? `${label} worked on an earlier version and is being retried cautiously.`
        : `${label} is the next untried action; ${ctx.banned.length} action(s) are blocked by evidence.`;
  return { action, reason, tokens: 0, model: source === 'fallback' ? 'heuristic-after-llm-error' : 'offline-heuristic', source, redactions: 0 };
}

export async function chooseAction(ctx: LlmContext): Promise<LlmChoice> {
  if (!config.llmOnline) return offlineChoose(ctx);
  const { prompt, redactions } = buildPrompt(ctx);
  const models = [config.llm.model, config.llm.fallbackModel].filter((model, index, all) => model && all.indexOf(model) === index);

  for (const model of models) {
    try {
      const response = await openai().chat.completions.create({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }],
      });
      const raw = response.choices[0]?.message?.content ?? '{}';
      const data = JSON.parse(raw) as { action?: string; reason?: string };
      const action = data.action ?? '';
      if (!action || action === 'escalate' || !Object.prototype.hasOwnProperty.call(ctx.allowed, action) || ctx.banned.includes(action)) continue;
      return {
        action,
        reason: data.reason?.trim() || 'Selected by the language model.',
        tokens: response.usage?.total_tokens ?? 0,
        model,
        source: 'model',
        redactions,
      };
    } catch {
      continue;
    }
  }

  return { ...offlineChoose(ctx, 'fallback'), redactions };
}
