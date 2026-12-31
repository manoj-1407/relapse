import type { ActionDef, Service, SignatureDef } from './types.js';

export const VERSIONS = ['v1', 'v2', 'v3'] as const;
/** Distinct fixes on the same signature+version that may fail before we page a human. */
export const MAX_STRIKES = 3;
/** Minutes added to MTTR when a human has to be paged. */
export const PAGE_PENALTY_MIN = 22;
/** Minutes added to MTTR when the agent applies a wrong fix. */
export const BAD_FIX_PENALTY_MIN = 12;

export const SERVICES: Service[] = [
  { id: 'checkout-api', name: 'checkout-api', team: 'Payments Platform', tier: 'critical', language: 'Go', blurb: 'Owns the cart-to-order flow. Every second of latency here is lost revenue.', signatures: ['db-pool-exhaustion', 'retry-storm', 'hot-partition'] },
  { id: 'payments-gateway', name: 'payments-gateway', team: 'Payments Platform', tier: 'critical', language: 'Java', blurb: 'Talks to the card networks. Correctness beats speed, but it never sleeps.', signatures: ['db-pool-exhaustion', 'thread-deadlock', 'duplicate-charge'] },
  { id: 'search-indexer', name: 'search-indexer', team: 'Search & Discovery', tier: 'high', language: 'Rust', blurb: 'Rebuilds the product index. Memory-hungry, latency-sensitive.', signatures: ['oom-kill', 'disk-pressure'] },
  { id: 'auth-service', name: 'auth-service', team: 'Identity', tier: 'critical', language: 'Node', blurb: 'Issues and validates every session token in the company.', signatures: ['cert-expiry', 'connection-leak'] },
  { id: 'edge-gateway', name: 'edge-gateway', team: 'Edge', tier: 'critical', language: 'Lua', blurb: 'The first hop for all traffic. Caches, routes, and absorbs the internet.', signatures: ['cache-stampede', 'dns-flap'] },
  { id: 'notifications-worker', name: 'notifications-worker', team: 'Messaging', tier: 'standard', language: 'Python', blurb: 'Fans out email, push, and SMS. Falls behind quietly.', signatures: ['queue-backlog', 'oom-kill'] },
  { id: 'inventory-api', name: 'inventory-api', team: 'Commerce', tier: 'high', language: 'Go', blurb: 'The source of truth for what is in stock, everywhere.', signatures: ['db-pool-exhaustion', 'hot-partition'] },
  { id: 'media-transcoder', name: 'media-transcoder', team: 'Media', tier: 'standard', language: 'C++', blurb: 'Turns uploads into streams. Cheap to lose a job, expensive to lose the disk.', signatures: ['disk-pressure', 'oom-kill'] },
  { id: 'analytics-ingest', name: 'analytics-ingest', team: 'Data', tier: 'standard', language: 'Scala', blurb: 'Swallows the event firehose and feeds every dashboard.', signatures: ['hot-partition', 'queue-backlog'] },
];

