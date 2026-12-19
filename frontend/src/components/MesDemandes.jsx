import React, { useState, useEffect, useCallback } from 'react';
import { appel, post, msg, fmtDate } from '../util';
import { ArrowLeft, Inbox, MapPin, Plus, Check } from '../icons';
import LecteurAudio from './LecteurAudio';
import Profil from './Profil';

const fmt = (n) => new Intl.NumberFormat('fr-FR').format(Math.round(Number(n) || 0)) + ' FCFA';

const ETATS = {
  attente: ['En attente de réponse', 'bg-gray-100 text-gray-700'],
  recu: ['Devis reçu', 'bg-yellow-100 text-yellow-800'],
  contact: ['Artisan en contact', 'bg-blue-100 text-blue-800'],
  accepte: ['Devis accepté', 'bg-green-100 text-green-800'],
  annule: ['Annulée', 'bg-gray-100 text-gray-500'],
};
const DEVIS = {
  envoye: ['À examiner', 'bg-yellow-100 text-yellow-800'],
  accepte: ['Accepté', 'bg-green-100 text-green-800'],
  refuse: ['Refusé', 'bg-red-100 text-red-800'],
};

function cle(statut, attente) {
  if (statut === 'annulee') return 'annule';
  if (statut === 'acceptee') return 'accepte';
  if (statut === 'repondu') return attente ? 'recu' : 'contact';
  return 'attente';
}

function Badge({ tab, k }) {
  const [label, cls] = tab[k] || [k, 'bg-gray-100 text-gray-700'];
  return <span className={`text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${cls}`}>{label}</span>;
}

