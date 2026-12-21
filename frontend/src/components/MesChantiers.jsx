import React, { useState, useEffect, useCallback } from 'react';
import { appel, post, msg, METIERS, labelMetier, vocabTerrain, urlPartage, partagerLien } from '../util';
import { Plus, Close, MapPin, Users, Alert, Share, Check, Globe, Play } from '../icons';

function ModalNouveauChantier({ user, onClose, onCreated }) {
  const v = vocabTerrain(user);
  const [titre, setTitre] = useState('');
  const [metier, setMetier] = useState(user?.type_metier || 'technicien_general');
  const [localisation, setLocalisation] = useState('');
  const [description, setDescription] = useState('');
  const [statut, setStatut] = useState('en_cours');
  const [estPublic, setEstPublic] = useState(true);
  const [margeImprevuJours, setMargeImprevuJours] = useState('0');
  const [equipes, setEquipes] = useState([
    { nom: v.equipeDefaut, specialite: v.specialiteDefaut, dureeValeur: '', dureeUnite: 'jours', tachesText: v.tachesDefaut },
  ]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const inp = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-600';

  const ajouterEquipe = () => setEquipes([...equipes, { nom: `Équipe ${equipes.length + 1}`, specialite: '', dureeValeur: '', dureeUnite: 'jours', tachesText: '' }]);
  const majEquipe = (i, k, v2) => setEquipes(equipes.map((e, j) => (j === i ? { ...e, [k]: v2 } : e)));
  const retirerEquipe = (i) => { if (equipes.length > 1) setEquipes(equipes.filter((_, j) => j !== i)); };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!titre.trim()) return setErr(`Indique un titre pour ${v.leProjet}.`);
    setBusy(true);
    setErr('');
    try {
      const payload = {
        titre: titre.trim(),
        type_metier: metier,
        localisation: localisation.trim() || null,
        description: description.trim() || null,
        statut,
        est_public: estPublic,
        marge_imprevu_jours: Math.max(0, parseInt(margeImprevuJours || '0', 10) || 0),
        equipes: equipes
          .filter((eq) => eq.nom.trim())
          .map((eq) => ({
            nom: eq.nom.trim(),
            specialite: eq.specialite.trim() || null,
            duree_valeur: eq.dureeValeur ? Math.max(1, parseInt(eq.dureeValeur, 10) || 0) : null,
            duree_unite: eq.dureeValeur ? (eq.dureeUnite || 'jours') : null,
            taches: eq.tachesText
              .split('\n')
              .map((l) => l.trim())
              .filter(Boolean),
          })),
      };
      const cree = await post('/api/chantiers', payload);
      onCreated(cree);
    } catch (e2) {
      setErr(msg(e2));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl max-h-[92vh] overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-white border-b border-gray-100 px-5 py-4 flex items-center justify-between z-10">
          <h3 className="font-extrabold text-gray-900 text-lg">{v.nouveau}</h3>
          <button onClick={onClose} className="p-1.5 rounded-full bg-gray-100 text-gray-600" aria-label="Fermer"><Close size={18} /></button>
        </div>

        <form onSubmit={submit} className="p-5 space-y-4">
          {err && <p className="text-sm text-red-600 font-medium bg-red-50 px-3 py-2 rounded-lg">{err}</p>}

          <div className="space-y-3">
            <input className={inp} placeholder={`Nom ${v.duProjet} (ex : ${v.exempleProjet})`} value={titre} onChange={(e) => setTitre(e.target.value)} required />
            <div className="grid grid-cols-2 gap-2">
              <select className={inp} value={metier} onChange={(e) => setMetier(e.target.value)}>
                {METIERS.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
              </select>
              <select className={inp} value={statut} onChange={(e) => setStatut(e.target.value)}>
                <option value="en_cours">Lancer maintenant</option>
                <option value="en_preparation">En préparation</option>
              </select>
            </div>
            <input className={inp} placeholder="Localisation (site, client, quartier)" value={localisation} onChange={(e) => setLocalisation(e.target.value)} />
            <textarea className={inp} rows={2} placeholder="Objectif, consignes générales..." value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <label className="flex items-center justify-between bg-blue-50/70 border border-blue-100 rounded-xl px-3.5 py-2.5 cursor-pointer">
            <div>
              <span className="text-sm font-bold text-blue-950 block">{v.shareableLabel}</span>
              <span className="text-xs text-blue-700">Permet de partager l'avancement et recevoir des étoiles</span>
            </div>
            <input type="checkbox" checked={estPublic} onChange={(e) => setEstPublic(e.target.checked)} className="w-5 h-5 accent-blue-700" />
          </label>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">
            <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700">Marge imprévus (jours calendrier)</label>
            <div className="flex items-center gap-2">
              <input className={inp + ' max-w-[120px]'} type="number" min="0" step="1" value={margeImprevuJours} onChange={(e) => setMargeImprevuJours(e.target.value)} placeholder="0" />
              <span className="text-xs text-slate-600">jours ajoutés à la date de livraison prévue</span>
            </div>
            <p className="text-[11px] text-slate-500">L’application applique exactement la marge que tu définis.</p>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-gray-500">Équipes & Checklists</h4>
              <button type="button" onClick={ajouterEquipe} className="text-xs font-bold text-blue-700 inline-flex items-center gap-1">
                <Plus size={14} /> Ajouter une équipe
              </button>
            </div>
            {equipes.map((eq, i) => (
              <div key={i} className="border border-gray-200 rounded-xl p-3 bg-gray-50/70 space-y-2">
                <div className="flex gap-2 items-center">
                  <input className={inp} placeholder="Nom de l'équipe" value={eq.nom} onChange={(e) => majEquipe(i, 'nom', e.target.value)} />
                  <input className={inp} placeholder="Spécialité" value={eq.specialite} onChange={(e) => majEquipe(i, 'specialite', e.target.value)} />
                  {equipes.length > 1 && (
                    <button type="button" onClick={() => retirerEquipe(i)} className="p-2 text-red-500" aria-label="Supprimer équipe"><Close size={16} /></button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input className={inp} type="number" min="1" step="1" placeholder="Durée prévue (ex : 5)" value={eq.dureeValeur} onChange={(e) => majEquipe(i, 'dureeValeur', e.target.value)} />
                  <select className={inp} value={eq.dureeUnite} onChange={(e) => majEquipe(i, 'dureeUnite', e.target.value)}>
                    <option value="jours">Jours (calendrier)</option>
                    <option value="mois">Mois (calendrier)</option>
                  </select>
                </div>
                <p className="text-[11px] text-gray-500">Durée prévue de cette équipe. L’appli calcule la date de fin et le statut (à temps / en retard).</p>
                <textarea
                  className={inp}
                  rows={3}
                  placeholder="Étapes de cette équipe (1 étape par ligne)"
                  value={eq.tachesText}
                  onChange={(e) => majEquipe(i, 'tachesText', e.target.value)}
                />
              </div>
            ))}
          </div>

          <button type="submit" disabled={busy} className="w-full bg-blue-700 text-white font-bold py-3.5 rounded-xl active:bg-blue-800 disabled:opacity-60">
            {busy ? 'Création...' : 'Créer le chantier'}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function MesChantiers({ artisanId, user, onSelectChantier }) {
  const v = vocabTerrain(user);
  const [chantiers, setChantiers] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filtre, setFiltre] = useState('tous');
  const [showNew, setShowNew] = useState(false);
  const [toast, setToast] = useState('');
  const [err, setErr] = useState('');

  const charger = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [chs, invs] = await Promise.all([
        appel(`/api/artisans/${artisanId}/chantiers`),
        appel('/api/invitations/mes-invitations').catch(() => []),
      ]);
      setChantiers(chs);
      setInvitations(invs);
    } catch (e) {
      setErr(msg(e));
    }
    setLoading(false);
  }, [artisanId]);

  useEffect(() => { charger(); }, [charger]);

  const accepterInvite = async (inv) => {
    try {
      await post(`/api/invitations/${inv.invite_token}/accepter`, {});
      setToast(`Tu as rejoint « ${inv.chantier_titre} »`);
      charger();
    } catch (e) {
      setErr(msg(e));
    }
  };

  const partager = async (e, c) => {
    e.stopPropagation();
    try {
      let code = c.share_code;
      if (!c.est_public) {
        const res = await post(`/api/chantiers/${c.id}/partage`, { est_public: true }, 'PUT');
        code = res.share_code;
        setChantiers((prev) => prev.map((x) => (x.id === c.id ? { ...x, est_public: true, share_code: code } : x)));
      }
      const r = await partagerLien({
        titre: c.titre,
        texte: `Suivez ${v.leProjet} « ${c.titre} » (${c.pourcentage}% d'avancement) sur ArtiPro`,
        url: urlPartage({ chantier: code || c.id }),
      });
      if (r === 'copie') {
        setToast(`Lien ${v.duProjet} copié dans le presse-papier`);
        setTimeout(() => setToast(''), 3000);
      }
    } catch (e2) {
      setErr(msg(e2));
    }
  };

  const enCours = chantiers.filter((c) => c.statut === 'en_cours');
  const enPrep = chantiers.filter((c) => c.statut === 'en_preparation');
  const termines = chantiers.filter((c) => c.statut === 'cloture');
  const visibles = chantiers.filter((c) => (filtre === 'tous' ? true : c.statut === filtre));
  const avgProg = enCours.length
    ? Math.round(enCours.reduce((s, c) => s + (Number(c.pourcentage) || 0), 0) / enCours.length)
    : 0;

  return (
    <div className="bg-slate-50 min-h-screen pb-24">
      <div className="bg-gradient-to-br from-slate-900 to-blue-950 text-white px-4 pt-4 pb-5">
        <div className="max-w-xl mx-auto space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold tracking-tight">{v.pilotage}</h2>
              <p className="text-xs text-blue-200">{v.sousPilotage}</p>
            </div>
            <button
              onClick={() => setShowNew(true)}
              className="bg-amber-400 text-slate-950 font-extrabold text-xs px-3.5 py-2.5 rounded-xl inline-flex items-center gap-1.5 shadow active:scale-95 transition-transform"
            >
              <Plus size={16} /> {v.nouveau}
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="bg-white/10 backdrop-blur rounded-xl p-2.5">
              <p className="text-lg font-black">{enCours.length}</p>
              <p className="text-[11px] text-blue-200 font-medium">En cours</p>
            </div>
            <div className="bg-white/10 backdrop-blur rounded-xl p-2.5">
              <p className="text-lg font-black">{enPrep.length}</p>
              <p className="text-[11px] text-blue-200 font-medium">Prépa</p>
            </div>
            <div className="bg-white/10 backdrop-blur rounded-xl p-2.5">
              <p className="text-lg font-black">{termines.length}</p>
              <p className="text-[11px] text-blue-200 font-medium">{v.termines}</p>
            </div>
            <div className="bg-white/10 backdrop-blur rounded-xl p-2.5">
              <p className="text-lg font-black text-amber-300">{avgProg}%</p>
              <p className="text-[11px] text-blue-200 font-medium">Moyenne</p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-xl mx-auto p-4 space-y-3">
        {toast && <div className="bg-emerald-600 text-white text-xs font-bold px-3.5 py-2.5 rounded-xl flex items-center gap-2"><Check size={16} /> {toast}</div>}
        {err && <p className="text-sm text-red-600 font-medium bg-red-50 px-3 py-2 rounded-xl">{err}</p>}

        {invitations.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-amber-700">Invitations reçues ({invitations.length})</p>
            {invitations.map((inv) => (
              <div key={inv.id} className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-gray-900 truncate">{inv.chantier_titre}</p>
                  <p className="text-xs text-gray-700">
                    Par {inv.chef_nom}{inv.equipe_nom ? ` · Équipe ${inv.equipe_nom}` : ''}
                  </p>
                </div>
                <button
                  onClick={() => accepterInvite(inv)}
                  className="shrink-0 bg-amber-500 text-slate-950 font-extrabold text-xs px-3.5 py-2 rounded-xl inline-flex items-center gap-1"
                >
                  <Play size={13} /> Rejoindre
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {[
            ['tous', `Tous (${chantiers.length})`],
            ['en_cours', `En cours (${enCours.length})`],
            ['en_preparation', `Préparation (${enPrep.length})`],
            ['cloture', `${v.termines} (${termines.length})`],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFiltre(id)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                filtre === id ? 'bg-blue-900 text-white' : 'bg-white text-gray-600 border border-gray-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {loading && <p className="text-center text-gray-500 py-8">Chargement des {v.projets}...</p>}
        {!loading && !visibles.length && (
          <div className="bg-white border border-gray-200 rounded-2xl p-8 text-center space-y-2">
            <p className="text-gray-700 font-semibold">{v.aucun} dans cette catégorie</p>
            <p className="text-xs text-gray-500">Crée {v.unProjet} et assigne des équipes pour suivre l'avancement en direct.</p>
          </div>
        )}

        {visibles.map((c) => {
          const vc = vocabTerrain(c.type_metier ? c : user);
          const statutsBadge = {
            en_cours: ['En cours', 'bg-blue-100 text-blue-800'],
            en_preparation: ['En préparation', 'bg-amber-100 text-amber-800'],
            cloture: [vc.termine, 'bg-emerald-100 text-emerald-800'],
          };
          const [sLabel, sCls] = statutsBadge[c.statut] || [c.statut, 'bg-gray-100 text-gray-700'];
          // 100 % réservé à un chantier clôturé : toutes les étapes faites ne
          // suffisent pas, le chef doit valider la livraison.
          const aCloturer = c.statut !== 'cloture' && Number(c.total_taches) > 0 && Number(c.taches_faites) >= Number(c.total_taches);
          const pct = c.statut === 'cloture' ? 100 : Math.min(99, Number(c.pourcentage) || 0);
          return (
            <div
              key={c.id}
              onClick={() => onSelectChantier(c)}
              className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3 shadow-sm active:scale-[0.99] transition-transform cursor-pointer"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${sCls}`}>{sLabel}</span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {c.mon_role === 'chef' ? 'Chef d\'équipe' : 'Technicien'}
                    </span>
                    {c.est_public && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 inline-flex items-center gap-1">
                        <Globe size={10} /> Public
                      </span>
                    )}
                    {Number(c.nb_problemes) > 0 && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 inline-flex items-center gap-1">
                        <Alert size={10} /> {c.nb_problemes} alerte(s)
                      </span>
                    )}
                    {aCloturer && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                        À clôturer
                      </span>
                    )}
                  </div>
                  <h3 className="font-extrabold text-gray-900 text-base leading-snug">{c.titre}</h3>
                  <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-2 flex-wrap">
                    <span>{labelMetier(c.type_metier)}</span>
                    {c.localisation && <span className="inline-flex items-center gap-0.5"><MapPin size={12} /> {c.localisation}</span>}
                    <span className="inline-flex items-center gap-0.5"><Users size={12} /> {Number(c.nb_membres) + 1}</span>
                  </p>
                </div>

                {c.mon_role === 'chef' && (
                  <button
                    onClick={(e) => partager(e, c)}
                    className="p-2 rounded-xl bg-gray-100 text-gray-700 hover:bg-blue-50 hover:text-blue-700 shrink-0"
                    title={`Partager ${v.ceProjet}`}
                    aria-label={`Partager ${v.ceProjet}`}
                  >
                    <Share size={16} />
                  </button>
                )}
              </div>

              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-gray-500">
                    Avancement global ({c.taches_faites || 0}/{c.total_taches || 0} étapes)
                  </span>
                  <span className={c.statut === 'cloture' ? 'text-emerald-600' : 'text-blue-700'}>{pct}%</span>
                </div>
                <div className="w-full bg-gray-100 rounded-full h-2.5 overflow-hidden">
                  <div
                    className={`h-2.5 rounded-full transition-all duration-300 ${c.statut === 'cloture' ? 'bg-emerald-500' : 'bg-blue-600'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              {c.equipes_resume && c.equipes_resume.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {c.equipes_resume.map((eq) => {
                    const tot = Number(eq.total_taches) || 0;
                    const done = Number(eq.taches_faites) || 0;
                    return (
                      <span key={eq.id} className="text-[11px] bg-slate-50 border border-slate-200 text-slate-700 px-2 py-1 rounded-lg font-semibold">
                        {eq.nom} · {done}/{tot}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {showNew && (
        <ModalNouveauChantier
          user={user}
          onClose={() => setShowNew(false)}
          onCreated={(cree) => {
            setShowNew(false);
            charger();
            onSelectChantier(cree);
          }}
        />
      )}
    </div>
  );
}
