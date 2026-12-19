# Architecture

## Vue d'ensemble

```
                      Internet
                         │  HTTPS (TLS auto)
                         ▼
                 ┌───────────────┐
                 │     Caddy     │  app.artipro.site
                 └───────┬───────┘
             /            │            /api/*  /uploads/*
             ▼            │                    ▼
  /var/www/app.artipro.site                   ┌──────────────────────┐
  (build React statique)                      │ Flask + Gunicorn     │
                                              │ 127.0.0.1:5000       │
                                              │ pm2 : artipro-api    │
                                              └──────────┬───────────┘
                                                         │ psycopg2
                                                         ▼
                                                  ┌──────────────┐
                                                  │  PostgreSQL  │
                                                  └──────────────┘
                                                         ▲
                                     ┌───────────────────┴────────────┐
                                     │ cron artipro-veille (3×/jour)  │
                                     │ node scripts/gemini-veille.mjs │
                                     │   └─ Gemini + sites d'actu     │
                                     └────────────────────────────────┘
```

- Le frontend est un build statique servi par Caddy ; l'API est un process Python séparé.
- Aucun framework front ne gère le routage : `App.jsx` lit l'URL (query `?publication=`, `?chantier=`, `?invite=`, etc.).
- Le backend est un fichier unique `backend/app.py` (~3 200 lignes) qui contient configuration, helpers, logique métier et toutes les routes.

## Backend

| Élément | Détail |
|---|---|
| Framework | Flask, application `app` |
| Port | `127.0.0.1:5000` (jamais exposé directement) |
| Prod | `python3 -m gunicorn -w 2 -b 127.0.0.1:5000 app:app` (cwd `backend/`) |
| Dev | `python3 app.py` |
| Process manager | pm2, application `artipro-api` |
| Base | PostgreSQL via `psycopg2` (`RealDictCursor`, transactions par contexte `tx()`) |

### Organisation d'`app.py`

1. **Configuration** (l. 1-65) : imports, `load_dotenv`, variables d'environnement, constantes (`METIERS`, `TYPES_ACTU`, `ROLES_TERRAIN`…), création de l'app, CORS, `MAX_CONTENT_LENGTH = 7 Mo`.
2. **Outils** (l. 65-330) : `Abort`/`ok()` (format de réponse), gestionnaires d'erreurs, `tx()`, JWT (`make_token`/`read_token`), `auth_required`, `ia_required`, `read_visitor`, validation (`clean_phone`, `clean_photos`, `clean_external_photos`, `clean_external_url`, `clean_tags`), `slugify`, quotas en mémoire.
3. **Domaine** : invitations, devis (Decimal/XOF), planning, étoiles/réputation, accès chantier, espaces publics.
4. **Routes** : 80 endpoints (voir [API.md](API.md)), groupés par domaine.

### Format de réponse

Toujours JSON :

```json
{ "status": "success", "data": ... }   // 2xx
{ "status": "error", "message": "..." } // 4xx/5xx
```

Les erreurs métier lèvent `Abort(message, code)` ; les exceptions inattendues renvoient `500 Erreur serveur` et sont journalisées.

### Authentification

- JWT HS256 (`PyJWT`), payload `{sub: user_id, role, exp}`, validité **30 jours**.
- En-tête `Authorization: Bearer <token>`.
- Le décorateur `@auth_required(*roles)` renseigne `g.user_id` / `g.role` et vérifie les rôles.
- Le décorateur `@ia_required()` protège les endpoints de publication IA (`X-IA-Key`).
- `JWT_SECRET` est l'unique clé de signature : **sa rotation déconnecte tous les utilisateurs** (les anciens tokens deviennent invalides).

## Frontend

