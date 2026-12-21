# Base de données

PostgreSQL, base de production `artipro_v3`. Schéma initial : `database/schema_v3.sql`, complété par les migrations `database/migrate_*.sql` appliquées dans l'ordre.

## Tables (19)

### `users` — comptes
| Colonne | Type | Rôle |
|---|---|---|
| id | bigserial PK | identifiant |
| role | role_user (`artisan`,`fournisseur`,`client`,`admin`) | rôle principal |
| nom | varchar NOT NULL | nom affiché |
| telephone | varchar NOT NULL (unique) | identifiant de connexion |
| mot_de_passe_hash | varchar NOT NULL | hash Werkzeug |
| type_metier | metier | corps de métier |
| zone_intervention | varchar | zone géographique |
| code_parrainage | varchar unique | parrainage |
| est_verifie | bool | profil vérifié |
| fournisseur_origine_id | bigint → fournisseurs | rattachement boutique |
| bio, specialite, role_personnalise | text/varchar | profil |
| photo_url, logo_url | varchar(255) | photo de profil / logo d'entreprise (fichiers `/uploads/` uniquement) |
| est_privilegie | bool NOT NULL | droits admin |
| created_at | timestamptz | date d'inscription |

Types ENUM : `role_user`, `metier` (24 métiers : maçonnerie, électricité, plomberie, peinture, carrelage, menuiserie, charpente, soudure, vitrerie, placo, étanchéité, climatisation, solaire, informatique, télécoms, sécurité, domotique, électromécanique, maintenance, génie civil, paysage, chef de projet, technicien général, autre).

### `chantiers` — chantiers
`id`, `artisan_id` (chef, → users), `client_id`, `titre`, `type_metier`, `statut` (`en_preparation`/`en_cours`/`cloture`), `localisation`, `description`, `photos` jsonb, `est_public`, `share_code`, `date_lancement`, `date_cloture`, `created_at`, plus depuis v8 : `marge_imprevu_jours` int NOT NULL défaut 0, `date_debut_prevue` timestamptz.

### `equipes_chantier` — équipes d'un chantier
`id`, `chantier_id` (→ chantiers), `nom`, `specialite`, `chef_equipe_id`, `ordre`, `created_at`, et depuis v8 : `duree_valeur` int, `duree_unite` varchar (`jours`/`mois`), `date_debut_prevue` timestamptz.

### `taches_chantier` — tâches / checklist
`id`, `chantier_id`, `equipe_id`, `nom`, `description`, `est_coche`, `ordre`, `priorite` (défaut `normale`), `complete_par` (→ users), `complete_at` timestamptz, `photo_url`, `note_terrain`, `photos` jsonb (v6).

### `chantier_membres` — membres et invitations
`id`, `chantier_id`, `equipe_id`, `user_id` (nullable tant que l'invité n'a pas accepté), `role_chantier` (`chef`/`technicien`), `nom_invite`, `telephone_invite`, `statut` (`invite`/`actif`), `invite_token` (unique de fait), `invite_par`, `created_at`, `joined_at`.

### `chantier_signalements` — journal terrain
`id`, `chantier_id`, `equipe_id`, `auteur_id`, `type` (`avancement`, `probleme`, `materiel`…), `titre`, `description`, `photos` jsonb, `resolu` bool, `created_at`.

### `chantier_votes` / `portfolio_votes` / `portfolio_votes_publics` — appréciations
- `chantier_votes` : `chantier_id`, `user_id` ou `visitor_id`, `valeur` smallint (+1/-1), contrainte d'unicité par votant.
- `portfolio_votes` : `portfolio_id` + `user_id` (PK composite), `valeur`.
- `portfolio_votes_publics` : `portfolio_id` + `visitor_id`, `valeur`.

### `portfolio` — réalisations des artisans
`id`, `artisan_id`, `chantier_id`, `titre`, `description`, `type_metier`, `photos` jsonb, `est_public`, `partage_veille` (v3+), `verrouille` (v3+), `created_at`.

