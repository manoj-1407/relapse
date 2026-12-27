import type { ReactNode } from 'react'
import {
  BookMarked,
  Brain,
  GitBranch,
  HelpCircle,
  Layers,
  ScanSearch,
  ShieldCheck,
  Timer,
} from 'lucide-react'
import { Pill, Reveal, type Tone } from '../components/ui/Primitives'
import { MarketingPage } from './chrome'
import { Band, Callout, CtaBand, FaqList, PageHero } from './blocks'

interface Term {
  term: string
  tone?: Tone
  short: string
  body: string
}

interface TermGroup {
  id: string
  title: string
  blurb: string
  icon: ReactNode
  terms: Term[]
}

const GROUPS: TermGroup[] = [
  {
    id: 'evidence',
    title: 'The evidence states',
    blurb: 'Every stored outcome lands in exactly one of four states. The state — not a similarity score — is what changes the agent’s options.',
    icon: <BookMarked size={17} />,
    terms: [
      {
        term: 'UNSEEN',
        tone: 'muted',
        short: 'No recorded outcome',
        body: 'Nothing has been observed for this action, service and failure signature. The agent may choose it, or escalate if it is out of runway.',
      },
      {
        term: 'PROVEN',
        tone: 'ok',
        short: 'Worked on this exact version',
        body: 'A recorded success on the same service, signature and running version. A proven action can be reused directly, with no model call.',
      },
      {
        term: 'BANNED',
        tone: 'bad',
        short: 'Observed to fail here',
        body: 'An action that was actually tried and made things worse for this signature. It is removed from the choice set, not merely ranked lower.',
      },
      {
        term: 'STALE',
        tone: 'warn',
        short: 'Valid on another version',
        body: 'Evidence that once held, but was recorded against a different version than the one running now. It is never reused until it is re-verified.',
      },
    ],
  },
  {
    id: 'scope',
    title: 'How memory is scoped',
    blurb: 'The whole system turns on one idea: an outcome is only meaningful together with the context it was observed in.',
    icon: <GitBranch size={17} />,
    terms: [
      {
        term: 'Version scope',
        short: 'service · signature · version',
        body: 'The triple an outcome is bound to. A fix proven on payments v1 is a different claim from one proven on payments v2, and the product treats them separately.',
      },
      {
        term: 'Failure signature',
        short: 'The kind of breakage',
        body: 'A normalised label for what went wrong — for example db-pool-exhaustion — so that recall can find the same class of incident across time and services.',
      },
      {
        term: 'Provenance',
        short: 'Where a memory came from',
        body: 'The origin of a stored outcome: a simulated run, an operator note, or a verified record. Recall can filter on it so weak sources never masquerade as strong ones.',
      },
      {
        term: 'Freshness',
        short: 'Is it still true right now',
        body: 'A check that runs before an old memory influences the decision. When the running version moves, memories that described the old version stop counting.',
      },
    ],
  },
  {
    id: 'loop',
    title: 'The memory-to-policy loop',
    blurb: 'Four operations write, read and interrogate memory. Everything else in Relapse is built on them.',
    icon: <Brain size={17} />,
    terms: [
      {
        term: 'retain',
        short: 'Write an outcome down',
        body: 'Stores what the agent chose and what happened, tagged with the service, signature, version and outcome so it can be filtered later rather than only searched.',
      },
      {
        term: 'recall',
        short: 'Read the relevant history',
        body: 'Retrieves prior outcomes scoped to the current signature, then applies service and version policy to turn raw records into BANNED / PROVEN / STALE sets.',
      },
      {
        term: 'reflect',
        short: 'Ask what memory has learned',
        body: 'Turns a pile of outcomes into an actual lesson — “restarts never fix pool exhaustion here” — which the console surfaces as the agent’s on-call journal.',
      },
      {
        term: 'the deterministic ledger',
        short: 'An exact mirror',
        body: 'An append-only, in-process copy of every outcome that guarantees exact bans while the process runs. Hindsight is the long-term store; the ledger is the strict one.',
      },
    ],
  },
  {
    id: 'safety',
    title: 'Guardrails and language',
    blurb: 'The terms that describe what Relapse will and will not do.',
    icon: <ShieldCheck size={17} />,
    terms: [
      {
        term: 'Agent Guard',
        short: 'The decision contract',
        body: 'The boundary that inspects a proposed action and returns one of three verdicts — allow, deny or escalate — together with the evidence behind it.',
      },
      {
        term: 'Escalation',
        short: 'Hand it to a human',
        body: 'After a bounded number of strikes with no proven action, the agent stops guessing and escalates, rather than trying an action the evidence does not support.',
      },
      {
        term: 'Memory firewall',
        short: 'Scan before you store',
        body: 'Scores untrusted text for injection and secret patterns and redacts them before a single byte reaches memory, so a poisoned note cannot rewrite a ban.',
      },
      {
        term: 'Human in the loop',
        short: 'Advisory by design',
        body: 'Relapse recommends and explains. It does not run shell commands, deploy changes or restart production services; an operator approves before anything changes.',
      },
    ],
  },
  {
    id: 'proof',
    title: 'How it is proven',
    blurb: 'The vocabulary of the evaluation, so you can reproduce the claims yourself.',
    icon: <Timer size={17} />,
    terms: [
      {
        term: 'RepeatBench',
        short: 'The benchmark',
        body: 'An open benchmark for repeated-failure behaviour: a scripted timeline of incidents run twice — once stateless, once memory-backed — and compared incident by incident.',
      },
      {
        term: 'Stateless baseline',
        short: 'The control',
        body: 'The same model, prompted without memory. Comparing against it is what makes the effect of memory measurable instead of asserted.',
      },
      {
        term: 'Simulated vs live',
        short: 'Labeled, always',
        body: 'Simulated runs use the deterministic engine and need no API keys; live runs call the real model. Every surface labels which one you are looking at.',
      },
      {
        term: 'Offline mode',
        short: 'Zero external calls',
        body: 'With the offline engine enabled, the whole product — replay, benchmark, firewall, guard — runs locally with no API keys and no network dependency.',
      },
    ],
  },
  {
    id: 'stack',
    title: 'Surrounding pieces',
    blurb: 'The named parts you will see mentioned around the product.',
    icon: <Layers size={17} />,
    terms: [
      {
        term: 'Hindsight',
        short: 'The memory backend',
        body: 'The long-term memory layer Relapse is built on. It provides the named banks, structured retention and scoped recall the loop depends on.',
      },
      {
        term: 'Incident record',
        short: 'One decision, kept',
        body: 'The stored trace of a single incident: what was recalled, which actions were excluded, what was chosen and how it turned out.',
      },
      {
        term: 'Weekly digest',
        short: 'The scorecard',
        body: 'A periodic summary computed from real counters — incidents evaluated, repeats prevented, proven reuse and escalations — rather than from estimation.',
      },
      {
        term: 'Operator',
        short: 'The human',
        body: 'The person on call who reviews recommendations and approves changes. The product is decision support for this role, not a replacement for it.',
      },
    ],
  },
]

