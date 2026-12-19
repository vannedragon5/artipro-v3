-- Migration V8 : planning chantier (durées par équipe, marge imprévus, délais)
ALTER TABLE chantiers
  ADD COLUMN IF NOT EXISTS marge_imprevu_jours INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS date_debut_prevue TIMESTAMPTZ;

ALTER TABLE equipes_chantier
  ADD COLUMN IF NOT EXISTS duree_valeur INT,
  ADD COLUMN IF NOT EXISTS duree_unite VARCHAR(10),
  ADD COLUMN IF NOT EXISTS date_debut_prevue TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'equipes_duree_unite_check'
  ) THEN
    ALTER TABLE equipes_chantier
      ADD CONSTRAINT equipes_duree_unite_check
      CHECK (duree_unite IS NULL OR duree_unite IN ('jours', 'mois'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'equipes_duree_valeur_check'
  ) THEN
    ALTER TABLE equipes_chantier
      ADD CONSTRAINT equipes_duree_valeur_check
      CHECK (duree_valeur IS NULL OR duree_valeur > 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chantiers_marge_imprevu_check'
  ) THEN
    ALTER TABLE chantiers
      ADD CONSTRAINT chantiers_marge_imprevu_check
      CHECK (marge_imprevu_jours >= 0);
  END IF;
END $$;
