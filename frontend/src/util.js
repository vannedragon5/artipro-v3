const LOCAL = 'http://localhost:5000';
export const API =
  import.meta.env.VITE_API_URL ||
  (window.location.protocol === 'https:'
    ? window.location.origin
    : `http://${window.location.hostname}:5000`);
export const JSON_HDR = { 'Content-Type': 'application/json' };

export const msg = (e) =>
  e && e.message === 'Failed to fetch' ? 'Serveur injoignable. Vérifie ta connexion.' : (e && e.message) || 'Une erreur est survenue';

export async function appel(path, opts) {
  const res = await fetch(`${LOCAL}${path}`, opts);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.status !== 'success') throw new Error(json.message || 'Une erreur est survenue');
  return json.data;
}

export const post = (path, body, method = 'POST') =>
  appel(path, { method, headers: JSON_HDR, body: JSON.stringify(body) });

export const imgUrl = (p) => (p ? (p.startsWith('http') ? p : API + p) : '');
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('fr-FR') : '');
export const fmtDateHeure = (d) =>
  d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

export const cap = (m) => (m ? m.charAt(0).toUpperCase() + m.slice(1) : '');

export const METIERS = [
  ['technicien_general', 'Technicien général'],
  ['maconnerie', 'Maçonnerie'],
  ['electricite', 'Électricité'],
  ['plomberie', 'Plomberie'],
  ['peinture', 'Peinture'],
  ['carrelage', 'Carrelage'],
  ['menuiserie', 'Menuiserie & Ébénisterie'],
  ['charpente_couverture', 'Charpente & Couverture'],
  ['soudure_ferronnerie', 'Soudure & Ferronnerie'],
  ['vitrerie_aluminium', 'Vitrerie & Aluminium'],
  ['staff_placo', 'Staff & Placo'],
  ['etancheite_isolation', 'Étanchéité & Isolation'],
  ['climatisation_froid', 'Climatisation & Froid'],
  ['energie_solaire', 'Énergie solaire'],
  ['informatique_reseaux', 'Informaticien & Réseaux'],
  ['telecoms_fibre', 'Télécoms & Fibre optique'],
  ['securite_videosurveillance', 'Sécurité & Vidéosurveillance'],
  ['domotique_automatisme', 'Domotique & Automatisme'],
  ['electromecanique', 'Électromécanique'],
  ['maintenance_industrielle', 'Maintenance industrielle'],
  ['genie_civil', 'Génie civil & Terrassement'],
  ['amenagement_paysager', 'Aménagement paysager'],
  ['chef_projet_travaux', 'Chef de projet / Conducteur de travaux'],
  ['autre', 'Autre métier technique'],
];

const METIERS_MAP = Object.fromEntries(METIERS);
export const labelMetier = (m) => (m ? METIERS_MAP[m] || cap(String(m).replace(/_/g, ' ')) : '');

const METIERS_IT = new Set([
  'informatique_reseaux',
  'telecoms_fibre',
  'securite_videosurveillance',
  'domotique_automatisme',
]);

export function estProfilIT(obj) {
  if (!obj) return false;
  if (typeof obj === 'string') return METIERS_IT.has(obj);
  return METIERS_IT.has(obj.type_metier) || /informaticien/i.test(obj.role_personnalise || '');
}

