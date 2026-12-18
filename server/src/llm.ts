import OpenAI from 'openai';
import { config } from './config.js';

export interface LlmChoice {
  action: string;
  reason: string;
  tokens: number;
  model: string;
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
  /** If provided, the offline model prefers this action (the naive "v1 bias"). */
  naive?: string;
}

let client: OpenAI | null = null;
function openai(): OpenAI {
  if (!client) client = new OpenAI({ apiKey: config.llm.apiKey, baseURL: config.llm.baseUrl, timeout: 20_000, maxRetries: 1 });
  return client;
}

function buildPrompt(ctx: LlmContext): string {
  return [
    `You are the decision core of an on-call SRE agent. An incident is firing and you must choose ONE remediation action.`,
    ``,
    `Service: ${ctx.service}  (version ${ctx.version})`,
    `Signature: ${ctx.signature}`,
    `Symptom: ${ctx.symptom}`,
    `Representative log: ${ctx.errorPattern}`,
    ``,
    `Allowed actions (id: description):`,
    ...Object.entries(ctx.allowed).map(([id, d]) => `  - ${id}: ${d}`),
    ``,
    ctx.banned.length ? `FORBIDDEN this version (already failed): ${ctx.banned.join(', ')}` : `No forbidden actions on this version yet.`,
    ctx.stale.length ? `Worked on OLDER versions only, treat with suspicion: ${ctx.stale.join(', ')}` : ``,
    ctx.notes.length ? `Team postmortem notes:\n${ctx.notes.map((n) => `  - ${n}`).join('\n')}` : ``,
    ``,
    `Choose the single most likely fix for THIS version. Reply as strict JSON: {"action": "<id>", "reason": "<one sentence>"}.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Deterministic stand-in model used when no LLM key is configured. It emulates how
 * an engineer decides: with no memory to go on it reaches for the generic response
 * ("have you tried restarting?"); once it *has* memory it reasons from it — leaning
 * on the fix that used to work, ignoring fixes that already failed, and distrusting
 * what only worked on other versions.
 */
function offlineChoose(ctx: LlmContext): LlmChoice {
  const allowed = Object.keys(ctx.allowed);
  const notBanned = allowed.filter((a) => !ctx.banned.includes(a));
  const hasMemory = ctx.banned.length > 0 || ctx.stale.length > 0 || ctx.notes.length > 0;
  const muscle = notBanned.filter((a) => ctx.stale.includes(a)); // worked on older versions
  const untried = notBanned.filter((a) => !ctx.stale.includes(a));
  const ordered = hasMemory
    ? [...muscle, ...untried]
    : ctx.naive && notBanned.includes(ctx.naive)
      ? [ctx.naive, ...notBanned.filter((a) => a !== ctx.naive)]
      : notBanned;
  const pick = ordered[0] ?? 'escalate';
  const label = ctx.allowed[pick] ?? pick;
  let reason: string;
  if (!hasMemory) {
    reason = `No memory of '${ctx.signature}' on ${ctx.version} yet; falling back to the textbook response (${label}).`;
  } else if (muscle.includes(pick)) {
    reason = `${label} worked on an earlier ${ctx.signature} version — trying it first, but watching for a regression.`;
  } else {
    reason = `${label} is the next untried fix; ${ctx.banned.length} option(s) are blocked by memory.`;
  }
  return { action: pick, reason, tokens: 0, model: 'offline-heuristic' };
}

export async function chooseAction(ctx: LlmContext): Promise<LlmChoice> {
  if (!config.llmOnline) return offlineChoose(ctx);

  const prompt = buildPrompt(ctx);
  const models = [config.llm.model, config.llm.fallbackModel].filter((m, i, a) => m && a.indexOf(m) === i);
  for (const model of models) {
    try {
      const res = await openai().chat.completions.create({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }],
      });
      const raw = res.choices[0]?.message?.content ?? '{}';
      const data = JSON.parse(raw) as { action?: string; reason?: string };
      const action = data.action ?? '';
      if (action && (action === 'escalate' || Object.prototype.hasOwnProperty.call(ctx.allowed, action))) {
        return {
          action,
          reason: data.reason ?? '',
          tokens: res.usage?.total_tokens ?? 0,
          model,
        };
      }
    } catch {
      // try the next model
    }
  }
  // Every model failed or produced junk: fall back to the deterministic heuristic.
  return { ...offlineChoose(ctx), model: 'heuristic-after-llm-error' };
}
