import React, { useState, useEffect, useCallback } from 'react';
import { appel, post, msg, fmtDate } from '../util';
import { ArrowLeft, Inbox, MapPin, Phone, Plus, Check } from '../icons';
import LecteurAudio from './LecteurAudio';

const fmt = (n) => new Intl.NumberFormat('fr-FR').format(Math.round(Number(n) || 0)) + ' FCFA';
const num = (v) => parseFloat(String(v).replace(',', '.'));
const ligneVide = () => ({ designation: '', unite: '', quantite: '1', prix_unitaire: '' });
const inp = 'w-full border border-gray-300 rounded-lg px-3 py-2.5 text-base bg-white focus:outline-none focus:border-blue-600';

export default function DevisInverse({ artisanId, onClose, onSuccess }) {
  const [demandes, setDemandes] = useState(null);
  const [choisie, setChoisie] = useState(null);
  const [lignes, setLignes] = useState([ligneVide()]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [fait, setFait] = useState(null);

  const charger = useCallback(async () => {
    try { setDemandes(await appel('/api/demandes')); } catch (e) { setErr(msg(e)); setDemandes((v) => v || []); }
  }, []);
  useEffect(() => { charger(); }, [charger]);

  const valides = lignes.filter((l) => l.designation.trim());
  const total = valides.reduce((s, l) => {
    const q = num(l.quantite), p = num(l.prix_unitaire);
    return s + (q > 0 && p >= 0 ? Math.round(q * p) : 0);
  }, 0);
  const majLigne = (i, k, v) => setLignes(lignes.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  const envoyer = async (avecDevis) => {
    if (busy) return;
    let corps = {};
    if (avecDevis) {
      if (!valides.length) return setErr('Ajoute au moins une ligne à ton devis.');
      for (const l of valides) {
        if (!(num(l.quantite) > 0) || !(num(l.prix_unitaire) >= 0)) return setErr(`Quantité ou prix invalide : ${l.designation}`);
      }
      corps = {
        lignes: valides.map((l) => ({
          designation: l.designation.trim(), unite: l.unite.trim() || null,
          quantite: num(l.quantite), prix_unitaire: num(l.prix_unitaire),
        })),
      };
    } else if (!window.confirm('Répondre sans devis ? Le chantier sera créé, mais aucun prix ne sera transmis au client.')) {
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const r = await post(`/api/artisans/${artisanId}/demandes/${choisie.id}/repondre`, corps);
      setFait({ devis: r.devis, titre: choisie.titre });
      setChoisie(null);
      setLignes([ligneVide()]);
      charger();
    } catch (e) {
      setErr(msg(e));
      charger();
    }
    setBusy(false);
  };

  const retour = () => {
    setErr('');
    if (choisie) { setChoisie(null); setLignes([ligneVide()]); }
    else if (fait) setFait(null);
    else onClose();
  };

  return (
    <div className="min-h-screen bg-gray-50 font-sans">
      <header className="bg-blue-900 text-white px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={retour} className="px-2" aria-label="Retour"><ArrowLeft size={22} /></button>
        <h1 className="font-bold">{choisie ? 'Répondre à la demande' : 'Demandes de clients'}</h1>
      </header>

      <main className="p-4 max-w-xl mx-auto pb-24">
        {err && <p className="mb-3 text-sm text-red-600 font-medium">{err}</p>}

        {fait && (
          <div className="bg-white border border-gray-200 rounded-xl p-6 text-center space-y-3">
            <span className="inline-flex w-12 h-12 rounded-full bg-green-100 text-green-700 items-center justify-center"><Check size={26} /></span>
            <h2 className="font-bold text-gray-900">Réponse envoyée</h2>
            <p className="text-sm text-gray-600">
              {fait.devis ? `Le chantier « ${fait.titre} » s'ouvrira dès que le client aura accepté ton devis.` : `Un chantier « ${fait.titre} » a été créé.`}
              {fait.devis ? ` Ton devis ${fait.devis.numero} (${fmt(fait.devis.total)}) est enregistré dans « Mes devis ».` : ' Aucun devis n\'a été joint.'}
            </p>
            <button onClick={onSuccess} className="w-full bg-blue-700 text-white font-bold py-3 rounded-xl active:bg-blue-800">Voir mes chantiers</button>
            <button onClick={() => setFait(null)} className="w-full text-blue-700 font-semibold py-2">Retour aux demandes</button>
          </div>
        )}

        {!fait && !choisie && (
          <div className="space-y-3">
            <p className="text-sm text-gray-500">Clients qui cherchent un artisan. Réponds avec un devis chiffré.</p>
            {demandes === null && <p className="text-center text-gray-500 py-8">Chargement...</p>}
            {demandes && !demandes.length && !err && (
              <div className="text-center bg-white p-8 rounded-xl border border-gray-200 space-y-2">
                <Inbox size={36} className="mx-auto text-gray-400" />
                <p className="text-gray-500 font-medium">Aucune nouvelle demande pour le moment.</p>
              </div>
            )}
            {demandes && demandes.map((d) => (
              <div key={d.id} className="bg-white border border-gray-200 rounded-xl p-4 space-y-2">
                <div className="flex justify-between items-start gap-2">
                  <h3 className="font-bold text-gray-900">{d.titre}</h3>
                  <span className="text-xs text-gray-500 whitespace-nowrap">{fmtDate(d.created_at)}</span>
                </div>
                {(d.description || !d.audio_url) && <p className="text-sm text-gray-700 whitespace-pre-line">{d.description || "Le client n'a pas laissé de description."}</p>}
                <LecteurAudio url={d.audio_url} />
                {d.localisation && <p className="text-sm text-gray-600 inline-flex items-center gap-1"><MapPin size={14} /> {d.localisation}</p>}
                <div className="text-sm text-gray-600 flex items-center justify-between gap-2">
                  <span>Client : {d.client_nom || 'Anonyme'}</span>
                  {d.client_tel && (
                    <a href={`tel:${d.client_tel}`} className="inline-flex items-center gap-1 text-blue-700 font-semibold"><Phone size={14} /> {d.client_tel}</a>
                  )}
                </div>
                <button onClick={() => { setErr(''); setChoisie(d); }} className="w-full bg-blue-700 text-white font-bold py-2.5 rounded-lg active:bg-blue-800">
                  Répondre avec un devis
                </button>
              </div>
            ))}
          </div>
        )}

        {!fait && choisie && (
          <div className="space-y-3">
            <div className="bg-white border border-gray-200 rounded-xl p-3">
              <p className="font-bold text-gray-900">{choisie.titre}</p>
              {(choisie.description || !choisie.audio_url) && <p className="text-sm text-gray-700 mt-1 whitespace-pre-line">{choisie.description || "Pas de description."}</p>}
              <div className="mt-2"><LecteurAudio url={choisie.audio_url} /></div>
            </div>

            <h2 className="font-bold text-gray-900 pt-1">Ton devis</h2>
            {lignes.map((l, i) => (
              <div key={i} className="bg-white border border-gray-200 rounded-xl p-3 space-y-2">
                <input className={inp} placeholder="Désignation" value={l.designation} onChange={(e) => majLigne(i, 'designation', e.target.value)} />
                <div className="grid grid-cols-3 gap-2">
                  <input className={inp} placeholder="Unité" value={l.unite} onChange={(e) => majLigne(i, 'unite', e.target.value)} />
                  <input className={inp} inputMode="decimal" placeholder="Qté" value={l.quantite} onChange={(e) => majLigne(i, 'quantite', e.target.value)} />
                  <input className={inp} inputMode="decimal" placeholder="Prix unit." value={l.prix_unitaire} onChange={(e) => majLigne(i, 'prix_unitaire', e.target.value)} />
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-gray-600">{num(l.quantite) > 0 && num(l.prix_unitaire) >= 0 ? fmt(Math.round(num(l.quantite) * num(l.prix_unitaire))) : ''}</span>
                  {lignes.length > 1 && <button type="button" onClick={() => setLignes(lignes.filter((_, j) => j !== i))} className="text-red-600 font-semibold">Retirer</button>}
                </div>
              </div>
            ))}
            <button type="button" onClick={() => setLignes([...lignes, ligneVide()])} className="w-full border-2 border-dashed border-blue-300 text-blue-700 font-semibold py-2.5 rounded-xl inline-flex items-center justify-center gap-1.5">
              <Plus size={16} /> Ajouter une ligne
            </button>

            <div className="flex justify-between items-center bg-blue-50 rounded-xl px-4 py-3">
              <span className="font-semibold text-blue-900">Total</span>
              <span className="text-xl font-black text-blue-900">{fmt(total)}</span>
            </div>

            <button onClick={() => envoyer(true)} disabled={busy} className="w-full bg-blue-700 text-white font-bold py-3 rounded-xl active:bg-blue-800 disabled:opacity-60">
              {busy ? 'Envoi...' : 'Envoyer mon devis'}
            </button>
            <button onClick={() => envoyer(false)} disabled={busy} className="w-full text-gray-600 font-semibold py-2 disabled:opacity-60">
              Répondre sans devis
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
