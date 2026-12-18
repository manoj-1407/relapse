CREATE ROLE relapse_app NOLOGIN;
GRANT USAGE ON SCHEMA public TO relapse_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO relapse_app;

INSERT INTO app_users (id, email, display_name)
VALUES
  ('00000000-0000-4000-8000-000000000001', 'one@example.test', 'One'),
  ('00000000-0000-4000-8000-000000000002', 'two@example.test', 'Two');

INSERT INTO workspaces (id, slug, name)
VALUES
  ('10000000-0000-4000-8000-000000000001', 'one', 'Workspace One'),
  ('10000000-0000-4000-8000-000000000002', 'two', 'Workspace Two');

INSERT INTO workspace_memberships (workspace_id, user_id, role)
VALUES
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', 'owner');

SET ROLE relapse_app;
BEGIN;
SET LOCAL app.workspace_id = '10000000-0000-4000-8000-000000000001';
SET LOCAL app.user_id = '00000000-0000-4000-8000-000000000001';

DO $$
DECLARE
  visible_workspaces integer;
  visible_memberships integer;
  visible_users integer;
BEGIN
  SELECT count(*) INTO visible_workspaces FROM workspaces;
  SELECT count(*) INTO visible_memberships FROM workspace_memberships;
  SELECT count(*) INTO visible_users FROM app_users;

  IF visible_workspaces <> 1 THEN
    RAISE EXCEPTION 'workspace RLS leaked or hid rows: %', visible_workspaces;
  END IF;

  IF visible_memberships <> 1 THEN
    RAISE EXCEPTION 'membership RLS leaked or hid rows: %', visible_memberships;
  END IF;

  IF visible_users <> 1 THEN
    RAISE EXCEPTION 'user self-RLS leaked or hid rows: %', visible_users;
  END IF;

  BEGIN
    INSERT INTO incidents (
      workspace_id, service_id, signature_id, service_version,
      severity, fingerprint
    ) VALUES (
      '10000000-0000-4000-8000-000000000002',
      'test-service', 'test-signature', 'v1', 'sev3', 'cross-tenant'
    );
    RAISE EXCEPTION 'cross-tenant insert unexpectedly succeeded';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;
END
$$;

INSERT INTO audit_events (
  workspace_id, actor_type, action, resource_type, event
) VALUES (
  '10000000-0000-4000-8000-000000000001',
  'system', 'schema_test', 'test', '{"test":true}'::jsonb
);

DO $$
DECLARE
  affected integer;
BEGIN
  UPDATE audit_events SET action = 'tampered' WHERE action = 'schema_test';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 0 THEN
    RAISE EXCEPTION 'audit event update unexpectedly succeeded';
  END IF;

  DELETE FROM audit_events WHERE action = 'schema_test';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 0 THEN
    RAISE EXCEPTION 'audit event delete unexpectedly succeeded';
  END IF;
END
$$;

COMMIT;
RESET ROLE;
