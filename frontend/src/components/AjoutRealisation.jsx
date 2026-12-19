import React, { useState, useEffect } from 'react';
import { appel, post, msg, envoyerPhoto, imgUrl, METIERS, vocabTerrain } from '../util';
import { ArrowLeft, Camera, Close } from '../icons';

export default function AjoutRealisation({ moiId, user, onClose, onSaved }) {
  const v = vocabTerrain(user);
  const [titre, setTitre] = useState('');
  const [metier, setMetier] = useState('');
  const [description, setDescription] = useState('');
  const [chantierId, setChantierId] = useState('');
  const [chantiers, setChantiers] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [nePasPartagerVeille, setNePasPartagerVeille] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const inp = 'w-full border border-gray-300 rounded-xl px-3.5 py-2.5 text-base bg-white focus:outline-none focus:border-blue-600';

  useEffect(() => {
    appel(`/api/artisans/${moiId}/chantiers`).then(setChantiers).catch(() => {});
  }, [moiId]);

  const choisir = async (e) => {
    const fichiers = Array.from(e.target.files || []).slice(0, 5 - photos.length);
    e.target.value = '';
    if (!fichiers.length) return;
    setEnvoi(true);
    setErr('');
    const urls = [];
    try {
      for (const f of fichiers) urls.push(await envoyerPhoto(f));
    } catch (e2) { setErr(msg(e2)); }
    setPhotos((p) => [...p, ...urls]);
    setEnvoi(false);
  };

  const enregistrer = async (e) => {
    e.preventDefault();
    if (busy || envoi) return;
    if (!titre.trim()) return setErr('Donne un titre à ta réalisation.');
    setBusy(true);
    setErr('');
    try {
      await post(`/api/artisans/${moiId}/portfolio`, {
        titre: titre.trim(),
        description: description.trim(),
        photos,
        ...(metier ? { type_metier: metier } : {}),
        ...(chantierId ? { chantier_id: Number(chantierId) } : {}),
        ne_pas_partager_veille: nePasPartagerVeille,
      });
      onSaved();
    } catch (e2) { setErr(msg(e2)); setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans pb-10">
      <header className="bg-slate-900 text-white px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={onClose} className="px-2" aria-label="Retour"><ArrowLeft size={22} /></button>
        <h1 className="font-bold">Nouvelle réalisation portfolio</h1>
      </header>
      <main className="p-4 max-w-xl mx-auto">
        <form onSubmit={enregistrer} className="space-y-3 bg-white border border-gray-200 rounded-2xl p-4 shadow-sm">
          {err && <p className="text-sm text-red-600 font-medium">{err}</p>}
          <input className={inp} placeholder={`Titre (ex : ${v.exempleProjet})`} value={titre} onChange={(e) => setTitre(e.target.value)} />
          <select className={inp} value={metier} onChange={(e) => setMetier(e.target.value)}>
            <option value="">Métier (par défaut : celui du profil)</option>
            {METIERS.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
          </select>
          {chantiers.length > 0 && (
            <select className={inp} value={chantierId} onChange={(e) => setChantierId(e.target.value)}>
              <option value="">Rattacher à {v.unProjet} (facultatif)</option>
              {chantiers.map((c) => <option key={c.id} value={c.id}>{c.titre}</option>)}
            </select>
          )}
          <textarea className={inp} rows={4} maxLength={2000} placeholder="Décris le travail réalisé, matériaux utilisés, délais..." value={description} onChange={(e) => setDescription(e.target.value)} />

          <div className="space-y-2">
            <p className="text-sm font-semibold text-gray-700">Photos ({photos.length}/5)</p>
            <div className="grid grid-cols-3 gap-2">
              {photos.map((u, i) => (
                <div key={u} className="relative">
                  <img src={imgUrl(u)} alt="" className="h-24 w-full object-cover rounded-xl" />
                  <button type="button" onClick={() => setPhotos(photos.filter((_, j) => j !== i))} className="absolute top-1 right-1 bg-black bg-opacity-60 text-white rounded-full w-6 h-6 flex items-center justify-center" aria-label="Retirer"><Close size={14} /></button>
                </div>
              ))}
              {photos.length < 5 && (
                <label className="h-24 border-2 border-dashed border-blue-300 rounded-xl flex items-center justify-center text-blue-700 font-semibold text-sm text-center px-1 cursor-pointer">
                  {envoi ? 'Envoi...' : (<span className="flex flex-col items-center gap-1"><Camera size={22} /> Photo</span>)}
                  <input type="file" accept="image/*" multiple className="hidden" onChange={choisir} disabled={envoi} />
                </label>
              )}
            </div>
          </div>

          <button type="submit" disabled={busy || envoi} className="w-full bg-blue-700 text-white font-bold py-3 rounded-xl active:bg-blue-800 disabled:opacity-60">
            {busy ? 'Publication...' : 'Publier dans mon portfolio'}
          </button>

          <label className="flex items-center gap-1.5 text-[11px] text-gray-500 cursor-pointer select-none">
            <input type="checkbox" checked={nePasPartagerVeille} onChange={(e) => setNePasPartagerVeille(e.target.checked)} className="w-3 h-3 accent-gray-600" />
            <span>Ne pas partager sur la veille sectorielle</span>
          </label>
        </form>
      </main>
    </div>
  );
}