const FAQ_GROUPS: { title: string; icon: ReactNode; items: { q: string; a: ReactNode }[] }[] = [
  {
    title: 'The basics',
    icon: <HelpCircle size={16} />,
    items: [
      {
        q: 'What is Relapse, in one sentence?',
        a: 'A memory layer that makes incident-response agents remember which fixes actually failed, and blocks them from trying the same lost cause again on the version where it failed.',
      },
      {
        q: 'Is it a framework, an SDK, or a product?',
        a: 'All three. There is a running server, an operator console, a typed SDK in the monorepo, and a set of documented contracts (Agent Guard, the evidence model) you can build against.',
      },
      {
        q: 'Does it run commands on my systems?',
        a: 'No. Relapse is decision support. It recommends and explains, and requires an explicit human approval before anything changes. It never executes remediation against live infrastructure.',
      },
    ],
  },
  {
    title: 'Evidence and memory',
    icon: <BookMarked size={16} />,
    items: [
      {
        q: 'How does it know a fix failed?',
        a: 'Because an outcome was recorded. Either the simulator observed the result, or an operator recorded it. Similarity alone never promotes an action to PROVEN, and it never demotes one to BANNED.',
      },
      {
        q: 'What if two memories point opposite ways?',
        a: 'Version scope breaks the tie. Evidence recorded against the running version outranks evidence recorded against an older one, and the older one is surfaced as STALE rather than applied.',
      },
      {
        q: 'A fix worked once. Why does that not make it PROVEN forever?',
        a: 'Because “once” is bound to a version. If the running version changes, the outcome no longer describes the system in front of you. Freshness demotes it to STALE until it is re-verified.',
      },
    ],
  },
  {
    title: 'Safety',
    icon: <ShieldCheck size={16} />,
    items: [
      {
        q: 'Can a prompt-injected note rewrite a ban?',
        a: 'It is scanned before it is stored. The memory firewall flags the attack classes — injected directives and secret-shaped strings — records why, and redacts them before retention.',
      },
      {
        q: 'What happens when there is no good option?',
        a: 'The agent escalates. After a bounded number of strikes with no proven action it stops guessing and hands the incident to a human, with the trace that got it there.',
      },
    ],
  },
  {
    title: 'Evaluation and access',
    icon: <ScanSearch size={16} />,
    items: [
      {
        q: 'Is the benchmark real, or a slide?',
        a: 'It is reproducible. RepeatBench runs the same scripted timeline twice and reports the per-incident difference; the command and the numbers are in the repository.',
      },
      {
        q: 'How much of what I see is simulated?',
        a: 'Everything that runs without an API key is simulated by the deterministic engine, and it is labeled as such on every screen. Live model runs are labeled live. Nothing is presented as more than it is.',
      },
      {
        q: 'Do I need an account to try it?',
        a: 'No. The demo mode runs the whole console in a per-visitor sandbox with no login. Operator access, which unlocks the configured backend, is requested rather than self-served.',
      },
    ],
  },
]

