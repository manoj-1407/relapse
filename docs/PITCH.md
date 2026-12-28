# Relapse — pitch and stage plan

Structure and timing for the live pitch. The **spoken lines are yours to write in your own
voice**; this document fixes the beats, the timestamps, the exact click path, and the fallback
plan so nothing is improvised under pressure. Everything here is grounded in the running app —
nothing to memorise beyond the four clicks and the closing line.

Live app: https://relapse-k19v.onrender.com · Repo: the project README.
Companion docs: [DEMO_GUIDE.md](DEMO_GUIDE.md) (walkthrough), [JUDGE_QA.md](JUDGE_QA.md) (Q&A).

---

## The one claim

> Relapse remembers which remediations **failed, on which service version, with proof** — and
> removes them from what the agent is allowed to do next. Memory changes the **action space**,
> not the wording of the prompt. Only a **verified outcome** may ban or promote an action.

Say the claim, then prove it once. Do not tour the UI.

---

## 90-second cut (use if you are short)

Goal: one decision visibly changes because of memory, and one ban is provably evidence-backed.

**0:00–0:12 — Problem.** On-call sees the same failure again; most tools show you the old
incident but the next decision does not actually change.

**0:12–0:35 — Clicks.** `/console` → **Incident lab → Live test**. Service `checkout-api`,
signature `db-pool-exhaustion`, version `v1`. Click **Run comparison** (or **Run ×3**). Two
cards render side by side: the stateless agent reaches for the generic restart; the memory
agent decides from recalled outcomes.

**0:35–1:05 — The turn.** Point at the memory card: a fix that failed on `v1` now sits under
**banned** and is gone from the candidate set; a fix that worked shows under **proven** and is
reused **with no model call and zero tokens**. On a version bump the same success becomes
**stale** — "it worked yesterday" is not proof today.

**1:05–1:25 — The proof of trust.** Open **Integrity lab → Run attack**. A poisoned note slanders
a fix that works. The note is **quarantined**; the defended decision is **identical** to the
baseline; the gullible alternative switched to the decoy and **failed**.

**1:25–1:30 — Close.** Land the line (below). Stop talking.

---

## 3-minute cut (the full pitch)

**0:00–0:20 — Frame.**
Say: on-call meets the same failure weeks later; the interesting problem is not retrieval, it is
making the next decision *change*. Then move to the console.

**0:20–0:45 — Baseline.**
Click path: `/console` → sign in → **Incident lab → Live test**. Optionally open **Scenarios**,
run **The v2 migration**. The same timeline runs twice — a stateless agent and the memory agent —
so the comparison is controlled, not asserted.

**0:45–1:25 — Memory changes the decision.**
Click path: back to **Live test**; service `checkout-api`, signature `db-pool-exhaustion`,
version `v1`; click **Run comparison** twice. On the second run, point at the memory card: the
failed fix is **banned** (removed from the allowlist the model even sees), a worked fix is
**proven** and reused with zero tokens. Show the ordered **reasoning trace** and the evidence
classes: `banned · proven · stale · transfer`.

**1:25–1:50 — Version awareness and transfer.**
Bump the version to `v2` and run again: the `v1` success becomes **stale**, not proof. Then point
at **transfer** — a fix proven on the same signature+version by *another* service is reused, and
a fix that failed elsewhere is counted against it. "This is how one service's experience helps
another — and how a bad fix is stopped fleet-wide."

**1:50–2:20 — The trust boundary (the sharp bit).**
Click path: **Integrity lab** → pick the same service/signature/version → **Run attack**. The
hostile note wants to ban a working fix. Show the integrity report: the claim is refused because
there is no **verified failure** on this version. Narrate the trust order — **verified outcome >
consolidated observation > assertion** — and that the gullible agent failed while the defended
one did not move.

**2:20–2:45 — Hindsight beyond retain/recall.**
Click path: **Hindsight surface → Memory surface**. Show **consolidated observations** (each with
a proof count), the **directives**, and a **living runbook**; publish one and read it back. The
optional `curl` equivalents are in [JUDGE_QA.md](JUDGE_QA.md). "Hindsight consolidates and keeps
a runbook current; the policy decides only from evidence."

**2:45–3:00 — Close.**
Optional two-second glance at **Memory graph**. Then the closing line. Stop.

---

## The closing line

> Relapse doesn't just remember the last incident. It uses the outcome to change what it does
> next — and it only trusts evidence, not notes.

_(Swap for your own phrasing; keep the two halves: policy change + evidence-only.)_

---

## If the demo dies (fallback ladder)

Work down the ladder without narrating the failure. Always have rung 1 ready.

1. **Second tab, already warm.** Keep a tab open on the live site **and** a local
   `RELAPSE_OFFLINE=1 npm run dev` (deterministic, no keys, never flakes). If the network or the
   hosted instance stalls, switch to the local tab and keep the same clicks.
2. **Pre-recorded screencast.** A 60-second recording of the exact click path above, playing
   from a second device. It shows the same banned/proven/stale/transfer cards. Narrate over it as
   if live.
3. **Raw API, no UI.** `curl` shows the verdict is real and not staged (protected routes need the
   operator session cookie, or a public-demo deployment):
   ```sh
   curl -sX POST https://relapse-k19v.onrender.com/api/guard \
     -H 'content-type: application/json' \
     -b "relapse_session=<your cookie>" \
     -d '{"domain":"sre","subject":"checkout-api",
          "context":{"version":"v9","signature":"db-pool-exhaustion","env":"prod"},
          "proposedAction":"raise_pool_size"}'
   ```
   Show the JSON: `verdict`, the evidence array with `class`, and the `requestId`. The verdict is
   the product; the console is one way to see it.
4. **Train the audience on the answers.** If nothing renders at all, switch to
   [JUDGE_QA.md](JUDGE_QA.md): the 30-second pitch, the two hard questions, and the three cold
   answers. The claim stands without a screen.

**Never** claim a live infrastructure change happened. Remediation is **simulated**; say so
plainly if asked, and point at the red-team as the part that *is* real and reproducible.

---

## Pre-flight (5 minutes before you walk on)

- [ ] Hosted app loads and `/api/config` reports the memory mode you expect.
- [ ] Operator sign-in works; the second tab is already signed in.
- [ ] `checkout-api` / `db-pool-exhaustion` / `v1` is selected in **Live test**.
- [ ] **Integrity lab** attack has been run once (so the result renders instantly on stage).
- [ ] Local offline instance is running as the fallback tab.
- [ ] Screencast queued on a second device; screen-recording checklist in
      [DEMO_GUIDE.md](DEMO_GUIDE.md) followed.
- [ ] Browser zoom large enough to read; notifications silenced.
