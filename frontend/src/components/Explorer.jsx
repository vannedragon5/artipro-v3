import React, { useState, useEffect } from 'react';
import { appel, msg, labelMetier } from '../util';
import { Etoiles, Check } from '../icons';

export default function Explorer({ onOpenProfil }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) { setRes([]); setErr(''); setLoading(false); return undefined; }
    let annule = false;
    setLoading(true);
    const h = setTimeout(async () => {
      try {
        const d = await appel(`/api/users/search?q=${encodeURIComponent(t)}`);
        if (!annule) { setRes(d); setErr(''); }
      } catch (e) { if (!annule) setErr(msg(e)); }
      if (!annule) setLoading(false);
    }, 400);
    return () => { annule = true; clearTimeout(h); };
  }, [q]);

  return (
    <div className="p-4 space-y-3 max-w-xl mx-auto">
      <input
        className="w-full border border-gray-300 rounded-xl px-4 py-3 text-base focus:outline-none focus:border-blue-600"
        placeholder="Rechercher un artisan ou un fournisseur"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <p className="text-xs text-gray-500">Cherche par nom, métier ou zone (2 lettres minimum).</p>
      {err && <p className="text-sm text-red-600 font-medium">{err}</p>}
      {loading && <p className="text-center text-gray-500 py-4">Recherche...</p>}
      {!loading && q.trim().length >= 2 && !res.length && !err && <p className="text-center text-gray-500 py-4">Aucun résultat.</p>}
      {res.map((u) => (
        <button key={u.id} onClick={() => onOpenProfil(u.id)} className="w-full bg-white border border-gray-200 rounded-xl p-3 text-left flex items-center gap-3 active:bg-gray-50">
          <div className="w-12 h-12 shrink-0 rounded-full bg-blue-100 text-blue-900 flex items-center justify-center font-black">
            {(u.nom || '?').slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-gray-900 truncate">{u.nom}{u.est_verifie && <Check size={14} className="inline ml-1 text-green-600" />}</p>
            <p className="text-sm text-gray-600 truncate">
              {u.role_personnalise || (u.role === 'fournisseur' ? 'Fournisseur' : u.role === 'technicien' ? `Technicien · ${labelMetier(u.type_metier)}` : labelMetier(u.type_metier) || 'Artisan')}
              {u.zone_intervention ? ` · ${u.zone_intervention}` : ''}
            </p>
            {(u.role === 'artisan' || u.role === 'technicien') && <Etoiles n={u.etoiles} size={14} />}
          </div>
        </button>
      ))}
    </div>
  );
}
