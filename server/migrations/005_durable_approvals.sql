-- Durable guard escalations and one-time execution authorization.
-- The `approvals` table was a schema foundation tied to an incident row; it is
-- now the single store for Agent Guard escalations (operator and per-visitor
-- scope), with single-use consumption and revocation.

ALTER TABLE approvals ALTER COLUMN incident_id DROP NOT NULL;
ALTER TABLE approvals ALTER COLUMN risk DROP NOT NULL;

ALTER TABLE approvals DROP CONSTRAINT IF EXISTS approvals_status_check;
ALTER TABLE approvals ADD CONSTRAINT approvals_status_check
  CHECK (status IN ('pending', 'approved', 'denied', 'rejected', 'expired', 'cancelled', 'revoked'));

ALTER TABLE approvals ADD COLUMN IF NOT EXISTS scope_key text NOT NULL DEFAULT 'operator';
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS request_id text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS domain text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS subject text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS service_version text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS signature text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS action text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS env text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS rule text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS decided_by text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS decision_reason text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS consumed_at timestamptz;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS execution_id text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS revoked_by text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS revoked_at timestamptz;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Identical pending escalations in one scope are de-duplicated, even under
-- concurrent inserts (ON CONFLICT targets this partial index).
CREATE UNIQUE INDEX IF NOT EXISTS approvals_pending_dedupe_idx
  ON approvals (workspace_id, scope_key, domain, subject, service_version, signature, action, rule)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS approvals_recent_idx ON approvals (workspace_id, scope_key, created_at DESC);
