import React, { useState } from 'react';
import { post, msg, METIERS } from '../util';
import { ArrowLeft, Check } from '../icons';

export default function EditProfil({ profil, onClose, onSaved }) {
  const [nom, setNom] = useState(profil.nom || '');
  const [metier, setMetier] = useState(profil.type_metier || 'technicien_general');
  const [specialite, setSpecialite] = useState(profil.specialite || '');
  const [zone, setZone] = useState(profil.zone_intervention || '');
  const [bio, setBio] = useState(profil.bio || '');
  const [certifs, setCertifs] = useState(profil.certifications || []);
  const [nouvelle, setNouvelle] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const artisan = profil.role === 'artisan' || profil.role === 'technicien';
  const inp = 'w-full border border-gray-300 rounded-lg px-3 py-2.5 text-base bg-white focus:outline-none focus:border-blue-600';

  const enregistrer = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!nom.trim()) return setErr('Le nom est obligatoire.');
    setBusy(true);
    setErr('');
    try {
      await post('/api/me/profil', {
        nom: nom.trim(), zone_intervention: zone.trim(), bio: bio.trim(),
        ...(artisan ? { type_metier: metier, specialite: specialite.trim() } : {}),
      }, 'PUT');
      onSaved();
    } catch (e2) { setErr(msg(e2)); setBusy(false); }
  };

  const ajouterCertif = async () => {
    const t = nouvelle.trim();
    if (!t || busy) return;
    setBusy(true);
    setErr('');
    setInfo('');
    try {
      const c = await post('/api/certifications', { titre: t });
      setCertifs([...certifs, c]);
      setNouvelle('');
      setInfo('Certification ajoutée (en attente de vérification).');
    } catch (e) { setErr(msg(e)); }
    setBusy(false);
  };

  return (
    <div className="min-h-screen bg-gray-50 font-sans pb-10">
      <header className="bg-blue-900 text-white px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={onClose} className="px-2" aria-label="Retour"><ArrowLeft size={22} /></button>
        <h1 className="font-bold">Modifier mon profil</h1>
      </header>
      <main className="p-4 max-w-xl mx-auto space-y-4">
        {err && <p className="text-sm text-red-600 font-medium">{err}</p>}
        {info && <p className="text-sm text-green-700 font-medium">{info}</p>}

        <form onSubmit={enregistrer} className="space-y-3">
          <label className="block text-sm font-semibold text-gray-700">Nom
            <input className={`${inp} mt-1`} value={nom} onChange={(e) => setNom(e.target.value)} />
          </label>
          {artisan && (
            <>
              <label className="block text-sm font-semibold text-gray-700">Métier
                <select className={`${inp} mt-1`} value={metier} onChange={(e) => setMetier(e.target.value)}>
                  {METIERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label className="block text-sm font-semibold text-gray-700">Spécialité terrain
                <input className={`${inp} mt-1`} placeholder="Ex : Coffreur, Tableau électrique..." value={specialite} onChange={(e) => setSpecialite(e.target.value)} />
              </label>
            </>
          )}
          <label className="block text-sm font-semibold text-gray-700">Zone d'intervention
            <input className={`${inp} mt-1`} placeholder="Ex : Abomey-Calavi, Cotonou" value={zone} onChange={(e) => setZone(e.target.value)} />
          </label>
          <label className="block text-sm font-semibold text-gray-700">Présentation ({bio.length}/500)
            <textarea className={`${inp} mt-1`} rows={4} maxLength={500} placeholder="Ton expérience, tes spécialités..." value={bio} onChange={(e) => setBio(e.target.value)} />
          </label>
          <button type="submit" disabled={busy} className="w-full bg-blue-700 text-white font-bold py-3 rounded-xl active:bg-blue-800 disabled:opacity-60">
            {busy ? 'Enregistrement...' : 'Enregistrer'}
          </button>
        </form>

        {artisan && (
          <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
            <h2 className="font-bold text-gray-900">Certifications</h2>
            <ul className="space-y-1">
              {certifs.map((c) => (
                <li key={c.id} className="text-sm flex justify-between gap-2">
                  <span className="text-gray-800">{c.titre}</span>
                  <span className={c.est_verifie ? 'text-green-700 font-semibold whitespace-nowrap' : 'text-gray-400 whitespace-nowrap'}>
                    {c.est_verifie ? <span className="inline-flex items-center gap-1"><Check size={14} /> Vérifiée</span> : 'Non vérifiée'}
                  </span>
                </li>
              ))}
              {!certifs.length && <li className="text-sm text-gray-500">Aucune certification.</li>}
            </ul>
            <div className="flex gap-2">
              <input className={inp} placeholder="Ex : CQM Électricité" value={nouvelle} onChange={(e) => setNouvelle(e.target.value)} />
              <button type="button" onClick={ajouterCertif} disabled={busy} className="px-4 rounded-lg bg-blue-700 text-white font-semibold disabled:opacity-60">Ajouter</button>
            </div>
            <p className="text-xs text-gray-500">Une certification ajoutée est marquée « non vérifiée » tant qu'elle n'a pas été contrôlée.</p>
          </div>
        )}
      </main>
    </div>
  );
}
