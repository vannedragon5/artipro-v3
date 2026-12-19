#!/usr/bin/env node
/**
 * Veille sectorielle ArtiPro — RECHERCHE EN LIGNE + synthèse Gemini + publication.
 *
 * Principe : aucun sujet n'est fourni. À chaque appel le script recherche des
 * actualités récentes au Bénin dans l'artisanat / le BTP, ouvre les articles,
 * en extrait le texte et les photos, puis demande à Gemini de CHOISIR l'article
 * le plus utile aux artisans utilisant ArtiPro et de le résumer. La publication
 * part avec le nom du média source, son URL et ses photos (0 à 5).
 *
 * Usage :
 *   node scripts/gemini-veille.mjs                 # recherche + BROUILLON
 *   node scripts/gemini-veille.mjs --direct        # recherche + publication directe
 *   node scripts/gemini-veille.mjs --list          # liste les brouillons IA
 *   node scripts/gemini-veille.mjs --publish 12    # publie le brouillon n°12
 *   node scripts/gemini-veille.mjs --delete 12     # supprime le brouillon n°12
 *
 * Configuration (backend/.env ou environnement) :
 *   GEMINI_API_KEY            obligatoire pour la synthèse
 *   GEMINI_MODEL              défaut : gemini-flash-latest
 *   IA_VEILLE_API_KEY         clé de l'endpoint ArtiPro
 *   ARTIPRO_VEILLE_ENDPOINT   défaut : https://app.artipro.site/api/veille/ia
 *   VEILLE_STATUS             'draft' (défaut) ou 'published'
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = path.join(RACINE, 'backend', '.env');
const HISTORIQUE = path.join(RACINE, 'scripts', '.veille_historique.json');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

function chargerEnv(fichier) {
  if (!fs.existsSync(fichier)) return;
  for (const ligne of fs.readFileSync(fichier, 'utf8').split(/\r?\n/)) {
    const m = ligne.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
chargerEnv(ENV_FILE);

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
const GEMINI_ENDPOINT =
  `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const BASE_URL = (process.env.ARTIPRO_VEILLE_ENDPOINT || 'https://app.artipro.site/api/veille/ia')
  .replace(/\/+$/, '');
const CATEGORIES = ['info', 'alerte', 'realisation', 'avancement'];

// Ce qui intéresse réellement les utilisateurs d'ArtiPro au Bénin.
const REQUETES = [
  'Bénin chantier construction when:30d',
  'Bénin BTP infrastructure routes when:30d',
  'Bénin artisanat métiers formation when:30d',
  'Bénin matériaux de construction ciment when:30d',
  'Bénin énergie solaire installation when:30d',
  'Bénin urbanisme logement permis de construire when:30d',
  'Bénin sécurité chantier prévention when:30d',
];
const MOTS_PERTINENTS = ['chantier','construction','btp','infrastructure','route','pont','urbanisme',
  'logement','immobilier','permis de construire','matériaux','ciment','acier','bois','électricité',
  'plomberie','solaire','artisan','artisanat','entreprise','marché public','appel d\'offres','formation',
  'sécurité','prévention','énergie','climatisation','assainissement','drainage','école','hôpital',
  'stade','usine','atelier','mairie','travaux','réhabilitation','électrification'];
const VILLES = ['cotonou','porto-novo','parakou','abomey-calavi','bohicon','djougou','natitingou','benin','bénin'];
const MOTS_EXCLUS = ['retraite','impôt','football','sport','élection','présidentielle','mariage','décès','loto','festival','concert'];

const SYSTEM_CONTEXT = `
Tu es le rédacteur en chef de la veille sectorielle d'ArtiPro (écosystème ARTI), au Bénin.
Tu ne donnes AUCUN conseil, AUCUN tutoriel, AUCUNE recommandation générale.
Tu es un journaliste : tu reçois des articles réels trouvés en ligne, tu en CHOISIS un,
tu le LIS et tu en publies le résumé factuel.

Mission :
- Choisir, parmi les articles fournis, celui qui intéresse le plus les artisans et
  professionnels du bâtiment au Bénin utilisant ArtiPro (maçons, électriciens,
  plombiers, peintres, carreleurs, menuisiers, charpentiers, soudeurs, vitriers,
  placo, étanchéité, climatisation, solaire, génie civil, paysagisme, chefs de projet).
- Résumer UNIQUEMENT les faits présents dans cet article : ce qui s'est passé, où,
  quand, qui est concerné, et l'impact concret pour les pros du secteur.
- Interdiction formelle d'inventer un chiffre, une date, un lieu ou une citation.
- Interdiction d'ajouter un avis, une recommandation ou une conclusion morale.
- Rédiger en français correctement accentué, clair, factuel, professionnel, sans emoji.
- Ne pas parler de "conseil", "astuce", "il faut", "vous devez", "pensez à".

Champs attendus :
- article_choisi : index (entier) de l'article retenu dans la liste fournie.
- title : titre news factuel, 120 caractères max.
- category : info (actualité), alerte (risque/réglementation), realisation (ouvragelivré) ou avancement (projet en cours). Pas d'autre valeur.
- excerpt : une ou deux phrases de synthèse, différentes du corps.
- content : 2 à 5 paragraphes courts, strictement tirés de l'article.
- tags : 1 à 8 étiquettes courtes et factuelles.
- source_nom : nom exact du média source (celui indiqué dans l'article choisi).
- source_url : URL exacte de l'article choisi (copiée telle quelle).
- date_article : date de publication de l'article choisi.
`;

/* ---------- utilitaires HTTP / HTML ---------- */
async function fetchTexte(url, ms = 20000) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url.slice(0, 80)}`);
  return await res.text();
}

function decodeEntites(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/&#x27;/g, "'").replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function extraireMeta(html,cles) {
  const sortie = [];
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const attributs = {};
    for (const a of tag.matchAll(/(property|name|content)=["']([^"']*)["']/gi)) attributs[a[1].toLowerCase()] = a[2];
    const cle = (attributs.property || attributs.name || '').toLowerCase();
    if (cles.includes(cle) && attributs.content) sortie.push(decodeEntites(attributs.content));
  }
  return sortie;
}

function urlAbsolute(href, base) {
  try { const u = new URL(href, base); return /^https?:$/.test(u.protocol) ? u.href : null; }
  catch { return null; }
}

function extraireImages(html, base) {
  // 1) images déclarées comme image principale de l'article (les plus fiables)
  const prioritaires = [
    ...extraireMeta(html, ['og:image', 'twitter:image', 'twitter:image:src']),
    ...[...html.matchAll(/<link\b[^>]*rel=["']image_src["'][^>]*href=["']([^"']+)["']/gi)].map((m) => m[1]),
  ];

  // 2) images contenues dans le corps de l'article uniquement (pas le gabarit du site)
  const corps = html.match(/<article\b[^>]*>[\s\S]*?<\/article>/i)?.[0]
    || html.match(/<(div|section)\b[^>]*(?:class|id)=["'][^"']*(?:entry-content|post-content|article-content|article-body|articleBody|contenu-article)[^"']*["'][^>]*>[\s\S]*?<\/\1>/i)?.[0]
    || '';
  const dansCorps = [...corps.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)].map((m) => m[1]).slice(0, 3);

  const brutes = [...prioritaires, ...dansCorps];
  const propres = [];
  for (const b of brutes) {
    const u = urlAbsolute(b, base);
    if (u && u.length <= 500 && estImage(u) && !propre(u) && !proprietes(u) && !propres.includes(u)) propres.push(u);
  }
  return propres.slice(0, 5);
}

function estImage(u) {
  return /\.(jpe?g|png|webp|gif)(\?|$)/i.test(u) || /image|photo|images|media|storage/i.test(u);
}
function propre(u) { return u.startsWith('data:') || u.startsWith('blob:'); }
function proprietes(u) {
  return /avatar|\/logo|\/icon|pixel|1x1|tracking|banner|pub-test|publicite|advert|passport|topbanner|sidebar|footer|header/i.test(u);
}

function extraireTexte(html) {
  let s = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(nav|footer|header|aside|form)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeEntites(s).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return s.slice(0, 12000);
}

/* ---------- recherche Google Actu ---------- */
function parserRss(xml) {
  const items = [];
  for (const bloc of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const b = bloc[1];
    const v = (tag) => { const m = b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`)); return m ? decodeEntites(m[1]).trim() : ''; };
    const src = b.match(/<source\s+url="([^"]*)"[^>]*>([\s\S]*?)<\/source>/);
    const link = v('link');
    if (!link) continue;
    items.push({
      titre: v('title'),
      lien: link,
      date: v('pubDate'),
      source: src ? decodeEntites(src[2]).trim() : 'Source du site',
      sourceUrl: src ? decodeEntites(src[1]) : '',
    });
  }
  return items;
}

