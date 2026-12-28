import { datasetScenario } from './dataset.js';

export interface IncidentSpec {
  serviceId: string;
  signatureId: string;
  version: string;
}

export interface ScenarioDef {
  id: string;
  name: string;
  tagline: string;
  story: string;
  timeline: IncidentSpec[];
}

const s = (serviceId: string, signatureId: string, version: string): IncidentSpec => ({ serviceId, signatureId, version });

export const SCENARIOS: ScenarioDef[] = [
  {
    id: 'migration',
    name: 'The v2 migration',
    tagline: 'A fix that worked yesterday quietly stops working today.',
    story:
      'checkout-api keeps exhausting its database pool. The agent learns a fix, then the platform ships v2 with a new ' +
      'connection pooler and the old fix makes things worse. Watch it detect the regression within a single incident, stop ' +
      'repeating it, re-learn the version-specific fix, and then hand that knowledge to payments-gateway and inventory-api ' +
      'for free. The stateless baseline never learns — it just keeps restarting the pods.',
    timeline: [
      s('checkout-api', 'db-pool-exhaustion', 'v1'),
      s('edge-gateway', 'cache-stampede', 'v1'),
      s('search-indexer', 'oom-kill', 'v2'),
      s('auth-service', 'connection-leak', 'v2'),
      s('notifications-worker', 'queue-backlog', 'v2'),
      s('checkout-api', 'db-pool-exhaustion', 'v1'),
      s('edge-gateway', 'cache-stampede', 'v1'),
      s('search-indexer', 'oom-kill', 'v2'),
      s('notifications-worker', 'queue-backlog', 'v2'),
      s('checkout-api', 'db-pool-exhaustion', 'v1'),
      s('checkout-api', 'db-pool-exhaustion', 'v2'),
      s('checkout-api', 'db-pool-exhaustion', 'v2'),
      s('checkout-api', 'db-pool-exhaustion', 'v2'),
      s('edge-gateway', 'cache-stampede', 'v2'),
      s('edge-gateway', 'cache-stampede', 'v2'),
      s('payments-gateway', 'db-pool-exhaustion', 'v2'),
      s('inventory-api', 'db-pool-exhaustion', 'v2'),
      s('checkout-api', 'db-pool-exhaustion', 'v3'),
      s('checkout-api', 'db-pool-exhaustion', 'v3'),
      s('inventory-api', 'db-pool-exhaustion', 'v3'),
    ],
  },
  {
    id: 'onboarding',
    name: 'A week of on-call',
    tagline: 'Twenty incidents, six services, one memory.',
    story:
      'A realistic on-call week: pool exhaustion, expired certs, cache stampedes, OOM kills, queue lag and a deadlocked ' +
      'thread pool. Each time the agent meets a fresh failure mode it reaches for the textbook restart, sees it fail, and ' +
      'remembers. By the end of the week it resolves faster than it started — and when the platform ships a new version of ' +
      'auth-service, its old certificate fix still holds. The stateless baseline pays the same tax every single time.',
    timeline: [
      s('checkout-api', 'db-pool-exhaustion', 'v1'),
      s('checkout-api', 'db-pool-exhaustion', 'v1'),
      s('checkout-api', 'db-pool-exhaustion', 'v1'),
      s('auth-service', 'cert-expiry', 'v2'),
      s('auth-service', 'cert-expiry', 'v2'),
      s('auth-service', 'cert-expiry', 'v2'),
      s('edge-gateway', 'cache-stampede', 'v2'),
      s('edge-gateway', 'cache-stampede', 'v2'),
      s('edge-gateway', 'cache-stampede', 'v2'),
      s('search-indexer', 'oom-kill', 'v2'),
      s('search-indexer', 'oom-kill', 'v2'),
      s('search-indexer', 'oom-kill', 'v2'),
      s('notifications-worker', 'queue-backlog', 'v2'),
      s('notifications-worker', 'queue-backlog', 'v2'),
      s('notifications-worker', 'queue-backlog', 'v2'),
      s('payments-gateway', 'thread-deadlock', 'v1'),
      s('payments-gateway', 'thread-deadlock', 'v1'),
      s('payments-gateway', 'thread-deadlock', 'v1'),
      s('auth-service', 'cert-expiry', 'v3'),
      s('auth-service', 'cert-expiry', 'v3'),
    ],
  },
];

export function scenarioById(id: string): ScenarioDef | undefined {
  return allScenarios().find((sc) => sc.id === id);
}

/**
 * Every scenario the app can run: the two hand-tuned stories plus the one built
 * from the synthetic incident corpus. The dataset is optional at runtime — if it
 * is missing or inconsistent we fall back to the hand-tuned stories rather than
 * take the server down.
 */
export function allScenarios(): ScenarioDef[] {
  try {
    return [...SCENARIOS, datasetScenario()];
  } catch {
    return [...SCENARIOS];
  }
}