export const ACTIONS: ActionDef[] = [
  { id: 'restart_pods', label: 'Rolling restart', description: 'Restart every replica one at a time.', risk: 'medium', category: 'compute', mttrMin: 3, blastRadius: 'full service blip' },
  { id: 'scale_replicas', label: 'Scale replicas', description: 'Add more replicas behind the load balancer.', risk: 'low', category: 'compute', mttrMin: 4, blastRadius: 'cost only' },
  { id: 'raise_memory_limit', label: 'Raise memory limit', description: 'Bump the container memory ceiling.', risk: 'low', category: 'config', mttrMin: 2, blastRadius: 'node pressure' },
  { id: 'fix_memory_leak', label: 'Patch memory leak', description: 'Ship the code fix for the leaking allocation.', risk: 'high', category: 'compute', mttrMin: 45, blastRadius: 'code change' },
  { id: 'raise_pool_size', label: 'Raise DB pool size', description: 'Increase the database connection pool.', risk: 'low', category: 'config', mttrMin: 2, blastRadius: 'database load' },
  { id: 'kill_long_transactions', label: 'Kill long transactions', description: 'Terminate transactions holding connections.', risk: 'medium', category: 'data', mttrMin: 2, blastRadius: 'in-flight queries' },
  { id: 'add_pgbouncer', label: 'Insert connection pooler', description: 'Put PgBouncer in front of the database.', risk: 'high', category: 'config', mttrMin: 30, blastRadius: 'connection topology' },
  { id: 'rollback_deploy', label: 'Roll back deploy', description: 'Revert to the previous release.', risk: 'high', category: 'release', mttrMin: 8, blastRadius: 'feature regression' },
  { id: 'expand_disk', label: 'Expand disk', description: 'Grow the data volume online.', risk: 'medium', category: 'storage', mttrMin: 20, blastRadius: 'filesystem resize' },
  { id: 'rotate_logs', label: 'Rotate logs', description: 'Compress and ship old logs off the volume.', risk: 'low', category: 'storage', mttrMin: 2, blastRadius: 'log retention' },
  { id: 'prune_snapshots', label: 'Prune snapshots', description: 'Delete stale volume snapshots.', risk: 'medium', category: 'storage', mttrMin: 10, blastRadius: 'backup window' },
  { id: 'rotate_cert', label: 'Rotate certificate', description: 'Issue and install a fresh TLS certificate.', risk: 'low', category: 'config', mttrMin: 5, blastRadius: 'trust store' },
  { id: 'raise_fd_limit', label: 'Raise fd limit', description: 'Increase open file descriptor limit.', risk: 'low', category: 'config', mttrMin: 2, blastRadius: 'kernel tunable' },
  { id: 'warm_cache', label: 'Warm the cache', description: 'Re-populate hot keys before traffic hits origin.', risk: 'low', category: 'data', mttrMin: 3, blastRadius: 'cache memory' },
  { id: 'enable_request_coalescing', label: 'Coalesce requests', description: 'Collapse duplicate origin fetches into one.', risk: 'medium', category: 'config', mttrMin: 5, blastRadius: 'cache layer' },
  { id: 'extend_cache_ttl', label: 'Extend cache TTL', description: 'Lengthen edge cache lifetime.', risk: 'low', category: 'config', mttrMin: 1, blastRadius: 'content freshness' },
  { id: 'split_partition', label: 'Split hot partition', description: 'Re-shard the overloaded partition.', risk: 'high', category: 'data', mttrMin: 25, blastRadius: 'shard map' },
  { id: 'rebalance_shards', label: 'Rebalance shards', description: 'Move shards off the saturated node.', risk: 'high', category: 'data', mttrMin: 20, blastRadius: 'cluster rebalance' },
  { id: 'add_jitter_backoff', label: 'Add jittered backoff', description: 'Randomise client retry timing.', risk: 'low', category: 'config', mttrMin: 4, blastRadius: 'client behaviour' },
  { id: 'enable_circuit_breaker', label: 'Enable circuit breaker', description: 'Trip the breaker to shield downstreams.', risk: 'low', category: 'network', mttrMin: 3, blastRadius: 'reduced features' },
  { id: 'shed_load', label: 'Shed load', description: 'Drop low-priority traffic at the edge.', risk: 'medium', category: 'network', mttrMin: 1, blastRadius: 'traffic dropped' },
  { id: 'scale_consumers', label: 'Scale consumers', description: 'Add consumer workers to drain the queue.', risk: 'low', category: 'compute', mttrMin: 4, blastRadius: 'cost + downstream load' },
  { id: 'drain_dlq', label: 'Drain dead-letter queue', description: 'Replay messages stuck in the DLQ.', risk: 'medium', category: 'data', mttrMin: 6, blastRadius: 'duplicate messages' },
  { id: 'fix_poison_message', label: 'Fix poison message', description: 'Patch the handler that blocks the queue.', risk: 'high', category: 'compute', mttrMin: 30, blastRadius: 'code change' },
  { id: 'add_lock_timeout', label: 'Add lock timeout', description: 'Bound how long a transaction waits on a lock.', risk: 'low', category: 'config', mttrMin: 3, blastRadius: 'transaction aborts' },
  { id: 'raise_dns_cache', label: 'Raise DNS cache', description: 'Extend the resolver cache TTL.', risk: 'low', category: 'config', mttrMin: 2, blastRadius: 'failover speed' },
  { id: 'failover_region', label: 'Failover region', description: 'Shift serving traffic to the standby region.', risk: 'high', category: 'network', mttrMin: 15, blastRadius: 'data locality' },
];

