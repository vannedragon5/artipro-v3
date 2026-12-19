import React, { useState, useEffect, useCallback } from 'react';
import { appel, post, msg, fmtDate, vocabTerrain } from '../util';
import { ArrowLeft, Plus, Share, Printer } from '../icons';

const fmt = (n) => new Intl.NumberFormat('fr-FR').format(Math.round(Number(n) || 0)) + ' FCFA';
const num = (v) => parseFloat(String(v).replace(',', '.'));
const ligneVide = () => ({ designation: '', unite: '', quantite: '1', prix_unitaire: '' });
const inp = 'w-full border border-gray-300 rounded-lg px-3 py-2.5 text-base bg-white focus:outline-none focus:border-blue-600';

function etat(f) {
  if (f.statut === 'payee') return ['Payée', 'bg-green-100 text-green-800'];
  if (Number(f.deja_paye) > 0) return ['Acompte reçu', 'bg-yellow-100 text-yellow-800'];
  return ['À payer', 'bg-blue-100 text-blue-800'];
}

function Badge({ f }) {
  const [label, cls] = etat(f);
  return <span className={`text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${cls}`}>{label}</span>;
}

export default function Factures({ role, user, defaultChantierId = null, initialFactureId = null, onClose }) {
  const v = vocabTerrain(user);
  const artisan = role === 'artisan';
  const [vue, setVue] = useState('liste');
  const [liste, setListe] = useState([]);
  const [fact, setFact] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const [chantiers, setChantiers] = useState([]);
  const [devisListe, setDevisListe] = useState([]);
  const [chantierId, setChantierId] = useState(defaultChantierId ? String(defaultChantierId) : '');
  const [devisId, setDevisId] = useState('');
  const [objet, setObjet] = useState('');
  const [clientNom, setClientNom] = useState('');
  const [lignes, setLignes] = useState([ligneVide()]);
  const [acompte, setAcompte] = useState('');
  const [paiement, setPaiement] = useState('');

  const charger = useCallback(async () => {
    setLoading(true);
    try { setListe(await appel('/api/factures')); } catch (e) { setErr(msg(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { charger(); }, [charger]);

  const ouvrir = useCallback(async (id) => {
    setErr('');
    try {
      const f = await appel(`/api/factures/${id}`);
      setFact(f);
      setPaiement(String(f.deja_paye));
      setVue('detail');
    } catch (e) { setErr(msg(e)); }
  }, []);

  const ouvrirForm = useCallback(async () => {
    setErr('');
    setVue('form');
    try {
      const [c, d] = await Promise.all([appel(`/api/artisans/${user.id}/chantiers`), appel('/api/devis')]);
      setChantiers(c);
      setDevisListe(d);
    } catch (e) { setErr(msg(e)); }
  }, [user.id]);

  useEffect(() => {
    if (initialFactureId) ouvrir(initialFactureId);
    else if (defaultChantierId && artisan) ouvrirForm();
  }, [initialFactureId, defaultChantierId, artisan, ouvrir, ouvrirForm]);

  const choisirChantier = (id) => {
    setChantierId(id);
    const c = chantiers.find((x) => String(x.id) === id);
    if (c && !objet.trim()) setObjet(c.titre);
  };

  const choisirDevis = async (id) => {
    setDevisId(id);
    if (!id) return;
    setErr('');
    try {
      const d = await appel(`/api/devis/${id}`);
      setObjet(d.objet);
      if (d.client_nom) setClientNom(d.client_nom);
      setLignes(d.lignes.map((l) => ({
        designation: l.designation, unite: l.unite || '',
        quantite: String(l.quantite), prix_unitaire: String(l.prix_unitaire),
      })));
    } catch (e) { setErr(msg(e)); }
  };

  const valides = lignes.filter((l) => l.designation.trim());
  const total = valides.reduce((s, l) => {
    const q = num(l.quantite), p = num(l.prix_unitaire);
    return s + (q > 0 && p >= 0 ? Math.round(q * p) : 0);
  }, 0);
  const ac = num(acompte) || 0;

  const majLigne = (i, k, v) => setLignes(lignes.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  const enregistrer = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!objet.trim()) return setErr("Indique l'objet de la facture.");
    if (!valides.length) return setErr('Ajoute au moins une ligne.');
    for (const l of valides) {
      if (!(num(l.quantite) > 0) || !(num(l.prix_unitaire) >= 0)) return setErr(`Quantité ou prix invalide : ${l.designation}`);
    }
    if (ac < 0 || ac > total) return setErr('Le montant déjà payé doit être compris entre 0 et le total.');
    setBusy(true);
    setErr('');
    try {
      const cree = await post('/api/factures', {
        objet: objet.trim(),
        client_nom: clientNom.trim() || null,
        deja_paye: ac,
        ...(chantierId ? { chantier_id: Number(chantierId) } : {}),
        ...(devisId ? { devis_id: Number(devisId) } : {}),
        lignes: valides.map((l) => ({
          designation: l.designation.trim(), unite: l.unite.trim() || null,
          quantite: num(l.quantite), prix_unitaire: num(l.prix_unitaire),
        })),
      });
      setObjet(''); setClientNom(''); setLignes([ligneVide()]); setAcompte(''); setChantierId(''); setDevisId('');
      await ouvrir(cree.id);
      charger();
    } catch (e2) { setErr(msg(e2)); }
    setBusy(false);
  };

  const enregistrerPaiement = async () => {
    const v = num(paiement) || 0;
    if (v < 0 || v > fact.total) return setErr('Le montant déjà payé doit être compris entre 0 et le total.');
    setBusy(true);
    setErr('');
    try {
      const f = await post(`/api/factures/${fact.id}/paiement`, { deja_paye: v }, 'PUT');
      setFact(f);
      setPaiement(String(f.deja_paye));
      charger();
    } catch (e) { setErr(msg(e)); }
    setBusy(false);
  };

  const partager = () => {
    const texte = [
      `${fact.titre_document} ${fact.numero} - ${fact.objet}`,
      ...fact.lignes.map((l) => `- ${l.designation} : ${l.quantite}${l.unite ? ' ' + l.unite : ''} x ${fmt(l.prix_unitaire)} = ${fmt(l.montant)}`),
      `Total : ${fmt(fact.total)}`,
      `Déjà payé : ${fmt(fact.deja_paye)}`,
      `Reste à payer : ${fmt(fact.reste)}`,
      fact.mention,
      `${fact.artisan_nom}${fact.artisan_tel ? ' - ' + fact.artisan_tel : ''}`,
    ].join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(texte)}`, '_blank');
  };

  const retour = () => {
    setErr('');
    if (vue === 'liste' || (defaultChantierId && (vue === 'form' || initialFactureId))) onClose();
    else { setVue('liste'); setFact(null); charger(); }
  };

  return (
    <div className="min-h-screen bg-gray-50 font-sans">
      <header className="bg-blue-900 text-white px-4 py-3 flex items-center gap-3 sticky top-0 z-10 print:hidden">
        <button onClick={retour} className="px-2" aria-label="Retour"><ArrowLeft size={22} /></button>
        <h1 className="font-bold">{vue === 'form' ? 'Nouvelle facture' : vue === 'detail' ? 'Facture' : artisan ? 'Mes factures' : 'Factures reçues'}</h1>
      </header>

      <main className="p-4 max-w-xl mx-auto pb-24">
        {err && <p className="mb-3 text-sm text-red-600 font-medium print:hidden">{err}</p>}

        {vue === 'liste' && (
          <div className="space-y-3">
            {artisan && (
              <button onClick={ouvrirForm} className="w-full bg-blue-700 text-white font-bold py-3 rounded-xl active:bg-blue-800 inline-flex items-center justify-center gap-2">
                <Plus size={18} /> Nouvelle facture
              </button>
            )}
            {loading && <p className="text-center text-gray-500 py-6">Chargement...</p>}
            {!loading && !liste.length && (
              <p className="text-center text-gray-500 py-6">
                {artisan ? 'Aucune facture pour le moment.' : "Tu n'as reçu aucune facture pour le moment."}
              </p>
            )}
            {liste.map((f) => (
              <button key={f.id} onClick={() => ouvrir(f.id)} className="w-full bg-white border border-gray-200 rounded-xl p-3 text-left active:bg-gray-50">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-xs text-gray-500 font-semibold">{f.numero}</span>
                  <div className="flex items-center gap-1.5">
                    {f.chantier_titre && <span className="text-[11px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full font-semibold">{f.chantier_titre}</span>}
                    <Badge f={f} />
                  </div>
                </div>
                <p className="font-semibold text-gray-900 mt-1">{f.objet}</p>
                <div className="flex justify-between text-sm text-gray-600 mt-1">
                  <span>{f.client_nom || 'Client non précisé'}</span>
                  <span className="font-bold text-gray-900">{fmt(f.total)}</span>
                </div>
              </button>
            ))}
          </div>
        )}

        {vue === 'form' && (
          <form onSubmit={enregistrer} className="space-y-3">
            <label className="block text-sm font-semibold text-gray-700">Rattacher à {v.unProjet} (facultatif)
              <select className={`${inp} mt-1`} value={chantierId} onChange={(e) => choisirChantier(e.target.value)}>
                <option value="">Travail individuel ({v.aucunFem})</option>
                {chantiers.map((c) => <option key={c.id} value={c.id}>{c.titre} ({c.statut === 'cloture' ? v.termineMin : 'en cours'})</option>)}
              </select>
            </label>
            <label className="block text-sm font-semibold text-gray-700">Partir d'un devis (facultatif)
              <select className={`${inp} mt-1`} value={devisId} onChange={(e) => choisirDevis(e.target.value)}>
                <option value="">Aucun devis</option>
                {devisListe.map((d) => <option key={d.id} value={d.id}>{d.numero} - {d.objet}</option>)}
              </select>
            </label>

            <input className={inp} placeholder={`Objet (${v.docExemple})`} value={objet} onChange={(e) => setObjet(e.target.value)} />
            <input className={inp} placeholder="Nom du client (facultatif)" value={clientNom} onChange={(e) => setClientNom(e.target.value)} />

            <h2 className="font-bold text-gray-900 pt-2">Lignes</h2>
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
            <button type="button" onClick={() => setLignes([...lignes, ligneVide()])} className="w-full border-2 border-dashed border-blue-300 text-blue-700 font-semibold py-2.5 rounded-xl">+ Ajouter une ligne</button>

            <label className="block text-sm font-semibold text-gray-700">Montant déjà payé par le client (acompte)
              <input className={`${inp} mt-1`} inputMode="decimal" placeholder="0" value={acompte} onChange={(e) => setAcompte(e.target.value)} />
            </label>

            <div className="bg-blue-50 rounded-xl px-4 py-3 space-y-1 text-sm">
              <div className="flex justify-between"><span className="font-semibold text-blue-900">Total</span><span className="font-black text-blue-900">{fmt(total)}</span></div>
              <div className="flex justify-between text-blue-900"><span>Déjà payé</span><span>{fmt(ac)}</span></div>
              <div className="flex justify-between text-blue-900 font-bold"><span>Reste à payer</span><span>{fmt(total - ac)}</span></div>
            </div>

            <button type="submit" disabled={busy} className="w-full bg-blue-700 text-white font-bold py-3 rounded-xl active:bg-blue-800 disabled:opacity-60">
              {busy ? 'Enregistrement...' : 'Créer la facture'}
            </button>
          </form>
        )}

        {vue === 'detail' && fact && (
          <div className="space-y-4">
            <div className="bg-white border border-gray-200 rounded-xl p-4 print:border-0 print:p-0">
              <div className="flex justify-between items-start">
                <div>
                  <h2 className="text-xl font-black text-blue-900 uppercase">{fact.titre_document}</h2>
                  <p className="text-sm text-gray-600">{fact.numero}</p>
                  <p className="text-sm text-gray-600">{fmtDate(fact.created_at)}</p>
                </div>
                <Badge f={fact} />
              </div>
              <div className="mt-3 text-sm">
                <p className="font-bold text-gray-900">{fact.artisan_nom}</p>
                {fact.artisan_tel && <p className="text-gray-600">Tél : {fact.artisan_tel}</p>}
                {fact.artisan_zone && <p className="text-gray-600">{fact.artisan_zone}</p>}
              </div>
              {fact.client_nom && <p className="mt-3 text-sm"><span className="text-gray-500">Client : </span><span className="font-semibold">{fact.client_nom}</span></p>}
              <p className="mt-2 font-semibold text-gray-900">{fact.objet}</p>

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
                  {fact.lignes.map((l, i) => (
                    <tr key={i} className="border-b border-gray-100 align-top">
                      <td className="py-1.5 pr-2">{l.designation}</td>
                      <td className="py-1.5 text-right whitespace-nowrap">{l.quantite}{l.unite ? ` ${l.unite}` : ''}</td>
                      <td className="py-1.5 text-right whitespace-nowrap">{fmt(l.prix_unitaire)}</td>
                      <td className="py-1.5 text-right whitespace-nowrap font-semibold">{fmt(l.montant)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-3 pt-2 border-t-2 border-gray-800 space-y-1 text-sm">
                <div className="flex justify-between items-center"><span className="font-bold">TOTAL</span><span className="text-lg font-black">{fmt(fact.total)}</span></div>
                <div className="flex justify-between text-gray-700"><span>Déjà payé</span><span>{fmt(fact.deja_paye)}</span></div>
                <div className="flex justify-between font-bold"><span>Reste à payer</span><span>{fmt(fact.reste)}</span></div>
              </div>

              <p className="mt-4 text-xs italic text-gray-700 border border-gray-300 rounded-lg p-2">{fact.mention}</p>
            </div>

            <div className="space-y-3 print:hidden">
              {artisan && (
                <div className="bg-white border border-gray-200 rounded-xl p-3 space-y-2">
                  <label className="block text-sm font-semibold text-gray-700">Montant déjà payé par le client
                    <input className={`${inp} mt-1`} inputMode="decimal" value={paiement} onChange={(e) => setPaiement(e.target.value)} />
                  </label>
                  <button onClick={enregistrerPaiement} disabled={busy} className="w-full bg-blue-700 text-white font-bold py-2.5 rounded-lg active:bg-blue-800 disabled:opacity-60">
                    Enregistrer le paiement
                  </button>
                </div>
              )}
              <button onClick={partager} className="w-full bg-green-600 text-white font-bold py-3 rounded-xl active:bg-green-700 inline-flex items-center justify-center gap-2">
                <Share size={18} /> Partager sur WhatsApp
              </button>
              <button onClick={() => window.print()} className="w-full bg-white border border-gray-300 text-gray-800 font-semibold py-3 rounded-xl active:bg-gray-100 inline-flex items-center justify-center gap-2">
                <Printer size={18} /> Imprimer / enregistrer en PDF
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
