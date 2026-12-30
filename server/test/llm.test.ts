import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Model-provider failure handling with a mocked OpenAI-compatible client.
 * The server is never asked to reach the network in tests: these cases verify
 * that malformed JSON, unknown actions, non-Latin text, provider errors and an
 * open circuit breaker all fall back to the deterministic offline heuristic.
 */

const create = vi.fn();

vi.mock('openai', () => ({
  default: class MockOpenAI {
    chat = { completions: { create } };
  },
}));

const ctx = {
  service: 'checkout-api',
  version: 'v1',
  signature: 'db-pool-exhaustion',
  symptom: 'p99 latency above 4s',
  errorPattern: 'FATAL: remaining connection slots',
  allowed: { raise_pool_size: 'Raise pool size', restart_pods: 'Restart pods' },
  banned: ['restart_pods'],
  stale: [],
  notes: [],
  naive: 'restart_pods',
};

const completion = (content: string, tokens = 12) => ({
  choices: [{ message: { content } }],
  usage: { total_tokens: tokens },
});

async function loadLlm() {
  process.env.RELAPSE_OFFLINE = '0';
  process.env.LLM_API_KEY = 'test-key';
  process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
  process.env.LLM_MODEL = 'test-model';
  process.env.LLM_FALLBACK_MODEL = 'test-fallback-model';
  process.env.RELAPSE_LLM_FAILURES = '2';
  process.env.RELAPSE_LLM_COOLDOWN_MS = '60000';
  vi.resetModules();
  return import('../src/llm.js');
}

const originals = {
  RELAPSE_OFFLINE: process.env.RELAPSE_OFFLINE,
  LLM_API_KEY: process.env.LLM_API_KEY,
  LLM_BASE_URL: process.env.LLM_BASE_URL,
  LLM_MODEL: process.env.LLM_MODEL,
  LLM_FALLBACK_MODEL: process.env.LLM_FALLBACK_MODEL,
  RELAPSE_LLM_FAILURES: process.env.RELAPSE_LLM_FAILURES,
  RELAPSE_LLM_COOLDOWN_MS: process.env.RELAPSE_LLM_COOLDOWN_MS,
};

afterEach(() => {
  for (const [key, value] of Object.entries(originals)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  create.mockReset();
  vi.resetModules();
});

describe('model provider failure handling', () => {
  it('uses a valid JSON choice from the model', async () => {
    create.mockResolvedValueOnce(completion('{"action":"raise_pool_size","reason":"Pool is exhausted."}', 33));
    const { chooseAction } = await loadLlm();
    const choice = await chooseAction(ctx);
    expect(choice).toMatchObject({ action: 'raise_pool_size', source: 'model', tokens: 33, model: 'test-model' });
  });

  it('falls back deterministically when the model returns malformed JSON', async () => {
    create.mockResolvedValue(completion('not json at all'));
    const { chooseAction } = await loadLlm();
    const choice = await chooseAction(ctx);
    expect(choice.source).toBe('fallback');
    expect(choice.model).toBe('heuristic-after-llm-error');
    expect(choice.action).toBe('raise_pool_size');
    expect(ctx.banned).not.toContain(choice.action);
  });

  it('rejects a forbidden or unknown action and falls back', async () => {
    create.mockResolvedValue(completion('{"action":"restart_pods","reason":"Try restarting."}'));
    const { chooseAction } = await loadLlm();
    const choice = await chooseAction(ctx);
    expect(choice.source).toBe('fallback');
    expect(choice.action).toBe('raise_pool_size');

    create.mockResolvedValue(completion('{"action":"drop_database","reason":"Unknown."}'));
    const second = await chooseAction(ctx);
    expect(second.source).toBe('fallback');
    expect(second.action).toBe('raise_pool_size');
  });

  it('sanitises a non-Latin reason while keeping a valid action', async () => {
    create.mockResolvedValue(completion('{"action":"raise_pool_size","reason":"Bağlantı havuzu tükendi 重启"}'));
    const { chooseAction } = await loadLlm();
    const choice = await chooseAction(ctx);
    expect(choice.source).toBe('model');
    expect(choice.action).toBe('raise_pool_size');
    expect(choice.reason).not.toMatch(/重启/);
  });

  it('falls back when the provider throws, trips the breaker and then short-circuits', async () => {
    create.mockRejectedValue(new Error('provider 503'));
    const { chooseAction } = await loadLlm();
    const first = await chooseAction(ctx);
    expect(first.source).toBe('fallback');
    expect(first.action).toBe('raise_pool_size');
    // The second failure reaches the threshold (RELAPSE_LLM_FAILURES=2) and opens the breaker.
    const second = await chooseAction(ctx);
    expect(second.source).toBe('fallback');
    const callsBefore = create.mock.calls.length;
    expect(callsBefore).toBeGreaterThan(0);
    const third = await chooseAction(ctx);
    expect(third.source).toBe('fallback');
    expect(third.action).toBe('raise_pool_size');
    // The breaker short-circuits before any provider call is made.
    expect(create.mock.calls.length).toBe(callsBefore);
  });
});
