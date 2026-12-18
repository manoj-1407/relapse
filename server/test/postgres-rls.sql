
GRANT USAGE ON SCHEMA public TO relapse_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO relapse_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO relapse_app;

INSERT INTO app_users (id, email, display_name)
VALUES
  ('00000000-0000-4000-8000-000000000001', 'one@example.test', 'One'),
  ('00000000-0000-4000-8000-000000000002', 'two@example.test', 'Two')
ON CONFLICT (id) DO NOTHING;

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

INSERT INTO incidents (id, workspace_id, service_id, signature_id, service_version, severity, fingerprint)
VALUES
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'svc-one', 'sig-one', 'v1', 'sev2', 'one'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'svc-two', 'sig-two', 'v1', 'sev2', 'two');

INSERT INTO incident_events (id, workspace_id, incident_id, event_type)
VALUES
  ('21000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'opened'),
  ('21000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'opened');

INSERT INTO agent_decisions (id, workspace_id, incident_id, agent_version, chosen_action, decision_source, confidence)
VALUES
  ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'test', 'restart', 'policy', 0.9),
  ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'test', 'restart', 'policy', 0.9);

INSERT INTO remediation_outcomes (id, workspace_id, incident_id, decision_id, action_id, outcome, verification_method)
VALUES
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'restart', 'worked', 'automated'),
  ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'restart', 'worked', 'automated');

INSERT INTO approvals (id, workspace_id, incident_id, decision_id, risk, reason)
VALUES
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'low', 'test'),
  ('50000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'low', 'test');

INSERT INTO workflows (id, workspace_id, name)
VALUES
  ('60000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'workflow-one'),
  ('60000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'workflow-two');

INSERT INTO workflow_runs (id, workspace_id, workflow_id, incident_id, idempotency_key)
VALUES
  ('70000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'run-one'),
  ('70000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'run-two');

INSERT INTO integrations (id, workspace_id, provider)
VALUES
  ('80000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'test'),
  ('80000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'test');

INSERT INTO idempotency_records (id, workspace_id, operation, idempotency_key, request_hash)
VALUES
  ('90000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'test', 'one', 'hash-one'),
  ('90000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'test', 'two', 'hash-two');

INSERT INTO audit_events (id, workspace_id, actor_type, action, resource_type, event)
VALUES
  ('a0000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'system', 'created', 'test', '{"workspace":"one"}'),
  ('a0000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'system', 'created', 'test', '{"workspace":"two"}');

INSERT INTO outbox_events (id, workspace_id, aggregate_type, aggregate_id, event_type, payload)
VALUES
  ('b0000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'incident', '20000000-0000-4000-8000-000000000001', 'created', '{}'),
  ('b0000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'incident', '20000000-0000-4000-8000-000000000002', 'created', '{}');

INSERT INTO interactive_sessions (id, workspace_id, session_key, results, metrics, failed_actions, next_index)
VALUES
  ('c0000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'session-one', '[]', '{}', '[]', 0),
  ('c0000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'session-two', '[]', '{}', '[]', 0);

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