export function vocabTerrain(obj) {
  const it = estProfilIT(obj);
  if (it) {
    return {
      isIT: true,
      projet: 'intervention',
      Projet: 'Intervention',
      projets: 'interventions',
      Projets: 'Interventions',
      unProjet: 'une intervention',
      leProjet: "l'intervention",
      ceProjet: 'cette intervention',
      duProjet: "de l'intervention",
      nouveau: 'Nouvelle intervention',
      aucun: 'Aucune intervention',
      aucunFem: 'aucune intervention',
      termine: 'Terminée',
      termines: 'Terminées',
      termineMin: 'terminée',
      terminesMin: 'terminées',
      badgeMode: 'Tech & IT',
      pilotage: 'Pilotage Interventions',
      sousPilotage: 'Tickets, déploiements & checklists par équipe',
      equipeDefaut: 'Équipe IT',
      specialiteDefaut: 'Systèmes & Réseaux',
      tachesDefaut: 'Diagnostic & audit\nConfiguration / Installation\nTests & validation\nRapport & clôture',
      exempleProjet: 'Déploiement réseau bureau Akpakpa',
      exempleEtape: 'Configuration switch & VLAN',
      exempleSignalement: 'Serveur / réseau opérationnel',
      exempleAlerte: 'Ex : Panne fibre ou serveur résolue',
      publierPlaceholder: 'Partager une intervention, un dépannage, une astuce tech...',
      docExemple: 'Ex : Maintenance parc informatique',
      responsable: 'Technicien responsable',
      alerteLabel: 'Alerte technique / incident',
      shareableLabel: 'Intervention partageable par lien',
    };
  }
  return {
    isIT: false,
    projet: 'chantier',
    Projet: 'Chantier',
    projets: 'chantiers',
    Projets: 'Chantiers',
    unProjet: 'un chantier',
    leProjet: 'le chantier',
    ceProjet: 'ce chantier',
    duProjet: 'du chantier',
    nouveau: 'Nouveau chantier',
    aucun: 'Aucun chantier',
    aucunFem: 'aucun chantier',
    termine: 'Terminé',
    termines: 'Terminés',
    termineMin: 'terminé',
    terminesMin: 'terminés',
    badgeMode: 'Terrain',
    pilotage: 'Pilotage Terrain',
    sousPilotage: 'Avancement global & checklists par équipe',
    equipeDefaut: 'Équipe principale',
    specialiteDefaut: 'Gros œuvre',
    tachesDefaut: 'Installation du chantier\nApprovisionnement matériaux\nExécution des travaux\nNettoyage et livraison',
    exempleProjet: 'Villa R+1 Fidjrossè',
    exempleEtape: 'Tirage câbles salon',
    exempleSignalement: 'Coulage de la dalle terminé',
    exempleAlerte: 'Ex : Coulage poteaux R+1 terminé',
    publierPlaceholder: 'Partager un chantier, une astuce, une photo terrain...',
    docExemple: 'Ex : Mur de clôture',
    responsable: 'Artisan responsable',
    alerteLabel: 'Alerte chantier / météo',
    shareableLabel: 'Chantier partageable par lien',
  };
}

export function etoilesTexte(n) {
  const k = Math.max(0, Math.min(5, Number(n) || 0));
  return '★'.repeat(k) + '☆'.repeat(5 - k);
}

export function urlPartage(params) {
  const u = new URL(window.location.origin + window.location.pathname);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
  });
  return u.toString();
}

export async function copierTexte(txt) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(txt);
      return true;
    } catch {
      /* fallback below */
    }
  }
  const ta = document.createElement('textarea');
  ta.value = txt;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(ta);
  return ok;
}

export async function partagerLien({ titre, texte, url }) {
  if (navigator.share) {
    try {
      await navigator.share({ title: titre, text: texte, url });
      return 'partage';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'annule';
    }
  }
  await copierTexte(url);
  return 'copie';
}

export function compresserImage(file, max = 1280, qualite = 0.8) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Image illisible'))), 'image/jpeg', qualite);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible')); };
    img.src = url;
  });
}

export async function envoyerPhoto(file) {
  const blob = await compresserImage(file);
  const fd = new FormData();
  fd.append('photo', blob, 'photo.jpg');
  const data = await appel('/api/upload', { method: 'POST', body: fd });
  return data.url;
}

export const listePhotos = (p) =>
  (Array.isArray(p) ? p : []).filter((x) => typeof x === 'string' && (x.startsWith('/uploads/') || x.startsWith('http')));
