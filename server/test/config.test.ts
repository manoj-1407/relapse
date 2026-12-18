import { afterEach, describe, expect, it, vi } from 'vitest';

const keys = ['GEMINI_API_KEY', 'LLM_API_KEY', 'OPENAI_API_KEY', 'LLM_BASE_URL', 'LLM_MODEL', 'LLM_FALLBACK_MODEL', 'RELAPSE_OFFLINE'];
const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of keys) {
    const value = original[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.resetModules();
});

describe('LLM provider configuration', () => {
  it('selects Gemini defaults when only GEMINI_API_KEY is configured', async () => {
    process.env.GEMINI_API_KEY = 'gemini-test-key';
    process.env.LLM_API_KEY = '';
    process.env.OPENAI_API_KEY = '';
    process.env.LLM_BASE_URL = '';
    process.env.LLM_MODEL = '';
    process.env.LLM_FALLBACK_MODEL = '';
    process.env.RELAPSE_OFFLINE = '0';
    vi.resetModules();

    const { config } = await import('../src/config.js');

    expect(config.llm.apiKey).toBe('gemini-test-key');
    expect(config.llm.baseUrl).toBe('https://generativelanguage.googleapis.com/v1beta/openai/');
    expect(config.llm.model).toBe('gemini-3.5-flash-lite');
    expect(config.llm.fallbackModel).toBe('gemini-3.8-flash');
    expect(config.llmOnline).toBe(true);
  });
});
