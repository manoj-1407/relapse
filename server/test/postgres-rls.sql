CREATE ROLE relapse_app NOLOGIN;
CREATE ROLE relapse_migrator NOLOGIN;
GRANT USAGE ON SCHEMA public TO relapse_migrator;
GRANT CREATE ON SCHEMA public TO relapse_migrator;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO relapse_migrator;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO relapse_migrator;
GRANT relapse_migrator TO postgres;
GRANT USAGE ON SCHEMA public TO relapse_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO relapse_app;

SET ROLE relapse_migrator;
INSERT INTO app_users (id, email, display_name)
VALUES
  ('00000000-0000-4000-8000-000000000001', 'one@example.test', 'One'),
  ('00000000-0000-4000-8000-000000000002', 'two@example.test', 'Two')
ON CONFLICT (id) DO NOTHING;

INSERT INTO workspaces (id, slug, name)
VALUES
  ('10000000-0000-4000-8000-000000000001', 'one', 'Workspace One'),
  ('10000000-0000-4000-8000-000000000002', 'two', 'Workspace Two')
ON CONFLICT (id) DO NOTHING;

INSERT INTO workspace_memberships (workspace_id, user_id, role)
VALUES
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', 'owner')
ON CONFLICT (workspace_id, user_id) DO NOTHING;

RESET ROLE;

RESET ROLE;

SET ROLE relapse_app;
BEGIN;
SET LOCAL app.workspace_id = '10000000-0000-4000-8000-000000000001';
SET LOCAL app.user_id = '00000000-0000-4000-8000-000000000001';

DO $$
DECLARE
  table_name text;
  visible_rows integer;
  visible_users integer;
  scoped_tables text[] := ARRAY[
    'workspaces', 'workspace_memberships', 'incidents', 'incident_events',
    'agent_decisions', 'remediation_outcomes', 'approvals', 'workflows',
    'workflow_runs', 'integrations', 'idempotency_records', 'audit_events',
    'outbox_events', 'interactive_sessions'
  ];
BEGIN
  SELECT count(*) INTO visible_users FROM app_users;
  IF visible_users <> 1 THEN
    RAISE EXCEPTION 'user self-RLS leaked or hid rows: %', visible_users;
  END IF;

  FOREACH table_name IN ARRAY scoped_tables LOOP
    EXECUTE format('SELECT count(*) FROM %I', table_name) INTO visible_rows;
    IF visible_rows <> 1 THEN
      RAISE EXCEPTION 'RLS failed for %: expected 1 visible row, got %', table_name, visible_rows;
    END IF;
  END LOOP;

  BEGIN
    INSERT INTO incidents (workspace_id, service_id, signature_id, service_version, severity, fingerprint)
    VALUES ('10000000-0000-4000-8000-000000000002', 'test-service', 'test-signature', 'v1', 'sev3', 'cross-tenant');
    RAISE EXCEPTION 'cross-tenant incident insert unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO incident_events (workspace_id, incident_id, event_type)
    VALUES ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'cross-tenant');
    RAISE EXCEPTION 'cross-tenant incident event reference unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO agent_decisions (workspace_id, incident_id, agent_version, chosen_action, decision_source, confidence)
    VALUES ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'test', 'restart', 'policy', 0.9);
    RAISE EXCEPTION 'cross-tenant decision reference unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO remediation_outcomes (workspace_id, incident_id, decision_id, action_id, outcome, verification_method)
    VALUES ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002', 'restart', 'worked', 'automated');
    RAISE EXCEPTION 'cross-tenant outcome decision reference unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO workflow_runs (workspace_id, workflow_id, incident_id, idempotency_key)
    VALUES ('10000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'cross-tenant');
    RAISE EXCEPTION 'cross-tenant workflow reference unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END
$$;

DO $$
DECLARE
  affected integer;
BEGIN
  UPDATE audit_events SET action = 'tampered' WHERE id = 'a0000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 0 THEN
    RAISE EXCEPTION 'audit event update unexpectedly succeeded';
  END IF;

  DELETE FROM audit_events WHERE id = 'a0000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 0 THEN
    RAISE EXCEPTION 'audit event delete unexpectedly succeeded';
  END IF;
END
$$;

COMMIT;
RESET ROLE;
