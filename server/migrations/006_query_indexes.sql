-- Indexes matched to the operator history and timeline queries.
-- listIncidents orders the whole workspace history by recency and joins the
-- latest decision/outcome per incident; getIncidentTimeline filters outcomes
-- by incident.
CREATE INDEX IF NOT EXISTS incidents_workspace_recent_idx
  ON incidents (workspace_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS remediation_outcomes_incident_idx
  ON remediation_outcomes (workspace_id, incident_id, created_at DESC);
