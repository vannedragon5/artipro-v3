# Veille sectorielle et Yuli

Yuli est l'IA éditoriale d'ArtiPro. Elle alimente la veille sectorielle (`actualites`) en trois publications par jour, à partir de vraies actualités trouvées en ligne.

## Endpoint de publication IA

`POST /api/veille/ia` (header `X-IA-Key`).

```json
{
  "titre": "Port de Cotonou : lancement des travaux du centre de formation",
  "contenu": "Résumé...\n\nCorps de l'article...",
  "type": "avancement",
  "source_nom": "Bénin Web TV",
  "source_url": "https://beninwebtv.bj/...",
  "photos": ["https://beninwebtv.bj/wp-content/uploads/....webp"],
  "tags": ["BTP", "Cotonou", "Infrastructures"],
  "status": "published"
}
```

Règles serveur :
- `titre` ≤ 200 car., `contenu` ≤ 5000 car., `source_nom` ≤ 120 car. obligatoires ;
- `type` limité à `info`, `realisation`, `alerte`, `avancement`, `astuce` (défaut `info`) ;
- `photos` : 0 à 5 URL `http/https`, doublons supprimés, maxi 5 ;
- `tags` : 0 à 10 étiquettes de 40 caractères max. ;
- `status`/`statut` : `draft`/`brouillon` ou `published`/`publie` (défaut : publié) ;
- anti-spam : 30 publications par jour et par source ;
- `auteur_id` reste `NULL` : Yuli n'est pas un compte utilisateur.

Autres endpoints IA :
- `GET /api/veille/ia/brouillons` : brouillons en attente ;
- `POST /api/veille/ia/<id>/publier` : publier un brouillon ;
- `DELETE /api/veille/ia/<id>` : supprimer un brouillon.

## Script de génération

`scripts/gemini-veille.mjs` (Node 22, aucune dépendance).

```bash
node scripts/gemini-veille.mjs              # recherche + brouillon
node scripts/gemini-veille.mjs --direct     # recherche + publication
node scripts/gemini-veille.mjs --list
node scripts/gemini-veille.mjs --publish 12
node scripts/gemini-veille.mjs --delete 12
```

### Pipeline

1. **Recherche en ligne** : requêtes Google Actu (RSS) ciblées sur le Bénin et le secteur (chantiers, BTP, matériaux, solaire, urbanisme, sécurité, formation artisanale). Chaque titre est noté : mots-clés métier (+), villes/« Bénin » (+), sujets hors-sujet exclus (retraite, sport, élections…). Articles de plus de 90 jours ignorés, doublons retirés, titres déjà publiés exclus (historique `scripts/.veille_historique.json`, 100 derniers).
2. **Lecture des articles** : l'URL Google Actu est décodée vers l'URL réelle de l'éditeur (`batchexecute`), puis chaque page est ouverte : texte extrait, images de l'article récupérées (og:image, twitter:image, images du corps de l'article ; bannières, logos, pubs et visuels génériques exclus).
3. **Rédaction par Gemini** : le modèle reçoit les articles complets et choisit celui qui intéresse le plus les artisans béninois utilisant ArtiPro. Prompt de journaliste : résumer uniquement les faits de l'article, jamais de conseils ni de chiffres inventés, français accentué. Sortie JSON : `article_choisi`, `title`, `category`, `excerpt`, `content`, `tags`, `source_nom`, `source_url`, `date_article`.
4. **Publication** : envoi à `POST /api/veille/ia` avec les photos de l'article (0-5) et le statut demandé.

### Modèles Gemini

- Modèle par défaut : `gemini-flash-latest` (`GEMINI_MODEL` pour le changer).
- Repli automatique sur `gemini-flash-lite-latest` si le modèle principal renvoie `503` (saturation) ou `429` (quota).
- Remarque : la recherche web intégrée de Gemini (`google_search`) est bloquée par le quota de la clé ; c'est pourquoi la recherche est faite par le script lui-même.

### Variables

| Variable | Où | Rôle |
|---|---|---|
| `GEMINI_API_KEY` | `backend/.env` | clé Google AI Studio |
| `GEMINI_MODEL` | optionnel | modèle Gemini |
| `IA_VEILLE_API_KEY` | `backend/.env` | clé `X-IA-Key` de l'endpoint ArtiPro |
| `ARTIPRO_VEILLE_ENDPOINT` | optionnel | défaut `https://app.artipro.site/api/veille/ia` |
| `VEILLE_STATUS` | optionnel | `draft` (défaut) ou `published` |

## Automatisation (cron)

`/etc/cron.d/artipro-veille` :

```
0 7  * * * root cd /root/artipro && flock -n /tmp/artipro-veille.lock /usr/bin/node scripts/gemini-veille.mjs --direct >> /var/log/artipro-veille.log 2>&1
0 13 * * * root cd /root/artipro && flock -n /tmp/artipro-veille.lock /usr/bin/node scripts/gemini-veille.mjs --direct >> /var/log/artipro-veille.log 2>&1
0 19 * * * root cd /root/artipro && flock -n /tmp/artipro-veille.lock /usr/bin/node scripts/gemini-veille.mjs --direct >> /var/log/artipro-veille.log 2>&1
```

- Heures **UTC** du serveur : 07:00, 13:00, 19:00 UTC = **08:00, 14:00, 20:00** au Bénin (UTC+1).
- `flock` empêche deux exécutions simultanées.
- Journal : `/var/log/artipro-veille.log`.

## Affichage (frontend)

Dans `Veille.jsx` et `PublicView.jsx` :
- le nom affiché en titre reste celui du **média source** (`source_nom`) ;
- sous ce titre, un badge « Yuli » avec l'icône robot (`Robot` dans `icons.jsx`) identifie l'IA ;
- le badge est calculé à l'affichage depuis `est_ia` : toutes les publications IA, anciennes ou récentes, l'affichent automatiquement ;
- les publications humaines gardent le nom de leur auteur et aucun badge Yuli.
