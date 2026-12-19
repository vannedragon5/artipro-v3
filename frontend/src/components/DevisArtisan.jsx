import React, { useState, useEffect, useCallback } from 'react';
import { appel, post, msg, vocabTerrain } from '../util';
import { ArrowLeft, Share, Printer } from '../icons';

const fmt = (n) => new Intl.NumberFormat('fr-FR').format(Math.round(Number(n) || 0)) + ' FCFA';
const num = (v) => parseFloat(String(v).replace(',', '.'));
const ligneVide = () => ({ designation: '', unite: '', quantite: '1', prix_unitaire: '' });
const STATUTS = {
  brouillon: ['Brouillon', 'bg-gray-100 text-gray-700'],
  envoye: ['Envoyé', 'bg-blue-100 text-blue-800'],
  accepte: ['Accepté', 'bg-green-100 text-green-800'],
  refuse: ['Refusé', 'bg-red-100 text-red-800'],
};

function Badge({ statut }) {
  const [label, cls] = STATUTS[statut] || [statut, 'bg-gray-100 text-gray-700'];
  return <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${cls}`}>{label}</span>;
}

export default function DevisArtisan({ user, defaultChantierId = null, initialDevisId = null, onClose }) {
  const v = vocabTerrain(user);
  const [vue, setVue] = useState('liste');
  const [liste, setListe] = useState([]);
  const [chantiers, setChantiers] = useState([]);
  const [chantierId, setChantierId] = useState(defaultChantierId ? String(defaultChantierId) : '');
  const [devis, setDevis] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [objet, setObjet] = useState('');
  const [clientNom, setClientNom] = useState('');
  const [lignes, setLignes] = useState([ligneVide()]);

  const charger = useCallback(async () => {
    setLoading(true);
    try {
      const [dvs, chs] = await Promise.all([
        appel('/api/devis'),
        user?.id ? appel(`/api/artisans/${user.id}/chantiers`).catch(() => []) : Promise.resolve([]),
      ]);
      setListe(dvs);
      setChantiers(chs);
    } catch (e) { setErr(msg(e)); }
    setLoading(false);
  }, [user?.id]);

  useEffect(() => { charger(); }, [charger]);

  const ouvrir = useCallback(async (id) => {
    setErr('');
    try { setDevis(await appel(`/api/devis/${id}`)); setVue('detail'); } catch (e) { setErr(msg(e)); }
  }, []);

  useEffect(() => {
    if (initialDevisId) {
      ouvrir(initialDevisId);
    } else if (defaultChantierId) {
      setVue('form');
    }
  }, [initialDevisId, defaultChantierId, ouvrir]);

  useEffect(() => {
    if (defaultChantierId && chantiers.length && !objet) {
      const c = chantiers.find((x) => String(x.id) === String(defaultChantierId));
      if (c) setObjet(`Devis - ${c.titre}`);
    }
  }, [defaultChantierId, chantiers, objet]);

  const total = lignes.reduce((s, l) => {
    const q = num(l.quantite), p = num(l.prix_unitaire);
    return s + (q > 0 && p >= 0 ? Math.round(q * p) : 0);
  }, 0);

  const majLigne = (i, k, v) => setLignes(lignes.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  const choisirChantier = (id) => {
    setChantierId(id);
    const c = chantiers.find((x) => String(x.id) === id);
    if (c && !objet.trim()) setObjet(c.titre);
  };

  const enregistrer = async (e) => {
    e.preventDefault();
    if (busy) return;
    const valides = lignes.filter((l) => l.designation.trim());
    if (!objet.trim()) return setErr("Indique l'objet du devis.");
    if (!valides.length) return setErr('Ajoute au moins une ligne.');
    for (const l of valides) {
      if (!(num(l.quantite) > 0) || !(num(l.prix_unitaire) >= 0)) return setErr(`Quantité ou prix invalide : ${l.designation}`);
    }
    setBusy(true);
    setErr('');
    try {
      const cree = await post('/api/devis', {
        objet: objet.trim(),
        client_nom: clientNom.trim() || null,
        ...(chantierId ? { chantier_id: Number(chantierId) } : {}),
        lignes: valides.map((l) => ({
          designation: l.designation.trim(), unite: l.unite.trim() || null,
          quantite: num(l.quantite), prix_unitaire: num(l.prix_unitaire),
        })),
      });
      setObjet(''); setClientNom(''); setLignes([ligneVide()]);
      await ouvrir(cree.id);
      charger();
    } catch (e2) { setErr(msg(e2)); }
    setBusy(false);
  };

  const marquerEnvoye = async () => {
    setBusy(true);
    setErr('');
    try {
      await post(`/api/devis/${devis.id}/statut`, { statut: 'envoye' }, 'PUT');
      await ouvrir(devis.id);
      charger();
    } catch (e) { setErr(msg(e)); }
    setBusy(false);
  };

  const partager = () => {
    const texte = [
      `Devis ${devis.numero} - ${devis.objet}`,
      ...devis.lignes.map((l) => `- ${l.designation} : ${l.quantite}${l.unite ? ' ' + l.unite : ''} x ${fmt(l.prix_unitaire)} = ${fmt(l.montant)}`),
      `Total : ${fmt(devis.total)}`,
      `${devis.artisan_nom}${devis.artisan_tel ? ' - ' + devis.artisan_tel : ''}`,
    ].join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(texte)}`, '_blank');
  };

  const retour = () => {
    setErr('');
    if (vue === 'liste' || (defaultChantierId && (vue === 'form' || initialDevisId))) onClose();
    else { setVue('liste'); setDevis(null); charger(); }
  };

  const inp = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base bg-white focus:outline-none focus:border-blue-600';

  return (
    <div className="min-h-screen bg-gray-50 font-sans">
      <header className="bg-slate-900 text-white px-4 py-3 flex items-center gap-3 sticky top-0 z-10 print:hidden">
        <button onClick={retour} className="px-2" aria-label="Retour"><ArrowLeft size={22} /></button>
        <h1 className="font-bold">{vue === 'form' ? 'Nouveau devis' : vue === 'detail' ? 'Devis' : 'Mes devis'}</h1>
      </header>

      <main className="p-4 max-w-xl mx-auto pb-24">
        {err && <p className="mb-3 text-sm text-red-600 font-medium print:hidden">{err}</p>}

        {vue === 'liste' && (
          <div className="space-y-3">
            <button onClick={() => { setErr(''); setVue('form'); }} className="w-full bg-blue-700 text-white font-bold py-3 rounded-xl active:bg-blue-800">+ Nouveau devis</button>
            {loading && <p className="text-center text-gray-500 py-6">Chargement...</p>}
            {!loading && !liste.length && <p className="text-center text-gray-500 py-6">Aucun devis pour le moment.</p>}
            {liste.map((d) => (
              <button key={d.id} onClick={() => ouvrir(d.id)} className="w-full bg-white border border-gray-200 rounded-xl p-3 text-left active:bg-gray-50">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-xs text-gray-500 font-semibold">{d.numero}</span>
                  <div className="flex items-center gap-1.5">
                    {d.chantier_titre && <span className="text-[11px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full font-semibold">{d.chantier_titre}</span>}
                    <Badge statut={d.statut} />
                  </div>
                </div>
                <p className="font-semibold text-gray-900 mt-1">{d.objet}</p>
                <div className="flex justify-between text-sm text-gray-600 mt-1">
                  <span>{d.client_nom || 'Travail individuel / Client non précisé'}</span>
                  <span className="font-bold text-gray-900">{fmt(d.total)}</span>
                </div>
              </button>
            ))}
          </div>
        )}

        {vue === 'form' && (
          <form onSubmit={enregistrer} className="space-y-3">
            {chantiers.length > 0 && (
              <label className="block text-sm font-semibold text-gray-700">Rattacher à {v.unProjet} (facultatif — sinon travail individuel)
                <select className={`${inp} mt-1`} value={chantierId} onChange={(e) => choisirChantier(e.target.value)}>
                  <option value="">Travail individuel ({v.aucunFem})</option>
                  {chantiers.map((c) => <option key={c.id} value={c.id}>{c.titre} ({c.statut === 'cloture' ? v.termineMin : 'en cours'})</option>)}
                </select>
              </label>
            )}
            <input className={inp} placeholder={`Objet (${v.docExemple})`} value={objet} onChange={(e) => setObjet(e.target.value)} />
            <input className={inp} placeholder="Nom du client (facultatif)" value={clientNom} onChange={(e) => setClientNom(e.target.value)} />

            <h2 className="font-bold text-gray-900 pt-2">Lignes de travaux</h2>
            {lignes.map((l, i) => (
              <div key={i} className="bg-white border border-gray-200 rounded-xl p-3 space-y-2">
                <input className={inp} placeholder="Désignation" value={l.designation} onChange={(e) => majLigne(i, 'designation', e.target.value)} />
                <div className="grid grid-cols-3 gap-2">
                  <input className={inp} placeholder="Unité" value={l.unite} onChange={(e) => majLigne(i, 'unite', e.target.value)} />
                  <input className={inp} inputMode="decimal" placeholder="Qté" value={l.quantite} onChange={(e) => majLigne(i, 'quantite', e.target.value)} />
                  <input className={inp} inputMode="decimal" placeholder="Prix unit." value={l.prix_unitaire} onChange={(e) => majLigne(i, 'prix_unitaire', e.target.value)} />
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-gray-600">
                    {num(l.quantite) > 0 && num(l.prix_unitaire) >= 0 ? fmt(Math.round(num(l.quantite) * num(l.prix_unitaire))) : ''}
                  </span>
                  {lignes.length > 1 && <button type="button" onClick={() => setLignes(lignes.filter((_, j) => j !== i))} className="text-red-600 font-semibold">Retirer</button>}
                </div>
              </div>
            ))}
            <button type="button" onClick={() => setLignes([...lignes, ligneVide()])} className="w-full border-2 border-dashed border-blue-300 text-blue-700 font-semibold py-2.5 rounded-xl">+ Ajouter une ligne</button>

            <div className="flex justify-between items-center bg-blue-50 rounded-xl px-4 py-3">
              <span className="font-semibold text-blue-900">Total</span>
              <span className="text-xl font-black text-blue-900">{fmt(total)}</span>
            </div>
            <button type="submit" disabled={busy} className="w-full bg-blue-700 text-white font-bold py-3 rounded-xl active:bg-blue-800 disabled:opacity-60">
              {busy ? 'Enregistrement...' : 'Enregistrer le devis'}
            </button>
          </form>
        )}

        {vue === 'detail' && devis && (
          <div className="space-y-4">
            <div className="bg-white border border-gray-200 rounded-xl p-4 print:border-0 print:p-0">
              <div className="flex justify-between items-start">
                <div>
                  <h2 className="text-xl font-black text-blue-900">DEVIS</h2>
                  <p className="text-sm text-gray-600">{devis.numero}</p>
                  <p className="text-sm text-gray-600">{new Date(devis.created_at).toLocaleDateString('fr-FR')}</p>
                </div>
                <Badge statut={devis.statut} />
              </div>
              {devis.chantier_titre && (
                <p className="mt-2 inline-block text-xs font-bold bg-slate-100 text-slate-700 px-2.5 py-1 rounded-full">
                  {v.Projet} : {devis.chantier_titre}
                </p>
              )}
              <div className="mt-3 text-sm">
                <p className="font-bold text-gray-900">{devis.artisan_nom}</p>
                {devis.artisan_tel && <p className="text-gray-600">Tél : {devis.artisan_tel}</p>}
                {devis.artisan_zone && <p className="text-gray-600">{devis.artisan_zone}</p>}
              </div>
              {devis.client_nom && <p className="mt-3 text-sm"><span className="text-gray-500">Client : </span><span className="font-semibold">{devis.client_nom}</span></p>}
              <p className="mt-2 font-semibold text-gray-900">{devis.objet}</p>

              <table className="w-full mt-3 text-sm">
                <thead>
                  <tr className="border-b border-gray-300 text-left text-gray-500">
                    <th className="py-1 font-semibold">Désignation</th>
                    <th className="py-1 font-semibold text-right">Qté</th>
                    <th className="py-1 font-semibold text-right">P.U.</th>
                    <th className="py-1 font-semibold text-right">Montant</th>
                  </tr>
                </thead>
                <tbody>
                  {devis.lignes.map((l, i) => (
                    <tr key={i} className="border-b border-gray-100 align-top">
                      <td className="py-1.5 pr-2">{l.designation}</td>
                      <td className="py-1.5 text-right whitespace-nowrap">{l.quantite}{l.unite ? ` ${l.unite}` : ''}</td>
                      <td className="py-1.5 text-right whitespace-nowrap">{fmt(l.prix_unitaire)}</td>
                      <td className="py-1.5 text-right whitespace-nowrap font-semibold">{fmt(l.montant)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex justify-between items-center mt-3 pt-2 border-t-2 border-gray-800">
                <span className="font-bold">TOTAL</span>
                <span className="text-lg font-black">{fmt(devis.total)}</span>
              </div>
            </div>

            <div className="space-y-2 print:hidden">
              {devis.statut === 'brouillon' && (
                <button onClick={marquerEnvoye} disabled={busy} className="w-full bg-blue-700 text-white font-bold py-3 rounded-xl active:bg-blue-800 disabled:opacity-60">Marquer comme envoyé</button>
              )}
              <button onClick={partager} className="w-full bg-green-600 text-white font-bold py-3 rounded-xl active:bg-green-700 inline-flex items-center justify-center gap-2"><Share size={18} /> Partager sur WhatsApp</button>
              <button onClick={() => window.print()} className="w-full bg-white border border-gray-300 text-gray-800 font-semibold py-3 rounded-xl active:bg-gray-100 inline-flex items-center justify-center gap-2"><Printer size={18} /> Imprimer / enregistrer en PDF</button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
