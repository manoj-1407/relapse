import { afterEach, describe, expect, it, vi } from 'vitest';

const keys = ['GEMINI_API_KEY', 'LLM_API_KEY', 'OPENAI_API_KEY', 'LLM_BASE_URL', 'LLM_MODEL', 'LLM_FALLBACK_MODEL', 'RELAPSE_OFFLINE', 'RELAPSE_DB_ENABLED', 'DATABASE_URL', 'DATABASE_MIGRATION_URL', 'RELAPSE_DB_MIGRATE'];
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
  it('rejects an enabled database without a runtime connection string', async () => {
    process.env.RELAPSE_OFFLINE = '0';
    process.env.RELAPSE_DB_ENABLED = '1';
    process.env.DATABASE_URL = '';
    process.env.RELAPSE_DB_MIGRATE = '0';
    vi.resetModules();

    await expect(import('../src/config.js')).rejects.toThrow('DATABASE_URL is required when RELAPSE_DB_ENABLED=1.');
  });

  it('enables PostgreSQL when DATABASE_URL is set without RELAPSE_DB_ENABLED', async () => {
    process.env.RELAPSE_OFFLINE = '0';
    process.env.RELAPSE_DB_ENABLED = '';
    process.env.DATABASE_URL = 'postgres://runtime.invalid/relapse';
    process.env.RELAPSE_DB_MIGRATE = '0';
    vi.resetModules();

    const { config } = await import('../src/config.js');
    expect(config.database.enabled).toBe(true);
    expect(config.database.url).toBe('postgres://runtime.invalid/relapse');
  });

  it('keeps PostgreSQL disabled when RELAPSE_DB_ENABLED=0 even with a URL', async () => {
    process.env.RELAPSE_OFFLINE = '0';
    process.env.RELAPSE_DB_ENABLED = '0';
    process.env.DATABASE_URL = 'postgres://runtime.invalid/relapse';
    process.env.RELAPSE_DB_MIGRATE = '0';
    vi.resetModules();

    const { config } = await import('../src/config.js');
    expect(config.database.enabled).toBe(false);
    expect(config.database.url).toBe('');
  });

  it('requires a separate migration connection for startup migrations', async () => {
    process.env.RELAPSE_OFFLINE = '0';
    process.env.RELAPSE_DB_ENABLED = '1';
    process.env.DATABASE_URL = 'postgres://runtime.invalid/relapse';
    process.env.DATABASE_MIGRATION_URL = '';
    process.env.RELAPSE_DB_MIGRATE = '1';
    vi.resetModules();

    await expect(import('../src/config.js')).rejects.toThrow('RELAPSE_DB_MIGRATE=1 requires RELAPSE_DB_ENABLED=1 and DATABASE_MIGRATION_URL.');
  });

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
