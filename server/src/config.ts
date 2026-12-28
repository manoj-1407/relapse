import { config as loadEnv } from 'dotenv';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');

for (const candidate of [
  resolve(repoRoot, '.env'),
  resolve(repoRoot, '.env.local'),
  resolve(here, '..', '.env'),
]) {
  if (existsSync(candidate)) loadEnv({ path: candidate, override: false });
}

const flag = (value: string | undefined) => value === '1' || value === 'true' || value === 'yes';

const forcedOffline = flag(process.env.RELAPSE_OFFLINE);
const databaseEnabled = !forcedOffline && flag(process.env.RELAPSE_DB_ENABLED);
const databaseUrl = databaseEnabled ? process.env.DATABASE_URL ?? '' : '';
const migrationUrl = process.env.DATABASE_MIGRATION_URL ?? '';
const migrateOnStart = flag(process.env.RELAPSE_DB_MIGRATE);

if (databaseEnabled && !databaseUrl) throw new Error('DATABASE_URL is required when RELAPSE_DB_ENABLED=1.');
if (migrateOnStart && (!databaseEnabled || !migrationUrl)) throw new Error('RELAPSE_DB_MIGRATE=1 requires RELAPSE_DB_ENABLED=1 and DATABASE_MIGRATION_URL.');

const geminiOnly = Boolean(process.env.GEMINI_API_KEY && !process.env.LLM_API_KEY && !process.env.OPENAI_API_KEY);

export const config = {
  port: Number(process.env.PORT ?? 8787),
  host: process.env.HOST ?? '0.0.0.0',
  bankId: process.env.HINDSIGHT_BANK_ID || 'relapse-mxsj2vbs',

  hindsight: {
    apiKey: process.env.HINDSIGHT_API_KEY ?? '',
    baseUrl: process.env.HINDSIGHT_BASE_URL ?? 'https://api.hindsight.ai',
  },

  llm: {
    apiKey: process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY || '',
    baseUrl: process.env.LLM_BASE_URL || (geminiOnly ? 'https://generativelanguage.googleapis.com/v1beta/openai/' : 'https://api.groq.com/openai/v1'),
    model: process.env.LLM_MODEL || (geminiOnly ? 'gemini-3.5-flash-lite' : 'openai/gpt-oss-120b'),
    fallbackModel: process.env.LLM_FALLBACK_MODEL || (geminiOnly ? 'gemini-3.8-flash' : 'qwen/qwen3-32b'),
  },

  forcedOffline,
  publicDemo: flag(process.env.RELAPSE_PUBLIC_DEMO),

  /**
   * Shared secret for HMAC-signed alert ingest (`/api/ingest/*`). When set, a
   * request must carry a valid `x-relapse-signature` or it is refused; when
   * unset, ingest falls back to the operator session / public-demo gate.
   */
  ingest: {
    secret: process.env.RELAPSE_INGEST_SECRET ?? '',
  },

  /** Global kill-switch: when set, every mutating API route returns 503. */
  get readonly(): boolean {
    return flag(process.env.RELAPSE_READONLY);
  },

  auth: {
    email: process.env.RELAPSE_ADMIN_EMAIL ?? '',
    passwordHash: process.env.RELAPSE_ADMIN_PASSWORD_SCRYPT ?? '',
    passwordSalt: process.env.RELAPSE_ADMIN_PASSWORD_SALT ?? '',
    secret: process.env.RELAPSE_AUTH_SECRET ?? '',
    get enabled(): boolean {
      return Boolean(this.email && /^[a-f0-9]{128}$/i.test(this.passwordHash) && /^[a-f0-9]{32}$/i.test(this.passwordSalt) && this.secret.length >= 32);
    },
  },

  database: {
    enabled: databaseEnabled,
    url: databaseUrl,
    migrationUrl,
    migrateOnStart,
  },

  /** Hindsight is used only when a key is present and offline mode is off. */
  get memoryOnline(): boolean {
    return !forcedOffline && this.hindsight.apiKey.length > 0;
  },

  /** The model is used only when a key is present and offline mode is off. */
  get llmOnline(): boolean {
    return !forcedOffline && this.llm.apiKey.length > 0;
  },
};

export type Config = typeof config;
