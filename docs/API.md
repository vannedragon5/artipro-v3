# API

Base : `https://app.artipro.site/api` (prod) ou `http://127.0.0.1:5000/api` (local).

- Réponses : `{"status":"success","data":...}` ou `{"status":"error","message":"..."}`.
- Auth : `Authorization: Bearer <jwt>` (30 jours).
- IA : `X-IA-Key: <clé>` sur les endpoints `/api/veille/ia*`.
- Visiteur anonyme : `X-Visitor-Id` (votes publics).

Légende des droits : **Public** = sans token · **Connecté** = token requis · **Rôle** = token + rôle listé · **IA** = clé IA.

## Authentification et compte

| Méthode | Chemin | Droits | Description |
|---|---|---|---|
| POST | `/api/auth/register` | Public | Crée un compte (`nom`, `telephone`, `mot_de_passe`, `role`, `type_metier`, `specialite`, `invite_token`, `code_invitation` pour fournisseur, `boutique`) et renvoie un JWT + le user. |
| POST | `/api/auth/login` | Public | Connexion par téléphone/mot de passe → JWT + user. Limitée en tentatives (15 min). |
| GET | `/api/me` | Connecté | Profil complet de l'utilisateur courant (stats, chantiers, badges…). |
| PUT | `/api/me/profil` | Connecté | Met à jour nom, zone, bio, spécialité, rôle personnalisé, `photo_url` et `logo_url` (chemins `/uploads/` obtenus via `/api/upload`, `null` pour retirer). |
| POST | `/api/certifications` | Rôle artisan/technicien | Ajoute une certification (titre + document). |

## Veille sectorielle

