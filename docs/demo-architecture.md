# Demo architecture and simulated paths

Relapse is an incident-memory and guard product. It does not execute real
remediation, and it must never present simulated activity as production
infrastructure change. This audit lists every demo-specific path, where it
lives, and how it is classified.

## Classification

### 1. Removed immediately

| Item | Where | What changed |
| --- | --- | --- |
| Fake sidebar "Runtime status / LIVE" card with a fixed 75% gauge | `web/src/components/Workbench.tsx` | Removed. The sidebar now shows the real memory mode and the real persistence mode from `/api/config`. |
| Floating hero badges overlapping the illustrative decision card | `web/src/components/landing/Hero.tsx` | Removed. The card keeps its "ILLUSTRATIVE TRACE" and "Policy example" labels. |
| Unstyled `.btn-icon` controls | `web/src/index.css` | Defined the class so mobile menu and icon buttons render and size correctly. |

### 2. Required for automated testing (kept, isolated)

| Item | Where | Why it stays |
| --- | --- | --- |
| Public-demo server on port 8788 | `playwright.config.ts`, `e2e/judge-mode.spec.ts` | Tests the login-free visitor path in isolation with `RELAPSE_OFFLINE=1`. |
| Scripted scenarios and red-team fixtures | `server/src/scenarios.ts`, `server/src/redteam.ts`, `server/src/dataset.ts` | Deterministic inputs for API tests, `smoke`, and the integrity lab. Never presented as live incidents. |

### 3. Required until production infrastructure exists (kept, explicitly labelled)

| Item | Where | Behaviour |
| --- | --- | --- |
| Public sandbox mode (`RELAPSE_PUBLIC_DEMO=1`) | `server/src/server.ts`, `server/src/config.ts` | An explicitly limited, cookie-isolated sandbox, not shared operator state. Each visitor gets its own context (`visitor:<cookie>`), own session key, own memory namespace and own approval scope. The operator session is never returned to a visitor. Audit, incident history and execute routes remain operator-only (403 for visitors). |
| Simulated remediation adapters | `server/src/actions/index.ts`, `POST /api/execute` | Only `simulated` and `dryRunKubectl` (prints a command, never runs it). The UI labels the mode "Simulated" and the footer says "Simulated remediation only". |
| Demo run/fresh endpoints | `POST /api/demo/run`, `POST /api/demo/fresh` | Limited to two named scenarios and the caller's own sandbox; rate-limited. |
| Recorded coding-agent run | `GET /api/coding/recording`, `web/src/components/console/CodingAgent.tsx` | Labelled "Recorded run", with the file name shown. A live run is an explicit separate button. |

### 4. Replaceable with genuine backend functionality (already genuine when PostgreSQL is online)

| Item | Where | Status |
| --- | --- | --- |
| Approvals queue | `/api/approvals`, `/api/approvals/decide`, `/api/approvals/revoke` | Uses PostgreSQL when online; falls back to an in-process queue only when no database is connected. |
| Execution authorization | `/api/execute` | Consumes a real approval once; never executes infrastructure. |
| Audit log and incident timeline | `/api/audit`, `/api/incidents`, `/api/incidents/:id` | Real append-only records from PostgreSQL; operator-only. |
| Live proof / Hindsight surface | `/api/proof`, `/api/trust` | Reads the real backend. When Hindsight is offline the UI says "Offline deterministic mirror" instead of live. |

## Rules for future changes

- Test fixtures stay in tests and scripts. Production responses come from the
  configured backend or report that a backend is not connected.
- No simulated remediation may be described as real. Every simulated response
  carries `simulated: true` or is labelled in the UI.
- Public access, when enabled, stays a per-visitor sandbox. Do not make the
  operator session reachable without sign-in to expose a demo.
