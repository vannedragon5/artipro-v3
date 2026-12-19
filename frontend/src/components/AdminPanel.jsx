import React, { useState, useEffect, useCallback } from 'react';
import {
  appel, post, msg, fmtDate, fmtDateHeure, METIERS, labelMetier, copierTexte,
} from '../util';
import {
  ArrowLeft, Check, Trash, Users, Award, Rss, Tool, Plus, Close, Pen, Refresh,
  Copy, Inbox, Receipt, Globe, Lock, Unlock,
} from '../icons';
import PhoneInput from './PhoneInput';

const fmt = (n) => new Intl.NumberFormat('fr-FR').format(Math.round(Number(n) || 0)) + ' FCFA';

function ModalUtilisateur({ initial, onClose, onSaved }) {
  const edition = Boolean(initial);
  const [form, setForm] = useState({
    nom: initial?.nom || '',
    telephone: initial?.telephone || '',
    role: initial?.role || 'artisan',
    type_metier: initial?.type_metier || 'technicien_general',
    specialite: initial?.specialite || '',
    zone_intervention: initial?.zone_intervention || '',
    role_personnalise: initial?.role_personnalise || '',
    est_verifie: Boolean(initial?.est_verifie),
    mot_de_passe: '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const inp = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-600';
  const terrain = form.role === 'artisan' || form.role === 'technicien';

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!form.nom.trim()) return setErr('Le nom est requis.');
    if (!edition && form.mot_de_passe.length < 6) return setErr('Mot de passe : 6 caractères minimum.');
    setBusy(true);
    setErr('');
    try {
      const payload = {
        nom: form.nom.trim(),
        role: form.role,
        ...(terrain ? { type_metier: form.type_metier } : { type_metier: null }),
        specialite: form.specialite.trim() || null,
        zone_intervention: form.zone_intervention.trim() || null,
        role_personnalise: form.role_personnalise.trim() || null,
        est_verifie: form.est_verifie,
        ...(form.mot_de_passe ? { mot_de_passe: form.mot_de_passe } : {}),
      };
      if (!edition || form.telephone) {
        if (form.telephone) payload.telephone = form.telephone;
      }
      if (edition) await post(`/api/admin/users/${initial.id}`, payload, 'PUT');
      else await post('/api/admin/users', payload);
      onSaved();
    } catch (e2) {
      setErr(msg(e2));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl max-h-[92vh] overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-white border-b border-gray-100 px-5 py-4 flex items-center justify-between">
          <h3 className="font-extrabold text-gray-900">{edition ? `Modifier : ${initial.nom}` : 'Créer un nouveau compte'}</h3>
          <button onClick={onClose} className="p-1.5 rounded-full bg-gray-100 text-gray-600" aria-label="Fermer"><Close size={18} /></button>
        </div>

        <form onSubmit={submit} className="p-5 space-y-3">
          {err && <p className="text-sm text-red-600 font-medium bg-red-50 px-3 py-2 rounded-xl">{err}</p>}

          <input className={inp} placeholder="Nom complet" value={form.nom} onChange={set('nom')} required />

          {edition && (
            <p className="text-xs text-gray-500">
              Téléphone actuel : <span className="font-mono font-bold text-gray-800">{initial.telephone}</span> (laisse vide ci-dessous pour ne pas le changer)
            </p>
          )}
          <PhoneInput
            value={form.telephone}
            onChange={(val) => setForm((cur) => ({ ...cur, telephone: val }))}
            placeholder={edition ? 'Nouveau numéro (facultatif)' : 'Numéro de téléphone'}
            required={!edition}
          />

          <div className="grid grid-cols-2 gap-2">
            <select className={inp} value={form.role} onChange={set('role')}>
              <option value="artisan">Artisan / Chef d'équipe</option>
              <option value="technicien">Technicien</option>
              <option value="client">Client</option>
              <option value="fournisseur">Fournisseur</option>
              <option value="admin">Admin</option>
            </select>
            {terrain ? (
              <select className={inp} value={form.type_metier} onChange={set('type_metier')}>
                {METIERS.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
              </select>
            ) : (
              <input className={inp} placeholder="Zone" value={form.zone_intervention} onChange={set('zone_intervention')} />
            )}
          </div>

          {terrain && (
            <div className="grid grid-cols-2 gap-2">
              <input className={inp} placeholder="Spécialité" value={form.specialite} onChange={set('specialite')} />
              <input className={inp} placeholder="Zone d'intervention" value={form.zone_intervention} onChange={set('zone_intervention')} />
            </div>
          )}

          <input
            className={inp}
            placeholder="Titre / Rôle personnalisé (facultatif)"
            value={form.role_personnalise}
            onChange={set('role_personnalise')}
          />

          <input
            className={inp}
            type="password"
            placeholder={edition ? 'Nouveau mot de passe (laisser vide = inchangé)' : 'Mot de passe (6 car. min.)'}
            value={form.mot_de_passe}
            onChange={set('mot_de_passe')}
            required={!edition}
          />

          <label className="flex items-center gap-2 text-xs font-bold text-gray-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2.5 cursor-pointer">
            <input type="checkbox" checked={form.est_verifie} onChange={(e) => setForm({ ...form, est_verifie: e.target.checked })} className="w-4 h-4 accent-emerald-600" />
            Compte vérifié (badge vert)
          </label>

          <button type="submit" disabled={busy} className="w-full bg-slate-900 text-white font-bold py-3 rounded-xl text-sm disabled:opacity-60">
            {busy ? 'Enregistrement...' : edition ? 'Enregistrer les modifications' : 'Créer le compte'}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function AdminPanel({ user, onClose, onOpenProfil, onOpenChantier }) {
  const [data, setData] = useState(null);
  const [onglet, setOnglet] = useState('apercu');
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);

  // Filtres & modales
  const [rechercheUser, setRechercheUser] = useState('');
  const [filtreRole, setFiltreRole] = useState('tous');
  const [modalUser, setModalUser] = useState(null); // null | 'new' | userObj

  // Annonce officielle rapide
  const [annonceTitre, setAnnonceTitre] = useState('');
  const [annonceContenu, setAnnonceContenu] = useState('');
  const [annonceType, setAnnonceType] = useState('info');

  const notifier = (t) => {
    setToast(t);
    setTimeout(() => setToast(''), 3500);
  };

  const charger = useCallback(async () => {
    setErr('');
    try {
      setData(await appel('/api/admin/apercu'));
    } catch (e) {
      setErr(msg(e));
    }
  }, []);

  useEffect(() => { charger(); }, [charger]);

  const agir = async (fn, successMsg) => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      await fn();
      await charger();
      if (successMsg) notifier(successMsg);
    } catch (e) {
      setErr(msg(e));
    }
    setBusy(false);
  };

  const supprimerUser = (u) => {
    if (!window.confirm(`Supprimer définitivement le compte « ${u.nom} » et ses données ?`)) return;
    agir(() => appel(`/api/admin/users/${u.id}`, { method: 'DELETE' }), 'Compte supprimé');
  };

  const publierAnnonce = async (e) => {
    e.preventDefault();
    if (!annonceTitre.trim() || !annonceContenu.trim()) return;
    await agir(async () => {
      await post('/api/actualites', {
        titre: annonceTitre.trim(),
        contenu: annonceContenu.trim(),
        type: annonceType,
      });
      setAnnonceTitre('');
      setAnnonceContenu('');
    }, 'Publication diffusée sur la veille');
  };

  const st = data?.stats;
  const usersFiltres = (data?.users || []).filter((u) => {
    if (filtreRole !== 'tous' && u.role !== filtreRole) return false;
    const q = rechercheUser.trim().toLowerCase();
    if (!q) return true;
    return (
      (u.nom || '').toLowerCase().includes(q) ||
      (u.telephone || '').includes(q) ||
      (u.type_metier || '').toLowerCase().includes(q) ||
      (u.role_personnalise || '').toLowerCase().includes(q)
    );
  });

  const inp = 'w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-600';

  return (
    <div className="min-h-screen bg-slate-50 font-sans pb-20">
      <header className="bg-gradient-to-r from-slate-950 via-slate-900 to-blue-950 text-white px-4 py-3 sticky top-0 z-20 shadow">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button onClick={onClose} className="p-1.5 rounded-full hover:bg-white/10 shrink-0" aria-label="Retour">
              <ArrowLeft size={22} />
            </button>
            <div className="min-w-0">
              <h1 className="font-extrabold text-base leading-tight truncate">Tableau de bord · Contrôle total</h1>
              <p className="text-[11px] text-amber-300 font-semibold truncate">
                {user?.role_personnalise || 'Administrateur'} · {user?.nom}
              </p>
            </div>
          </div>
          <button
            onClick={charger}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white shrink-0"
            title="Actualiser"
            aria-label="Actualiser"
          >
            <Refresh size={18} />
          </button>
        </div>

        {/* Navigation onglets */}
        <div className="max-w-2xl mx-auto flex gap-1.5 overflow-x-auto pt-3 pb-1">
          {[
            ['apercu', 'Vue générale'],
            ['users', `Comptes (${data?.users?.length || 0})`],
            ['chantiers', `Chantiers / Interv. (${data?.chantiers?.length || 0})`],
            ['veille', `Veille & Portfolio (${(data?.actualites?.length || 0) + (data?.portfolio?.length || 0)})`],
            ['certifs', `Certifs & Demandes (${(data?.certifications?.length || 0) + (data?.demandes?.length || 0)})`],
            ['business', `Devis, Fact. & Boutiques`],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setOnglet(id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                onglet === id ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-blue-100 hover:bg-white/20'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-2xl mx-auto p-4 space-y-4">
        {toast && <div className="bg-emerald-600 text-white text-xs font-bold px-3.5 py-2.5 rounded-xl flex items-center gap-2"><Check size={16} /> {toast}</div>}
        {err && <p className="text-sm text-red-600 font-medium bg-red-50 px-3 py-2 rounded-xl">{err}</p>}
        {!data && !err && <p className="text-center text-gray-500 py-12">Chargement du tableau de bord...</p>}

        {/* 1. VUE GÉNÉRALE & SAUVEGARDES */}
        {data && onglet === 'apercu' && st && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <button onClick={() => setOnglet('users')} className="bg-white border border-gray-200 rounded-2xl p-3.5 text-left shadow-sm">
                <p className="text-2xl font-black text-slate-900">{st.users}</p>
                <p className="text-xs font-bold text-gray-500">Comptes inscrits</p>
                <p className="text-[11px] text-blue-700 mt-1">{st.artisans} art. · {st.techniciens} tech. · {st.clients} cli.</p>
              </button>
              <button onClick={() => setOnglet('chantiers')} className="bg-white border border-gray-200 rounded-2xl p-3.5 text-left shadow-sm">
                <p className="text-2xl font-black text-blue-700">{st.chantiers}</p>
                <p className="text-xs font-bold text-gray-500">Chantiers / Interv.</p>
                <p className="text-[11px] text-emerald-700 mt-1">{st.chantiers_en_cours} actifs · {st.chantiers_clotures} finis</p>
              </button>
              <button onClick={() => setOnglet('business')} className="bg-white border border-gray-200 rounded-2xl p-3.5 text-left shadow-sm">
                <p className="text-2xl font-black text-emerald-700">{st.factures}</p>
                <p className="text-xs font-bold text-gray-500">Factures · {st.devis} devis</p>
                <p className="text-[11px] text-gray-500 mt-1">{fmt(st.factures_paye)} encaissé</p>
              </button>
              <button onClick={() => setOnglet('certifs')} className="bg-white border border-gray-200 rounded-2xl p-3.5 text-left shadow-sm">
                <p className="text-2xl font-black text-amber-600">{st.certifs_attente + st.demandes_attente}</p>
                <p className="text-xs font-bold text-gray-500">À traiter</p>
                <p className="text-[11px] text-gray-500 mt-1">{st.certifs_attente} certif(s) · {st.demandes_attente} dem.</p>
              </button>
            </div>

            {/* Raccourcis rapides */}
            <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3 shadow-sm">
              <h2 className="font-extrabold text-gray-900 text-sm">Actions rapides</h2>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setModalUser('new')} className="bg-slate-900 text-white font-bold text-xs py-3 px-3 rounded-xl inline-flex items-center justify-center gap-1.5">
                  <Plus size={15} /> Créer un compte
                </button>
                <button onClick={() => setOnglet('veille')} className="bg-blue-700 text-white font-bold text-xs py-3 px-3 rounded-xl inline-flex items-center justify-center gap-1.5">
                  <Rss size={15} /> Publier annonce
                </button>
              </div>
              {st.invite_code_fournisseur && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] text-gray-500 font-bold uppercase">Code invitation fournisseur</p>
                    <p className="font-mono font-black text-slate-900 text-sm">{st.invite_code_fournisseur}</p>
                  </div>
                  <button
                    onClick={async () => { await copierTexte(st.invite_code_fournisseur); notifier('Code fournisseur copié'); }}
                    className="bg-white border border-gray-300 px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Copy size={13} /> Copier
                  </button>
                </div>
              )}
            </div>

            {/* Sauvegardes automatiques & manuelles */}
            <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-extrabold text-gray-900 text-sm">Sauvegardes Base de Données</h2>
                  <p className="text-xs text-gray-500">Auto toutes les 6h · Conservation 30 jours</p>
                </div>
                <button
                  onClick={() => agir(() => post('/api/admin/backup', {}), 'Sauvegarde manuelle créée !')}
                  disabled={busy}
                  className="bg-emerald-600 text-white font-bold text-xs px-3 py-2 rounded-xl disabled:opacity-60"
                >
                  {busy ? 'Sauvegarde...' : 'Sauvegarder maintenant'}
                </button>
              </div>
              {(!data.backups || data.backups.length === 0) ? (
                <p className="text-xs text-gray-500">Aucune sauvegarde trouvée.</p>
              ) : (
                <div className="divide-y divide-gray-100 max-h-52 overflow-y-auto">
                  {data.backups.map((b) => (
                    <div key={b.nom} className="py-2 flex items-center justify-between text-xs">
                      <span className="font-mono text-gray-800 truncate pr-2">{b.nom}</span>
                      <span className="text-gray-500 whitespace-nowrap">{b.taille_ko} Ko · {fmtDateHeure(b.date)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. GESTION COMPLÈTE DES COMPTES */}
        {data && onglet === 'users' && (
          <div className="space-y-3">
            <div className="flex gap-2">
              <input
                className={inp}
                placeholder="Rechercher nom, téléphone, métier..."
                value={rechercheUser}
                onChange={(e) => setRechercheUser(e.target.value)}
              />
              <button
                onClick={() => setModalUser('new')}
                className="shrink-0 bg-slate-900 text-white font-bold text-xs px-3.5 rounded-xl inline-flex items-center gap-1"
              >
                <Plus size={15} /> Nouveau
              </button>
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {['tous', 'artisan', 'technicien', 'client', 'fournisseur'].map((r) => (
                <button
                  key={r}
                  onClick={() => setFiltreRole(r)}
                  className={`px-3 py-1 rounded-full text-xs font-bold ${
                    filtreRole === r ? 'bg-blue-700 text-white' : 'bg-white border border-gray-200 text-gray-600'
                  }`}
                >
                  {r === 'tous' ? 'Tous' : r.charAt(0).toUpperCase() + r.slice(1)}
                </button>
              ))}
            </div>

            {usersFiltres.map((u) => (
              <div key={u.id} className="bg-white border border-gray-200 rounded-2xl p-3.5 space-y-2 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <button onClick={() => onOpenProfil(u.id)} className="text-left min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-extrabold text-gray-900 text-sm">{u.nom}</span>
                      {u.est_privilegie && (
                        <span className="text-[10px] font-extrabold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full">★ Privilégié</span>
                      )}
                      {u.est_verifie && (
                        <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full inline-flex items-center gap-0.5">
                          <Check size={10} /> Vérifié
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-600">
                      {u.role_personnalise || `${u.role}${u.type_metier ? ` · ${labelMetier(u.type_metier)}` : ''}`}
                      {u.zone_intervention ? ` · ${u.zone_intervention}` : ''}
                    </p>
                    <p className="text-[11px] text-gray-400 font-mono">{u.telephone} · inscrit le {fmtDate(u.created_at)}</p>
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-gray-100">
                  <button
                    onClick={() => agir(() => post(`/api/admin/users/${u.id}/verifier`, { est_verifie: !u.est_verifie }, 'PUT'))}
                    disabled={busy}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold ${
                      u.est_verifie ? 'bg-gray-100 text-gray-700' : 'bg-emerald-600 text-white'
                    }`}
                  >
                    {u.est_verifie ? 'Retirer vérif.' : 'Vérifier'}
                  </button>
                  <button
                    onClick={() => setModalUser(u)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-blue-50 text-blue-800 inline-flex items-center gap-1"
                  >
                    <Pen size={12} /> Modifier / MDP
                  </button>
                  <button
                    onClick={() => onOpenProfil(u.id)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-700"
                  >
                    Voir profil
                  </button>
                  {!u.est_privilegie && (
                    <button
                      onClick={() => supprimerUser(u)}
                      className="ml-auto px-2.5 py-1.5 rounded-lg text-xs font-bold bg-red-50 text-red-600 inline-flex items-center gap-1"
                    >
                      <Trash size={12} /> Supprimer
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 3. CHANTIERS & INTERVENTIONS */}
        {data && onglet === 'chantiers' && (
          <div className="space-y-2.5">
            {data.chantiers.length === 0 && (
              <p className="text-sm text-gray-500 text-center py-8 bg-white rounded-2xl border border-gray-200">Aucun chantier ou intervention.</p>
            )}
            {data.chantiers.map((c) => (
              <div key={c.id} className="bg-white border border-gray-200 rounded-2xl p-3.5 space-y-2 shadow-sm">
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        c.statut === 'cloture' ? 'bg-emerald-100 text-emerald-800' : c.statut === 'en_cours' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'
                      }`}>{c.statut}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {c.est_public ? 'Public' : 'Privé'}
                      </span>
                      <span className="text-[10px] font-bold text-blue-800">{c.pourcentage}%</span>
                    </div>
                    <p className="font-extrabold text-sm text-gray-900">{c.titre}</p>
                    <p className="text-xs text-gray-500">
                      Chef : {c.chef_nom} · {labelMetier(c.type_metier)}{c.localisation ? ` · ${c.localisation}` : ''} · {c.nb_membres + 1} membre(s)
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-gray-100">
                  {onOpenChantier && (
                    <button onClick={() => onOpenChantier(c)} className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white">
                      Ouvrir
                    </button>
                  )}
                  <button
                    onClick={() => agir(() => post(`/api/admin/chantiers/${c.id}`, { est_public: !c.est_public }, 'PUT'))}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 inline-flex items-center gap-1"
                  >
                    <Globe size={12} /> {c.est_public ? 'Passer privé' : 'Passer public'}
                  </button>
                  <select
                    value={c.statut}
                    onChange={(e) => agir(() => post(`/api/admin/chantiers/${c.id}`, { statut: e.target.value }, 'PUT'), 'Statut mis à jour')}
                    className="border border-gray-300 rounded-lg text-xs px-2 py-1 bg-white font-bold"
                  >
                    <option value="en_preparation">En préparation</option>
                    <option value="en_cours">En cours</option>
                    <option value="cloture">Clôturé</option>
                  </select>
                  <button
                    onClick={() => { if (window.confirm(`Supprimer « ${c.titre} » ?`)) agir(() => appel(`/api/admin/chantiers/${c.id}`, { method: 'DELETE' }), 'Supprimé'); }}
                    className="ml-auto px-2.5 py-1.5 rounded-lg text-xs font-bold bg-red-50 text-red-600 inline-flex items-center gap-1"
                  >
                    <Trash size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 4. VEILLE & PORTFOLIO */}
        {data && onglet === 'veille' && (
          <div className="space-y-4">
            <form onSubmit={publierAnnonce} className="bg-white border border-gray-200 rounded-2xl p-4 space-y-2.5 shadow-sm">
              <h3 className="font-extrabold text-sm text-gray-900">Publier une annonce officielle</h3>
              <div className="grid grid-cols-3 gap-2">
                <input className={`${inp} col-span-2`} placeholder="Titre" value={annonceTitre} onChange={(e) => setAnnonceTitre(e.target.value)} required />
                <select className={inp} value={annonceType} onChange={(e) => setAnnonceType(e.target.value)}>
                  <option value="info">Information</option>
                  <option value="alerte">Alerte</option>
                  <option value="astuce">Astuce</option>
                </select>
              </div>
              <textarea className={inp} rows={2} placeholder="Message à diffuser à tous les utilisateurs..." value={annonceContenu} onChange={(e) => setAnnonceContenu(e.target.value)} required />
              <button type="submit" disabled={busy} className="w-full bg-blue-700 text-white font-bold text-xs py-2.5 rounded-xl">Publier sur la veille</button>
            </form>

            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500">Publications veille ({data.actualites.length})</h3>
              {data.actualites.map((a) => (
                <div key={a.id} className="bg-white border border-gray-200 rounded-2xl p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-gray-900 truncate">{a.titre}</p>
                    <p className="text-xs text-gray-500">{a.auteur_nom || 'Plateforme'} · {a.type} · {fmtDate(a.created_at)}</p>
                  </div>
                  <button
                    onClick={() => { if (window.confirm(`Supprimer « ${a.titre} » ?`)) agir(() => appel(`/api/actualites/${a.id}`, { method: 'DELETE' }), 'Publication supprimée'); }}
                    className="p-2 text-red-600 bg-red-50 rounded-xl shrink-0"
                    aria-label="Supprimer"
                  >
                    <Trash size={15} />
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500">Réalisations Portfolio ({data.portfolio.length})</h3>
              {data.portfolio.map((p) => (
                <div key={p.id} className="bg-white border border-gray-200 rounded-2xl p-3.5 space-y-2">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-gray-900 truncate">{p.titre}</p>
                      <p className="text-xs text-gray-500">{p.artisan_nom} · {labelMetier(p.type_metier)} · {p.aime} j'aime</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-2 border-t border-gray-100">
                    <button
                      onClick={() => agir(() => post(`/api/admin/portfolio/${p.id}`, { partage_veille: !p.partage_veille }, 'PUT'))}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold ${p.partage_veille ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}
                    >
                      {p.partage_veille ? 'Sur la veille' : 'Masqué veille'}
                    </button>
                    <button
                      onClick={() => agir(() => post(`/api/admin/portfolio/${p.id}`, { est_public: !p.est_public }, 'PUT'))}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold ${p.est_public ? 'bg-blue-50 text-blue-800' : 'bg-gray-100 text-gray-600'}`}
                    >
                      {p.est_public ? 'Public' : 'Privé'}
                    </button>
                    <button
                      onClick={() => agir(() => post(`/api/admin/portfolio/${p.id}`, { verrouille: !p.verrouille }, 'PUT'))}
                      className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 inline-flex items-center gap-1"
                    >
                      {p.verrouille ? <><Lock size={11} /> Verrouillé</> : <><Unlock size={11} /> Ouvert</>}
                    </button>
                    <button
                      onClick={() => { if (window.confirm(`Supprimer « ${p.titre} » ?`)) agir(() => appel(`/api/portfolio/${p.id}`, { method: 'DELETE' }), 'Réalisation supprimée'); }}
                      className="ml-auto px-2.5 py-1 rounded-lg text-xs font-bold bg-red-50 text-red-600"
                    >
                      <Trash size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. CERTIFICATIONS & DEMANDES CLIENTS */}
        {data && onglet === 'certifs' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500 flex items-center gap-1.5"><Award size={14} /> Certifications ({data.certifications.length})</h3>
              {data.certifications.length === 0 && (
                <p className="text-sm text-gray-500 text-center py-5 bg-white rounded-2xl border border-gray-200">Aucune certification soumise.</p>
              )}
              {data.certifications.map((c) => (
                <div key={c.id} className="bg-white border border-gray-200 rounded-2xl p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-gray-900">{c.titre}</p>
                    <p className="text-xs text-gray-500">Par {c.artisan_nom} · {fmtDate(c.created_at)}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => agir(() => post(`/api/admin/certifications/${c.id}/verifier`, { est_verifie: !c.est_verifie }, 'PUT'))}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold ${c.est_verifie ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-700 text-white'}`}
                    >
                      {c.est_verifie ? 'Vérifiée ✓' : 'Valider'}
                    </button>
                    <button
                      onClick={() => { if (window.confirm('Supprimer cette certification ?')) agir(() => appel(`/api/admin/certifications/${c.id}`, { method: 'DELETE' })); }}
                      className="p-2 text-red-600 bg-red-50 rounded-xl"
                      aria-label="Supprimer"
                    >
                      <Trash size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500 flex items-center gap-1.5"><Inbox size={14} /> Demandes clients ({data.demandes.length})</h3>
              {data.demandes.length === 0 && (
                <p className="text-sm text-gray-500 text-center py-5 bg-white rounded-2xl border border-gray-200">Aucune demande client.</p>
              )}
              {data.demandes.map((d) => (
                <div key={d.id} className="bg-white border border-gray-200 rounded-2xl p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-gray-900">{d.titre} · <span className="text-xs text-blue-700">{d.statut}</span></p>
                    <p className="text-xs text-gray-500">{d.client_nom} ({d.client_tel}) · {d.localisation || 'Sans lieu'}</p>
                    {d.description && <p className="text-xs text-gray-600 line-clamp-2 mt-0.5">{d.description}</p>}
                  </div>
                  <button
                    onClick={() => { if (window.confirm('Supprimer cette demande ?')) agir(() => appel(`/api/admin/demandes/${d.id}`, { method: 'DELETE' }), 'Demande supprimée'); }}
                    className="p-2 text-red-600 bg-red-50 rounded-xl shrink-0"
                    aria-label="Supprimer"
                  >
                    <Trash size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 6. DEVIS, FACTURES & BOUTIQUES FOURNISSEURS */}
        {data && onglet === 'business' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500">Boutiques fournisseurs ({data.fournisseurs.length})</h3>
              {data.fournisseurs.length === 0 && (
                <p className="text-sm text-gray-500 text-center py-5 bg-white rounded-2xl border border-gray-200">Aucun fournisseur inscrit.</p>
              )}
              {data.fournisseurs.map((f) => (
                <div key={f.id} className="bg-white border border-gray-200 rounded-2xl p-3.5 space-y-2">
                  <div>
                    <p className="font-bold text-sm text-gray-900">{f.nom} <span className="text-xs font-mono text-gray-400">({f.slug})</span></p>
                    <p className="text-xs text-gray-500">{f.telephone} · {f.nb_produits} produit(s) · Expire le {fmtDate(f.date_expiration_acces)}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => agir(() => post(`/api/admin/fournisseurs/${f.id}`, { est_agree: !f.est_agree }, 'PUT'))}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold ${f.est_agree ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'}`}
                    >
                      {f.est_agree ? 'Agréé ✓' : 'Suspendu'}
                    </button>
                    <button
                      onClick={() => agir(() => post(`/api/admin/fournisseurs/${f.id}`, { prolonger_jours: 30 }, 'PUT'), 'Accès prolongé de 30 jours')}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-50 text-blue-800"
                    >
                      +30 jours
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500 flex items-center gap-1.5"><Receipt size={14} /> Factures proforma ({data.factures.length})</h3>
              {data.factures.length === 0 && (
                <p className="text-sm text-gray-500 text-center py-4 bg-white rounded-2xl border border-gray-200">Aucune facture.</p>
              )}
              {data.factures.map((f) => (
                <div key={f.id} className="bg-white border border-gray-200 rounded-2xl p-3 flex justify-between items-center gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-gray-900 truncate">{f.numero} · {f.objet}</p>
                    <p className="text-xs text-gray-500">{f.artisan_nom} → {f.client_nom || 'Client'} · Payé {fmt(f.deja_paye)}</p>
                  </div>
                  <span className="font-black text-sm text-gray-900 whitespace-nowrap">{fmt(f.total)}</span>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500">Devis émis ({data.devis.length})</h3>
              {data.devis.length === 0 && (
                <p className="text-sm text-gray-500 text-center py-4 bg-white rounded-2xl border border-gray-200">Aucun devis.</p>
              )}
              {data.devis.map((d) => (
                <div key={d.id} className="bg-white border border-gray-200 rounded-2xl p-3 flex justify-between items-center gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-gray-900 truncate">{d.numero} · {d.objet}</p>
                    <p className="text-xs text-gray-500">{d.artisan_nom} · {d.statut}</p>
                  </div>
                  <span className="font-black text-sm text-blue-900 whitespace-nowrap">{fmt(d.total)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {modalUser && (
        <ModalUtilisateur
          initial={modalUser === 'new' ? null : modalUser}
          onClose={() => setModalUser(null)}
          onSaved={() => {
            setModalUser(null);
            charger();
            notifier('Compte enregistré');
          }}
        />
      )}
    </div>
  );
}