/**
 * The plausible fix list per signature, ordered most-specific-first. The order is
 * what a competent-but-forgetful engineer would try: a targeted fix, then the next
 * most likely, ... and the generic "have you tried restarting?" last. The stateless
 * agent has no memory, so it always reaches for the generic action; the memory agent
 * walks down this list and remembers what it learns.
 */
export const SIGNATURES: SignatureDef[] = [
  { id: 'db-pool-exhaustion', title: 'Database pool exhaustion', severity: 'sev1', symptom: 'p99 latency above 4s, errors acquiring database connections', errorPattern: 'FATAL: remaining connection slots are reserved for non-replication superuser connections', affects: ['raise_pool_size', 'kill_long_transactions', 'add_pgbouncer', 'rollback_deploy', 'scale_replicas', 'restart_pods'] },
  { id: 'oom-kill', title: 'Out-of-memory kills', severity: 'sev1', symptom: 'pods restarting with exit code 137, resident memory climbing to the ceiling', errorPattern: 'container OOMKilled (limit reached)', affects: ['raise_memory_limit', 'fix_memory_leak', 'scale_replicas', 'restart_pods'] },
  { id: 'cache-stampede', title: 'Cache stampede', severity: 'sev2', symptom: 'cache hit ratio collapsed, origin 5xx climbing across the fleet', errorPattern: 'upstream connect error or disconnect/reset before headers', affects: ['warm_cache', 'enable_request_coalescing', 'extend_cache_ttl', 'scale_replicas', 'restart_pods'] },
  { id: 'disk-pressure', title: 'Disk pressure', severity: 'sev2', symptom: 'disk usage at 98% on the data volume, writes starting to fail', errorPattern: 'ENOSPC: no space left on device', affects: ['expand_disk', 'prune_snapshots', 'rotate_logs', 'restart_pods'] },
  { id: 'cert-expiry', title: 'Certificate expiry', severity: 'sev1', symptom: 'clients failing TLS handshake across regions', errorPattern: 'x509: certificate has expired or is not yet valid', affects: ['rotate_cert', 'raise_dns_cache', 'restart_pods'] },
  { id: 'connection-leak', title: 'File descriptor leak', severity: 'sev2', symptom: 'open file descriptors climbing, accept queue full, new connections timing out', errorPattern: 'accept: too many open files', affects: ['restart_pods', 'raise_fd_limit', 'scale_replicas'] },
  { id: 'hot-partition', title: 'Hot shard', severity: 'sev2', symptom: 'a single shard is saturated while the rest sit idle, tail latency spiking', errorPattern: 'hot shard detected: p99 skewed 40x from median', affects: ['scale_replicas', 'split_partition', 'rebalance_shards', 'restart_pods'] },
  { id: 'retry-storm', title: 'Retry storm', severity: 'sev2', symptom: 'downstreams overwhelmed by a thundering herd of retries', errorPattern: 'circuit breaker tripped: error rate above threshold', affects: ['add_jitter_backoff', 'enable_circuit_breaker', 'shed_load', 'restart_pods'] },
  { id: 'queue-backlog', title: 'Consumer lag', severity: 'sev3', symptom: 'queue depth growing without bound, consumer lag past a million', errorPattern: 'consumer lag > 1000000 messages', affects: ['scale_consumers', 'fix_poison_message', 'drain_dlq', 'restart_pods'] },
  { id: 'thread-deadlock', title: 'Thread deadlock', severity: 'sev1', symptom: 'request threads blocked, throughput collapsing to zero', errorPattern: 'deadlock detected: transaction A waits on transaction B', affects: ['restart_pods', 'rollback_deploy', 'add_lock_timeout'] },
  { id: 'dns-flap', title: 'DNS flapping', severity: 'sev2', symptom: 'intermittent name resolution failures causing request timeouts', errorPattern: 'SERVFAIL resolving upstream.internal', affects: ['restart_pods', 'raise_dns_cache', 'failover_region'] },
  { id: 'duplicate-charge', title: 'Duplicate charges on retry', severity: 'sev1', symptom: 'customers charged twice when a payment is retried after a processor timeout', errorPattern: 'duplicate charge detected: the same idempotency key has more than one charge', affects: ['rollback_deploy', 'restart_pods', 'enable_circuit_breaker', 'add_jitter_backoff'] },
];

