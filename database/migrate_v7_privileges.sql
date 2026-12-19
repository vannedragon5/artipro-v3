-- Migration V7 : Rôle personnalisé exclusif et privilèges administrateur terrain
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS role_personnalise VARCHAR(120),
  ADD COLUMN IF NOT EXISTS est_privilegie BOOLEAN NOT NULL DEFAULT FALSE;
