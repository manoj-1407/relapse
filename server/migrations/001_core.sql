CREATE OR REPLACE FUNCTION app_is_migration_role() RETURNS boolean
LANGUAGE sql STABLE
AS $$
  SELECT current_user = 'relapse_migrator' AND session_user = 'relapse_migrator'
$$;

CREATE TABLE IF NOT EXISTS app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  display_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspace_memberships (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'operator', 'viewer')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source text NOT NULL DEFAULT 'manual',
  external_id text,
  service_id text NOT NULL,
  signature_id text NOT NULL,
  service_version text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('sev1', 'sev2', 'sev3')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'awaiting_approval', 'resolved', 'closed')),
  fingerprint text NOT NULL,
  summary text NOT NULL DEFAULT '',
  raw_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  opened_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, source, external_id)
);

CREATE INDEX IF NOT EXISTS incidents_workspace_status_idx ON incidents (workspace_id, status, opened_at DESC);
CREATE INDEX IF NOT EXISTS incidents_workspace_fingerprint_idx ON incidents (workspace_id, fingerprint, opened_at DESC);

CREATE TABLE IF NOT EXISTS incident_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  incident_id uuid NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, incident_id) REFERENCES incidents(workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS incident_events_timeline_idx ON incident_events (workspace_id, incident_id, created_at);

CREATE TABLE IF NOT EXISTS agent_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  incident_id uuid NOT NULL,
  agent_version text NOT NULL,
  chosen_action text NOT NULL,
  decision_source text NOT NULL CHECK (decision_source IN ('memory', 'transfer', 'model', 'policy', 'offline', 'fallback')),
  rationale text NOT NULL DEFAULT '',
  confidence numeric(5, 4) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  model text,
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  latency_ms integer NOT NULL DEFAULT 0 CHECK (latency_ms >= 0),
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, incident_id) REFERENCES incidents(workspace_id, id) ON DELETE CASCADE,
  UNIQUE (workspace_id, id)
);

CREATE INDEX IF NOT EXISTS agent_decisions_incident_idx ON agent_decisions (workspace_id, incident_id, created_at DESC);

CREATE TABLE IF NOT EXISTS remediation_outcomes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  incident_id uuid NOT NULL,
  decision_id uuid,
  action_id text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('worked', 'failed', 'unknown')),
  verification_method text NOT NULL CHECK (verification_method IN ('human', 'automated', 'integration')),
  verified_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  verified_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, incident_id) REFERENCES incidents(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, decision_id) REFERENCES agent_decisions(workspace_id, id) ON DELETE RESTRICT,
  UNIQUE (workspace_id, id)
);

CREATE INDEX IF NOT EXISTS remediation_outcomes_lookup_idx ON remediation_outcomes (workspace_id, action_id, outcome, verified_at DESC);

CREATE TABLE IF NOT EXISTS approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  incident_id uuid NOT NULL,
  decision_id uuid,
  requested_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'cancelled')),
  risk text NOT NULL CHECK (risk IN ('low', 'medium', 'high')),
  reason text NOT NULL DEFAULT '',
  expires_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, incident_id) REFERENCES incidents(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, decision_id) REFERENCES agent_decisions(workspace_id, id) ON DELETE SET NULL (decision_id),
  UNIQUE (workspace_id, id)
);

CREATE INDEX IF NOT EXISTS approvals_pending_idx ON approvals (workspace_id, status, created_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS workflows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  enabled boolean NOT NULL DEFAULT false,
  definition jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, name)
);

CREATE TABLE IF NOT EXISTS workflow_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  workflow_id uuid NOT NULL,
  incident_id uuid,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled', 'needs_approval')),
  input jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text,
  idempotency_key text NOT NULL,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, workflow_id) REFERENCES workflows(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, incident_id) REFERENCES incidents(workspace_id, id) ON DELETE CASCADE,
  UNIQUE (workspace_id, idempotency_key),
  UNIQUE (workspace_id, id)
);