| Méthode | Chemin | Droits | Description |
|---|---|---|---|
| GET | `/api/feed` | Public | Flux : publications `publie` (actualités + portfolio public), 30 par source, votes agrégés. |
| POST | `/api/actualites` | Rôle artisan/technicien/fournisseur/admin | Publication libre (titre, contenu, type, photos, `chantier_id` optionnel). |
| DELETE | `/api/actualites/<id>` | Connecté | Supprime sa publication (ou n'importe laquelle si admin/privilegié). |
| POST | `/api/veille/ia` | IA | Publie une actualité IA (Yuli). Champs : `titre`, `contenu`, `type`, `source_nom`, `source_url`, `photos` (0-5 URL http/https), `tags`, `status` (`draft`/`published`). |
| GET | `/api/veille/ia/brouillons` | IA | Liste les brouillons IA en attente. |
| POST | `/api/veille/ia/<id>/publier` | IA | Publie un brouillon IA. |
| DELETE | `/api/veille/ia/<id>` | IA | Supprime un brouillon IA. |

## Espaces publics (partage)

| Méthode | Chemin | Droits | Description |
|---|---|---|---|
| GET | `/api/public/artisans/<uid>/profil` | Public | Profil public d'un artisan (stats, certifs, réalisations). |
| GET | `/api/public/artisans/<uid>/portfolio` | Public | Portfolio public d'un artisan. |
| GET | `/api/public/publications/<id>` | Public | Détail d'une publication partagée + profil de l'auteur. |
| GET | `/api/public/chantiers/<identifiant>` | Public | Chantier partagé par `share_code` ou id, si `est_public`. |
| GET | `/api/users/search?q=` | Connecté | Recherche d'utilisateurs (nom, zone, métier, spécialité). |
| GET | `/api/users/<uid>/profil` | Connecté | Profil public via session. |
| GET | `/api/artisans/<id>/reputation` | Public | Indice de confiance, certifications, appréciations. |
| GET | `/api/artisans/<id>/avis` | Public | Avis d'un artisan/technicien : moyenne, nombre, `ma_note` (si connecté) et liste (auteur, note, commentaire, date). |
| POST | `/api/artisans/<id>/avis` | Connecté | Dépose ou modifie mon avis (`note` 1-5, `commentaire` ≤ 1000). Un seul avis par personne, pas d'auto-avis. |
| GET | `/api/produits` | Public | Produits de la marketplace (filtrés selon le fournisseur d'origine). |

## Chantiers

| Méthode | Chemin | Droits | Description |
|---|---|---|---|
| POST | `/api/chantiers` | Rôle artisan/technicien | Crée un chantier : `titre`, `description`, `localisation`, `photos`, `statut`, `est_public`, `marge_imprevu_jours`, `date_debut_prevue`, `equipes[]` (nom, spécialité, durée, tâches) ou `taches[]`. |
| GET | `/api/artisans/<id>/chantiers` | Rôle artisan/technicien/admin | Chantiers d'un artisan (ou tous pour admin). |
| GET | `/api/chantiers/<id>` | Connecté | Détail complet : équipes, tâches, membres, signalements, devis, factures, planning, journal. |
| PUT | `/api/chantiers/<id>` | Chef du chantier | Modifie titre, description, localisation, métier, photos, `est_public`, `marge_imprevu_jours`, `date_debut_prevue`. |
| POST | `/api/chantiers/<id>/lancer` | Chef | Passe en cours (`statut`, `date_lancement`). |
| PUT | `/api/chantiers/<id>/partage` | Chef | Active/désactive le partage public et retourne `share_code`. |

## Équipes et membres

| Méthode | Chemin | Droits | Description |
|---|---|---|---|
| POST | `/api/chantiers/<id>/equipes` | Chef | Ajoute une équipe (nom, spécialité, durée prévue jours/mois, tâches). |
| PUT | `/api/equipes/<id>` | Chef | Modifie l'équipe (nom, spécialité, durée prévue, date de début prévue). |
| DELETE | `/api/equipes/<id>` | Chef | Supprime une équipe. |
| POST | `/api/chantiers/<id>/inviter` | Chef ou co-chef | Invite un membre (nom/téléphone ou lien) avec un rôle (`technicien`, `responsable`, `co_chef`) et renvoie le `invite_token`. |
| GET | `/api/invitations/mes-invitations` | Connecté | Invitations en attente pour mon téléphone. |
| GET | `/api/invitations/<token>` | Public | Aperçu de l'invitation (chantier, chef, rôle). |
| POST | `/api/invitations/<token>/accepter` | Connecté | Accepte l'invitation. **403** si déjà liée à un autre compte. |
| PUT | `/api/chantiers/<id>/membres/<mid>` | Chef ou co-chef | Modifie le rôle (`technicien`, `responsable`, `co_chef`) et/ou l'équipe d'un membre. |
| DELETE | `/api/chantiers/<id>/membres/<mid>` | Chef ou co-chef | Retire un membre (jamais le chef du chantier). |

## Tâches (checklist terrain)

| Méthode | Chemin | Droits | Description |
|---|---|---|---|
| GET | `/api/chantiers/<id>/taches` | Connecté | Liste des tâches du chantier. |
| POST | `/api/chantiers/<id>/taches` | Chef, co-chef ou responsable (son équipe) | Ajoute une tâche (équipe, priorité, description). |
| PUT | `/api/taches/<id>` | Chef ou co-chef | Modifie nom, description, équipe, priorité, ordre. |
| DELETE | `/api/taches/<id>` | Chef ou co-chef | Supprime une tâche. |
| PUT | `/api/taches/<id>/toggle` | Connecté membre | Coche/décoche avec `note_terrain` et `photos` (enregistre auteur + date). |

## Signalements terrain

| Méthode | Chemin | Droits | Description |
|---|---|---|---|
| POST | `/api/chantiers/<id>/signalements` | Membre | Publie un signalement (`type`: avancement, probleme, materiel…, `titre`, `description`, `equipe_id`, `photos`, `publier_veille`). |
| PUT | `/api/signalements/<id>/resoudre` | Membre | Marque résolu/non résolu. |

## Portfolio et votes

| Méthode | Chemin | Droits | Description |
|---|---|---|---|
| POST | `/api/artisans/<id>/portfolio` | Artisan lui-même | Ajoute une réalisation (photos, métier, chantier lié, public). |
| PUT | `/api/portfolio/<id>/vote` | Public (JWT ou visiteur) | Vote +1/-1/0 sur une réalisation publique. |
| PUT | `/api/chantiers/<id>/vote` | Public (JWT ou visiteur) | Vote sur un chantier public. |
| PUT | `/api/portfolio/<id>/verrou` | Propriétaire | Verrouille/déverrouille une réalisation. |
| DELETE | `/api/portfolio/<id>` | Propriétaire | Supprime une réalisation. |

## Demandes clients et devis

| Méthode | Chemin | Droits | Description |
|---|---|---|---|
| POST | `/api/demandes` | Rôle client | Publie une demande (texte ou audio, métier, localisation, contact). |
| GET | `/api/demandes` | Rôle artisan/technicien/admin | Demandes visibles pour les pros. |
| POST | `/api/artisans/<id>/demandes/<did>/repondre` | Rôle artisan | Répond à une demande (message/contact). |
| GET | `/api/mes-demandes` | Rôle client | Mes demandes. |
| GET | `/api/mes-demandes/<id>` | Rôle client | Détail d'une demande. |
| PUT | `/api/mes-demandes/<id>/annuler` | Rôle client | Annule une demande. |
| POST | `/api/devis` | Rôle artisan/technicien | Crée un devis (objet, lignes, chantier, client, demande). Calcul serveur. |
| GET | `/api/devis` | Rôle artisan/technicien | Mes devis. |
| GET | `/api/devis/<id>` | Connecté | Détail d'un devis (+ `artisan_logo`, `artisan_photo`, `artisan_metier`, `artisan_specialite` pour le document imprimé). |
| PUT | `/api/devis/<id>/statut` | Artisan ou client concerné | Change le statut (envoyé, accepté, refusé…). |

## Factures proforma

| Méthode | Chemin | Droits | Description |
|---|---|---|---|
| POST | `/api/factures` | Rôle artisan/technicien | Crée une facture (lignes, chantier, devis d'origine, client). |
| GET | `/api/factures` | Rôle artisan/technicien/client | Liste selon le rôle. |
| GET | `/api/factures/<id>` | Connecté concerné | Détail (+ `artisan_logo`, `artisan_photo`, `artisan_metier`, `artisan_specialite`, `reste`, `titre_document`, `mention`). |
| PUT | `/api/factures/<id>/paiement` | Rôle artisan/technicien | Enregistre un paiement (`deja_paye`). |

## Marketplace fournisseurs

| Méthode | Chemin | Droits | Description |
|---|---|---|---|
| POST | `/api/fournisseur/produits` | Rôle fournisseur | Ajoute un produit. |
| GET | `/api/fournisseur/commandes` | Rôle fournisseur | Commandes reçues. |
| PUT | `/api/commandes/<id>/statut` | Rôle fournisseur | Change le statut d'une commande. |

## Uploads

| Méthode | Chemin | Droits | Description |
|---|---|---|---|
| POST | `/api/upload` | Connecté | Envoie une image (jpg/png/webp), max 7 Mo → `{url: "/uploads/<uuid>.jpg"}`. |
| POST | `/api/upload-audio` | Connecté | Envoie un vocal webm/ogg/m4a/wav, max 3 Mo. |
| GET | `/uploads/<nom>` | Public | Sert un fichier uploadé (nom uuid + extension contrôlés). |

## Administration (`est_privilegie` ou rôle admin)

| Méthode | Chemin | Description |
|---|---|---|
| GET | `/api/admin/apercu` | Statistiques globales (users, chantiers, publications, demandes, fournisseurs…). |
| POST | `/api/admin/users` | Crée un utilisateur. |
| PUT | `/api/admin/users/<id>` | Modifie un utilisateur (rôle, privilège…). |
| DELETE | `/api/admin/users/<id>` | Supprime un utilisateur. |
| PUT | `/api/admin/users/<id>/verifier` | Vérifie/dé-vérifie un utilisateur. |
| PUT | `/api/admin/certifications/<id>/verifier` | Vérifie une certification. |
| DELETE | `/api/admin/certifications/<id>` | Supprime une certification. |
| PUT | `/api/admin/chantiers/<id>` | Modère un chantier. |
| DELETE | `/api/admin/chantiers/<id>` | Supprime un chantier. |
| PUT | `/api/admin/portfolio/<id>` | Modère une réalisation. |
| DELETE | `/api/admin/demandes/<id>` | Supprime une demande. |
| PUT | `/api/admin/fournisseurs/<id>` | Modère un fournisseur (agrément, expiration). |
| POST | `/api/admin/backup` | Déclenche la sauvegarde serveur. |
