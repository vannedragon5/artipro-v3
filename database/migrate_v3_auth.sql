ALTER TABLE produits
  ADD COLUMN IF NOT EXISTS fournisseur_id BIGINT REFERENCES fournisseurs(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS categorie VARCHAR(80) DEFAULT 'Divers',
  ADD COLUMN IF NOT EXISTS en_stock BOOLEAN DEFAULT TRUE;

ALTER TABLE commandes_fournisseurs
  ADD COLUMN IF NOT EXISTS fournisseur_id BIGINT REFERENCES fournisseurs(id),
  ADD COLUMN IF NOT EXISTS artisan_id BIGINT REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS chantier_id BIGINT REFERENCES chantiers(id);

ALTER TABLE demandes_clients
  ADD COLUMN IF NOT EXISTS type_metier metier,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS localisation VARCHAR(255),
  ADD COLUMN IF NOT EXISTS artisan_id BIGINT REFERENCES users(id);

CREATE TABLE IF NOT EXISTS devis (
  id BIGSERIAL PRIMARY KEY,
  numero VARCHAR(30) UNIQUE,
  artisan_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  client_nom VARCHAR(255),
  demande_id BIGINT REFERENCES demandes_clients(id) ON DELETE SET NULL,
  chantier_id BIGINT REFERENCES chantiers(id) ON DELETE SET NULL,
  objet VARCHAR(255) NOT NULL,
  lignes JSONB NOT NULL,
  total NUMERIC(14,0) NOT NULL,
  devise CHAR(3) NOT NULL DEFAULT 'XOF',
  statut VARCHAR(20) NOT NULL DEFAULT 'brouillon'
    CHECK (statut IN ('brouillon','envoye','accepte','refuse')),
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_devis_artisan ON devis(artisan_id);
