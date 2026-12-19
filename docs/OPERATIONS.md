# Opérations

## Variables d'environnement

Fichier : `backend/.env` (permissions 600, **jamais versionné**). Chargé par `load_dotenv` au démarrage du backend.

| Variable | Obligatoire | Rôle |
|---|---|---|
| `DATABASE_URL` | oui | Chaîne de connexion PostgreSQL. |
| `JWT_SECRET` | oui | Clé de signature des tokens. **Sa rotation déconnecte tout le monde.** |
| `INVITE_CODE` | non | Code requis pour créer un compte fournisseur. Vide = inscription fournisseur impossible. |
| `CORS_ORIGINS` | non | Origines autorisées, séparées par des virgules (défaut `*`). |
| `IA_VEILLE_API_KEY` | non | Clé `X-IA-Key` du endpoint de publication IA. Vide = endpoint désactivé (503). |
| `GEMINI_API_KEY` | non | Clé Google AI pour le script de veille (utilisée par `scripts/gemini-veille.mjs`). |
| `GEMINI_MODEL` | non | Modèle Gemini (défaut `gemini-flash-latest`). |
| `ARTIPRO_VEILLE_ENDPOINT` | non | URL de l'endpoint IA (défaut prod). |
| `VEILLE_STATUS` | non | `draft` ou `published` pour le script. |
| `HOST` / `PORT` | non | Écoute du serveur de dev (défaut `127.0.0.1:5000`). |

Ne recopie jamais ces valeurs dans la documentation, les commits ou le chat. Pour les afficher : `grep '^DATABASE_URL=' backend/.env` (les valeurs restent locales au serveur).

## Déploiement

### Backend (API)

```bash
cd /root/artipro
python3 -m py_compile backend/app.py     # vérification syntaxe
pm2 restart artipro-api --update-env     # recharge le process Gunicorn
pm2 status                              # doit afficher "online"
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:5000/api/feed   # 200
```

Le process tourne : `python3 -m gunicorn -w 2 -b 127.0.0.1:5000 app:app` (cwd `/root/artipro/backend`).

Après modification de `backend/.env`, `--update-env` est indispensable.

### Frontend

```bash
cd /root/artipro
# 1. Bumper le cache PWA si du code a changé
sed -i "s/artipro-pwa-vN/artipro-pwa-vN+1/" frontend/public/sw.js
# 2. Build
npm -C frontend run build
# 3. Déployer avec les bonnes permissions
rsync -a --delete frontend/dist/ /var/www/app.artipro.site/
chown -R caddy:caddy /var/www/app.artipro.site
find /var/www/app.artipro.site -type d -exec chmod 755 {} \;
find /var/www/app.artipro.site -type f -exec chmod 644 {} \;
# 4. Vérifier
curl -sk -o /dev/null -w "%{http_code}\n" https://app.artipro.site/
```

⚠️ **Piège connu** : si les fichiers de `/var/www/app.artipro.site` restent à `root` sans droits de lecture pour Caddy, le site renvoie `403`. Toujours refaire le `chown`/`chmod` après un `rsync`.

### Base de données

```bash
# appliquer une migration (voir DATABASE.md)
python3 - <<'PY'
from dotenv import load_dotenv
import os, psycopg2
load_dotenv('backend/.env')
con = psycopg2.connect(os.environ['DATABASE_URL']); con.autocommit = True
con.cursor().execute(open('database/migrate_vN_nom.sql').read())
con.close()
PY
```

## Services serveur

| Service | Détail |
|---|---|
| pm2 `artipro-api` | API Gunicorn (port 5000). `pm2 logs artipro-api`, `pm2 restart`, `pm2 save` après changement. |
| Caddy | Reverse proxy + TLS. Config `/etc/caddy/Caddyfile`. `systemctl reload caddy`. |
| cron `artipro-backup` | Sauvegarde DB + uploads toutes les 6 h vers `/var/backups/artipro`, rétention 30 j. |
| cron `artipro-veille` | 3 exécutions/jour de la veille IA (07:00, 13:00, 19:00 UTC). Log `/var/log/artipro-veille.log`. |
| PostgreSQL | Base `artipro_v3` locale. |

## Configuration Caddy (résumé)

```
app.artipro.site {
    encode zstd gzip
    @backend path /api/* /uploads/*
    handle @backend { reverse_proxy 127.0.0.1:5000 }
    handle {
        root * /var/www/app.artipro.site
        try_files {path} /index.html
        file_server
    }
}
```

Le `try_files` renvoie `index.html` pour les URL inconnues (SPA sans routeur côté serveur).

## Journalisation et supervision

```bash
pm2 logs artipro-api --lines 100     # erreurs API
tail -50 /var/log/artipro-veille.log # veille IA
journalctl -u caddy -n 50            # Caddy
tail -20 /var/log/artipro-backup.log # sauvegardes
```

## Dépannage

| Symptôme | Cause probable | Action |
|---|---|---|
| Site `403` / page blanche | permissions `/var/www` | `chown -R caddy:caddy` + `chmod` (voir déploiement) |
| API `502` via Caddy | pm2 arrêté/crash | `pm2 status`, `pm2 logs artipro-api`, relancer |
| Tous les utilisateurs déconnectés | `JWT_SECRET` modifié | comportement voulu ; les anciens tokens sont rejetés |
| `401` sur les appels API | token expiré/invalide | le frontend purge le token et redemande la connexion |
| Veille IA vide | quota Gemini, réseau, log cron | consulter `/var/log/artipro-veille.log`, tester `node scripts/gemini-veille.mjs` |
| Ancienne version affichée | cache PWA | bumper `sw.js`, recharger 2× |
| Invitation « destinée à un autre compte » | garde 403 volontaire | se connecter avec le bon numéro |

## Sécurisation

- `backend/.env` en 600 ; ne jamais le copier dans un commit, un ticket ou le chat.
- `JWT_SECRET` long et aléatoire ; rotation en cas de doute (déconnecte tout le monde).
- `IA_VEILLE_API_KEY` donne le droit de publier sur la veille : à garder secrète, rotation possible via `.env` + restart.
- Clé SSH GitHub (`/root/.ssh/artipro_github`) : deploy key à droits d'écriture sur le dépôt.
- CORS restreint à l'origine de production si `CORS_ORIGINS` est configuré.
- Les uploads ne sont servis que par nom UUID + extension validée.
- En cas de compromission suspectée : consulter `pm2 logs`, `git status`/`git diff`, et l'historique git avant de redéployer.
