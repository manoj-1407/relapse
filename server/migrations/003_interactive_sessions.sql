CREATE TABLE IF NOT EXISTS interactive_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  session_key text NOT NULL,
  results jsonb NOT NULL DEFAULT '[]'::jsonb,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  failed_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
  next_index integer NOT NULL DEFAULT 0 CHECK (next_index >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, session_key)
);

ALTER TABLE interactive_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE interactive_sessions FORCE ROW LEVEL SECURITY;

CREATE POLICY interactive_sessions_scope ON interactive_sessions
  USING (workspace_id = app_current_workspace_id())
  WITH CHECK (workspace_id = app_current_workspace_id());
