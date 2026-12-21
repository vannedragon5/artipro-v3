# Logique métier

Ce document décrit les règles implémentées dans `backend/app.py` et `frontend/src`. Les numéros de ligne peuvent évoluer ; les noms de fonctions et d'endpoints servent de repères.

## 1. Comptes et rôles

### Types d'utilisateurs

| Rôle | Usage |
|---|---|
| `artisan` | Professionnel du bâtiment (chef de chantier, devis, factures, portfolio, marketplace). |
| `technicien` | Membre d'équipe terrain (checklists, signalements), accès chantiers. |
| `client` | Publie des demandes, consulte les devis/factures reçus. |
| `fournisseur` | Vend des produits (marketplace), gère ses commandes. |
| `admin` | Rôle historique administratif (le privilège réel est `est_privilegie`). |

Deux drapeaux complètent les rôles :

- `est_privilegie` (booléen) : accès admin/back-office, modération, suppression de n'importe quelle publication.
- `est_verifie` : profil vérifié (affiché comme badge de confiance).
- `role_personnalise` : libellé libre (ex. « Chef d'équipe ») affiché à la place du métier.

### Inscription / connexion

- Téléphone normalisé (`clean_phone` : chiffres uniquement, préfixe `229` toléré).
- Mot de passe : 6 caractères minimum, haché avec Werkzeug (`generate_password_hash`).
- Code d'invitation serveur (`INVITE_CODE`) obligatoire pour créer un compte fournisseur.
- Un `invite_token` peut être envoyé à l'inscription ou la connexion : l'invitation est alors acceptée dans le parcours d'auth explicite.
- Anti-bruteforce : suivi des tentatives par `téléphone|IP` (mémoire du process, 15 min).
- JWT 30 jours. Le frontend stocke le token dans `localStorage` (`artipro_token`).

### Sécurité des sessions (correctif important)

- `api.js` n'envoie **jamais** le token aux endpoints `/api/auth/*`.
- Sur `401` hors auth, le token est supprimé et la page rechargée.
- La rotation de `JWT_SECRET` invalide toutes les sessions existantes.

## 2. Invitations à un chantier

Table `chantier_membres` : une ligne par invitation/membre.

- `statut` : `invite` → `actif` après acceptation.
- `invite_token` : lien unique partagé (`?invite=<token>`).
- `role_chantier` : `chef` (le créateur du chantier) ou `technicien`.

### Règle anti-erreur de compte (correctif critique)

1. Un lien d'invitation **ne s'accepte jamais automatiquement** au chargement du site, même si un utilisateur est déjà connecté.
2. Sans session : aperçu public de l'invitation → connexion ou inscription → acceptation uniquement dans ce parcours explicite.
3. Avec session : écran de confirmation (`InviteConfirm`) avec 3 choix :
   - « Rejoindre avec ce compte » → `POST /api/invitations/<token>/accepter` ;
   - « Ce n'est pas moi — changer de compte » → déconnexion, token conservé pour se reconnecter ;
   - « Annuler » → supprime le token et nettoie l'URL.
4. Côté serveur, `accept_invite_by_token` renvoie **403** si l'invitation est déjà liée à un autre `user_id` : un invité ne peut pas être réclamé par un autre compte.
5. Si un membre du même compte existe déjà, l'invitation est fusionnée (la ligne invitée est supprimée) au lieu de créer un doublon.

## 3. Chantiers

- Création par un artisan/technicien. Le créateur devient `chef` du chantier.
- `statut` : `en_preparation` → `en_cours` (lancement) → `cloture`.
- `share_code` généré à la création (12 caractères) ; le partage public (`est_public`) expose une vue en lecture seule via `/api/public/chantiers/<code>`.
- Structure hiérarchique : chantier → équipes (`equipes_chantier`) → tâches (`taches_chantier`) et membres (`chantier_membres`).
- Accès contrôlé par `require_chantier_member` / `require_chantier_chef` / `require_chantier_gestion` (v12).

### Rôles sur un chantier (v12)

Le chef n'est pas stocké dans `chantier_membres` : c'est `chantiers.artisan_id`.
Les autres rôles sont dans `chantier_membres.role_chantier` (`co_chef`, `responsable`, `technicien`).

| Action | Chef chantier | Co-chef d'équipe | Responsable d'équipe | Technicien |
|---|---|---|---|---|
| Voir le chantier / signalements | ✅ | ✅ | ✅ | ✅ |
| Créer / supprimer une équipe | ✅ | ❌ | ❌ | ❌ |
| Modifier une équipe (nom, planning) | ✅ | ✅ | ❌ | ❌ |
| Ajouter / modifier / supprimer une étape | ✅ | ✅ (générale ou équipe) | ✅ (sa propre équipe) | ❌ |
| Cocher / décocher une étape | ✅ (toutes) | ✅ (toutes) | ✅ (sa propre équipe) | ✅ (sa propre équipe) |
| Inviter / gérer les membres | ✅ | ✅ | ❌ | ❌ |
| Lancer le chantier | ✅ | ✅ | ❌ | ❌ |
| Partager publiquement / clôturer | ✅ | ❌ | ❌ | ❌ |

Le co-chef ne peut ni créer ni supprimer une équipe (règle demandée) ; le chef du chantier ne peut pas être retiré par un co-chef. Un responsable d'équipe doit toujours être rattaché à une équipe.

## 4. Planning et respect des délais (v8)

Data :
- `chantiers.marge_imprevu_jours` (marge défaut 0)
- `chantiers.date_debut_prevue`
- `equipes_chantier.duree_valeur`, `duree_unite` (`jours` ou `mois`), `date_debut_prevue`

### Règles de calcul (`planning_equipe`, `planning_chantier`)

1. **Jours calendaires** : une durée de `n` jours ajoute `n` jours ; une durée de `n` mois ajoute `n` mois calendaires (jour borné à la fin du mois : 31 janv. + 1 mois = 28/29 févr.).
2. Début d'une équipe = `equipes.date_debut_prevue` → sinon `chantiers.date_debut_prevue` → sinon `date_lancement` → sinon `created_at`.
3. Fin prévue d'une équipe = début + durée prévue (si définies).
4. Fin prévue du chantier = **fin prévue la plus tardive des équipes** + **marge imprévus**.
5. Une équipe est **terminée** quand toutes ses tâches sont cochées ; sa fin réelle = date de la dernière tâche cochée.
6. Statuts :
   - non planifié (aucune durée),
   - `dans_les_temps`, `a_risque` (proche de l'échéance), `en_retard` (pas terminé),
   - `termine_en_avance`, `termine_a_temps`, `termine_en_retard` (terminé).
7. Durée réelle = fin réelle − début.
8. La marge est entièrement décidée par le chef : l'appli applique exactement la valeur saisie (0 à 3650 jours).

### Journal / récap

`GET /api/chantiers/<id>` renvoie `journal` : événements chronologiques (du plus récent au plus ancien) : création, lancement, équipes créées, arrivées de membres, invitations, étapes terminées (auteur, date/heure, photos), signalements, clôture. L'onglet « Récap » de `ChecklistChantier.jsx` l'affiche avec le planning et les statuts.

## 5. Tâches et mode terrain

- Une tâche appartient à un chantier et éventuellement à une équipe.
- `priorite` : normale, haute, basse… ; `ordre` pour l'affichage.
- `PUT /api/taches/<id>/toggle` : coche/décoche, enregistre `est_coche`, `complete_par`, `complete_at`, `note_terrain`, `photos`.
- Une fois cochée, la tâche conserve l'auteur et l'horodatage affichés dans la checklist et le journal.
- **Affichage par équipe** : on choisit d'abord une équipe (ou « Général » pour les étapes sans équipe) ; seules ses étapes s'affichent, on peut les cocher **et les décocher**. Un membre non-chef ne peut pas cocher/décocher les étapes d'une autre équipe (bouton bloqué, et refus `403` côté serveur).

## 6. Signalements

- Types usuels : `avancement`, `probleme`, `materiel`, `securite`…
- Champs : `titre`, `description`, `equipe_id`, `photos`, `publier_veille` (partage optionnel dans la veille).
- Un signalement non résolu compte comme « problème » dans les compteurs de chantier.
- Résolution par `PUT /api/signalements/<id>/resoudre`.

## 7. Portfolio, votes et étoiles

- Une réalisation (`portfolio`) : photos, métier, description, `est_public`, `partage_veille`, `verrouille`.
- Votes : comptes connectés (`portfolio_votes`, `chantier_votes`) et visiteurs anonymes (`portfolio_votes_publics`, identifiés par `X-Visitor-Id`).
- Un utilisateur/voyageur a au plus un vote par réalisation (valeur +1, -1 ou 0).
- **Étoiles** : `POINTS_PAR_ETOILE = 5` appréciations nettes (j'aime − je n'aime pas) = 1 étoile, plafonnées à 5. Calculées par `etoiles()` et agrégées par `stats_appreciations()` / `batch_etoiles()`.
- Indice de confiance (`/api/artisans/<id>/reputation`) : moyenne des avis × 10 + bonus chantiers livrés + bonus certification vérifiée.

## 6 bis. Avis sur un artisan ou un technicien

- `GET /api/artisans/<id>/avis` : liste publique des avis (auteur, note 1-5, commentaire, date), moyenne arrondie à 0,1 et `ma_note` pour la personne connectée.
- `POST /api/artisans/<id>/avis` : un utilisateur connecté dépose son avis ; s'il en a déjà un, il est **mis à jour** (pas de doublon). Interdiction de s'auto-noter, note strictement entre 1 et 5, commentaire limité à 1000 caractères, quota 30 avis/jour.
- La moyenne des avis alimente l'indice de confiance (`/api/artisans/<id>/reputation`, moyenne × 10).
- Parcours client : depuis l'espace client, « Trouver un artisan » → recherche → profil. **Un client ne voit que les réalisations** (pas d'onglets chantiers/certifications) et peut voter sur les réalisations + donner son avis. Le parcours artisan/technicien reste inchangé (portfolio, chantiers publics, certifications).

## 7 bis. Photo de profil et logo d'entreprise (v11)

- `users.photo_url` : photo de profil, affichée à la place des initiales (en-tête de l'app, profil, recherche, cartes publiques, feed).
- `users.logo_url` : logo de l'entreprise, imprimé en haut des devis et factures proforma.
- Modifiables depuis « Modifier mon profil » (`PUT /api/me/profil`), après envoi du fichier via `POST /api/upload`.
- Seuls des fichiers envoyés depuis l'app sont acceptés (`/uploads/<uuid>.jpg|png|webp`) ; une URL externe est refusée (`400`). `null` retire l'image.

## 8. Devis et factures

- Calculs **serveur uniquement** (`calc_lignes`) en `Decimal`, arrondi demi-supérieur, unité XOF entière.
- Validation : désignation non vide, quantité > 0, prix ≥ 0, montant < 10^12.
- Numérotation : `DV-<année>-<id sur 5 chiffres>` (devis) ; les factures utilisent `TITRE_FACTURE = "Facture proforma"` avec la mention légale « ce n'est pas une facture normalisée ».
- **Rendu des documents** : devis et factures sont affichés avec `DocumentPro` (format imprimable A4, logo de l'entreprise, en-tête émetteur/client, lignes, totaux, acompte, signatures). Le nom du PDF généré à l'impression est `<nom du client> - <date de génération>`.
- **Envoi WhatsApp** : le bouton « Envoyer par WhatsApp » génère le PDF du document (DOM réel) et le partage via `navigator.share` quand le téléphone le permet : WhatsApp apparaît dans la feuille de partage et c'est bien le PDF qui est envoyé. Sur ordinateur (pas de partage de fichiers), le PDF est téléchargé pour être joint manuellement.
- Cycle devis : `brouillon` → `envoye`/`accepte`/`refuse` (le client peut répondre via `PUT /api/devis/<id>/statut` pour son devis).
- Facture : `statut` (`envoyee`…), `deja_paye` mis à jour par le paiement ; le client peut la consulter.

## 9. Demandes clients

- Un client publie une demande : titre, description texte ou vocale (`description_audio`), métier, localisation, contact.
- Les artisans voient les demandes de leur réseau de métier et peuvent y répondre.
- Le client suit ses demandes (`/api/mes-demandes`) et peut les annuler.
- Une demande peut déboucher sur un devis (`devis.demande_id`).

## 10. Marketplace et fournisseurs

- Un compte fournisseur possède une boutique (`fournisseurs.slug`, `nom`, `whatsapp`, `localisation`, `date_expiration_acces`).
- `fournisseur_origine_id` sur `users` rattache un artisan à un fournisseur d'origine (filtrage des produits).
- Produits : nom, prix unitaire, unité, catégorie, stock.
- Commandes : articles JSON, statut géré par le fournisseur (`en_attente` → …).
- Un fournisseur non agréé / expiré n'a plus accès aux opérations de boutique.

## 11. Admin et modération

Accessibles si `est_privilegie` (ou rôle admin selon l'endpoint) :
- vue d'ensemble (compteurs et derniers contenus),
- gestion utilisateurs (création, modification, suppression, vérification),
- vérification/suppression des certifications,
- modération/suppression des chantiers, réalisations, demandes,
- gestion des fournisseurs (agrément, date d'expiration),
- déclenchement d'une sauvegarde.

## 12. Veille et IA (Yuli)

- Publications humaines : `POST /api/actualites` (types `info`, `realisation`, `alerte`, `avancement`, `astuce`).
- Publications IA : `POST /api/veille/ia` (voir [VEILLE_IA.md](VEILLE_IA.md)), marquées `est_ia`.
- `statut` : `brouillon` (invisible dans le feed) ou `publie`.
- Dans le feed, les publications IA affichent « Yuli » avec une icône robot sous le nom du média source ; les anciennes publications IA bénéficient automatiquement du badge (calculé à l'affichage, rien stocké dans le texte).
- Suppression : l'auteur ou un privilégié (les publications IA se gèrent avec la clé IA).

## 13. Uploads et quotas

- Images : jpg/png/webp uniquement, nom UUID aléatoire, stockées dans `backend/uploads`, servies par `/uploads/<uuid>.<ext>`.
- Audio : webm/ogg/m4a/wav (3 Mo max), validé par signature binaire (`type_audio`).
- Taille totale de requête limitée à 7 Mo (`MAX_CONTENT_LENGTH`).
- Quotas anti-spam en mémoire : 30 uploads/heure, 20 publications veille/jour, 30 publications IA/jour par source.
- Les fichiers ne sont jamais supprimés automatiquement : la sauvegarde des uploads est faite toutes les 6 h.
