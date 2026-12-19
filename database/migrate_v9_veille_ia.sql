-- Migration V9 : publications veille par IA (source externe)
ALTER TABLE actualites
  ADD COLUMN IF NOT EXISTS source_nom VARCHAR(120),
  ADD COLUMN IF NOT EXISTS source_url VARCHAR(500),
  ADD COLUMN IF NOT EXISTS est_ia BOOLEAN NOT NULL DEFAULT FALSE;
