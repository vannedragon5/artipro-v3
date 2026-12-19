-- Migration V6 : Photos multiples sur les étapes de checklist des chantiers
ALTER TABLE taches_chantier
  ADD COLUMN IF NOT EXISTS photos JSONB NOT NULL DEFAULT '[]'::jsonb;

UPDATE taches_chantier
SET photos = jsonb_build_array(photo_url)
WHERE photo_url IS NOT NULL AND photo_url <> '' AND photos = '[]'::jsonb;
