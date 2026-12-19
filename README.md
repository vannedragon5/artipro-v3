# ArtiPro

Plateforme de mise en relation entre artisans du bâtiment, clients, techniciens et fournisseurs au Bénin. Application web progressive (PWA) React + API Flask + PostgreSQL.

**Production** : [https://app.artipro.site](https://app.artipro.site) · API : `https://app.artipro.site/api/*`
**Dépôt** : GitHub `vannedragon5/artipro-v3` (branche `main`)

## Sommaire de la documentation

| Document | Contenu |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Stack, composants, flux de données, déploiement, runtime |
| [docs/BUSINESS_LOGIC.md](docs/BUSINESS_LOGIC.md) | Règles métier : rôles, invitations, chantiers, planning, devis, votes, admin… |
| [docs/API.md](docs/API.md) | Les 80 endpoints de l'API, regroupés par domaine, avec droits requis |
| [docs/DATABASE.md](docs/DATABASE.md) | Les 19 tables, leurs colonnes, relations et migrations |
| [docs/FRONTEND.md](docs/FRONTEND.md) | Structure React, routage, état, composants, PWA, styles |
| [docs/VEILLE_IA.md](docs/VEILLE_IA.md) | La veille sectorielle et Yuli : endpoint IA, script Gemini, cron 3×/jour |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Variables d'environnement, déploiement, pm2, Caddy, cron, sauvegardes, dépannage |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Workflow git, conventions, checklist avant déploiement |

## Fonctionnalités principales

- **Comptes & rôles** : artisan, technicien, client, fournisseur, admin (`est_privilegie` pour les droits étendus), JWT 30 jours.
- **Chantiers** : création avec équipes et checklists imbriquées, statut, partage public par code, membres invités, photos.
- **Planning chantier** : durée prévue par équipe (jours ou mois calendaires), marge imprévus, dates prévues/réelles, statut de délai par équipe et global, journal chronologique complet.
- **Mode terrain** : tâches cochables avec note, photos et auteur horodatés, signalements (avancement, problème, matériel…), résolution.
- **Portfolio & réputation** : réalisations publiques, votes (comptes et visiteurs), étoiles calculées sur les appréciations nettes.
- **Devis & factures proforma** : calculs serveur en XOF, numérotation, statuts, suivi des paiements.
- **Demandes clients** : publication d'un besoin (texte ou vocal), réponse des artisans, devis inverse.
- **Marketplace fournisseurs** : produits, commandes, gestion pour les fournisseurs.
- **Veille sectorielle + Yuli** : publications éditoriales et IA (Yuli), recherche en ligne automatique 3 fois par jour.
- **Administration** : vue d'ensemble, gestion utilisateurs/certifications/chantiers/portfolio/fournisseurs, déclenchement de sauvegarde.

## Stack

| Couche | Technologies |
|---|---|
| Backend | Python 3, Flask, psycopg2, PyJWT, Werkzeug (hash mots de passe), flask-cors |
| Base | PostgreSQL |
| Frontend | React 19, Vite 8, Tailwind CSS 3, icônes SVG maison, PWA (service worker) |
| Serveur | Gunicorn (2 workers) derrière Caddy (TLS) sur le port 5000 |
| Process | pm2 (`artipro-api`), cron (`artipro-veille`, `artipro-backup`) |
| Veille IA | Node 22, script `scripts/gemini-veille.mjs`, API Gemini |

## Structure du dépôt

```
artipro/
├── backend/
│   ├── app.py                 # API Flask (toutes les routes)
│   ├── test_api.py            # tests manuels de l'API
│   ├── .env                   # secrets locaux (NON versionné)
│   └── uploads/               # médias envoyés par les utilisateurs (NON versionné)
├── database/                  # schémas et migrations SQL versionnées
├── frontend/
│   ├── src/                   # application React
│   │   ├── App.jsx            # routage racine (public / client / invite)
│   │   ├── ArtisanApp.jsx     # espace artisan (onglets)
│   │   ├── components/        # écrans et UI
│   │   ├── api.js            # wrapper fetch (token, visiteur, 401)
│   │   ├── util.js           # helpers API, métiers, vocabulaire
│   │   └── icons.jsx         # icônes SVG
│   ├── public/                # manifest PWA, service worker
│   └── dist/                  # build (NON versionné, déployé sur le serveur)
├── scripts/
│   └── gemini-veille.mjs      # génération + publication de la veille IA
└── docs/                      # documentation détaillée
```

## Démarrage rapide (développement)

```bash
# 1. Base de données
createdb artipro_v3
psql artipro_v3 -f database/schema_v3.sql
for f in database/migrate_*.sql; do psql artipro_v3 -f "$f"; done

# 2. Backend
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install flask flask-cors psycopg2-binary PyJWT python-dotenv werkzeug
cp .env.example .env 2>/dev/null || cat > .env <<'EOF'
DATABASE_URL=postgresql://user:pass@localhost:5432/artipro_v3
JWT_SECRET=change-me
INVITE_CODE=
CORS_ORIGINS=http://localhost:5173
EOF
python3 app.py            # http://127.0.0.1:5000

# 3. Frontend
cd frontend
npm install
npm run dev               # http://localhost:5173
```

## Déploiement

Voir [docs/OPERATIONS.md](docs/OPERATIONS.md). En résumé :

```bash
pm2 restart artipro-api --update-env
npm -C frontend run build
rsync -a --delete frontend/dist/ /var/www/app.artipro.site/
chown -R caddy:caddy /var/www/app.artipro.site
```

## Suivi du code

Le projet a un historique git complet depuis le 19/12/2026 :

```
9323067 Fusion de l'historique distant artipro-v3 (versions locales conservées)
e0c5240 État actuel du projet ArtiPro (sécurité invitations, planning chantier, veille IA Yuli)
39a6cf0 Create infos-cahier-des-charges.md
b666117 Commit initial
```

Les secrets, uploads et builds ne sont jamais versionnés (voir `.gitignore`).
