-- Migration V10 : brouillons et étiquettes pour la veille (publications IA)
ALTER TABLE actualites
  ADD COLUMN IF NOT EXISTS statut VARCHAR(20) NOT NULL DEFAULT 'publie'
    CHECK (statut IN ('brouillon', 'publie')),
  ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_actualites_statut ON actualites (statut, created_at DESC);
