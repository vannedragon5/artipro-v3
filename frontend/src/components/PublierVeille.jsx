import React, { useState, useEffect } from 'react';
import { appel, post, msg, envoyerPhoto, imgUrl, vocabTerrain } from '../util';
import { ArrowLeft, Camera, Close } from '../icons';

export default function PublierVeille({ user, onClose, onSaved }) {
  const v = vocabTerrain(user);
  const TYPES = [
    ['avancement', v.isIT ? 'Avancement / Intervention' : 'Avancement terrain'],
    ['realisation', 'Réalisation / Travaux'],
    ['astuce', v.isIT ? 'Astuce / Retour technique' : 'Astuce / Savoir-faire'],
    ['info', 'Information'],
    ['alerte', v.alerteLabel],
  ];
  const [titre, setTitre] = useState('');
  const [type, setType] = useState('avancement');
  const [contenu, setContenu] = useState('');
  const [chantierId, setChantierId] = useState('');
  const [chantiers, setChantiers] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [envoi, setEnvoi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const inp = 'w-full border border-gray-300 rounded-xl px-3.5 py-2.5 text-base bg-white focus:outline-none focus:border-blue-600';

  useEffect(() => {
    if (user?.id && (user.role === 'artisan' || user.role === 'technicien')) {
      appel(`/api/artisans/${user.id}/chantiers`).then(setChantiers).catch(() => {});
    }
  }, [user?.id, user?.role]);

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

  const publier = async (e) => {
    e.preventDefault();
    if (busy || envoi) return;
    if (!titre.trim() || !contenu.trim()) return setErr('Le titre et la description sont obligatoires.');
    setBusy(true);
    setErr('');
    try {
      await post('/api/actualites', {
        titre: titre.trim(),
        contenu: contenu.trim(),
        type,
        photos,
        photo_url: photos[0] || null,
        ...(chantierId ? { chantier_id: Number(chantierId) } : {}),
      });
      onSaved();
    } catch (e2) { setErr(msg(e2)); setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans pb-10">
      <header className="bg-slate-900 text-white px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={onClose} className="px-2" aria-label="Retour"><ArrowLeft size={22} /></button>
        <h1 className="font-bold">Publier sur le terrain</h1>
      </header>
      <main className="p-4 max-w-xl mx-auto">
        <form onSubmit={publier} className="space-y-3 bg-white border border-gray-200 rounded-2xl p-4 shadow-sm">
          <p className="text-xs text-gray-500">Partage absolument tout ce que tu fais : avancée du jour, technique, dépannage, matériau ou alerte.</p>
          {err && <p className="text-sm text-red-600 font-medium">{err}</p>}
          <input className={inp} maxLength={200} placeholder={`Titre (${v.exempleAlerte})`} value={titre} onChange={(e) => setTitre(e.target.value)} />
          <select className={inp} value={type} onChange={(e) => setType(e.target.value)}>
            {TYPES.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
          </select>
          {chantiers.length > 0 && (
            <select className={inp} value={chantierId} onChange={(e) => setChantierId(e.target.value)}>
              <option value="">Lier {v.unProjet} (facultatif)</option>
              {chantiers.map((c) => <option key={c.id} value={c.id}>{c.titre}</option>)}
            </select>
          )}
          <textarea className={inp} rows={5} maxLength={5000} placeholder="Raconte ton intervention, tes astuces ou montre ton travail..." value={contenu} onChange={(e) => setContenu(e.target.value)} />

          <div>
            <p className="text-sm font-semibold text-gray-700 mb-2">Photos ({photos.length}/5)</p>
            <div className="grid grid-cols-3 gap-2">
              {photos.map((u, idx) => (
                <div key={u} className="relative">
                  <img src={imgUrl(u)} alt="" className="w-full h-24 object-cover rounded-xl" />
                  <button type="button" onClick={() => setPhotos(photos.filter((_, j) => j !== idx))} className="absolute top-1 right-1 bg-black bg-opacity-60 text-white rounded-full w-6 h-6 flex items-center justify-center" aria-label="Retirer"><Close size={14} /></button>
                </div>
              ))}
              {photos.length < 5 && (
                <label className="h-24 border-2 border-dashed border-blue-300 rounded-xl flex flex-col items-center justify-center gap-1 text-blue-700 font-semibold text-xs cursor-pointer">
                  {envoi ? 'Envoi...' : (<><Camera size={22} /> Photo(s)</>)}
                  <input type="file" accept="image/*" multiple className="hidden" onChange={choisir} disabled={envoi} />
                </label>
              )}
            </div>
          </div>

          <button type="submit" disabled={busy || envoi} className="w-full bg-blue-700 text-white font-bold py-3 rounded-xl active:bg-blue-800 disabled:opacity-60">
            {busy ? 'Publication...' : 'Publier maintenant'}
          </button>
        </form>
      </main>
    </div>
  );
}
