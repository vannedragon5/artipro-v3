import React, { useState, useEffect, useCallback } from 'react';
import { appel, post, msg, fmtDate, listePhotos, labelMetier, vocabTerrain, urlPartage, partagerLien } from '../util';
import { Carrousel } from './Photos';
import { Pen, Refresh, Trash, Alert, Info, Award, ThumbUp, ThumbDown, Share, Star, Tool, Globe, Robot } from '../icons';

const TYPES = {
  info: ['Information', Info, 'bg-blue-100 text-blue-800'],
  alerte: ['Alerte', Alert, 'bg-red-100 text-red-800'],
  realisation: ['Réalisation', Award, 'bg-emerald-100 text-emerald-800'],
  avancement: ['Terrain', Tool, 'bg-amber-100 text-amber-800'],
  astuce: ['Savoir-faire', Info, 'bg-indigo-100 text-indigo-800'],
};

function Carte({ it, moiId, estPrivilegie, onOpenProfil, onOpenChantierPublic, onSupprimer, onVote, onShareToast }) {
  const [plus, setPlus] = useState(false);
  const [busy, setBusy] = useState(false);
  const portfolio = it.source === 'portfolio';
  const typeKey = portfolio ? 'realisation' : (TYPES[it.type] ? it.type : 'info');
  const [label, Icone, cls] = TYPES[typeKey];
  const texte = (portfolio ? it.description : it.contenu) || '';
  const photos = listePhotos(portfolio ? it.photos : (it.photos && it.photos.length ? it.photos : [it.photo_url]));
  const long = texte.length > 220;
  const estIA = Boolean(it.est_ia);
  const nom = estIA ? (it.source_nom || 'Yuli') : (it.auteur_nom || 'Membre');
  const roleLib = estIA ? null : (it.auteur_role_personnalise || labelMetier(it.auteur_metier));
  const sousTitre = [roleLib, fmtDate(it.created_at)].filter(Boolean).join(' · ');

  const ouvrirAuteur = () => {
    if (estIA) {
      if (it.source_url) window.open(it.source_url, '_blank', 'noopener,noreferrer');
    } else if (it.auteur_id) {
      onOpenProfil(it.auteur_id);
    }
  };

  const voter = async (v) => {
    if (busy || !portfolio) return;
    setBusy(true);
    try {
      const next = it.ma_valeur === v ? 0 : v;
      const res = await post(`/api/portfolio/${it.id}/vote`, { valeur: next }, 'PUT');
      onVote(it.id, res);
    } catch (e) {
      onShareToast(msg(e), true);
    }
    setBusy(false);
  };

  const partager = async () => {
    const url = !portfolio
      ? urlPartage({ publication: it.id })
      : it.chantier_share_code
        ? urlPartage({ chantier: it.chantier_share_code })
        : urlPartage({ portfolio: it.auteur_id });
    const r = await partagerLien({ titre: it.titre, texte: `${it.titre} par ${nom} sur ArtiPro`, url });
    if (r === 'copie') onShareToast('Lien copié dans le presse-papier');
  };

  return (
    <article className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
      <div className="p-3.5 flex items-center gap-3">
        <button onClick={ouvrirAuteur} className="flex items-center gap-3 min-w-0 flex-1 text-left">
          <span className="w-10 h-10 shrink-0 rounded-full bg-gradient-to-br from-blue-900 to-blue-700 text-white flex items-center justify-center font-black text-sm shadow-sm">
            {nom.slice(0, 2).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-gray-900 truncate">{nom}</span>
              {Number(it.auteur_etoiles) > 0 && (
                <span className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded-full">
                  <Star size={11} filled className="text-amber-500" /> {it.auteur_etoiles}
                </span>
              )}
            </span>
            <span className="flex items-center gap-1 text-xs text-gray-500 min-w-0">
              {estIA && (
                <span className="inline-flex items-center gap-1 shrink-0 font-bold text-indigo-700">
                  <Robot size={11} /> Yuli
                </span>
              )}
              {estIA && sousTitre && <span className="text-gray-400">·</span>}
              <span className="truncate">{sousTitre}</span>
            </span>
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {(it.auteur_id || estIA) && (
            <button onClick={partager} className="p-2 text-gray-400 hover:text-blue-700 rounded-full" aria-label="Partager">
              <Share size={17} />
            </button>
          )}
          {!portfolio && (it.auteur_id === moiId || estPrivilegie) && (
            <button onClick={() => onSupprimer(it)} className="p-2 text-gray-400 active:text-red-600" aria-label="Supprimer cette publication">
              <Trash size={17} />
            </button>
          )}
        </div>
      </div>

      <Carrousel photos={photos} />

      <div className="p-3.5 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full ${cls}`}><Icone size={12} /> {label}</span>
          {portfolio && it.type_metier && (
            <span className="text-[11px] font-semibold bg-gray-100 text-gray-700 px-2.5 py-0.5 rounded-full">{labelMetier(it.type_metier)}</span>
          )}
          {it.chantier_titre && it.chantier_est_public && it.chantier_share_code && onOpenChantierPublic && (
            <button
              onClick={() => onOpenChantierPublic(it.chantier_share_code)}
              className="text-[11px] font-bold bg-indigo-50 text-indigo-700 px-2.5 py-0.5 rounded-full inline-flex items-center gap-1"
            >
              <Globe size={11} /> {it.chantier_titre}
            </button>
          )}
        </div>

        {!portfolio && Array.isArray(it.tags) && it.tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {it.tags.map((tag) => (
              <span key={tag} className="text-[10px] font-semibold bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">#{tag}</span>
            ))}
          </div>
        )}

        <h3 className="font-extrabold text-gray-900 leading-snug">{it.titre}</h3>
        {texte && <p className={`text-sm text-gray-700 whitespace-pre-line ${plus ? '' : 'line-clamp-4'}`}>{texte}</p>}
        {long && <button onClick={() => setPlus(!plus)} className="text-xs font-bold text-blue-700">{plus ? 'Voir moins' : 'Voir plus'}</button>}
        {estIA && it.source_url && (
          <a href={it.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:underline">
            <Globe size={12} /> Voir la source
          </a>
        )}

        {portfolio && it.auteur_id !== moiId && !it.verrouille && (
          <div className="pt-2 flex gap-2 border-t border-gray-100">
            <button
              onClick={() => voter(1)}
              disabled={busy}
              className={`flex-1 py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                it.ma_valeur === 1 ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-gray-50 text-gray-700 border-gray-200'
              }`}
            >
              <ThumbUp size={15} filled={it.ma_valeur === 1} /> J'aime ({it.aime || 0})
            </button>
            <button
              onClick={() => voter(-1)}
              disabled={busy}
              className={`flex-1 py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                it.ma_valeur === -1 ? 'bg-red-600 text-white border-red-600' : 'bg-gray-50 text-gray-700 border-gray-200'
              }`}
            >
              <ThumbDown size={15} filled={it.ma_valeur === -1} /> Je n'aime pas ({it.naime_pas || 0})
            </button>
          </div>
        )}
        {portfolio && (it.auteur_id === moiId || it.verrouille) && (
          <div className="pt-2 flex items-center gap-4 text-xs text-gray-500 border-t border-gray-100 font-semibold">
            <span className="inline-flex items-center gap-1"><ThumbUp size={14} /> {it.aime || 0}</span>
            <span className="inline-flex items-center gap-1"><ThumbDown size={14} /> {it.naime_pas || 0}</span>
          </div>
        )}
      </div>
    </article>
  );
}

export default function Veille({ user, onOpenProfil, onOpenChantierPublic, onPublier }) {
  const v = vocabTerrain(user);
  const [items, setItems] = useState(null);
  const [filtre, setFiltre] = useState('tous');
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [actualisant, setActualisant] = useState(false);

  const charger = useCallback(async (avecRetour = false) => {
    setErr('');
    if (avecRetour) setActualisant(true);
    try {
      // no-store : évite qu'un cache navigateur/PWA renvoie les mêmes données
      const data = await appel('/api/feed', { cache: 'no-store' });
      setItems(data);
      if (avecRetour) {
        setToast('Veille actualisée');
        setTimeout(() => setToast(''), 2500);
      }
    } catch (e) {
      setErr(msg(e));
      setItems((v) => v || []);
    } finally {
      if (avecRetour) setActualisant(false);
    }
  }, []);
  useEffect(() => { charger(); }, [charger]);

  const supprimer = async (it) => {
    if (!window.confirm('Supprimer cette publication ?')) return;
    try { await appel(`/api/actualites/${it.id}`, { method: 'DELETE' }); await charger(); } catch (e) { setErr(msg(e)); }
  };

  const majVote = (pid, res) => {
    setItems((prev) =>
      prev.map((x) =>
        x.source === 'portfolio' && x.id === pid
          ? { ...x, aime: res.aime, naime_pas: res.naime_pas, ma_valeur: res.ma_valeur }
          : x));
  };

  const notify = (t, isErr = false) => {
    if (isErr) setErr(t);
    else { setToast(t); setTimeout(() => setToast(''), 3000); }
  };

  const visibles = (items || []).filter((it) => {
    if (filtre === 'tous') return true;
    if (filtre === 'realisation') return it.source === 'portfolio' || it.type === 'realisation';
    if (filtre === 'avancement') return it.source === 'actualite' && it.type === 'avancement';
    if (filtre === 'alerte') return it.source === 'actualite' && it.type === 'alerte';
    return it.source === 'actualite' && (it.type === 'info' || it.type === 'astuce');
  });

  return (
    <div className="bg-slate-50 min-h-screen pb-24">
      <div className="p-4 space-y-3 max-w-xl mx-auto">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold text-gray-900">Veille sectorielle</h2>
            <p className="text-xs text-gray-500">Réalisations & activité terrain des artisans</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => charger(true)}
              disabled={actualisant}
              className="p-2 text-gray-500 active:text-blue-700 bg-white border border-gray-200 rounded-xl disabled:opacity-60"
              aria-label="Actualiser"
            >
              <Refresh size={18} className={actualisant ? 'animate-spin' : ''} />
            </button>
            <button onClick={onPublier} className="inline-flex items-center gap-1.5 bg-blue-700 text-white text-xs font-bold px-3.5 py-2.5 rounded-xl active:bg-blue-800 shadow-sm">
              <Pen size={15} /> Publier
            </button>
          </div>
        </div>

        {/* Barre de publication rapide immersive */}
        <button
          onClick={onPublier}
          className="w-full bg-white border border-gray-200 rounded-2xl p-3 flex items-center gap-3 text-left shadow-sm active:bg-gray-50"
        >
          <span className="w-10 h-10 rounded-full bg-slate-900 text-white flex items-center justify-center font-black text-sm shrink-0">
            {(user.nom || '?').slice(0, 2).toUpperCase()}
          </span>
          <span className="flex-1 text-sm text-gray-500">{v.publierPlaceholder}</span>
          <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-1.5 rounded-lg">Publier</span>
        </button>

        {/* Filtres */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {[
            ['tous', 'Tout'],
            ['realisation', 'Réalisations'],
            ['avancement', 'Terrain'],
            ['astuce', 'Astuces & Infos'],
            ['alerte', 'Alertes'],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFiltre(id)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap ${
                filtre === id ? 'bg-slate-900 text-white' : 'bg-white text-gray-600 border border-gray-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {toast && <p className="text-xs font-bold text-white bg-emerald-600 px-3 py-2 rounded-xl">{toast}</p>}
        {err && <p className="text-sm text-red-600 font-medium bg-red-50 px-3 py-2 rounded-xl">{err}</p>}
        {items === null && <p className="text-center text-gray-500 py-8">Chargement...</p>}
        {items && !visibles.length && !err && (
          <p className="text-center text-gray-500 py-8">Aucune publication dans cette catégorie.</p>
        )}
        {items && visibles.map((it) => (
          <Carte
            key={`${it.source}-${it.id}`}
            it={it}
            moiId={user.id}
            estPrivilegie={Boolean(user.est_privilegie)}
            onOpenProfil={onOpenProfil}
            onOpenChantierPublic={onOpenChantierPublic}
            onSupprimer={supprimer}
            onVote={majVote}
            onShareToast={notify}
          />
        ))}
      </div>
    </div>
  );
}
