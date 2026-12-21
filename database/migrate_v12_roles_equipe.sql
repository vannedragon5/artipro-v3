-- Migration V12 : rôles d'équipe
-- Rôles de chantier_membres.role_chantier :
--   'co_chef'     : co-chef d'équipe (gère les équipes et l'avancement)
--   'responsable' : responsable d'une équipe précise (equipe_id requis)
--   'technicien'  : membre
-- Le chef du chantier n'est pas stocké ici : c'est chantiers.artisan_id.

-- 1. Retire l'ancienne contrainte (chef/technicien).
ALTER TABLE chantier_membres DROP CONSTRAINT IF EXISTS chantier_membres_role_chantier_check;

-- 2. Ancienne valeur 'chef' = co-chef (elle était déjà affichée « Co-chef » dans l'UI).
UPDATE chantier_membres SET role_chantier = 'co_chef' WHERE role_chantier = 'chef';

-- 3. Nouvelle contrainte avec les 3 rôles.
ALTER TABLE chantier_membres ADD CONSTRAINT chantier_membres_role_chantier_check
  CHECK (role_chantier IN ('co_chef', 'responsable', 'technicien'));