function score(titre) {
  const t = titre.toLowerCase();
  let s = 0;
  for (const m of MOTS_PERTINENTS) if (t.includes(m)) s += 3;
  for (const m of VILLES) if (t.includes(m)) s += 1;
  for (const m of MOTS_EXCLUS) if (t.includes(m)) s -= 8;
  return s;
}

async function chercherActualites() {
  const urls = REQUETES.map((q) =>
    `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=fr&gl=FR&ceid=FR:fr`);
  const resultats = await Promise.allSettled(urls.map((u) => fetchTexte(u)));
  const vus = new Set();
  const candidats = [];
  for (const r of resultats) {
    if (r.status !== 'fulfilled') continue;
    for (const it of parserRss(r.value)) {
      if (vus.has(it.titre)) continue;
      vus.add(it.titre);
      const age = Date.now() - new Date(it.date).getTime();
      if (!Number.isFinite(age) || age > 90 * 86400000) continue;
      const sc = score(it.titre);
      if (sc >= 3) candidats.push({ ...it, score: sc });
    }
  }
  candidats.sort((a, b) => b.score - a.score || new Date(b.date) - new Date(a.date));
  return candidats.slice(0, 6);
}

/* ---------- décodage Google Actu -> URL éditeur ---------- */
async function resoudreUrlArticle(gnUrl) {
  try {
    const html = await fetchTexte(gnUrl, 12000);
    const id = gnUrl.match(/\/articles\/([^?]+)/)?.[1];
    const sg = html.match(/data-n-a-sg="([^"]+)"/)?.[1];
    const ts = html.match(/data-n-a-ts="(\d+)"/)?.[1];
    if (!id || !sg || !ts) return { url: gnUrl, html };
    const inner = ['garturlreq', [['X','X',['X','X'],null,null,1,1,'US:en',null,1,null,null,null,null,null,0,1],
      'X','X',1,[1,1,1],1,1,null,0,0,null,0], id, Number(ts), sg];
    const req = ['Fbv4je', JSON.stringify(inner), null, 'generic'];
    const corps = new URLSearchParams({ 'f.req': JSON.stringify([[req]]) });
    const rep = await fetch('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
      method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: corps, signal: AbortSignal.timeout(12000),
    });
    const txt = await rep.text();
    const cible = txt.match(/https?:\/\/[^"\\ ]+/)?.[0];
    return { url: cible && !cible.includes('news.google.com') ? cible : gnUrl, html };
  } catch {
    return { url: gnUrl, html: '' };
  }
}

