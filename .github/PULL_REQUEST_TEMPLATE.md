## What this changes

A short description of the change and why.

## Honesty checklist

- [ ] Any number or "finding" here comes from a command I actually ran, with the
      backend labelled (live Hindsight vs offline mirror).
- [ ] No offline-mirror output is presented as Hindsight behaviour.
- [ ] I did not claim real remediation, production MTTR gains, or multi-tenant
      isolation.
- [ ] I did not weaken or delete a test to get green (or the assertion genuinely
      changed and I said so).

## Gate

- [ ] `npm run typecheck && npm test && npm run build`
- [ ] `npm run test:e2e && npm run smoke` (for pushes to `main`)

## Notes for the reviewer

Anything non-obvious: a trade-off, a follow-up, or a place the demo is still
simulated.
