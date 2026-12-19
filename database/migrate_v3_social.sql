ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE actualites ADD COLUMN IF NOT EXISTS photo_url VARCHAR(255);
ALTER TABLE portfolio ADD COLUMN IF NOT EXISTS verrouille BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS portfolio_votes (
  portfolio_id BIGINT NOT NULL REFERENCES portfolio(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  valeur SMALLINT NOT NULL CHECK (valeur IN (1, -1)),
  created_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (portfolio_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_votes_user ON portfolio_votes(user_id);

CREATE TABLE IF NOT EXISTS factures (
  id BIGSERIAL PRIMARY KEY,
  numero VARCHAR(30) UNIQUE,
  artisan_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  client_nom VARCHAR(255),
  chantier_id BIGINT REFERENCES chantiers(id) ON DELETE SET NULL,
  devis_id BIGINT REFERENCES devis(id) ON DELETE SET NULL,
  objet VARCHAR(255) NOT NULL,
  lignes JSONB NOT NULL,
  total NUMERIC(14,0) NOT NULL,
  deja_paye NUMERIC(14,0) NOT NULL DEFAULT 0 CHECK (deja_paye >= 0),
  devise CHAR(3) NOT NULL DEFAULT 'XOF',
  statut VARCHAR(20) NOT NULL DEFAULT 'envoyee' CHECK (statut IN ('envoyee','payee')),
  created_at TIMESTAMPTZ DEFAULT now(),
  CHECK (deja_paye <= total)
);
CREATE INDEX IF NOT EXISTS idx_factures_artisan ON factures(artisan_id);
