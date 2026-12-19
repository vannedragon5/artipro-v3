-- Migration V4 : Mode terrain immersif, équipes, checklists, partage public et veille
ALTER TYPE role_user ADD VALUE IF NOT EXISTS 'technicien';

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS bio TEXT,
  ADD COLUMN IF NOT EXISTS specialite VARCHAR(120);

ALTER TABLE demandes_clients
  ADD COLUMN IF NOT EXISTS contact VARCHAR(30);

ALTER TABLE chantiers
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS date_lancement TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS date_cloture TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS est_public BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS share_code VARCHAR(32) UNIQUE,
  ADD COLUMN IF NOT EXISTS photos JSONB NOT NULL DEFAULT '[]'::jsonb;

UPDATE chantiers
SET share_code = substr(md5(id::text || '-' || created_at::text), 1, 12)
WHERE share_code IS NULL;

CREATE TABLE IF NOT EXISTS equipes_chantier (
  id BIGSERIAL PRIMARY KEY,
  chantier_id BIGINT NOT NULL REFERENCES chantiers(id) ON DELETE CASCADE,
  nom VARCHAR(120) NOT NULL,
  specialite VARCHAR(80),
  chef_equipe_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ordre INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_equipes_chantier ON equipes_chantier(chantier_id);

CREATE TABLE IF NOT EXISTS chantier_membres (
  id BIGSERIAL PRIMARY KEY,
  chantier_id BIGINT NOT NULL REFERENCES chantiers(id) ON DELETE CASCADE,
  equipe_id BIGINT REFERENCES equipes_chantier(id) ON DELETE SET NULL,
  user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  role_chantier VARCHAR(20) NOT NULL DEFAULT 'technicien' CHECK (role_chantier IN ('chef', 'technicien')),
  nom_invite VARCHAR(255),
  telephone_invite VARCHAR(20),
  statut VARCHAR(20) NOT NULL DEFAULT 'invite' CHECK (statut IN ('invite', 'actif', 'refuse')),
  invite_token VARCHAR(40) UNIQUE,
  invite_par BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  joined_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chantier_membre_unique
  ON chantier_membres(chantier_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chantier_membres_user ON chantier_membres(user_id);

ALTER TABLE taches_chantier
  ADD COLUMN IF NOT EXISTS equipe_id BIGINT REFERENCES equipes_chantier(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS ordre INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS priorite VARCHAR(20) NOT NULL DEFAULT 'normale',
  ADD COLUMN IF NOT EXISTS complete_par BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS complete_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS photo_url VARCHAR(255),
  ADD COLUMN IF NOT EXISTS note_terrain TEXT;

CREATE TABLE IF NOT EXISTS chantier_signalements (
  id BIGSERIAL PRIMARY KEY,
  chantier_id BIGINT NOT NULL REFERENCES chantiers(id) ON DELETE CASCADE,
  equipe_id BIGINT REFERENCES equipes_chantier(id) ON DELETE SET NULL,
  auteur_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL DEFAULT 'avancement' CHECK (type IN ('avancement', 'probleme', 'materiel')),
  titre VARCHAR(255) NOT NULL,
  description TEXT,
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  resolu BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_signalements_chantier ON chantier_signalements(chantier_id);

ALTER TABLE actualites
  DROP CONSTRAINT IF EXISTS actualites_type_check;
ALTER TABLE actualites
  ADD CONSTRAINT actualites_type_check CHECK (type IN ('info', 'realisation', 'alerte', 'avancement', 'astuce'));
ALTER TABLE actualites
  ADD COLUMN IF NOT EXISTS photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS chantier_id BIGINT REFERENCES chantiers(id) ON DELETE SET NULL;

ALTER TABLE portfolio
  ADD COLUMN IF NOT EXISTS partage_veille BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS portfolio_votes_publics (
  id BIGSERIAL PRIMARY KEY,
  portfolio_id BIGINT NOT NULL REFERENCES portfolio(id) ON DELETE CASCADE,
  visitor_id VARCHAR(64) NOT NULL,
  valeur SMALLINT NOT NULL CHECK (valeur IN (1, -1)),
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (portfolio_id, visitor_id)
);

CREATE TABLE IF NOT EXISTS chantier_votes (
  id BIGSERIAL PRIMARY KEY,
  chantier_id BIGINT NOT NULL REFERENCES chantiers(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  visitor_id VARCHAR(64),
  valeur SMALLINT NOT NULL CHECK (valeur IN (1, -1)),
  created_at TIMESTAMPTZ DEFAULT now(),
  CHECK (user_id IS NOT NULL OR visitor_id IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chantier_votes_user
  ON chantier_votes(chantier_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_chantier_votes_visitor
  ON chantier_votes(chantier_id, visitor_id) WHERE visitor_id IS NOT NULL;
