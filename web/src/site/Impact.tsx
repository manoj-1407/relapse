import { useMemo, useState } from 'react'
import { Clock, DollarSign, TrendingDown, Users } from 'lucide-react'
import { Band, Callout, CtaBand, FaqList, PageHero, Split, StatBand } from './blocks'
import { MarketingPage } from './chrome'

interface Field {
  key: 'incidents' | 'mttr' | 'cost' | 'reduction'
  label: string
  suffix: string
  min: number
  max: number
  step: number
}

const FIELDS: Field[] = [
  { key: 'incidents', label: 'Incidents per month', suffix: '', min: 10, max: 2000, step: 10 },
  { key: 'mttr', label: 'Average time to resolve', suffix: ' min', min: 5, max: 240, step: 5 },
  { key: 'cost', label: 'Blended on-call cost', suffix: ' $/hr', min: 20, max: 300, step: 5 },
  { key: 'reduction', label: 'MTTR reduction from memory', suffix: ' %', min: 0, max: 70, step: 1 },
]

const DEFAULTS = { incidents: 120, mttr: 45, cost: 85, reduction: 40 }

/**
 * Illustrative ROI model. Deliberately transparent: every figure is a pure
 * function of the four inputs shown, so a reader can recompute it by hand. The
 * default reduction mirrors the scripted-scenario result; teams should calibrate
 * it against their own history.
 */
export function ImpactPage() {
  const [values, setValues] = useState({ ...DEFAULTS })

  const model = useMemo(() => {
    const perYear = values.incidents * 12
    const savedMinutesPerIncident = (values.mttr * values.reduction) / 100
    const minutesSaved = savedMinutesPerIncident * perYear
    const hoursSaved = minutesSaved / 60
    const costSaved = hoursSaved * values.cost
    const withMemory = values.mttr - savedMinutesPerIncident
    return { perYear, savedMinutesPerIncident, minutesSaved, hoursSaved, costSaved, withMemory }
  }, [values])

  const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`
  const hours = (n: number) => `${Math.round(n).toLocaleString('en-US')} h`

  return (
    <MarketingPage
      title="Impact"
      description="An illustrative ROI model for memory-backed incident response: set your incident volume, MTTR and on-call cost and see the hours and dollars recovered."
    >
      <PageHero
        eyebrow="Impact · ROI"
        title={<>Minutes saved are <span className="gradient-text">engineer-years recovered.</span></>}
        lead="Relapse shortens incidents in a specific, measurable way: it stops the agent repeating known-bad fixes and reuses proven ones. Move the inputs to your own environment to size the effect."
      />

      <Band eyebrow="Model it" title="Your numbers, transparent math" align="left">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="flex flex-col gap-6">
            {FIELDS.map((field) => (
              <div key={field.key}>
                <div className="flex items-baseline justify-between">
                  <label className="text-[12.5px] font-medium text-muted">{field.label}</label>
                  <span className="num text-[14px] font-semibold text-[var(--brand-2)]">
                    {values[field.key]}
                    {field.suffix}
                  </span>
                </div>
                <input
                  type="range"
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  value={values[field.key]}
                  onChange={(e) => setValues((v) => ({ ...v, [field.key]: Number(e.target.value) }))}
                  className="mt-3 w-full accent-[var(--brand-2)]"
                />
              </div>
            ))}
            <button type="button" className="btn btn-ghost w-fit" onClick={() => setValues({ ...DEFAULTS })}>
              Reset to defaults
            </button>
          </div>

          <div className="glass-2 noise relative overflow-hidden rounded-2xl p-6">
            <div className="pointer-events-none absolute inset-0 opacity-60" style={{ background: 'radial-gradient(70% 120% at 30% 0%, color-mix(in oklab, var(--brand-2) 18%, transparent), transparent 70%)' }} />
            <div className="relative">
              <div className="eyebrow">Projected annual recovery</div>
              <div className="num mt-3 text-[clamp(38px,6vw,60px)] font-semibold leading-none gradient-text">{money(model.costSaved)}</div>
              <div className="mt-2 text-[12.5px] text-muted">in on-call time, across {model.perYear.toLocaleString('en-US')} incidents per year</div>

              <div className="mt-7 grid grid-cols-2 gap-4">
                <Metric icon={<Clock size={15} />} label="Engineer-hours / yr" value={hours(model.hoursSaved)} />
                <Metric icon={<TrendingDown size={15} />} label="MTTR with memory" value={`${Math.round(model.withMemory)} min`} />
                <Metric icon={<DollarSign size={15} />} label="Saved / incident" value={money((model.savedMinutesPerIncident / 60) * values.cost)} />
                <Metric icon={<Users size={15} />} label="Incidents / yr" value={model.perYear.toLocaleString('en-US')} />
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6">
          <Callout tone="info" title="How this is computed">
            Saved time = incidents × 12 × MTTR × reduction%. Cost = saved hours × blended on-call rate. It is a linear,
            transparent model — no hidden multipliers. Defaults are illustrative; calibrate the reduction against your own
            post-incident history.
          </Callout>
        </div>
      </Band>

      <Band eyebrow="Beyond the mean" title="Why the effect compounds">
        <Split
          eyebrow="The second-order wins"
          title="Averages understate memory"
          body="MTTR is only the first-order effect. Memory also removes the repeated mistakes that cause re-pages, the escalations that pull in senior engineers, and the rediscovery tax every new service pays."
          bullets={[
            'Repeated mistakes trend toward zero, so the same failure stops costing twice',
            'Fewer escalations means senior engineers stay off the phone at 3am',
            'Knowledge transfers across services on the same signature and version',
            'Proven fixes resolve with no model call, cutting token spend too',
          ]}
          aside={
            <StatBand
              items={[
                { value: '0', label: 'Repeat mistakes in the scripted run' },
                { value: '100%', label: 'Of decisions trace to a recorded outcome' },
                { value: '0', label: 'Tokens for a memory-served fix' },
                { value: '∞', label: 'Compounds with every incident retained' },
              ]}
            />
          }
        />
      </Band>

      <Band eyebrow="Objections" title="The honest caveats">
        <FaqList
          items={[
            { q: 'Is the reduction number real?', a: 'The default 40% mirrors the scripted-scenario comparison you can run on the live proof page. It is a starting point, not a promise — your own incident history is the only number that matters, which is why the model is fully transparent.' },
            { q: 'What if memory is wrong?', a: 'Bans come only from verified outcomes, never from assertions. A stale success loses authority on a new version, and uncertainty escalates to a human instead of guessing. The trust page and the red-team harness cover this in detail.' },
            { q: 'Where does the time actually go?', a: 'Most of it is avoided re-diagnosis: the same signature returns, and instead of re-running the failed experiment the agent reuses the fix that was verified last time.' },
            { q: 'Does it need a big data set?', a: 'No. The value starts accruing with the first verified outcome; it compounds as more incidents and services are retained.' },
          ]}
        />
      </Band>

      <CtaBand
        title="See the effect, not just the estimate"
        body="Run a real scripted incident on the live service and compare the stateless and memory agents side by side."
        primary={{ label: 'Run the live proof', to: '/demo', primary: true }}
        secondary={{ label: 'How it works', to: '/how-it-works' }}
      />
    </MarketingPage>
  )
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-[14px] border border-[var(--stroke)] bg-[var(--panel)] px-4 py-3">
      <div className="flex items-center gap-2 text-[var(--brand-2)]">{icon}<span className="text-[11px] font-medium text-faint">{label}</span></div>
      <div className="num mt-1.5 text-[18px] font-semibold">{value}</div>
    </div>
  )
}