export function GlossaryPage() {
  return (
    <MarketingPage
      title="Glossary"
      description="The vocabulary of Relapse: evidence states, version scope, the memory-to-policy loop and the guardrails."
    >
      <PageHero
        eyebrow="Reference"
        title={
          <>
            The words we use, <span className="gradient-text">defined exactly</span>.
          </>
        }
        lead="Relapse is a small vocabulary used precisely. If a term on any other page left you guessing, this is where it is pinned down."
        actions={[{ label: 'Open the live console', to: '/console' }, { label: 'Why Relapse', to: '/compare', primary: false }]}
      />

      {GROUPS.map((g, gi) => (
        <Band key={g.id} id={g.id} eyebrow={g.title} title={g.blurb}>
          <div className="mx-auto grid max-w-[1100px] gap-4 md:grid-cols-2">
            {g.terms.map((t, i) => (
              <Reveal key={t.term} delay={i * 55}>
                <div className="tile spotlight h-full p-5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {t.tone ? (
                      <Pill tone={t.tone}>{t.term}</Pill>
                    ) : (
                      <span className="num text-[13px] font-semibold text-[var(--brand-2)]">{t.term}</span>
                    )}
                    <span className="text-[11.5px] text-faint">{t.short}</span>
                  </div>
                  <p className="mt-3 text-[12.5px] leading-[1.8] text-muted">{t.body}</p>
                </div>
              </Reveal>
            ))}
          </div>
          {gi === 0 && (
            <div className="mx-auto mt-6 max-w-[1100px]">
              <Callout tone="brand" title="Four states, no similarity threshold">
                The evidence state is a fact about what was observed, not a score. That is what lets an unverified note be ignored and a
                verified fix be trusted, in the same decision.
              </Callout>
            </div>
          )}
        </Band>
      ))}

      <CtaBand
        title="See the vocabulary in motion."
        body="Every term above has a surface in the live console: the trace, the ledger, the firewall and the digest."
        primary={{ label: 'Open the live console', to: '/console' }}
        secondary={{ label: 'Read the docs', to: '/docs' }}
      />
    </MarketingPage>
  )
}

export function FaqPage() {
  return (
    <MarketingPage
      title="Frequently asked questions"
      description="The questions reviewers actually ask about Relapse, answered directly."
    >
      <PageHero
        eyebrow="Reference"
        title={
          <>
            The questions we <span className="gradient-text">actually get asked</span>.
          </>
        }
        lead="Direct answers, with the reasoning left in. If a question is not here, it is probably pinned down in the glossary — or it is genuinely still open."
        actions={[{ label: 'Open the live console', to: '/console' }, { label: 'Read the glossary', to: '/glossary', primary: false }]}
      />

      <Band
        eyebrow="Questions and answers"
        title="The questions reviewers actually ask"
        lead="Grouped the way a reviewer thinks: what it is, how it knows things, how it stays safe, and how to check any of it yourself."
      >
        <div className="mx-auto max-w-[80ch] space-y-9">
          {FAQ_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="mb-3 flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-[10px] border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]">
                  {group.icon}
                </span>
                <span className="text-[13px] font-semibold">{group.title}</span>
              </div>
              <FaqList items={group.items} />
            </div>
          ))}
        </div>
      </Band>

      <Band>
        <div className="mx-auto max-w-[80ch]">
          <Callout tone="info" title="Still unanswered?">
            Open an issue on the repository — the judge Q&amp;A document is kept alongside the code, and questions we cannot answer are
            listed as open rather than dressed up.
          </Callout>
        </div>
      </Band>

      <CtaBand
        title="The fastest answer is to run it."
        body="Open the console, fire an incident, and watch memory change the decision. No API key, no account."
        primary={{ label: 'Open the live console', to: '/console' }}
        secondary={{ label: 'How it works', to: '/how-it-works' }}
      />
    </MarketingPage>
  )
}
