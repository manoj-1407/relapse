# Security policy

## Reporting a vulnerability

Please do **not** open a public issue for a security problem. Report it privately
through [GitHub Security Advisories](https://github.com/manoj-1407/relapse/security/advisories/new),
or send a direct message to **manoj-1407** on GitHub.

Include what you found, how to reproduce it, and the impact you believe it has.
We aim to acknowledge a report within a few days and will keep you updated while
we investigate.

## Scope of the current build

Relapse is a **hackathon-stage demonstration**. Read this before you test it:

- **Remediation is simulated.** The agent decides and scores actions in a
  simulator; it never executes anything against real infrastructure, and no live
  cloud, Kubernetes or monitoring credentials are connected.
- **The operator login is single-account.** There is no public sign-up and **no
  multi-tenant isolation**. Do not treat the hosted build as a multi-customer
  SaaS identity layer.
- **PostgreSQL is optional** and disabled by default. Enabling it requires a
  provisioned database, migration-role credentials, and a restricted runtime
  role that must not be a superuser, table owner, or `BYPASSRLS`.
- **Rate limits are process-local.** They do not coordinate across instances.

Full details, the session model, and the pre-production checklist are in
[docs/SECURITY.md](docs/SECURITY.md).

## What counts as a vulnerability here

Useful reports include: authentication or session bypass, a way to make the
public demo write into the shared operator bank, secrets or PII leaking into
retained memory or logs despite the redactor, an injection that makes a note
become *evidence* (see the Integrity lab and the memory firewall), or any way to
trigger unsimulated execution.

## Reporting a false claim instead

If the UI, docs or README appear to claim more than the code does (real
remediation, production MTTR, multi-tenant isolation), that is a documentation
bug worth an issue — honesty is a rule in this repository, not a nicety.