### `actualites` — veille sectorielle
`id`, `titre`, `contenu`, `type` (`info`,`realisation`,`alerte`,`avancement`,`astuce`), `auteur_id` (NULL pour l'IA), `lien_url`, `photo_url`, `photos` jsonb, `chantier_id`, `created_at`, et depuis v9/v10 : `source_nom`, `source_url`, `est_ia` bool, `statut` (`publie`/`brouillon`), `tags` jsonb.

### `devis` — devis
`id`, `numero` (`DV-AAAA-NNNNN`), `artisan_id`, `client_id`, `client_nom`, `demande_id`, `chantier_id`, `objet`, `lignes` jsonb, `total` numeric, `devise` char (XOF), `statut`, `created_at`.

### `factures` — factures proforma
`id`, `numero`, `artisan_id`, `client_id`, `client_nom`, `chantier_id`, `devis_id`, `objet`, `lignes` jsonb, `total` numeric, `deja_paye` numeric, `devise`, `statut`, `created_at`.

### `demandes_clients` — demandes des clients
`id`, `client_id`, `titre`, `description`, `description_audio`, `type_metier`, `localisation`, `contact`, `artisan_id` (artisan ciblé/répondeur), `statut` (`en_attente`…), `created_at`.

### `certifications`
`id`, `artisan_id`, `titre`, `document_url`, `est_verifie`, `created_at`.

### `avis_clients`
`id`, `artisan_id`, `client_id`, `chantier_id`, `note` (1-5), `commentaire`, `created_at`.

### `fournisseurs` — boutiques
`id`, `user_id` (unique), `slug` (unique), `nom`, `whatsapp`, `localisation`, `est_agree`, `date_expiration_acces` (défaut +30 jours), `created_at`.

### `produits`
`id`, `nom`, `description`, `prix_unitaire`, `unite`, `fournisseur_id`, `categorie`, `en_stock`.

### `commandes_fournisseurs`
`id`, `artisan_nom`, `chantier_nom`, `articles` jsonb, `statut` (`en_attente`…), `fournisseur_id`, `artisan_id`, `chantier_id`, `created_at`.

## Relations principales

```
users 1─N chantiers (artisan_id)
users 1─N chantier_membres N─1 chantiers
chantiers 1─N equipes_chantier 1─N taches_chantier
chantiers 1─N chantier_signalements
chantiers 1─N devis / factures / demandes_clients
users 1─N portfolio 1─N portfolio_votes(_publics)
users 1─N certifications / avis_clients
users 1─1 fournisseurs 1─N produits / commandes_fournisseurs
actualites N─1 chantiers (optionnel)
```

## Migrations versionnées

| Fichier | Apport |
|---|---|
| `schema_v3.sql` | Schéma initial complet (users, chantiers, portfolio, devis, demandes…). |
| `migrate_v3_auth.sql` | Colonnes d'auth/profil (bio, spécialité, rôle personnalisé…). |
| `migrate_v3_social.sql` | Votes publics, partage veille, verrouillage portfolio. |
| `migrate_v4_terrain.sql` | Signalements, membres d'équipe, statuts d'invitation. |
| `migrate_v5_metiers.sql` | Extension de l'ENUM `metier` aux 24 métiers actuels. |
| `migrate_v6_tache_photos.sql` | Photos et note terrain sur les tâches. |
| `migrate_v7_privileges.sql` | `users.est_privilegie`. |
| `migrate_v8_planning.sql` | Planning : marge imprévus, dates prévues, durées d'équipe (jours/mois) + contraintes. |
| `migrate_v9_veille_ia.sql` | Veille IA : `source_nom`, `source_url`, `est_ia`. |
| `migrate_v10_veille_brouillons.sql` | Brouillons : `statut`, `tags` + index. |
| `migrate_v11_avatars.sql` | `users.photo_url` (photo de profil) et `users.logo_url` (logo d'entreprise imprimé sur les documents). |
| `migrate_v12_roles_equipe.sql` | `chantier_membres.role_chantier` normalisé en `co_chef` / `responsable` / `technicien` (contrainte CHECK mise à jour). |

Autres scripts historiques à la racine de `database/` : `seed_v3.sql` (données de démo), `fix_tables.sql`, `taches.sql`, `demandes.sql`, `quincaillerie.sql`, `commandes_fournisseurs.sql` (bases de travail/ajouts manuels).

## Appliquer une migration

```bash
python3 - <<'PY'
from dotenv import load_dotenv
import os, psycopg2
load_dotenv('backend/.env')
con = psycopg2.connect(os.environ['DATABASE_URL']); con.autocommit = True
con.cursor().execute(open('database/migrate_vN_nom.sql').read())
con.close()
PY
```

Les migrations doivent rester idempotentes quand c'est possible (`IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`).

## Sauvegardes

- Script : `/usr/local/bin/artipro-backup.sh`, cron `/etc/cron.d/artipro-backup` toutes les 6 h.
- Contenu : `pg_dump` custom + archive des uploads dans `/var/backups/artipro`.
- Rétention : 30 jours.
- Restauration : `pg_restore --clean --no-owner -d "$DATABASE_URL" <fichier>.dump`.
