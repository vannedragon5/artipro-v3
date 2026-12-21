import React, { useState, useEffect } from 'react';
import { VERSION } from '../version';
import { appel, METIERS } from '../util';
import { MapPin, Users } from '../icons';
import PhoneInput from './PhoneInput';

const API = 'http://localhost:5000';

export default function Auth({ onSuccess, inviteToken, onCancelPublic }) {
  const [mode, setMode] = useState(inviteToken ? 'register' : 'login');
  const [f, setF] = useState({
    role: inviteToken ? 'technicien' : 'artisan',
    nom: '',
    telephone: '',
    mot_de_passe: '',
    type_metier: 'technicien_general',
    specialite: '',
    code_invitation: '',
    fournisseur_slug: '',
  });
  const [inviteInfo, setInviteInfo] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!inviteToken) return;
    appel(`/api/invitations/${encodeURIComponent(inviteToken)}`)
      .then((d) => {
        setInviteInfo(d);
        if (d.nom_invite) setF((cur) => ({ ...cur, nom: cur.nom || d.nom_invite }));
      })
      .catch(() => {});
  }, [inviteToken]);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const inp = 'w-full border border-gray-300 rounded-xl px-3.5 py-3 text-base focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100';

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setErr('');
    setBusy(true);
    try {
      const terrain = f.role === 'artisan' || f.role === 'technicien';
      const body = mode === 'login'
        ? {
            telephone: f.telephone,
            mot_de_passe: f.mot_de_passe,
            ...(inviteToken ? { invite_token: inviteToken } : {}),
          }
        : {
            role: f.role,
            nom: f.nom,
            telephone: f.telephone,
            mot_de_passe: f.mot_de_passe,
            ...(terrain ? { type_metier: f.type_metier, specialite: f.specialite.trim() || null } : {}),
            ...(f.role === 'fournisseur' ? { code_invitation: f.code_invitation } : {}),
            ...(f.role !== 'fournisseur' && f.fournisseur_slug.trim() ? { fournisseur_slug: f.fournisseur_slug.trim() } : {}),
            ...(inviteToken ? { invite_token: inviteToken } : {}),
          };
      const res = await fetch(`${API}/api/auth/${mode === 'login' ? 'login' : 'register'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.status !== 'success') throw new Error(json.message || 'Une erreur est survenue');
      // IMPORTANT: always replace the token (never keep a stale session).
      localStorage.setItem('artipro_token', json.data.token);
      onSuccess();
    } catch (e2) {
      setErr(e2.message === 'Failed to fetch' ? 'Serveur injoignable. Vérifie ta connexion.' : e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-900 via-blue-950 to-blue-900 flex flex-col justify-center px-5 py-8">
      <div className="max-w-md w-full mx-auto space-y-5">
        <div className="text-center">
          <img src="/logo-artipro.jpg" alt="ArtiPro" className="w-20 h-20 rounded-2xl object-cover mx-auto shadow-lg" />
          <h1 className="mt-3 text-3xl font-black text-white tracking-wide">ARTI<span className="text-amber-400">PRO</span></h1>
          <p className="text-blue-200 text-xs mt-1 font-medium uppercase tracking-widest">Mode Terrain & Chantiers</p>
          <p className="text-[10px] text-blue-300/70 mt-2">Version {VERSION}</p>
        </div>

        {inviteInfo && (
          <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-1 shadow-lg">
            <p className="text-xs font-extrabold uppercase tracking-wider text-amber-800 inline-flex items-center gap-1.5">
              <Users size={14} /> Invitation sur chantier
            </p>
            <p className="font-bold text-gray-900">{inviteInfo.chantier_titre}</p>
            <p className="text-xs text-gray-700">
              Chef : <span className="font-semibold">{inviteInfo.chef_nom}</span>
              {inviteInfo.equipe_nom ? ` · Équipe : ${inviteInfo.equipe_nom}` : ''}
            </p>
            {inviteInfo.localisation && (
              <p className="text-xs text-gray-600 inline-flex items-center gap-1">
                <MapPin size={12} /> {inviteInfo.localisation}
              </p>
            )}
            <p className="text-xs text-amber-900 pt-1">Connecte-toi ou crée ton compte pour rejoindre la checklist.</p>
          </div>
        )}

        <form onSubmit={submit} className="bg-white rounded-2xl p-5 shadow-2xl space-y-3">
          <h2 className="text-lg font-extrabold text-gray-900">
            {mode === 'login' ? 'Connexion' : 'Créer un compte'}
          </h2>

          {mode === 'register' && (
            <>
              <select className={inp} value={f.role} onChange={set('role')}>
                <option value="artisan">Artisan / Chef d'équipe</option>
                <option value="technicien">Technicien / Ouvrier terrain</option>
                <option value="client">Client (particulier / entreprise)</option>
                <option value="fournisseur">Fournisseur / Quincaillerie</option>
              </select>
              <input className={inp} placeholder={f.role === 'fournisseur' ? 'Nom du fournisseur' : 'Nom complet'} value={f.nom} onChange={set('nom')} required />
            </>
          )}

          <PhoneInput
            value={f.telephone}
            onChange={(val) => setF((cur) => ({ ...cur, telephone: val }))}
            placeholder="Numéro de téléphone (ex : 01 90 11 22 33)"
            required
          />
          <input className={inp} type="password" placeholder="Mot de passe (6 caractères min.)" value={f.mot_de_passe} onChange={set('mot_de_passe')} required />

          {mode === 'register' && (f.role === 'artisan' || f.role === 'technicien') && (
            <>
              <select className={inp} value={f.type_metier} onChange={set('type_metier')}>
                {METIERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <input className={inp} placeholder="Spécialité terrain (facultatif, ex : Coffreur, Câblage)" value={f.specialite} onChange={set('specialite')} />
            </>
          )}
          {mode === 'register' && f.role === 'fournisseur' && (
            <input className={inp} placeholder="Code d'invitation" value={f.code_invitation} onChange={set('code_invitation')} required />
          )}
          {mode === 'register' && f.role !== 'fournisseur' && (
            <input className={inp} placeholder="Code de ton fournisseur (facultatif)" value={f.fournisseur_slug} onChange={set('fournisseur_slug')} />
          )}

          {err && <p className="text-sm text-red-600 font-medium bg-red-50 px-3 py-2 rounded-lg">{err}</p>}

          <button type="submit" disabled={busy} className="w-full bg-blue-700 text-white font-bold py-3.5 rounded-xl active:bg-blue-800 disabled:opacity-60 shadow-sm">
            {busy ? 'Patiente...' : mode === 'login' ? 'Se connecter' : "S'inscrire"}
          </button>
          <button type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr(''); }} className="w-full text-sm text-blue-700 font-semibold py-2">
            {mode === 'login' ? 'Pas de compte ? Créer un compte' : 'Déjà un compte ? Se connecter'}
          </button>
          {onCancelPublic && (
            <button type="button" onClick={onCancelPublic} className="w-full text-xs text-gray-500 font-medium py-1">
              Retour à la page publique
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