export default function MesDemandes({ moiId, onClose, onNouvelle }) {
  const [liste, setListe] = useState(null);
  const [detail, setDetail] = useState(null);
  const [profilId, setProfilId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');

  const charger = useCallback(async () => {
    try { setListe(await appel('/api/mes-demandes')); } catch (e) { setErr(msg(e)); setListe((v) => v || []); }
  }, []);
  useEffect(() => { charger(); }, [charger]);

  const rafraichir = async (id) => setDetail(await appel(`/api/mes-demandes/${id}`));
  const ouvrir = async (id) => {
    setErr('');
    setInfo('');
    try { await rafraichir(id); } catch (e) { setErr(msg(e)); }
  };

  const decider = async (v, statut) => {
    const q = statut === 'accepte'
      ? 'Accepter ce devis ? Un chantier sera ouvert avec cet artisan.'
      : 'Refuser ce devis ? Ta demande redeviendra visible par les artisans.';
    if (busy || !window.confirm(q)) return;
    setBusy(true);
    setErr('');
    try {
      await post(`/api/devis/${v.id}/statut`, { statut }, 'PUT');
      setInfo(statut === 'accepte'
        ? `Devis accepté. Un chantier est ouvert avec ${v.artisan_nom}.`
        : 'Devis refusé. Ta demande est de nouveau visible par les artisans.');
      await rafraichir(detail.id);
      charger();
    } catch (e) { setErr(msg(e)); }
    setBusy(false);
  };

  const annuler = async () => {
    if (busy || !window.confirm('Annuler cette demande ?')) return;
    setBusy(true);
    setErr('');
    try {
      await post(`/api/mes-demandes/${detail.id}/annuler`, {}, 'PUT');
      setInfo('Demande annulée.');
      await rafraichir(detail.id);
      charger();
    } catch (e) { setErr(msg(e)); }
    setBusy(false);
  };

  if (profilId) return <Profil userId={profilId} moiId={moiId} onBack={() => setProfilId(null)} />;

  const retour = () => {
    setErr('');
    setInfo('');
    if (detail) { setDetail(null); charger(); } else onClose();
  };

  const attente = detail ? detail.devis.some((v) => v.statut === 'envoye') : false;
  const annulable = detail && (detail.statut === 'en_attente' || (detail.statut === 'repondu' && attente));

  return (
    <div className="min-h-screen bg-gray-50 font-sans">
      <header className="bg-blue-900 text-white px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={retour} className="px-2" aria-label="Retour"><ArrowLeft size={22} /></button>
        <h1 className="font-bold">{detail ? 'Ma demande' : 'Mes demandes'}</h1>
      </header>

      <main className="p-4 max-w-xl mx-auto pb-24 space-y-3">
        {err && <p className="text-sm text-red-600 font-medium">{err}</p>}
        {info && (
          <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg p-3 inline-flex items-start gap-2">
            <Check size={18} className="shrink-0 mt-0.5" /> {info}
          </p>
        )}

        {!detail && (
          <>
            <button onClick={onNouvelle} className="w-full bg-blue-700 text-white font-bold py-3 rounded-xl active:bg-blue-800 inline-flex items-center justify-center gap-2">
              <Plus size={18} /> Nouvelle demande
            </button>
            {liste === null && <p className="text-center text-gray-500 py-8">Chargement...</p>}
            {liste && !liste.length && !err && (
              <div className="text-center bg-white p-8 rounded-xl border border-gray-200 space-y-2">
                <Inbox size={36} className="mx-auto text-gray-400" />
                <p className="text-gray-500 font-medium">Tu n'as encore fait aucune demande.</p>
              </div>
            )}
            {liste && liste.map((d) => (
              <button key={d.id} onClick={() => ouvrir(d.id)} className="w-full bg-white border border-gray-200 rounded-xl p-3 text-left active:bg-gray-50 space-y-1">
                <div className="flex justify-between items-start gap-2">
                  <span className="font-bold text-gray-900">{d.titre}</span>
                  <Badge tab={ETATS} k={cle(d.statut, Number(d.devis_en_attente) > 0)} />
                </div>
                <p className="text-xs text-gray-500">{fmtDate(d.created_at)}{d.localisation ? ` · ${d.localisation}` : ''}</p>
                {d.description && <p className="text-sm text-gray-700 line-clamp-2">{d.description}</p>}
                {d.artisan_nom && <p className="text-xs text-gray-600">Artisan : {d.artisan_nom}</p>}
              </button>
            ))}
          </>
        )}

        {detail && (
          <>
            <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-2">
              <div className="flex justify-between items-start gap-2">
                <h2 className="font-bold text-gray-900">{detail.titre}</h2>
                <Badge tab={ETATS} k={cle(detail.statut, attente)} />
              </div>
              <p className="text-xs text-gray-500">Envoyée le {fmtDate(detail.created_at)}</p>
              {detail.localisation && <p className="text-sm text-gray-600 inline-flex items-center gap-1"><MapPin size={14} /> {detail.localisation}</p>}
              {detail.description && <p className="text-sm text-gray-700 whitespace-pre-line">{detail.description}</p>}
              <LecteurAudio url={detail.audio_url} />
              {detail.statut === 'en_attente' && <p className="text-sm text-gray-500">Aucun artisan n'a encore répondu.</p>}
              {detail.statut === 'repondu' && !attente && detail.artisan_nom && (
                <p className="text-sm text-gray-700">
                  <button onClick={() => setProfilId(detail.artisan_id)} className="font-semibold text-blue-700">{detail.artisan_nom}</button> a répondu et a ouvert le chantier. Il te contactera.
                </p>
              )}
            </div>

            {detail.devis.map((v) => (
              <div key={v.id} className="bg-white border border-gray-200 rounded-xl p-4 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs text-gray-500 font-semibold">{v.numero}</span>
                  <Badge tab={DEVIS} k={v.statut} />
                </div>
                <p className="text-sm">
                  Devis de <button onClick={() => setProfilId(v.artisan_id)} className="font-semibold text-blue-700">{v.artisan_nom}</button>
                  <span className="text-gray-500"> · {fmtDate(v.created_at)}</span>
                </p>
                <table className="w-full text-sm">
                  <tbody>
                    {v.lignes.map((l, i) => (
                      <tr key={i} className="border-b border-gray-100 align-top">
                        <td className="py-1.5 pr-2">
                          {l.designation}
                          <span className="block text-xs text-gray-500">{l.quantite}{l.unite ? ` ${l.unite}` : ''} x {fmt(l.prix_unitaire)}</span>
                        </td>
                        <td className="py-1.5 text-right whitespace-nowrap font-semibold">{fmt(l.montant)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="flex justify-between items-center pt-1">
                  <span className="font-bold">Total</span>
                  <span className="text-lg font-black text-gray-900">{fmt(v.total)}</span>
                </div>
                {v.statut === 'envoye' && (
                  <div className="flex gap-2 pt-1">
                    <button onClick={() => decider(v, 'refuse')} disabled={busy} className="flex-1 py-2.5 rounded-lg font-semibold border border-red-300 text-red-600 bg-white disabled:opacity-60">Refuser</button>
                    <button onClick={() => decider(v, 'accepte')} disabled={busy} className="flex-1 py-2.5 rounded-lg font-bold bg-green-600 text-white active:bg-green-700 disabled:opacity-60">Accepter</button>
                  </div>
                )}
              </div>
            ))}

            {annulable && (
              <button onClick={annuler} disabled={busy} className="w-full py-3 rounded-xl font-semibold text-red-600 border border-red-300 bg-white disabled:opacity-60">
                Annuler cette demande
              </button>
            )}
          </>
        )}
      </main>
    </div>
  );
}
