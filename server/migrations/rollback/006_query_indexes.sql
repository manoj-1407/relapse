DROP INDEX IF EXISTS incidents_workspace_recent_idx;
DROP INDEX IF EXISTS remediation_outcomes_incident_idx;
DELETE FROM schema_migrations WHERE version = 6 AND name = '006_query_indexes.sql';
