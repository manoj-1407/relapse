import OpenAI from 'openai';
import { config } from './config.js';
import { GateOpenError, llmGate } from './gate.js';
import { redact } from './redact.js';
import { timed } from './timing.js';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Exponential backoff with jitter: `base * 2^attempt` scaled to 50-100%. */
const backoff = (base: number, attempt: number): number => {
  const ceiling = base * 2 ** attempt;
  return Math.round(ceiling / 2 + Math.random() * (ceiling / 2));
};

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
    'You are the decision core of an on-call SRE agent. Choose exactly one remediation action. Respond only in English.',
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
    'Return strict JSON with English text only: {"action":"<allowed action id>","reason":"<one sentence in English>"}.',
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

/**
 * A single JSON-mode chat turn against the same provider, gate and backoff the
 * decision core uses. Returns `null` when no model is configured or the provider
 * is unavailable, so every caller can fall back deterministically instead of
 * inventing an answer.
 */
export async function chatJson(prompt: string, temperature = 0.2): Promise<{ raw: string; tokens: number; model: string } | null> {
  if (!config.llmOnline) return null;
  const models = [config.llm.model, config.llm.fallbackModel].filter((model, index, all) => model && all.indexOf(model) === index);

  try {
    const result = await llmGate.run(async () => {
      for (const model of models) {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const response = await timed(`llm.provider.${model}`, () => openai().chat.completions.create({
              model,
              temperature,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: 'You are a JSON-only assistant. Respond only in English. Do not add commentary outside of the JSON.' },
                { role: 'user', content: prompt },
              ],
            }));
            return { raw: response.choices[0]?.message?.content ?? '{}', tokens: response.usage?.total_tokens ?? 0, model };
          } catch {
            if (attempt === 0) await sleep(backoff(300, attempt));
          }
        }
      }
      throw new Error('decision model unavailable');
    });
    llmGate.recordSuccess();
    return result;
  } catch (error) {
    if (!(error instanceof GateOpenError)) llmGate.recordFailure();
    return null;
  }
}

export async function chooseAction(ctx: LlmContext): Promise<LlmChoice> {
  if (!config.llmOnline) return offlineChoose(ctx);
  const { prompt, redactions } = buildPrompt(ctx);
  const models = [config.llm.model, config.llm.fallbackModel].filter((model, index, all) => model && all.indexOf(model) === index);

  try {
    // Queue behind the gate so a burst of judges cannot stampede the provider,
    // and short-circuit to the deterministic policy when the breaker is open.
    const choice = await timed('llm.chooseAction', () => llmGate.run(async () => {
      for (const model of models) {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const response = await timed(`llm.provider.${model}`, () => openai().chat.completions.create({
              model,
              temperature: 0.2,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: 'You are an on-call SRE decision engine. Respond only in English. Return only valid JSON.' },
                { role: 'user', content: prompt },
              ],
            }));
            const raw = response.choices[0]?.message?.content ?? '{}';
            const data = JSON.parse(raw) as { action?: string; reason?: string };
            const action = data.action ?? '';
            if (!action || action === 'escalate' || !Object.prototype.hasOwnProperty.call(ctx.allowed, action) || ctx.banned.includes(action)) return null;
            // Reject reasons that contain non-Latin characters (indicates wrong
            // language from the model) and fall back to the offline heuristic.
            const reason = (data.reason?.trim() || 'Selected by the language model.').replace(/[^\x09\x0A\x0D\x20-\x7E\u00C0-\u024F\u2018-\u201F]/g, '').trim() || 'Selected by the language model.';
            return {
              action,
              reason,
              tokens: response.usage?.total_tokens ?? 0,
              model,
              source: 'model' as const,
              redactions,
            };
          } catch {
            // One retry with exponential backoff + jitter before the next model.
            if (attempt === 0) await sleep(backoff(300, attempt));
          }
        }
      }
      throw new Error('decision model unavailable');
    }));

    if (!choice) return { ...offlineChoose(ctx, 'fallback'), redactions };
    llmGate.recordSuccess();
    return choice;
  } catch (error) {
    if (!(error instanceof GateOpenError)) llmGate.recordFailure();
    return { ...offlineChoose(ctx, 'fallback'), redactions };
  }
}