async function preparerCandidats(candidats) {
  return await Promise.all(candidats.map(async (c, i) => {
    const { url, html: htmlGoogle } = await resoudreUrlArticle(c.lien);
    let texte = `Titre : ${c.titre}\nMédia : ${c.source}\nDate : ${c.date}\n`;
    let images = [];
    try {
      const html = await fetchTexte(url, 15000);
      texte += extraireTexte(html).slice(0, 9000);
      images = extraireImages(html, url);
    } catch {
      texte += '(contenu de l\'article non accessible, résumé possible à partir du titre et du média)';
    }
    // On écarte volontairement l'image og:image de news.google.com : c'est un
    // visuel générique identique pour tous les articles, pas une photo du sujet.
    void htmlGoogle;
    return { index: i, titre: c.titre, source: c.source, date: c.date, url, texte, images: images.slice(0, 5) };
  }));
}

/* ---------- Gemini : choix + résumé ---------- */
async function redigerPublication(articles) {
  const cle = process.env.GEMINI_API_KEY;
  if (!cle) throw new Error('GEMINI_API_KEY manquante (backend/.env)');
  const extrait = articles.map((a) =>
    `=== ARTICLE ${a.index} ===\nTitre : ${a.titre}\nMédia : ${a.source}\nDate : ${a.date}\nURL : ${a.url}\nTexte : ${a.texte}\n`).join('\n');

  const appeler = (modele) => fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${modele}:generateContent?key=${encodeURIComponent(cle)}`,
    {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_CONTEXT }] },
      contents: [{ role: 'user', parts: [{ text:
        `Voici ${articles.length} articles trouvés en ligne à l'instant. Choisis le plus pertinent pour les artisans du Bénin, lis-le et rédige la publication.\n\n${extrait}` }] }],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            article_choisi: { type: 'INTEGER' },
            title: { type: 'STRING' },
            category: { type: 'STRING', enum: CATEGORIES },
            excerpt: { type: 'STRING' },
            content: { type: 'STRING' },
            tags: { type: 'ARRAY', items: { type: 'STRING' } },
            source_nom: { type: 'STRING' },
            source_url: { type: 'STRING' },
            date_article: { type: 'STRING' },
          },
          required: ['article_choisi','title','category','excerpt','content','tags','source_nom','source_url','date_article'],
        },
      },
    }),
  });

  // Repli si le modèle principal est saturé (503) ou en quota (429).
  const modeles = [...new Set([GEMINI_MODEL, 'gemini-flash-lite-latest'])];
  let derniereErreur = '';
  for (const modele of modeles) {
    const res = await appeler(modele);
    const txt = await res.text();
    if (res.ok) {
      let brut;
      try { brut = JSON.parse(txt).candidates?.[0]?.content?.parts?.[0]?.text; }
      catch { throw new Error(`Réponse Gemini illisible: ${txt.slice(0, 200)}`); }
      if (!brut) throw new Error('Gemini n\'a renvoyé aucun contenu');
      return JSON.parse(brut);
    }
    derniereErreur = `Gemini HTTP ${res.status}: ${txt.slice(0, 300)}`;
    if (![429, 503].includes(res.status)) break;
    console.warn(`Modèle ${modele} indisponible (${res.status}), repli...`);
  }
  throw new Error(derniereErreur);
}

