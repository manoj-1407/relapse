# Contributing to Relapse

Thanks for looking. Relapse is an npm-workspaces monorepo (`server`, `web`,
`packages/sdk`). This file covers the setup, the checks a change must pass, and
the conventions we hold to.

## Ground rules

1. **Never fabricate results.** Any number, benchmark or "finding" in docs, UI
   or the README must come from a command that was actually run, with the
   backend labelled (**live Hindsight** vs the **offline mirror**).
2. **Never present offline-mirror output as Hindsight behaviour.** The offline
   backend is a deterministic mirror for tests and offline demos; say so first.
3. **Remediation is simulated.** Do not claim real remediation, real MTTR gains,
   or multi-tenant isolation. Keep the honest wording in `docs/SECURITY.md`.
4. **Do not weaken or delete tests to get green.** If a count legitimately
   changes, update the assertion and say so in the commit.
5. **No secrets.** The redaction test corpus assembles fake tokens at runtime so
   push protection stays quiet — keep it that way.

## Setup

```bash
npm ci
npm run dev          # API on :8787, web on :5173
```

The whole stack runs with **zero API keys**: without `HINDSIGHT_API_KEY` and
`LLM_API_KEY` the server uses the offline memory mirror and the deterministic
policy, and every surface labels itself accordingly.

## The gate (run before every commit)

```bash
npm run typecheck && npm test && npm run build
```

Before pushing to `main`, also run:

```bash
npm run test:e2e && npm run smoke
```

CI runs the same commands, plus `npm audit`, the reproducible benchmark, and the
PostgreSQL schema/RLS integration job.

## Commits

- One task per commit, conventional message: `feat:`, `fix:`, `docs:`, `chore:`,
  `test:`, `perf:`.
- New dependencies need a one-line reason in the commit body.
- Keep `main` deployable at all times.

## Everything else

- Code of conduct: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- Security policy and reporting: [SECURITY.md](SECURITY.md).
- The full work order and honesty rules live in `docs/WORK_ORDER.md`.
