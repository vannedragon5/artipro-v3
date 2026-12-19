import React, { useEffect, useRef, useState } from 'react';
import { appel, post, msg, METIERS } from '../util';
import { ArrowLeft, Mic, Square, Check, Trash } from '../icons';
import PhoneInput from './PhoneInput';

const DUREE_MAX = 60;
const inp = 'w-full border border-gray-300 rounded-lg px-3 py-2.5 text-base bg-white focus:outline-none focus:border-blue-600';
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function ClientDemande({ onClose }) {
  const [etape, setEtape] = useState('form');
  const [enreg, setEnreg] = useState(false);
  const [duree, setDuree] = useState(0);
  const [blob, setBlob] = useState(null);
  const [apercu, setApercu] = useState('');
  const [form, setForm] = useState({ type_metier: '', description: '', telephone: '', localisation: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const recRef = useRef(null);
  const flux = useRef(null);
  const minuteur = useRef(null);
  const urlRef = useRef('');

  const couperFlux = () => {
    if (flux.current) flux.current.getTracks().forEach((t) => t.stop());
    flux.current = null;
    if (minuteur.current) clearInterval(minuteur.current);
    minuteur.current = null;
  };
  useEffect(() => () => {
    couperFlux();
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  const arreter = () => {
    if (recRef.current && recRef.current.state === 'recording') recRef.current.stop();
  };

  const demarrer = async () => {
    setErr('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      return setErr("L'enregistrement audio n'est pas disponible sur cet appareil. Décris ton besoin par écrit.");
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      flux.current = stream;
      const rec = new MediaRecorder(stream);
      const morceaux = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) morceaux.push(e.data); };
      rec.onstop = () => {
        const b = new Blob(morceaux, { type: rec.mimeType || 'audio/webm' });
        couperFlux();
        setEnreg(false);
        if (b.size === 0) return setErr('Aucun son enregistré. Réessaie.');
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = URL.createObjectURL(b);
        setApercu(urlRef.current);
        setBlob(b);
      };
      recRef.current = rec;
      rec.start();
      setDuree(0);
      setEnreg(true);
      let n = 0;
      minuteur.current = setInterval(() => {
        n += 1;
        setDuree(n);
        if (n >= DUREE_MAX) arreter();
      }, 1000);
    } catch {
      couperFlux();
      setErr("Accès au microphone refusé. Autorise-le dans les réglages du navigateur, ou décris ton besoin par écrit.");
    }
  };

  const supprimerVocal = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = '';
    setApercu('');
    setBlob(null);
    setDuree(0);
  };

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const envoyer = async (e) => {
    e.preventDefault();
    if (busy || enreg) return;
    if (!form.type_metier) return setErr('Choisis le métier recherché.');
    if (!blob && !form.description.trim()) return setErr('Décris ton besoin : message vocal ou texte.');
    if (!form.localisation.trim()) return setErr('Indique ta localisation.');
    setBusy(true);
    setErr('');
    try {
      let audioUrl = null;
      if (blob) {
        const fd = new FormData();
        fd.append('audio', blob, 'note');
        audioUrl = (await appel('/api/upload-audio', { method: 'POST', body: fd })).url;
      }
      await post('/api/demandes', {
        type_metier: form.type_metier,
        description: form.description.trim(),
        telephone: form.telephone.trim(),
        localisation: form.localisation.trim(),
        audio_url: audioUrl,
      });
      setEtape('succes');
    } catch (e2) { setErr(msg(e2)); }
    setBusy(false);
  };

  if (etape === 'succes') {
    return (
      <div className="min-h-screen bg-white font-sans flex flex-col items-center justify-center text-center p-6 space-y-4">
        <span className="w-20 h-20 bg-green-100 text-green-600 rounded-full flex items-center justify-center"><Check size={40} /></span>
        <h2 className="text-2xl font-black text-gray-900">Demande envoyée</h2>
        <p className="text-gray-600 max-w-sm">Les artisans peuvent maintenant la consulter. Tu seras contacté par un artisan sur le numéro indiqué (ou celui de ton compte).</p>
        <button onClick={onClose} className="w-full max-w-sm bg-blue-700 text-white font-bold py-3 rounded-xl active:bg-blue-800">Retour à l'accueil</button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 font-sans pb-10">
      <header className="bg-blue-900 text-white px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={onClose} className="px-2" aria-label="Retour"><ArrowLeft size={22} /></button>
        <h1 className="font-bold">Nouvelle demande</h1>
      </header>

      <main className="p-4 max-w-xl mx-auto">
        <form onSubmit={envoyer} className="space-y-4">
          {err && <p className="text-sm text-red-600 font-medium">{err}</p>}

          <div className="bg-white border border-gray-200 rounded-xl p-4 text-center space-y-3">
            <h2 className="font-bold text-gray-900">Explique ton besoin à voix haute</h2>
            <button type="button" onClick={enreg ? arreter : demarrer}
              className={`w-24 h-24 rounded-full mx-auto flex items-center justify-center text-white shadow-lg ${enreg ? 'bg-red-500 animate-pulse' : 'bg-blue-600 active:bg-blue-700'}`}
              aria-label={enreg ? "Arrêter l'enregistrement" : "Démarrer l'enregistrement"}>
              {enreg ? <Square size={36} /> : <Mic size={36} />}
            </button>
            <p className="text-sm font-semibold text-gray-600">
              {enreg ? `Enregistrement... ${mmss(duree)} / ${mmss(DUREE_MAX)}` : apercu ? `Message enregistré (${mmss(duree)})` : 'Touche pour enregistrer (60 s maximum)'}
            </p>
            {apercu && !enreg && (
              <div className="space-y-2">
                <audio src={apercu} controls className="w-full h-10" />
                <button type="button" onClick={supprimerVocal} className="inline-flex items-center gap-1 text-sm text-red-600 font-semibold">
                  <Trash size={15} /> Supprimer le message
                </button>
              </div>
            )}
          </div>

          <label className="block text-sm font-semibold text-gray-700">Ou décris-le par écrit ({form.description.length}/2000)
            <textarea className={`${inp} mt-1`} rows={4} maxLength={2000} placeholder="Ex : je veux construire un mur de clôture de 20 mètres" value={form.description} onChange={set('description')} />
          </label>

          <label className="block text-sm font-semibold text-gray-700">Métier recherché
            <select className={`${inp} mt-1`} value={form.type_metier} onChange={set('type_metier')}>
              <option value="">Choisir un métier...</option>
              {METIERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>

          <label className="block text-sm font-semibold text-gray-700">Localisation
            <input className={`${inp} mt-1`} placeholder="Ex : Abomey-Calavi, Zogbadjè" value={form.localisation} onChange={set('localisation')} />
          </label>

          <label className="block text-sm font-semibold text-gray-700">Numéro WhatsApp (facultatif)
            <div className="mt-1">
              <PhoneInput
                value={form.telephone}
                onChange={(val) => setForm((cur) => ({ ...cur, telephone: val }))}
                placeholder="Par défaut : le numéro de ton compte"
              />
            </div>
          </label>

          <button type="submit" disabled={busy || enreg} className="w-full bg-blue-700 text-white font-bold py-3.5 rounded-xl active:bg-blue-800 disabled:opacity-60">
            {busy ? 'Envoi...' : 'Envoyer ma demande'}
          </button>
        </form>
      </main>
    </div>
  );
}
