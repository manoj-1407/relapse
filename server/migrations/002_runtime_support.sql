ALTER TABLE incidents ALTER COLUMN external_id DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS incidents_external_id_unique_idx
  ON incidents (workspace_id, source, external_id)
  WHERE external_id IS NOT NULL;
