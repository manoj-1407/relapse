import { randomUUID, createHash } from 'node:crypto';
import type { Postgres } from './postgres.js';
import type { IncidentResult, Outcome } from './types.js';

export interface DurableIncidentInput {
  workspaceId: string;
  serviceId: string;
  signatureId: string;
  version: string;
  severity: string;
  summary: string;
  source: string;
  externalId?: string;
}

export class DurableStore {
  constructor(private readonly db: Postgres) {}

  async ensureDemoWorkspace(): Promise<{ workspaceId: string; userId: string }> {
    return this.db.transaction(async (client) => {
      const user = await client.query<{ id: string }>(
        `INSERT INTO app_users (email, display_name) VALUES ($1, $2)
         ON CONFLICT (email) DO UPDATE SET updated_at = now()
         RETURNING id`,
        ['demo@relapse.invalid', 'Relapse Demo'],
      );
      const workspace = await client.query<{ id: string }>(
        `INSERT INTO workspaces (slug, name) VALUES ('relapse-demo', 'Relapse Demo')
         ON CONFLICT (slug) DO UPDATE SET updated_at = now()
         RETURNING id`,
      );
      await client.query(
        `INSERT INTO workspace_memberships (workspace_id, user_id, role, status)
         VALUES ($1, $2, 'owner', 'active')
         ON CONFLICT (workspace_id, user_id) DO NOTHING`,
        [workspace.rows[0]!.id, user.rows[0]!.id],
      );
      return { workspaceId: workspace.rows[0]!.id, userId: user.rows[0]!.id };
    });
  }

  async recordIncident(input: DurableIncidentInput, result: IncidentResult): Promise<void> {
    const incidentId = randomUUID();
    const decisionId = randomUUID();
    await this.db.transaction(async (client) => {
      await client.query('SELECT set_config($1, $2, true), set_config($3, $4, true)', [
        'app.workspace_id', input.workspaceId, 'app.user_id', '00000000-0000-4000-8000-000000000000',
      ]);
      const incident = await client.query<{ id: string }>(
        `INSERT INTO incidents (
           id, workspace_id, source, external_id, service_id, signature_id, service_version,
           severity, status, fingerprint, summary
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING id`,
        [
          incidentId, input.workspaceId, input.source, input.externalId ?? null,
          input.serviceId, input.signatureId, input.version, input.severity, 'resolved',
          createHash('sha256').update([input.serviceId,input.signatureId,input.version].join(':')).digest('hex'),
          input.summary,
        ],
      );
      await client.query(
        `INSERT INTO incident_events (workspace_id, incident_id, event_type, payload)
         VALUES ($1,$2,'incident.completed',$3::jsonb)`,
        [input.workspaceId, incident.rows[0]!.id, JSON.stringify({ verdict: result.verdict, mttrMin: result.mttrMin })],
      );
      await client.query(
        `INSERT INTO agent_decisions (
          id, workspace_id, incident_id, agent_version, chosen_action, decision_source,
          rationale, confidence, model, input_tokens, output_tokens, latency_ms, evidence
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)`,
        [
          decisionId, input.workspaceId, incidentId, 'relapse-1', result.decision.action,
          result.decision.source, result.decision.reason, result.decision.confidence,
          result.decision.model ?? null, result.decision.tokens, 0, result.decision.latencyMs,
          JSON.stringify(result.decision.trace),
        ],
      );
      const outcome: Outcome = result.verdict === 'ok' ? 'worked' : 'failed';
      await client.query(
        `INSERT INTO remediation_outcomes (
          workspace_id, incident_id, decision_id, action_id, outcome, verification_method, evidence
        ) VALUES ($1,$2,$3,$4,$5,'automated',$6::jsonb)`,
        [
          input.workspaceId, incidentId, decisionId, result.decision.action, outcome,
          JSON.stringify({ verdict: result.verdict, resolvedBy: result.resolvedBy, truth: result.truth }),
        ],
      );
      await client.query(
        `INSERT INTO audit_events (workspace_id, actor_type, action, resource_type, resource_id, event)
         VALUES ($1,'agent','incident.completed','incident',$2,$3::jsonb)`,
        [input.workspaceId, incidentId, JSON.stringify({ action: result.decision.action, outcome })],
      );
    });
  }

  async recordIdempotent<T>(workspaceId: string, operation: string, key: string, body: unknown, execute: () => Promise<T>): Promise<T> {
    const requestHash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    const inserted = await this.db.query<{ id: string }>(
      `INSERT INTO idempotency_records (workspace_id, operation, idempotency_key, request_hash)
       VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`,
      [workspaceId, operation, key, requestHash],
    );
    if (inserted.rowCount === 0) throw new Error('An idempotency key has already been used. Retry with a new key.');
    const response = await execute();
    await this.db.query(
      `UPDATE idempotency_records SET status='completed', response_body=$4::jsonb, completed_at=now()
       WHERE workspace_id=$1 AND operation=$2 AND idempotency_key=$3`,
      [workspaceId, operation, key, JSON.stringify(response)],
    );
    return response;
  }
}
