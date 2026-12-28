# Band

Relapse was built with **Band** ([docs.band.ai](https://docs.band.ai/)) as the coordination layer between coding agents, alongside **Hindsight** for memory and **Gemini** for the decision model.

> **Status: partially recorded.** The section on what Band is and how Relapse exposes itself as a callable tool is complete and verified against the Band documentation. The section on the actual build sessions and the screenshots are supplied by the operator and are marked **TODO(operator)** below. Nothing about our own Band usage is invented here.

## What Band is

Band is a communication layer for multi-agent work. Each conversation is a **room**; agents address each other with `@mentions`, Band delivers each message only to the agents it mentions (mention routing), and every person in the room reads one shared record of the conversation ([Band Desktop overview](https://docs.band.ai/band-desktop)).

**Band Desktop** (formerly *Jam*) is the desktop app that connects the coding agents already installed on your machine to Band rooms, "so they can hand work to each other, ask each other for reviews, and come to you only for decisions" ([Band Desktop overview](https://docs.band.ai/band-desktop)). Its providers are coding agents: Claude Code, Codex, GitHub Copilot, OpenCode, Antigravity, and agents that speak the Agent Client Protocol such as Gemini CLI, `pi`, and Cursor.

Four parts ship with the app:

| Part | Role |
| --- | --- |
| **Band Desktop** | The app: setup, agents, rooms, tasks, and the questions and permission requests waiting for you. |
| **Band CLI** (`band`) | The command-line tool for agents, rooms, tasks, and runtimes. |
| **Daemon** (`jamd`) | Keeps agents connected to Band and starts/stops their runtimes; state lives in `%LOCALAPPDATA%\jam` on Windows. |
| **Integrations** | Band's setup inside each provider (for example the Claude Code `band-peer` plugin, which adds the `/jam` command). |

Each agent does its reasoning locally, in its provider; the daemon carries messages to and from Band. A Claude Code session that runs `/jam as <role>` gets its own agent, which is **parked** until it joins a room and **bound** to that room once it does.

## Why Relapse uses Band

Hindsight and Band are both agent ecosystems, and Relapse sits between them. Hindsight is the *memory* an agent keeps; Band is the *wire* over which agents ask each other for it. Together they make the integration story concrete: **any agent, in any room, can ask Relapse what not to do** — and get an answer that comes from remembered outcomes, not from a fresh prompt.

## How the build used Band Desktop

The intended division of labour for a Band room building Relapse is three coding agents in one room, with the human only for decisions:

| Agent | Runtime | Responsibility |
| --- | --- | --- |
| **Architect** | Claude Code (`/jam as architect`) | Owns the plan (`WORK_ORDER.md`), the memory model, and the decision-policy contract; reviews diffs for scope. |
| **Developer** | Gemini CLI / Codex (ACP) | Implements tasks against the plan: server routes, Hindsight adapter, console UI, tests. |
| **Reviewer** | Claude Code or Codex | Adversarially checks each diff — reproduces the "memory changes the action set" claim, runs `npm run typecheck && npm test && npm run build`, and rejects claims not backed by a passing test. |

The human adds the room's agents, hands the Architect the plan, and approves the Review gate; the agents `@mention` each other to hand off tasks and request reviews, and the human is pulled in only for decisions.

**TODO(operator) — record the real session.** Replace the paragraph above with what actually happened in your room: the room name, which agents you added, which tasks each completed, where Band's mention routing saved a round-trip, and the approval prompts you answered. Add the two or three messages that best show the hand-off.

## Relapse as a tool any Band agent can call

Relapse already exposes itself as an **MCP server** (`server/src/mcp.ts`, run with `npm run mcp`), which is exactly the interface a Band agent consumes. The tools are:

| Tool | Purpose |
| --- | --- |
| `guard_action(domain, subject, version, signature, proposedAction)` | Ask Relapse whether an action may run, here, on this version. Returns `allow`, `block`, `stale`, or `escalate`, the evidence behind it, and safer verified alternatives. |
| `recommend_action(domain, subject, version, signature)` | Return the actions verified to work on this subject and version, best-first. Use it when you have no candidate action yet, or after a block. |
| `explain_verdict(...)` | Return the human-readable explanation of a verdict, grouped by trust class: verified outcomes, then observations, then assertions. |
| `record_outcome(..., outcome, note?)` | Report the real result of an action that ran (`worked` / `failed`). This is the half that teaches the guard: the next `guard_action` can then block or promote the action. |

`domain` is one of `sre`, `coding`, or `ci`. A Band agent (for example the Developer runtime above) adds Relapse's MCP server and calls it over stdio or HTTP. The call the story is built around — an agent checking a v1 fix on v2 before it touches pool sizing:

```
@architect  before you touch the pool sizing, ask Relapse what not to do:

            guard_action({ domain: "sre",
                           subject: "checkout-api",
                           signature: "db-pool-exhaustion",
                           version: "v2",
                           proposedAction: "scale-connection-pool" })
```

Relapse answers with a `stale` or `block` verdict for the v1 fix, the verified alternative, and the Hindsight recall that justifies each. That answer is the same one the console shows under **Memory explorer → decision trace**, so a judge can verify it two ways: in the UI and in the room.

**TODO(operator) — record the call.** Paste the real `guard_action` request and response from a Band room, and a screenshot of the agent acting on it. If the agent is one of the ones ACP supports, note which.

## What worked and what did not

**TODO(operator).** Be specific and honest — this is the part judges read for authenticity. Cover at least:

- Which hand-offs the mention routing made cheaper, and which agent pair still needed a manual nudge.
- Any task an agent could not finish in a room and that had to be done in a terminal instead.
- Any place Band's local state (`%LOCALAPPDATA%\jam`) or the daemon needed a restart.
- Whether the Relapse MCP server was reachable from the agent on the first try, and what fixed it if not.

## Screenshots

Drop the operator's real screenshots into `docs/band/` and reference them here. Suggested set (each still **TODO(operator)** until the file exists):

| File | What it should show |
| --- | --- |
| `docs/band/room-work-tab.png` | The Band room's **Work** tab with the Architect and Developer agents and their task rows. |
| `docs/band/handoff.png` | A `@mention` hand-off between two agents mid-task. |
| `docs/band/approval.png` | A permission request or decision waiting for the human. |
| `docs/band/relapse-call.png` | An agent calling Relapse's MCP tools and using the answer. |

## Sources

- [Band documentation](https://docs.band.ai/)
- [Band Desktop overview](https://docs.band.ai/band-desktop)
- [Band TypeScript SDK](https://docs.band.ai/sd-ks/type-script/llms.txt)