/* ---------- appel endpoint ArtiPro ---------- */
async function appelerArtipro(chemin, method = 'GET', body = null) {
  const cle = process.env.IA_VEILLE_API_KEY;
  if (!cle) throw new Error('IA_VEILLE_API_KEY manquante dans backend/.env');
  const res = await fetch(`${BASE_URL}${chemin}`, {
    method, headers: { 'Content-Type': 'application/json', 'X-IA-Key': cle },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.status !== 'success') throw new Error(`Endpoint ArtiPro HTTP ${res.status}: ${json.message || JSON.stringify(json)}`);
  return json.data;
}

function lireHistorique() {
  try { return JSON.parse(fs.readFileSync(HISTORIQUE, 'utf8')); }
  catch { return []; }
}
function ecrireHistorique(url) {
  const liste = [url, ...lireHistorique().filter((u) => u !== url)].slice(0, 100);
  fs.writeFileSync(HISTORIQUE, JSON.stringify(liste, null, 2));
}

async function genererPublication(statut) {
  const historique = lireHistorique();
  let candidats = (await chercherActualites()).filter((c) => !historique.includes(c.titre));
  if (!candidats.length) throw new Error('Aucune actualité pertinente et non déjà publiée trouvée en ligne');
  console.log(`${candidats.length} actualités trouvées en ligne, lecture des articles...`);

  const articles = await preparerCandidats(candidats);
  if (!articles.some((a) => a.texte.length > 200)) throw new Error('Aucun article lisible');

  const post = await redigerPublication(articles);
  const choix = articles.find((a) => a.index === Number(post.article_choisi)) || articles[0];
  const photos = [...new Set([...(choix.images || [])])].filter((u) => /^https?:\/\/\S{8,500}$/.test(u)).slice(0, 5);

  const resultat = await appelerArtipro('', 'POST', {
    titre: String(post.title || choix.titre).trim().slice(0, 200),
    contenu: [String(post.excerpt || '').trim(), String(post.content || '').trim()].filter(Boolean).join('\n\n'),
    type: CATEGORIES.includes(post.category) ? post.category : 'info',
    source_nom: (String(post.source_nom || choix.source).trim() || 'Veille sectorielle').slice(0, 120),
    source_url: String(post.source_url || choix.url).trim() || null,
    photos,
    tags: Array.isArray(post.tags) ? post.tags : [],
    status: statut,
  });

  ecrireHistorique(choix.titre);
  console.log(`Article retenu : ${choix.titre}`);
  console.log(`Média source : ${resultat.source_nom}`);
  console.log(`Lien source : ${post.source_url || choix.url}`);
  console.log(`Photos récupérées : ${photos.length}${photos.length ? ' -> ' + photos[0].slice(0, 90) : ' (aucune trouvée)'}`);
  console.log(`Publication ${resultat.statut === 'brouillon' ? 'enregistrée en brouillon' : 'publiée'} : #${resultat.id} — ${resultat.titre}`);
  if (resultat.statut === 'brouillon') console.log(`Publier : node scripts/gemini-veille.mjs --publish ${resultat.id}`);
  return resultat;
}

async function main() {
  const args = process.argv.slice(2);
  const drapeau = (n) => args.includes(n);
  const valeur = (n) => { const i = args.indexOf(n); return i !== -1 ? args[i + 1] : null; };

  if (drapeau('--list')) {
    const brouillons = await appelerArtipro('/brouillons');
    if (!brouillons.length) return console.log('Aucun brouillon IA en attente.');
    for (const b of brouillons) console.log(`#${b.id} — ${b.titre} (${b.source_nom})`);
    return;
  }
  const aPublier = valeur('--publish');
  if (aPublier) {
    const r = await appelerArtipro(`/${encodeURIComponent(aPublier)}/publier`, 'POST', {});
    return console.log(`Brouillon #${r.id} publié : ${r.titre}`);
  }
  const aSupprimer = valeur('--delete');
  if (aSupprimer) {
    await appelerArtipro(`/${encodeURIComponent(aSupprimer)}`, 'DELETE');
    return console.log(`Brouillon #${aSupprimer} supprimé.`);
  }
  await genererPublication(drapeau('--direct') ? 'published' : (process.env.VEILLE_STATUS || 'draft'));
}

main().catch((e) => { console.error(`Erreur : ${e.message}`); process.exit(1); });