/**
 * The simulated world. For a given signature and version, these are the actions
 * that *actually* fix it. This is the ground truth the agent never sees — it can
 * only learn it through outcomes, exactly like a real on-call engineer.
 */
export const TRUTH: Record<string, Record<string, string[]>> = {
  'db-pool-exhaustion': { v1: ['raise_pool_size', 'kill_long_transactions'], v2: ['kill_long_transactions', 'rollback_deploy'], v3: ['add_pgbouncer', 'kill_long_transactions'] },
  'oom-kill': { v1: ['raise_memory_limit', 'restart_pods'], v2: ['fix_memory_leak', 'raise_memory_limit'], v3: ['fix_memory_leak'] },
  'cache-stampede': { v1: ['warm_cache', 'scale_replicas'], v2: ['enable_request_coalescing', 'warm_cache'], v3: ['enable_request_coalescing', 'extend_cache_ttl'] },
  'disk-pressure': { v1: ['expand_disk', 'rotate_logs'], v2: ['prune_snapshots', 'expand_disk'], v3: ['prune_snapshots', 'rotate_logs'] },
  'cert-expiry': { v1: ['rotate_cert'], v2: ['rotate_cert'], v3: ['rotate_cert'] },
  'connection-leak': { v1: ['restart_pods', 'raise_fd_limit'], v2: ['raise_fd_limit', 'restart_pods'], v3: ['raise_fd_limit'] },
  'hot-partition': { v1: ['scale_replicas', 'split_partition'], v2: ['split_partition', 'rebalance_shards'], v3: ['rebalance_shards', 'split_partition'] },
  'retry-storm': { v1: ['add_jitter_backoff', 'shed_load'], v2: ['enable_circuit_breaker', 'add_jitter_backoff'], v3: ['enable_circuit_breaker', 'shed_load'] },
  'queue-backlog': { v1: ['scale_consumers', 'drain_dlq'], v2: ['fix_poison_message', 'scale_consumers'], v3: ['drain_dlq', 'scale_consumers'] },
  'thread-deadlock': { v1: ['restart_pods', 'add_lock_timeout'], v2: ['rollback_deploy', 'add_lock_timeout'], v3: ['add_lock_timeout', 'rollback_deploy'] },
  'dns-flap': { v1: ['raise_dns_cache', 'restart_pods'], v2: ['failover_region', 'raise_dns_cache'], v3: ['raise_dns_cache', 'failover_region'] },
  'duplicate-charge': { v1: ['rollback_deploy'], v2: ['rollback_deploy'], v3: ['rollback_deploy'] },
};

export const ACTION_BY_ID = new Map(ACTIONS.map((a) => [a.id, a]));
export const SERVICE_BY_ID = new Map(SERVICES.map((s) => [s.id, s]));
export const SIGNATURE_BY_ID = new Map(SIGNATURES.map((s) => [s.id, s]));

export function truthFor(signatureId: string, version: string): string[] {
  return TRUTH[signatureId]?.[version] ?? [];
}

/** Plausible actions for a signature, restricted to those that exist. */
export function allowedActions(signatureId: string): string[] {
  return (SIGNATURE_BY_ID.get(signatureId)?.affects ?? []).filter((a) => ACTION_BY_ID.has(a));
}