CREATE INDEX IF NOT EXISTS workflow_runs_queue_idx ON workflow_runs (status, created_at) WHERE status IN ('queued', 'running');

CREATE TABLE IF NOT EXISTS integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL,
  display_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'connected', 'degraded', 'disconnected', 'error')),
  credential_ref text,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_tested_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, provider, display_name)
);

CREATE TABLE IF NOT EXISTS idempotency_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  operation text NOT NULL,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'completed', 'failed')),
  response_status integer,
  response_body jsonb,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (workspace_id, operation, idempotency_key)
);

CREATE TABLE IF NOT EXISTS audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_type text NOT NULL CHECK (actor_type IN ('user', 'agent', 'integration', 'system')),
  actor_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id uuid,
  request_id text,
  event jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_events_timeline_idx ON audit_events (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_events_resource_idx ON audit_events (workspace_id, resource_type, resource_id, created_at DESC);

CREATE TABLE IF NOT EXISTS outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'published', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS outbox_pending_idx ON outbox_events (available_at, created_at) WHERE status IN ('pending', 'failed');

CREATE FUNCTION app_is_migration_role() RETURNS boolean
LANGUAGE sql STABLE
AS $
  SELECT current_user = 'relapse_migrator'
$;

CREATE FUNCTION app_current_workspace_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT nullif(current_setting('app.workspace_id', true), '')::uuid
$$;

CREATE FUNCTION app_current_user_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE remediation_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE workspaces FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE incidents FORCE ROW LEVEL SECURITY;
ALTER TABLE incident_events FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_decisions FORCE ROW LEVEL SECURITY;
ALTER TABLE remediation_outcomes FORCE ROW LEVEL SECURITY;
ALTER TABLE approvals FORCE ROW LEVEL SECURITY;
ALTER TABLE workflows FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE integrations FORCE ROW LEVEL SECURITY;
ALTER TABLE idempotency_records FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
ALTER TABLE outbox_events FORCE ROW LEVEL SECURITY;

CREATE POLICY workspace_scope ON workspaces
  USING (app_is_migration_role() OR id = app_current_workspace_id())
  WITH CHECK (app_is_migration_role() OR id = app_current_workspace_id());

CREATE POLICY membership_scope ON workspace_memberships
  USING (app_is_migration_role() OR workspace_id = app_current_workspace_id())
  WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY incidents_scope ON incidents
  USING (app_is_migration_role() OR workspace_id = app_current_workspace_id())
  WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY incident_events_scope ON incident_events
  USING (app_is_migration_role() OR workspace_id = app_current_workspace_id())
  WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY decisions_scope ON agent_decisions
  USING (app_is_migration_role() OR workspace_id = app_current_workspace_id())
  WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY outcomes_scope ON remediation_outcomes
  USING (app_is_migration_role() OR workspace_id = app_current_workspace_id())
  WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY approvals_scope ON approvals
  USING (app_is_migration_role() OR workspace_id = app_current_workspace_id())
  WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY workflows_scope ON workflows
  USING (app_is_migration_role() OR workspace_id = app_current_workspace_id())
  WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY workflow_runs_scope ON workflow_runs
  USING (app_is_migration_role() OR workspace_id = app_current_workspace_id())
  WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY integrations_scope ON integrations
  USING (app_is_migration_role() OR workspace_id = app_current_workspace_id())
  WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY idempotency_scope ON idempotency_records
  USING (app_is_migration_role() OR workspace_id = app_current_workspace_id())
  WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY audit_events_read_scope ON audit_events
  FOR SELECT
  USING (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY audit_events_insert_scope ON audit_events
  FOR INSERT
  WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY outbox_events_scope ON outbox_events
  USING (app_is_migration_role() OR workspace_id = app_current_workspace_id())
  WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());

CREATE POLICY users_self_scope ON app_users
  USING (app_is_migration_role() OR id = app_current_user_id())
  WITH CHECK (app_is_migration_role() OR id = app_current_user_id());

ALTER TABLE app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_users FORCE ROW LEVEL SECURITY;
