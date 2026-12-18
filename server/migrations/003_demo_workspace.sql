INSERT INTO app_users (id, email, display_name)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'relapse-demo@local.invalid',
  'Relapse Demo'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO workspaces (id, slug, name)
VALUES (
  '10000000-0000-4000-8000-000000000001',
  'relapse-demo',
  'Relapse Demo'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO workspace_memberships (workspace_id, user_id, role, status)
VALUES (
  '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'owner',
  'active'
)
ON CONFLICT (workspace_id, user_id) DO NOTHING;
