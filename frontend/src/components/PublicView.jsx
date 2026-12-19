import React, { useState, useEffect, useCallback } from 'react';
import { appel, post, msg, labelMetier, vocabTerrain, fmtDate, listePhotos, imgUrl, urlPartage, partagerLien } from '../util';
import {
  Etoiles, Check, MapPin, Share, ThumbUp, ThumbDown, Award, ArrowLeft, Globe,
  Phone, Alert, Info, Tool, Briefcase, Robot,
} from '../icons';
import { Carrousel, Lightbox } from './Photos';

const TYPES_PUB = {
  info: ['Information', Info, 'bg-blue-100 text-blue-800'],
  alerte: ['Alerte', Alert, 'bg-red-100 text-red-800'],
  realisation: ['Réalisation', Award, 'bg-emerald-100 text-emerald-800'],
  avancement: ['Terrain', Tool, 'bg-amber-100 text-amber-800'],
  astuce: ['Savoir-faire', Info, 'bg-indigo-100 text-indigo-800'],
};

function CarteIdentiteArtisan({
  artisan,
  certifications = [],
  onOpenPortfolio,
  onOpenProfil,
  showPortfolioBtn = true,
}) {
  if (!artisan) return null;
  const vp = vocabTerrain(artisan);
  const telClean = String(artisan.telephone || '').replace(/\D/g, '');
  const roleLabel = artisan.role_personnalise || labelMetier(artisan.type_metier) || 'Artisan';

  return (
    <section className="bg-white border border-gray-200 rounded-3xl overflow-hidden shadow-sm">
      <div className="h-20 bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-900 relative">
        <div className="absolute top-3 right-3">
          {artisan.est_verifie ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold bg-emerald-500 text-white px-2.5 py-1 rounded-full shadow">
              <Check size={12} /> Profil vérifié
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-white/15 text-slate-200 px-2.5 py-1 rounded-full backdrop-blur">
              Non vérifié
            </span>
          )}
        </div>
      </div>

      <div className="px-4 pb-5 -mt-10 space-y-4">
        <div className="flex flex-col items-center text-center">
          <div className="w-20 h-20 rounded-2xl bg-white p-1 shadow-lg">
            <div className="w-full h-full rounded-xl bg-gradient-to-br from-blue-800 to-slate-900 text-white flex items-center justify-center text-2xl font-black">
              {(artisan.nom || '?').slice(0, 2).toUpperCase()}
            </div>
          </div>

          <div className="mt-2 space-y-1">
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              <h2 className="text-xl font-black text-gray-900">{artisan.nom}</h2>
              {artisan.est_privilegie && (
                <span className="text-[11px] font-extrabold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full">★ Privilégié</span>
              )}
            </div>
            <p className="text-sm font-bold text-blue-800">{roleLabel}</p>
            {artisan.specialite && <p className="text-xs text-gray-600 font-medium">{artisan.specialite}</p>}
          </div>
        </div>

        {/* Étoiles & Statistiques */}
        {artisan.stats && (
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 space-y-2">
            <div className="flex items-center justify-center gap-2">
              <Etoiles n={artisan.stats.etoiles} size={20} />
              <span className="text-sm font-black text-slate-800">{artisan.stats.etoiles}/5</span>
              <span className="text-xs text-gray-500">({artisan.stats.appreciations} j'aime)</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center pt-2 border-t border-slate-200/70">
              <div>
                <p className="text-sm font-black text-gray-900">{artisan.stats.nb_realisations}</p>
                <p className="text-[11px] text-gray-500">Réalisations</p>
              </div>
              <div>
                <p className="text-sm font-black text-emerald-700">{artisan.stats.appreciations}</p>
                <p className="text-[11px] text-gray-500">Appréciations</p>
              </div>
              <div>
                <p className="text-sm font-black text-blue-700">{artisan.stats.nb_chantiers_termines}</p>
                <p className="text-[11px] text-gray-500">{vp.termines}</p>
              </div>
            </div>
          </div>
        )}

        {/* Coordonnées : Localisation & Contact */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
          <div className="bg-gray-50 border border-gray-200/70 rounded-2xl p-3 flex items-start gap-2.5">
            <span className="p-2 rounded-xl bg-blue-100 text-blue-800 shrink-0"><MapPin size={16} /></span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Localisation</p>
              <p className="font-bold text-gray-900 text-xs mt-0.5 break-words">
                {artisan.zone_intervention || 'Non renseignée'}
              </p>
            </div>
          </div>

          <div className="bg-gray-50 border border-gray-200/70 rounded-2xl p-3 flex items-start gap-2.5">
            <span className="p-2 rounded-xl bg-emerald-100 text-emerald-800 shrink-0"><Phone size={16} /></span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Contact direct</p>
              <p className="font-bold text-gray-900 text-xs font-mono mt-0.5">
                {artisan.telephone ? `+${telClean}` : 'Non renseigné'}
              </p>
            </div>
          </div>
        </div>

        {/* Boutons Appeler / WhatsApp */}
        {telClean && (
          <div className="grid grid-cols-2 gap-2">
            <a
              href={`tel:+${telClean}`}
              className="py-2.5 px-3 rounded-xl bg-slate-900 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.99]"
            >
              <Phone size={14} /> Appeler
            </a>
            <a
              href={`https://wa.me/${telClean}`}
              target="_blank"
              rel="noreferrer"
              className="py-2.5 px-3 rounded-xl bg-emerald-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.99]"
            >
              WhatsApp
            </a>
          </div>
        )}

        {artisan.bio && (
          <div className="bg-slate-50 rounded-2xl p-3.5 text-sm text-gray-700 whitespace-pre-line border border-slate-100">
            {artisan.bio}
          </div>
        )}

        {/* Diplômes & Certifications */}
        <div className="border border-gray-200 rounded-2xl p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
              <Award size={14} className="text-amber-500" /> Diplômes & Certifications
            </h3>
            <span className="text-[11px] font-bold text-gray-400">{certifications.length}</span>
          </div>
          {certifications.length === 0 ? (
            <p className="text-xs text-gray-500">Aucun diplôme ou certification renseigné pour le moment.</p>
          ) : (
            <ul className="space-y-1.5">
              {certifications.map((c) => (
                <li key={c.id} className="text-xs flex items-center justify-between gap-2 bg-gray-50 rounded-xl px-3 py-2">
                  <span className="font-semibold text-gray-800">{c.titre}</span>
                  {c.est_verifie ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-bold whitespace-nowrap">
                      <Check size={13} /> Vérifiée
                    </span>
                  ) : (
                    <span className="text-gray-400 whitespace-nowrap">En attente</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Boutons Portfolio / Profil */}
        {(showPortfolioBtn || onOpenProfil) && (
          <div className="flex gap-2">
            {showPortfolioBtn && onOpenPortfolio && (
              <button
                onClick={onOpenPortfolio}
                className="flex-1 py-3 px-4 rounded-xl bg-blue-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Briefcase size={15} /> Voir son Portfolio ({artisan.stats ? artisan.stats.nb_realisations : ''})
              </button>
            )}
            {onOpenProfil && (
              <button
                onClick={onOpenProfil}
                className="py-3 px-4 rounded-xl bg-slate-100 text-slate-800 text-xs font-bold"
              >
                Profil complet
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function ListeRealisations({ realisations, estMoi, busy, onVote }) {
  if (!realisations || realisations.length === 0) {
    return (
      <div className="bg-white border border-gray-200 rounded-2xl p-8 text-center text-sm text-gray-500">
        Aucune réalisation publiée dans ce portfolio pour le moment.
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {realisations.map((r) => (
        <article key={r.id} className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
          <Carrousel photos={listePhotos(r.photos)} />
          <div className="p-4 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-bold bg-blue-50 text-blue-800 px-2.5 py-0.5 rounded-full">{labelMetier(r.type_metier)}</span>
              <span className="text-xs text-gray-400">{fmtDate(r.created_at)}</span>
            </div>
            <h3 className="font-extrabold text-gray-900">{r.titre}</h3>
            {r.description && <p className="text-sm text-gray-700 whitespace-pre-line">{r.description}</p>}
            {!estMoi && !r.verrouille && (
              <div className="flex gap-2 pt-2 border-t border-gray-100">
                <button
                  onClick={() => onVote(r.id, r.ma_valeur, 1)}
                  disabled={busy}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                    r.ma_valeur === 1 ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-gray-50 text-gray-700 border-gray-200'
                  }`}
                >
                  <ThumbUp size={15} filled={r.ma_valeur === 1} /> J'aime ({r.aime})
                </button>
                <button
                  onClick={() => onVote(r.id, r.ma_valeur, -1)}
                  disabled={busy}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                    r.ma_valeur === -1 ? 'bg-red-600 text-white border-red-600' : 'bg-gray-50 text-gray-700 border-gray-200'
                  }`}
                >
                  <ThumbDown size={15} filled={r.ma_valeur === -1} /> Je n'aime pas ({r.naime_pas})
                </button>
              </div>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

export default function PublicView({
  mode, // 'publication' | 'profil' | 'portfolio' | 'chantier'
  targetId,
  user,
  onLoginClick,
  onBackApp,
  onSwitchMode,
}) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [lightboxState, setLightboxState] = useState(null);
  const [showInlinePortfolio, setShowInlinePortfolio] = useState(false);

  const notifier = (t) => { setToast(t); setTimeout(() => setToast(''), 3000); };

  const charger = useCallback(async () => {
    setErr('');
    try {
      if (mode === 'publication') setData(await appel(`/api/public/publications/${encodeURIComponent(targetId)}`));
      else if (mode === 'profil') setData(await appel(`/api/public/artisans/${targetId}/profil`));
      else if (mode === 'portfolio') setData(await appel(`/api/public/artisans/${targetId}/portfolio`));
      else if (mode === 'chantier') setData(await appel(`/api/public/chantiers/${encodeURIComponent(targetId)}`));
    } catch (e) {
      setErr(msg(e));
    }
  }, [mode, targetId]);

  useEffect(() => {
    setShowInlinePortfolio(false);
    charger();
  }, [charger]);

  const voterPortfolio = async (pid, current, v) => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      await post(`/api/portfolio/${pid}/vote`, { valeur: current === v ? 0 : v }, 'PUT');
      await charger();
    } catch (e) { setErr(msg(e)); }
    setBusy(false);
  };

  const voterChantier = async (cid, current, v) => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      await post(`/api/chantiers/${cid}/vote`, { valeur: current === v ? 0 : v }, 'PUT');
      await charger();
    } catch (e) { setErr(msg(e)); }
    setBusy(false);
  };

  const partager = async () => {
    const param =
      mode === 'publication' ? { publication: targetId }
        : mode === 'profil' ? { profil: targetId }
          : mode === 'portfolio' ? { portfolio: targetId }
            : { chantier: targetId };
    const r = await partagerLien({
      titre: 'ArtiPro',
      texte: mode === 'publication' && data?.publication ? data.publication.titre : 'Découvre ce profil sur ArtiPro',
      url: urlPartage(param),
    });
    if (r === 'copie') notifier('Lien copié dans le presse-papier');
  };

  return (
    <div className="min-h-screen bg-slate-100 font-sans pb-16">
      <header className="bg-slate-900 text-white px-4 py-3 sticky top-0 z-20 shadow">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {onBackApp && (
              <button onClick={onBackApp} className="p-1.5 rounded-full hover:bg-white/10" aria-label="Retour à l'appli">
                <ArrowLeft size={20} />
              </button>
            )}
            <span className="font-black tracking-wide text-lg">ARTI<span className="text-amber-400">PRO</span></span>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={partager} className="bg-white/10 px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1">
              <Share size={14} /> Partager
            </button>
            {!user && onLoginClick && (
              <button onClick={onLoginClick} className="bg-amber-400 text-slate-950 px-3 py-1.5 rounded-xl text-xs font-extrabold">
                Connexion
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-4">
        {toast && <div className="bg-emerald-600 text-white text-xs font-bold px-3.5 py-2.5 rounded-xl">{toast}</div>}
        {err && <p className="text-sm text-red-600 font-medium bg-red-50 px-3 py-2 rounded-xl">{err}</p>}
        {!data && !err && <p className="text-center text-gray-500 py-12">Chargement...</p>}

        {/* VUE PUBLICATION PARTAGÉE UNIQUE */}
        {mode === 'publication' && data && data.publication && (() => {
          const pub = data.publication;
          const auteur = data.auteur;
          const [tLabel, Icone, tCls] = TYPES_PUB[pub.type] || TYPES_PUB.info;
          const photos = listePhotos(pub.photos && pub.photos.length ? pub.photos : [pub.photo_url]);
          const reals = auteur?.realisations || [];
          return (
            <>
              {/* Carte de la publication partagée uniquement */}
              <article className="bg-white border border-gray-200 rounded-3xl overflow-hidden shadow-md">
                <div className="bg-gradient-to-r from-slate-900 to-blue-950 text-white px-4 py-3 flex items-center justify-between gap-2">
                  <span className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full ${tCls}`}>
                    <Icone size={13} /> {tLabel}
                  </span>
                  <span className="text-xs text-blue-200 font-medium">{fmtDate(pub.created_at)}</span>
                </div>

                <Carrousel photos={photos} />

                <div className="p-5 space-y-3">
                  <h1 className="text-xl font-black text-gray-900 leading-snug">{pub.titre}</h1>
                  {pub.contenu && (
                    <p className="text-sm text-gray-700 whitespace-pre-line leading-relaxed">{pub.contenu}</p>
                  )}

                  {pub.est_ia && (
                    <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
                      <span className="font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
                        <Robot size={12} className="inline align-[-2px]" /> Yuli · Source : {pub.source_nom || 'inconnue'}
                      </span>
                      {pub.source_url && (
                        <a href={pub.source_url} target="_blank" rel="noopener noreferrer" className="font-bold text-blue-700 hover:underline">
                          Voir la source
                        </a>
                      )}
                    </div>
                  )}

                  {pub.chantier_titre && pub.chantier_share_code && onSwitchMode && (
                    <div className="pt-2">
                      <button
                        onClick={() => onSwitchMode('chantier', pub.chantier_share_code)}
                        className="w-full py-2.5 px-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                      >
                        <Globe size={14} /> Suivre : {pub.chantier_titre}
                      </button>
                    </div>
                  )}
                </div>
              </article>

              {/* Carte complète du profil de l'auteur */}
              {auteur && (
                <CarteIdentiteArtisan
                  artisan={auteur}
                  certifications={auteur.certifications || []}
                  showPortfolioBtn={true}
                  onOpenPortfolio={() => setShowInlinePortfolio((s) => !s)}
                  onOpenProfil={onSwitchMode ? () => onSwitchMode('portfolio', auteur.id) : null}
                />
              )}

              {/* Réalisations du portfolio (uniquement réalisations, jamais les autres publications brutes) */}
              {auteur && showInlinePortfolio && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="font-extrabold text-gray-900 flex items-center gap-1.5">
                      <Briefcase size={16} className="text-blue-700" /> Réalisations de {auteur.nom} ({reals.length})
                    </h2>
                    {onSwitchMode && (
                      <button
                        onClick={() => onSwitchMode('portfolio', auteur.id)}
                        className="text-xs font-bold text-blue-700"
                      >
                        Ouvrir page portfolio →
                      </button>
                    )}
                  </div>
                  <ListeRealisations
                    realisations={reals}
                    estMoi={auteur.est_moi}
                    busy={busy}
                    onVote={voterPortfolio}
                  />
                </section>
              )}
            </>
          );
        })()}

        {/* VUE PORTFOLIO PUBLIC */}
        {mode === 'portfolio' && data && data.artisan && (
          <>
            <CarteIdentiteArtisan
              artisan={data.artisan}
              certifications={data.certifications || []}
              showPortfolioBtn={false}
              onOpenProfil={onSwitchMode ? () => onSwitchMode('profil', data.artisan.id) : null}
            />
            <div className="flex items-center justify-between px-1">
              <h2 className="font-extrabold text-gray-900 flex items-center gap-1.5">
                <Briefcase size={16} className="text-blue-700" /> Portfolio ({data.realisations.length})
              </h2>
            </div>
            <ListeRealisations
              realisations={data.realisations}
              estMoi={data.artisan.est_moi}
              busy={busy}
              onVote={voterPortfolio}
            />
          </>
        )}

        {/* VUE PROFIL PUBLIC */}
        {mode === 'profil' && data && (
          <>
            <CarteIdentiteArtisan
              artisan={data}
              certifications={data.certifications || []}
              showPortfolioBtn={true}
              onOpenPortfolio={onSwitchMode ? () => onSwitchMode('portfolio', data.id) : null}
            />
            <div className="flex items-center justify-between px-1">
              <h2 className="font-extrabold text-gray-900 flex items-center gap-1.5">
                <Briefcase size={16} className="text-blue-700" /> Réalisations ({data.realisations.length})
              </h2>
            </div>
            <ListeRealisations
              realisations={data.realisations}
              estMoi={data.est_moi}
              busy={busy}
              onVote={voterPortfolio}
            />
          </>
        )}

        {/* VUE CHANTIER / INTERVENTION PUBLIC (EN COURS OU TERMINÉ) */}
        {mode === 'chantier' && data && (() => {
          const vc = vocabTerrain({ type_metier: data.type_metier, role_personnalise: data.chef_role_personnalise });
          const telChef = String(data.chef_tel || '').replace(/\D/g, '');
          return (
            <>
              <div className="bg-white border border-gray-200 rounded-3xl overflow-hidden shadow-sm">
                <Carrousel photos={listePhotos(data.photos)} />
                <div className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                      data.statut === 'cloture' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'
                    }`}>
                      {data.statut === 'cloture' ? `${vc.Projet} ${vc.termineMin}` : `${vc.Projet} en cours`}
                    </span>
                    <span className="text-xs font-semibold bg-gray-100 text-gray-700 px-2.5 py-0.5 rounded-full">{labelMetier(data.type_metier)}</span>
                  </div>
                  <h1 className="text-xl font-black text-gray-900">{data.titre}</h1>
                  {data.localisation && <p className="text-xs text-gray-500 inline-flex items-center gap-1"><MapPin size={13} /> {data.localisation}</p>}
                  {data.description && <p className="text-sm text-gray-700 whitespace-pre-line">{data.description}</p>}

                  <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                          {data.chef_role_personnalise || vc.responsable}
                        </p>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-extrabold text-gray-900">{data.chef_nom}</p>
                          {data.chef_verifie ? (
                            <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full inline-flex items-center gap-0.5">
                              <Check size={10} /> Vérifié
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold bg-gray-200 text-gray-600 px-2 py-0.5 rounded-full">Non vérifié</span>
                          )}
                        </div>
                        <div className="mt-1"><Etoiles n={data.artisan_etoiles} size={15} /></div>
                      </div>
                      {onSwitchMode && (
                        <button
                          onClick={() => onSwitchMode('portfolio', data.artisan_id)}
                          className="text-xs font-bold bg-blue-700 text-white px-3 py-2 rounded-xl shrink-0"
                        >
                          Portfolio
                        </button>
                      )}
                    </div>

                    {(data.chef_zone || telChef) && (
                      <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600 pt-1 border-t border-slate-200/70">
                        {data.chef_zone && <span className="inline-flex items-center gap-1"><MapPin size={12} /> {data.chef_zone}</span>}
                        {telChef && <a href={`tel:+${telChef}`} className="inline-flex items-center gap-1 font-bold text-blue-700"><Phone size={12} /> +{telChef}</a>}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-bold mb-1">
                      <span className="text-gray-500">Progression ({data.taches_faites}/{data.total_taches} étapes)</span>
                      <span className="text-blue-700">{data.statut === 'cloture' ? 100 : data.pourcentage}%</span>
                    </div>
                    <div className="w-full bg-gray-100 rounded-full h-2.5 overflow-hidden">
                      <div className={`h-2.5 rounded-full ${data.statut === 'cloture' ? 'bg-emerald-500' : 'bg-blue-600'}`} style={{ width: `${data.statut === 'cloture' ? 100 : data.pourcentage}%` }} />
                    </div>
                  </div>

                  {!data.est_moi && (
                    <div className="flex gap-2 pt-2 border-t border-gray-100">
                      <button
                        onClick={() => voterChantier(data.id, data.votes.ma_valeur, 1)}
                        disabled={busy}
                        className={`flex-1 py-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                          data.votes.ma_valeur === 1 ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-gray-50 text-gray-700 border-gray-200'
                        }`}
                      >
                        <ThumbUp size={15} filled={data.votes.ma_valeur === 1} /> J'aime ce travail ({data.votes.aime})
                      </button>
                      <button
                        onClick={() => voterChantier(data.id, data.votes.ma_valeur, -1)}
                        disabled={busy}
                        className={`flex-1 py-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                          data.votes.ma_valeur === -1 ? 'bg-red-600 text-white border-red-600' : 'bg-gray-50 text-gray-700 border-gray-200'
                        }`}
                      >
                        <ThumbDown size={15} filled={data.votes.ma_valeur === -1} /> ({data.votes.naime_pas})
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {(data.equipes || []).map((eq) => (
                <div key={eq.id} className="bg-white border border-gray-200 rounded-2xl p-4 space-y-2">
                  <div className="flex justify-between items-center">
                    <h2 className="font-extrabold text-gray-900 text-sm">{eq.nom}</h2>
                    <span className="text-xs font-bold text-blue-700">{eq.pourcentage}%</span>
                  </div>
                  <div className="space-y-2">
                    {eq.taches.map((t) => {
                      const tPhotos = listePhotos(t.photos && t.photos.length ? t.photos : (t.photo_url ? [t.photo_url] : []));
                      return (
                        <div key={t.id} className="space-y-1.5">
                          <div className="flex items-center gap-2 text-sm">
                            <span className={`w-5 h-5 rounded flex items-center justify-center text-white shrink-0 ${t.est_coche ? 'bg-emerald-600' : 'bg-gray-200'}`}>
                              {t.est_coche && <Check size={12} />}
                            </span>
                            <span className={t.est_coche ? 'text-gray-500 line-through' : 'text-gray-900 font-medium'}>{t.nom}</span>
                          </div>
                          {tPhotos.length > 0 && (
                            <div className="pl-7 flex gap-2 overflow-x-auto pb-1">
                              {tPhotos.map((u, idx) => (
                                <img
                                  key={`${u}-${idx}`}
                                  src={imgUrl(u)}
                                  alt=""
                                  onClick={() => setLightboxState({ photos: tPhotos, debut: idx })}
                                  className="h-16 w-20 shrink-0 object-cover rounded-lg border border-gray-200 cursor-pointer"
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              {(data.signalements || []).length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500 flex items-center gap-1"><Globe size={13} /> Journal d'avancement</h3>
                  {data.signalements.map((s) => (
                    <div key={s.id} className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
                      <div className="p-3.5">
                        <p className="font-bold text-sm text-gray-900">{s.titre}</p>
                        {s.description && <p className="text-xs text-gray-600 mt-1">{s.description}</p>}
                      </div>
                      <Carrousel photos={listePhotos(s.photos)} />
                    </div>
                  ))}
                </div>
              )}
            </>
          );
        })()}
      </main>
      {lightboxState && (
        <Lightbox photos={lightboxState.photos} debut={lightboxState.debut} onClose={() => setLightboxState(null)} />
      )}
    </div>
  );
}
