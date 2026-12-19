-- Migration V11 : photo de profil et logo d'entreprise
-- photo_url : avatar affiché dans l'app (profil, en-tête, cartes publiques)
-- logo_url  : logo imprimé sur les documents (devis, facture proforma)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS photo_url VARCHAR(255),
  ADD COLUMN IF NOT EXISTS logo_url VARCHAR(255);
