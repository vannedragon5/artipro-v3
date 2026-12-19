# Frontend

Application React 19 (JSX, fonctions composants), Vite 8, Tailwind CSS 3. Mobile-first, PWA installable.

## Fichiers de base

| Fichier | Rôle |
|---|---|
| `main.jsx` | Point d'entrée : importe `./api.js` (effet de bord), monte `<App />`. |
| `App.jsx` | Routage racine : lit l'URL, choisit entre vue publique, espace client ou flux invite/connexion, puis rend `ArtisanApp`. |
| `ArtisanApp.jsx` | Espace artisan connecté : en-tête, onglets et vues. |
| `api.js` | Patch global de `window.fetch` : réécrit `http://localhost:5000/*` vers l'API réelle, ajoute `Authorization` (jamais sur `/api/auth/*`) et `X-Visitor-Id`, purge le token expiré sur 401. |
| `util.js` | `API`, `appel()`/`post()`, `msg()`, métiers et labels (`METIERS`, `labelMetier`), `vocabTerrain()` (vocabulaire adapté aux profils IT : « intervention » au lieu de « chantier »), dates, partage (`urlPartage`, `partagerLien`), photos (`listePhotos`). |
| `icons.jsx` | Jeu d'icônes SVG maison (trait 2px, viewBox 24) : `Robot`, `Refresh`, `Star`, `ThumbUp`, etc. |
| `pwa.js` | Événements d'installation PWA (`beforeinstallprompt`, `appinstalled`). |
| `pdf.js` | Génération PDF du document affiché (`html2canvas` + `jspdf`, chargés à la demande) et partage du fichier via la feuille de partage du téléphone (WhatsApp), avec repli téléchargement sur ordinateur. |

## Routage (sans routeur)

`App.jsx` lit l'URL courante (`lireLienInitial`) :

- `?publication=<id>` → `PublicView` mode publication
- `?profil=<id>` / `?portfolio=<id>` → `PublicView` mode profil/portfolio
- `?chantier=<share_code>` → `PublicView` mode chantier
- `?invite=<token>` → flux d'invitation (voir ci-dessous)
- sinon : si token valide → `ArtisanApp`, sinon → `Auth` (avec `ClientApp` pour les comptes clients).

Invitation : aperçu (`GET /api/invitations/<token>`) puis :
- sans session → écran d'auth avec conservation du token ;
- avec session → `InviteConfirm` (rejoindre / changer de compte / annuler). **Aucune acceptation automatique.**

`ArtisanApp.jsx` gère les onglets :
- `accueil` → `Veille`
- `chantiers` → `MesChantiers`
- `recherche` → `Explorer`
- `marketplace` → `Marketplace`

et les vues plein écran : `profil`, `chantier` (ChecklistChantier), `admin`, `publier`, `demandes`, `devis`, `factures`. Le composant re-monte via `key={refresh}` après retour d'une vue pour rafraîchir les données.

## Composants

### Utilisés

| Composant | Rôle |
|---|---|
| `Auth.jsx` | Connexion / inscription (téléphone, mot de passe, métier, rôle), reçoit `inviteToken` pour l'acceptation dans le parcours d'auth. |
| `Veille.jsx` | Fil veille : cartes publications (humaines, portfolio, IA Yuli), filtres, votes, partage, suppression, bouton actualiser fiable (spinner + `no-store`). |
| `PublierVeille.jsx` | Formulaire de publication (texte, photos, type, chantier lié). |
| `MesChantiers.jsx` | Liste et création de chantiers : équipes, tâches, durée prévue (jours/mois), marge imprévus, partage. |
| `ChecklistChantier.jsx` | Écran terrain le plus dense : checklists par équipe, ajout d'étapes, coche + note + photos, équipes/membres, invitations, signalements, docs (devis/factures), onglet « Récap » (planning, statuts de délai, journal). |
| `Explorer.jsx` | Recherche de professionnels. |
| `Marketplace.jsx` | Produits des fournisseurs. |
| `FournisseurDashboard.jsx` | Espace fournisseur (produits, commandes). |
| `Profil.jsx` | Mon profil : réalisations (`CarteRealisation`), certifications, édition. |
| `EditProfil.jsx` | Formulaire de modification du profil. |
| `AjoutRealisation.jsx` | Ajout d'une réalisation au portfolio. |
| `ProfilArtisan.jsx` | Affichage public du profil d'un artisan. |
| `PublicView.jsx` | Pages partagées publiques (publication, profil, portfolio, chantier) + identité de l'auteur ; affiche Yuli pour les publications IA. |
| `MesDemandes.jsx` | Demandes du client. |
| `ClientDemande.jsx` | Création d'une demande client (texte/vocal). |
| `DevisArtisan.jsx` | Création/édition de devis. |
| `DevisInverse.jsx` | Réponse à une demande client par un artisan. |
| `Factures.jsx` | Factures proforma (artisan et client). |
| `AdminPanel.jsx` | Back-office complet. |
| `Avatar.jsx` | Avatar réutilisable : `photo_url` si présente, sinon initiales ; prop `carre` pour les grands avatars de profil. |
| `DocumentPro.jsx` | Template officiel des documents (devis et facture proforma) : en-tête avec logo d'entreprise, parties, lignes, totaux, signatures, bouton « Imprimer / PDF ». Le nom du document (PDF) = nom du client + date de génération. |
| `Photos.jsx` | `Carrousel` et `Lightbox` d'images. |
| `PhoneInput.jsx` | Saisie de téléphone (indicatif Bénin 229, formatage). |
| `LecteurAudio.jsx` | Lecture des messages vocaux. |
| `InstallPrompt.jsx` | Bannière d'installation PWA. |

### Non utilisés (code mort conservé)

`AjoutPortfolio.jsx`, `DashboardArtisan.jsx`, `GenerateurDevis.jsx`, `ProfilArtisan.jsx` et les fichiers racine `DashboardArtisan.jsx` / `ProfilArtisan.jsx` ne sont importés par aucun écran. Ils peuvent être supprimés après vérification.

## Styles

- Tailwind avec palette dominante bleu nuit / bleu / ambre (identité ARTI), cartes blanches arrondies, ombres douces.
- Icônes toutes dessinées en SVG (`icons.jsx`), pas de bibliothèque externe.
- Pas de CSS global personnalisé en dehors de `index.css`.

## PWA

- `public/manifest.webmanifest` : nom, icônes 192/512, mode standalone.
- `public/sw.js` : cache versionné `CACHE_NAME = 'artipro-pwa-vN'`.
  - navigation : réseau d'abord, repli `index.html` en cache ;
  - statiques : cache d'abord puis mise à jour en arrière-plan ;
  - `/api/*` et `/uploads/*` : jamais mis en cache.
- **Après chaque déploiement front, incrémenter `vN`** dans `sw.js` : le service worker se met à jour au prochain chargement (parfois deux rechargements pour une PWA installée).

## Build

```bash
npm -C frontend install      # si nécessaire
npm -C frontend run build    # → frontend/dist
npm -C frontend run lint     # oxlint
```

Le dossier `frontend/dist` n'est pas versionné : il est déployé sur le serveur dans `/var/www/app.artipro.site`.
