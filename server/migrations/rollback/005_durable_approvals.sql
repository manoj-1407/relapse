-- Rollback for 005_durable_approvals.sql. Run as the migration owner.
-- Removes the guard-escalation columns and restores the original table shape.
-- Existing rows would not satisfy the original NOT NULL incident_id constraint,
-- so the table is cleared before the constraint is restored.

DROP INDEX IF EXISTS approvals_pending_dedupe_idx;
DROP INDEX IF EXISTS approvals_recent_idx;

DELETE FROM approvals;

ALTER TABLE approvals DROP COLUMN IF EXISTS updated_at;
ALTER TABLE approvals DROP COLUMN IF EXISTS revoked_at;
ALTER TABLE approvals DROP COLUMN IF EXISTS revoked_by;
ALTER TABLE approvals DROP COLUMN IF EXISTS execution_id;
ALTER TABLE approvals DROP COLUMN IF EXISTS consumed_at;
ALTER TABLE approvals DROP COLUMN IF EXISTS decision_reason;
ALTER TABLE approvals DROP COLUMN IF EXISTS decided_by;
ALTER TABLE approvals DROP COLUMN IF EXISTS rule;
ALTER TABLE approvals DROP COLUMN IF EXISTS env;
ALTER TABLE approvals DROP COLUMN IF EXISTS action;
ALTER TABLE approvals DROP COLUMN IF EXISTS signature;
ALTER TABLE approvals DROP COLUMN IF EXISTS service_version;
ALTER TABLE approvals DROP COLUMN IF EXISTS subject;
ALTER TABLE approvals DROP COLUMN IF EXISTS domain;
ALTER TABLE approvals DROP COLUMN IF EXISTS request_id;
ALTER TABLE approvals DROP COLUMN IF EXISTS scope_key;

ALTER TABLE approvals DROP CONSTRAINT IF EXISTS approvals_status_check;
UPDATE approvals SET status = 'rejected' WHERE status IN ('denied', 'revoked', 'cancelled');
ALTER TABLE approvals ADD CONSTRAINT approvals_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'cancelled'));

ALTER TABLE approvals ALTER COLUMN risk SET NOT NULL;
ALTER TABLE approvals ALTER COLUMN incident_id SET NOT NULL;

DELETE FROM schema_migrations WHERE version = 5 AND name = '005_durable_approvals.sql';
