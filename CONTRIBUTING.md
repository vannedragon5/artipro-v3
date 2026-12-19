# Contribuer

## Workflow git

Le dépôt local `/root/artipro` est relié à GitHub `vannedragon5/artipro-v3` (branche `main`).

```bash
cd /root/artipro
git status                     # voir l'état
git diff                       # voir exactement ce qui a changé
git add -A && git commit -m "description claire du changement"
git push                       # envoie sur GitHub (clé SSH deploy key)
```

Règles :

- **Ne jamais commiter de secrets** (`backend/.env` est ignoré, ne pas le forcer avec `git add -f`).
- Ne pas versionner les uploads, `node_modules` ni `frontend/dist`.
- Un commit = un changement cohérent ; message au présent (« corrige… », « ajoute… »).
- Avant de modifier : `git status` propre, pour distinguer tes changements de ceux d'un autre outil.

## Avant de déployer

1. **Backend** : `python3 -m py_compile backend/app.py`
2. **Frontend** : `npm -C frontend run build` (et `npm -C frontend run lint` si possible)
3. **Migration SQL** : testée en local, idempotente (`IF NOT EXISTS`), documentée dans `docs/DATABASE.md`
4. **Cache PWA** : incrémenter `CACHE_NAME` dans `frontend/public/sw.js`
5. **Documentation** : mettre à jour le document concerné (`docs/API.md` pour un endpoint, `docs/BUSINESS_LOGIC.md` pour une règle métier…)

## Déploiement

Voir [docs/OPERATIONS.md](docs/OPERATIONS.md) : `pm2 restart artipro-api --update-env` pour l'API, `rsync frontend/dist` vers `/var/www/app.artipro.site` + permissions Caddy pour le front.

## Style

- Backend : Python, validations côté serveur systématiques, réponses via `ok()` / `Abort()`.
- Frontend : composants fonction React, Tailwind, icônes SVG de `icons.jsx`, français pour l'UI.
- Commentaires en français pour expliquer une règle métier non évidente, anglais toléré pour du code technique existant.