- React 19 + Vite 8 + Tailwind 3, sans routeur ni store externe (état local des composants).
- `main.jsx` importe `api.js` en premier : ce module remplace `window.fetch` pour réécrire les URL `http://localhost:5000/*` vers l'API réelle et ajouter les en-têtes (`Authorization`, `X-Visitor-Id`), avec purge du token sur `401`.
- PWA : `manifest.webmanifest`, `sw.js` (cache versionné `artipro-pwa-vN`, shell en network-first pour la navigation, cache-first pour les statiques, jamais les `/api/`).

Détails : [FRONTEND.md](FRONTEND.md).

## Flux de données (exemples)

### Créer un chantier
1. `MesChantiers.jsx` envoie `POST /api/chantiers` avec titre, équipes, tâches, durées, marge.
2. Le backend valide (`_parse_duree_fields`, `_parse_marge`) et insère `chantiers`, `equipes_chantier`, `taches_chantier` dans une transaction.
3. Le frontend reçoit `{id,…}` et l'ouvre (`ChecklistChantier`) ; `GET /api/chantiers/<id>` renvoie le détail enrichi (planning, journal, signalements…).

### Rejoindre un chantier par lien
1. Lien `/…?invite=<token>` ouvert dans le navigateur.
2. **Sans session** : `GET /api/invitations/<token>` (aperçu public) → écran connexion/inscription ; l'acceptation a lieu uniquement après login/register explicite (`invite_token` envoyé à l'auth).
3. **Avec session** : aucune acceptation automatique. `InviteConfirm` propose « Rejoindre avec ce compte », « Ce n'est pas moi — changer de compte » ou « Annuler ».
4. Le backend refuse (`403`) si l'invitation est déjà liée à un autre `user_id`.

### Veille IA (Yuli)
1. Cron `artipro-veille` (07:00, 13:00, 19:00 UTC) lance `node scripts/gemini-veille.mjs --direct`.
2. Le script interroge Google Actu (RSS), résout les URL éditeur, lit les articles et leurs images.
3. Gemini choisit l'article le plus utile aux artisans béninois et rédige le résumé JSON.
4. Le script envoie le contenu à `POST /api/veille/ia` avec `X-IA-Key` et les photos.
5. Le backend insère dans `actualites` (`est_ia = true`, `source_nom`, `source_url`, `tags`, `statut`).
6. `GET /api/feed` renvoie les publications `publie`, affichées par `Veille.jsx` avec le badge Yuli.

Voir [VEILLE_IA.md](VEILLE_IA.md).

## Environnement de production

| Élément | Valeur |
|---|---|
| Hôte | VPS Linux (Debian/Ubuntu), utilisateur `root` pour l'admin |
| Dossier projet | `/root/artipro` |
| Frontend servi depuis | `/var/www/app.artipro.site` (propriétaire `caddy:caddy`, dossiers 755, fichiers 644) |
| API | pm2 `artipro-api` → Gunicorn 2 workers sur `127.0.0.1:5000` |
| Reverse proxy | Caddy (`/etc/caddy/Caddyfile`) : sert le statique et proxifie `/api/*` et `/uploads/*` |
| Domaine app | `app.artipro.site` |
| Autres sites Caddy | `artipro.site` (vitrine), `symphony.artipro.site` (autre projet) |
| Logs API | `pm2 logs artipro-api` |
| Logs veille | `/var/log/artipro-veille.log` |
| Sauvegardes | `/var/backups/artipro` (toutes les 6 h, rétention 30 jours) |

## Décisions d'architecture notables

- **Fichier backend unique** : simplicité de déploiement, mais `app.py` est volumineux ; toute modification doit être testée (`python3 -m py_compile` + parcours).
- **Validation serveur systématique** : les photos, URL, tags, téléphones, montants de devis sont contrôlés côté serveur (jamais confiance au client).
- **Montants en Decimal** côté serveur (XOF sans décimales, arrondi `ROUND_HALF_UP`).
- **Planning en jours calendrier** : une durée en mois est ajoutée en mois calendaires (jour borné à la fin du mois).
- **PWA et API séparées** : le service worker ne met jamais en cache les `/api/`.
- **Secrets hors dépôt** : `backend/.env` est ignoré par git.
