CREATE OR REPLACE FUNCTION app_is_migration_role() RETURNS boolean
LANGUAGE sql STABLE
AS $$
  SELECT current_user = 'relapse_migrator' AND session_user = 'relapse_migrator'
$$;

DROP POLICY IF EXISTS workspace_scope ON workspaces;
CREATE POLICY workspace_scope ON workspaces USING (app_is_migration_role() OR id = app_current_workspace_id()) WITH CHECK (app_is_migration_role() OR id = app_current_workspace_id());
DROP POLICY IF EXISTS membership_scope ON workspace_memberships;
CREATE POLICY membership_scope ON workspace_memberships USING (app_is_migration_role() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS incidents_scope ON incidents;
CREATE POLICY incidents_scope ON incidents USING (app_is_migration_role() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS incident_events_scope ON incident_events;
CREATE POLICY incident_events_scope ON incident_events USING (app_is_migration_role() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS decisions_scope ON agent_decisions;
CREATE POLICY decisions_scope ON agent_decisions USING (app_is_migration_role() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS outcomes_scope ON remediation_outcomes;
CREATE POLICY outcomes_scope ON remediation_outcomes USING (app_is_migration_role() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS approvals_scope ON approvals;
CREATE POLICY approvals_scope ON approvals USING (app_is_migration_role() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS workflows_scope ON workflows;
CREATE POLICY workflows_scope ON workflows USING (app_is_migration_role() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS workflow_runs_scope ON workflow_runs;
CREATE POLICY workflow_runs_scope ON workflow_runs USING (app_is_migration_role() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS integrations_scope ON integrations;
CREATE POLICY integrations_scope ON integrations USING (app_is_migration_role() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS idempotency_scope ON idempotency_records;
CREATE POLICY idempotency_scope ON idempotency_records USING (app_is_migration_role() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS audit_events_read_scope ON audit_events;
CREATE POLICY audit_events_read_scope ON audit_events FOR SELECT USING (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS audit_events_insert_scope ON audit_events;
CREATE POLICY audit_events_insert_scope ON audit_events FOR INSERT WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS outbox_events_scope ON outbox_events;
CREATE POLICY outbox_events_scope ON outbox_events USING (app_is_migration_role() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_migration_role() OR workspace_id = app_current_workspace_id());
DROP POLICY IF EXISTS users_self_scope ON app_users;
CREATE POLICY users_self_scope ON app_users USING (app_is_migration_role() OR id = app_current_user_id()) WITH CHECK (app_is_migration_role() OR id = app_current_user_id());
