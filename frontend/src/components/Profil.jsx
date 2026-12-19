import React, { useState, useEffect, useCallback } from 'react';
import { appel, post, msg, fmtDate, listePhotos, labelMetier, vocabTerrain, urlPartage, partagerLien } from '../util';
import {
  ArrowLeft, ThumbUp, ThumbDown, Lock, Unlock, Check, Etoiles, Plus, Pen,
  MapPin, Trash, Share, Globe, Briefcase, Award, Star,
} from '../icons';
import { Carrousel } from './Photos';
import Avatar from './Avatar';
import EditProfil from './EditProfil';
import AjoutRealisation from './AjoutRealisation';

const Compteurs = ({ aime, naime }) => (
  <p className="text-xs text-gray-600 flex items-center gap-4 font-semibold">
    <span className="inline-flex items-center gap-1"><ThumbUp size={14} /> {aime}</span>
    <span className="inline-flex items-center gap-1"><ThumbDown size={14} /> {naime}</span>
  </p>
);

export function CarteRealisation({ r, moi, recharger, setErr, onShare }) {
  const [busy, setBusy] = useState(false);
  const photos = listePhotos(r.photos);
  const nbVotes = Number(r.aime) + Number(r.naime_pas);

  const agir = async (fn) => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try { await fn(); await recharger(); } catch (e) { setErr(msg(e)); }
    setBusy(false);
  };
  const voter = (v) => agir(() => post(`/api/portfolio/${r.id}/vote`, { valeur: r.ma_valeur === v ? 0 : v }, 'PUT'));
  const verrouiller = () => agir(() => post(`/api/portfolio/${r.id}/verrou`, { verrouille: !r.verrouille }, 'PUT'));
  const supprimer = () => {
    if (!window.confirm('Supprimer cette réalisation ?')) return;
    agir(() => appel(`/api/portfolio/${r.id}`, { method: 'DELETE' }));
  };
  const btn = (actif, couleur) =>
    `flex-1 py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 disabled:opacity-60 ${actif ? couleur : 'bg-gray-50 text-gray-700 border-gray-200'}`;

  return (
    <article className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
      <Carrousel photos={photos} />
      <div className="p-4 space-y-2.5">
        <div className="flex justify-between items-start gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-1.5 mb-1">
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-800">{labelMetier(r.type_metier)}</span>
              <span className="text-[11px] text-gray-400 font-medium">{fmtDate(r.created_at)}</span>
              {r.partage_veille && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">Veille</span>
              )}
            </div>
            <h3 className="font-extrabold text-gray-900 text-base leading-snug">{r.titre}</h3>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onShare && (
              <button onClick={onShare} className="p-1.5 text-gray-400 hover:text-blue-700 rounded-lg" aria-label="Partager">
                <Share size={16} />
              </button>
            )}
            {r.verrouille && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full whitespace-nowrap">
                <Lock size={11} /> Verrouillée
              </span>
            )}
          </div>
        </div>

        {r.description && <p className="text-sm text-gray-700 whitespace-pre-line">{r.description}</p>}

        {moi ? (
          <div className="space-y-2 pt-1 border-t border-gray-100">
            <Compteurs aime={r.aime} naime={r.naime_pas} />
            <div className="flex gap-2">
              <button onClick={verrouiller} disabled={busy} className="flex-1 py-2 rounded-xl text-xs font-bold border border-gray-300 bg-white text-gray-800 flex items-center justify-center gap-1.5 disabled:opacity-60">
                {r.verrouille ? <><Unlock size={14} /> Déverrouiller</> : <><Lock size={14} /> Verrouiller</>}
              </button>
              {nbVotes === 0 && (
                <button onClick={supprimer} disabled={busy} className="flex-1 py-2 rounded-xl text-xs font-bold border border-red-200 text-red-600 bg-red-50/40 flex items-center justify-center gap-1.5 disabled:opacity-60">
                  <Trash size={14} /> Supprimer
                </button>
              )}
            </div>
          </div>
        ) : r.verrouille ? (
          <Compteurs aime={r.aime} naime={r.naime_pas} />
        ) : (
          <div className="flex gap-2 pt-1 border-t border-gray-100">
            <button onClick={() => voter(1)} disabled={busy} className={btn(r.ma_valeur === 1, 'bg-emerald-600 text-white border-emerald-600')}>
              <ThumbUp size={15} filled={r.ma_valeur === 1} /> J'aime ({r.aime})
            </button>
            <button onClick={() => voter(-1)} disabled={busy} className={btn(r.ma_valeur === -1, 'bg-red-600 text-white border-red-600')}>
              <ThumbDown size={15} filled={r.ma_valeur === -1} /> Je n'aime pas ({r.naime_pas})
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

function CarteChantierPublic({ c, moi, onOpenChantierPublic, recharger, setErr, onShare }) {
  const [busy, setBusy] = useState(false);
  const vc = vocabTerrain(c);
  const pct = c.statut === 'cloture' ? 100 : Number(c.pourcentage) || 0;
  const voter = async (v) => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      await post(`/api/chantiers/${c.id}/vote`, { valeur: c.ma_valeur === v ? 0 : v }, 'PUT');
      await recharger();
    } catch (e) { setErr(msg(e)); }
    setBusy(false);
  };

  return (
    <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
      <Carrousel photos={listePhotos(c.photos)} />
      <div className="p-4 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-1.5 mb-1">
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${c.statut === 'cloture' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'}`}>
                {c.statut === 'cloture' ? vc.termine : 'En cours'}
              </span>
              <span className="text-[11px] font-semibold bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full">{labelMetier(c.type_metier)}</span>
            </div>
            <h4 className="font-extrabold text-gray-900">{c.titre}</h4>
            {c.localisation && (
              <p className="text-xs text-gray-500 inline-flex items-center gap-1 mt-0.5"><MapPin size={12} /> {c.localisation}</p>
            )}
          </div>
          <button onClick={() => onShare(c)} className="p-2 rounded-xl bg-gray-100 text-gray-700 hover:text-blue-700 shrink-0" aria-label="Partager le chantier">
            <Share size={15} />
          </button>
        </div>

        {c.description && <p className="text-sm text-gray-700">{c.description}</p>}

        <div>
          <div className="flex justify-between text-xs font-bold mb-1">
            <span className="text-gray-500">Avancement</span>
            <span className="text-blue-800">{pct}%</span>
          </div>
          <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
            <div className={`h-2 rounded-full ${c.statut === 'cloture' ? 'bg-emerald-500' : 'bg-blue-600'}`} style={{ width: `${pct}%` }} />
          </div>
        </div>

        <div className="flex gap-2 pt-1">
          {onOpenChantierPublic && (
            <button
              onClick={() => onOpenChantierPublic(c.share_code || c.id)}
              className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <Globe size={13} /> Suivre
            </button>
          )}
          {!moi ? (
            <>
              <button
                onClick={() => voter(1)}
                disabled={busy}
                className={`flex-1 py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1 ${
                  c.ma_valeur === 1 ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-gray-50 text-gray-700 border-gray-200'
                }`}
              >
                <ThumbUp size={14} filled={c.ma_valeur === 1} /> J'aime ({c.aime})
              </button>
              <button
                onClick={() => voter(-1)}
                disabled={busy}
                className={`flex-1 py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1 ${
                  c.ma_valeur === -1 ? 'bg-red-600 text-white border-red-600' : 'bg-gray-50 text-gray-700 border-gray-200'
                }`}
              >
                <ThumbDown size={14} filled={c.ma_valeur === -1} /> ({c.naime_pas})
              </button>
            </>
          ) : (
            <div className="flex items-center gap-3 text-xs text-gray-500 font-semibold ml-auto">
              <span className="inline-flex items-center gap-1"><ThumbUp size={14} /> {c.aime}</span>
              <span className="inline-flex items-center gap-1"><ThumbDown size={14} /> {c.naime_pas}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Profil({ userId, moiId, onBack, onOpenChantierPublic, viewer = null }) {
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [vue, setVue] = useState('profil');
  const [tab, setTab] = useState('portfolio');

  // Un client venu chercher un artisan ne voit que les réalisations (+ avis).
  const estVueClient = viewer?.role === 'client';

  // Avis laissés sur ce professionnel
  const [avisData, setAvisData] = useState(null);
  const [maNote, setMaNote] = useState(0);
  const [monCommentaire, setMonCommentaire] = useState('');
  const [envoiAvis, setEnvoiAvis] = useState(false);

  const charger = useCallback(async () => {
    try { setP(await appel(`/api/users/${userId}/profil`)); } catch (e) { setErr(msg(e)); }
  }, [userId]);
  useEffect(() => { charger(); }, [charger]);

  const chargerAvis = useCallback(async () => {
    try {
      const d = await appel(`/api/artisans/${userId}/avis`);
      setAvisData(d);
      setMaNote(d.ma_note || 0);
      setMonCommentaire(d.mon_commentaire || '');
    } catch { /* pas un profil terrain : pas d'avis */ }
  }, [userId]);
  useEffect(() => { chargerAvis(); }, [chargerAvis]);

  const envoyerAvis = async (e) => {
    e.preventDefault();
    if (!maNote || envoiAvis) return;
    setEnvoiAvis(true);
    setErr('');
    try {
      await post(`/api/artisans/${userId}/avis`, { note: maNote, commentaire: monCommentaire.trim() || null });
      await chargerAvis();
      notifier('Avis enregistré, merci !');
    } catch (e2) { setErr(msg(e2)); }
    setEnvoiAvis(false);
  };

  const notifier = (t) => { setToast(t); setTimeout(() => setToast(''), 3000); };

  const partagerProfil = async () => {
    const r = await partagerLien({
      titre: `Profil de ${p.nom} sur ArtiPro`,
      texte: `Découvre le profil professionnel de ${p.nom} (${labelMetier(p.type_metier) || 'Artisan'}) sur ArtiPro`,
      url: urlPartage({ profil: p.id }),
    });
    if (r === 'copie') notifier('Lien du profil copié');
  };

  const partagerPortfolio = async () => {
    const r = await partagerLien({
      titre: `Portfolio de ${p.nom}`,
      texte: `Découvre les réalisations de ${p.nom} et donne ton avis sur ArtiPro`,
      url: urlPartage({ portfolio: p.id }),
    });
    if (r === 'copie') notifier('Lien du portfolio copié');
  };

  const partagerChantier = async (c) => {
    const r = await partagerLien({
      titre: c.titre,
      texte: `Suivez le chantier « ${c.titre} » de ${p.nom} sur ArtiPro`,
      url: urlPartage({ chantier: c.share_code || c.id }),
    });
    if (r === 'copie') notifier('Lien du chantier copié');
  };

  if (vue === 'edit' && p) {
    return <EditProfil profil={p} onClose={() => setVue('profil')} onSaved={() => { setVue('profil'); charger(); }} />;
  }
  if (vue === 'ajout') {
    return <AjoutRealisation moiId={moiId} user={p} onClose={() => setVue('profil')} onSaved={() => { setVue('profil'); charger(); }} />;
  }

  const st = p && p.stats;
  const estTerrain = p && (p.role === 'artisan' || p.role === 'technicien');
  const vp = vocabTerrain(p);

  return (
    <div className="min-h-screen bg-slate-50 font-sans pb-12">
      <header className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-2">
          <button onClick={onBack} className="p-1.5 rounded-full hover:bg-white/10" aria-label="Retour"><ArrowLeft size={22} /></button>
          <h1 className="font-bold">{p && p.est_moi ? 'Mon espace pro' : 'Profil professionnel'}</h1>
        </div>
        {p && (
          <button onClick={partagerProfil} className="bg-white/10 hover:bg-white/20 px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5">
            <Share size={14} /> Partager profil
          </button>
        )}
      </header>

      <main className="max-w-xl mx-auto pb-10">
        {toast && <div className="m-4 mb-0 bg-emerald-600 text-white text-xs font-bold px-3.5 py-2.5 rounded-xl">{toast}</div>}
        {err && <p className="m-4 mb-0 text-sm text-red-600 font-medium">{err}</p>}
        {!p && !err && <p className="text-center text-gray-500 py-12">Chargement...</p>}

        {p && (
          <>
            {/* Bannière & En-tête Profil Pro */}
            <div className="bg-white border-b border-gray-200">
              <div className="h-24 bg-gradient-to-r from-slate-900 via-blue-900 to-indigo-900 relative" />
              <div className="px-4 pb-5 -mt-10 text-center space-y-2">
                <div className="w-20 h-20 mx-auto rounded-2xl bg-white p-1 shadow-lg relative">
                  <Avatar user={p} size={72} carre />
                </div>

                <div>
                  <div className="flex items-center justify-center gap-1.5 flex-wrap">
                    <h2 className="text-xl font-black text-gray-900">{p.nom}</h2>
                    {p.est_verifie && (
                      <span className="inline-flex items-center gap-0.5 text-[11px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                        <Check size={12} /> Vérifié
                      </span>
                    )}
                    {p.est_privilegie && (
                      <span className="inline-flex items-center gap-0.5 text-[11px] font-extrabold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full">
                        ★ Privilégié
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-gray-600 flex items-center justify-center gap-2 flex-wrap mt-0.5">
                    <span className="font-semibold text-blue-800">
                      {p.role_personnalise || (p.role === 'fournisseur' ? 'Fournisseur' : p.role === 'technicien' ? `Technicien · ${labelMetier(p.type_metier)}` : labelMetier(p.type_metier) || 'Artisan')}
                    </span>
                    {p.specialite && <span>· {p.specialite}</span>}
                    {p.zone_intervention && (
                      <span className="inline-flex items-center gap-1 text-gray-500"><MapPin size={13} /> {p.zone_intervention}</span>
                    )}
                  </p>
                </div>

                {estTerrain && st && (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-2">
                    <div className="flex items-center justify-center gap-2">
                      <Etoiles n={st.etoiles} size={22} />
                      <span className="text-sm font-black text-slate-800">{st.etoiles}/5</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center pt-1 border-t border-slate-200/70">
                      <div>
                        <p className="text-sm font-black text-gray-900">{st.nb_realisations}</p>
                        <p className="text-[11px] text-gray-500">Réalisations</p>
                      </div>
                      <div>
                        <p className="text-sm font-black text-emerald-700">{st.appreciations}</p>
                        <p className="text-[11px] text-gray-500">J'aime</p>
                      </div>
                      <div>
                        <p className="text-sm font-black text-blue-700">{st.nb_chantiers_termines}</p>
                        <p className="text-[11px] text-gray-500">{vp.termines}</p>
                      </div>
                    </div>
                  </div>
                )}

                {p.bio && <p className="text-sm text-gray-700 whitespace-pre-line text-left bg-gray-50 rounded-xl p-3">{p.bio}</p>}

                <div className="flex flex-wrap gap-2 pt-1 justify-center">
                  <button
                    onClick={partagerProfil}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 bg-slate-100 px-3.5 py-2 rounded-xl"
                  >
                    <Share size={14} /> Partager profil
                  </button>
                  {estTerrain && (
                    <button
                      onClick={partagerPortfolio}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-800 bg-blue-50 px-3.5 py-2 rounded-xl"
                    >
                      <Award size={14} /> Partager portfolio
                    </button>
                  )}
                  {p.est_moi && (
                    <button
                      onClick={() => setVue('edit')}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-slate-900 px-3.5 py-2 rounded-xl"
                    >
                      <Pen size={14} /> Modifier
                    </button>
                  )}
                </div>
              </div>

              {/* Onglets Profil (masqués pour un client : réalisations seulement) */}
              {estTerrain && !estVueClient && (
                <div className="flex border-t border-gray-100">
                  {[
                    ['portfolio', `Portfolio (${p.realisations.length})`],
                    ['chantiers', `${vp.Projets} (${(p.chantiers_publics || []).length})`],
                    ['infos', 'Certifications'],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => setTab(id)}
                      className={`flex-1 py-3 text-xs font-extrabold border-b-2 transition-colors ${
                        tab === id ? 'border-blue-700 text-blue-800 bg-blue-50/30' : 'border-transparent text-gray-500'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="p-4 space-y-3">
              {estTerrain && tab === 'portfolio' && (
                <>
                  <div className="flex justify-between items-center">
                    <h3 className="font-extrabold text-gray-900 flex items-center gap-1.5"><Briefcase size={16} /> Réalisations</h3>
                    {p.est_moi && (
                      <button onClick={() => setVue('ajout')} className="inline-flex items-center gap-1 text-xs font-bold bg-blue-700 text-white px-3.5 py-2 rounded-xl shadow-sm">
                        <Plus size={15} /> Ajouter
                      </button>
                    )}
                  </div>
                  {p.realisations.length === 0 && (
                    <div className="bg-white border border-gray-200 rounded-2xl p-8 text-center text-sm text-gray-500">
                      Aucune réalisation dans ce portfolio pour le moment.
                    </div>
                  )}
                  {p.realisations.map((r) => (
                    <CarteRealisation
                      key={r.id}
                      r={r}
                      moi={p.est_moi}
                      recharger={charger}
                      setErr={setErr}
                      onShare={partagerPortfolio}
                    />
                  ))}

                  {/* Avis : note moyenne, mon avis, liste */}
                  <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-extrabold text-gray-900 flex items-center gap-1.5"><Award size={16} /> Avis{avisData?.nb ? ` (${avisData.nb})` : ''}</h3>
                      {avisData?.nb > 0 && (
                        <span className="flex items-center gap-1.5 text-xs font-bold text-amber-600">
                          <Etoiles n={Math.round(avisData.moyenne)} size={13} /> {avisData.moyenne}/5
                        </span>
                      )}
                    </div>

                    {!p.est_moi && avisData && (
                      <form onSubmit={envoyerAvis} className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                        <p className="text-xs font-bold text-gray-700">{avisData.ma_note ? 'Modifier mon avis' : 'Donner mon avis'}</p>
                        <div className="flex gap-1">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button key={n} type="button" onClick={() => setMaNote(n)} aria-label={`${n} étoile${n > 1 ? 's' : ''}`}>
                              <Star size={26} filled={n <= maNote} className={n <= maNote ? 'text-amber-500' : 'text-gray-300'} />
                            </button>
                          ))}
                        </div>
                        <textarea
                          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-600"
                          rows={2}
                          maxLength={1000}
                          placeholder="Ton expérience avec ce professionnel (facultatif)"
                          value={monCommentaire}
                          onChange={(e) => setMonCommentaire(e.target.value)}
                        />
                        <button type="submit" disabled={!maNote || envoiAvis} className="w-full bg-blue-700 text-white text-sm font-bold py-2.5 rounded-lg disabled:opacity-50">
                          {envoiAvis ? 'Envoi...' : avisData.ma_note ? 'Mettre à jour mon avis' : 'Publier mon avis'}
                        </button>
                      </form>
                    )}

                    {!avisData?.avis?.length && <p className="text-xs text-gray-500">Aucun avis pour le moment.</p>}
                    {(avisData?.avis || []).map((a) => (
                      <div key={a.id} className="border-t border-gray-100 pt-2 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-gray-900 truncate">{a.client_nom || 'Utilisateur'}</span>
                          <span className="text-[11px] text-gray-400 shrink-0">{fmtDate(a.created_at)}</span>
                        </div>
                        <Etoiles n={a.note} size={12} />
                        {a.commentaire && <p className="text-sm text-gray-700">{a.commentaire}</p>}
                      </div>
                    ))}
                  </div>
                </>
              )}

              {estTerrain && tab === 'chantiers' && (
                <>
                  {(!p.chantiers_publics || p.chantiers_publics.length === 0) && (
                    <div className="bg-white border border-gray-200 rounded-2xl p-8 text-center text-sm text-gray-500">
                      Aucun chantier partagé publiquement pour le moment.
                    </div>
                  )}
                  {(p.chantiers_publics || []).map((c) => (
                    <CarteChantierPublic
                      key={c.id}
                      c={c}
                      moi={p.est_moi}
                      onOpenChantierPublic={onOpenChantierPublic}
                      recharger={charger}
                      setErr={setErr}
                      onShare={partagerChantier}
                    />
                  ))}
                </>
              )}

              {(!estTerrain || tab === 'infos') && (
                <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3">
                  <h3 className="font-extrabold text-gray-900">Certifications & Qualifications</h3>
                  {p.certifications.length === 0 ? (
                    <p className="text-sm text-gray-500">Aucune certification renseignée.</p>
                  ) : (
                    <ul className="space-y-2">
                      {p.certifications.map((c) => (
                        <li key={c.id} className="text-sm flex justify-between items-center gap-2 bg-gray-50 rounded-xl px-3 py-2">
                          <span className="text-gray-800 font-medium">{c.titre}</span>
                          {c.est_verifie
                            ? <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-bold whitespace-nowrap"><Check size={14} /> Vérifiée</span>
                            : <span className="text-xs text-gray-400 whitespace-nowrap">En attente</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
