import React, { useState, useRef, useEffect } from 'react';

export const PAYS_INDICATIFS = [
  { code: '+229', nom: 'Bénin', flag: '🇧🇯' },
  { code: '+228', nom: 'Togo', flag: '🇹🇬' },
  { code: '+225', nom: "Côte d'Ivoire", flag: '🇨🇮' },
  { code: '+221', nom: 'Sénégal', flag: '🇸🇳' },
  { code: '+226', nom: 'Burkina Faso', flag: '🇧🇫' },
  { code: '+223', nom: 'Mali', flag: '🇲🇱' },
  { code: '+227', nom: 'Niger', flag: '🇳🇪' },
  { code: '+224', nom: 'Guinée', flag: '🇬🇳' },
  { code: '+237', nom: 'Cameroun', flag: '🇨🇲' },
  { code: '+241', nom: 'Gabon', flag: '🇬🇦' },
  { code: '+242', nom: 'Congo', flag: '🇨🇬' },
  { code: '+243', nom: 'RD Congo', flag: '🇨🇩' },
  { code: '+234', nom: 'Nigeria', flag: '🇳🇬' },
  { code: '+233', nom: 'Ghana', flag: '🇬🇭' },
  { code: '+212', nom: 'Maroc', flag: '🇲🇦' },
  { code: '+213', nom: 'Algérie', flag: '🇩🇿' },
  { code: '+216', nom: 'Tunisie', flag: '🇹🇳' },
  { code: '+222', nom: 'Mauritanie', flag: '🇲🇷' },
  { code: '+235', nom: 'Tchad', flag: '🇹🇩' },
  { code: '+236', nom: 'Centrafrique', flag: '🇨🇫' },
  { code: '+261', nom: 'Madagascar', flag: '🇲🇬' },
  { code: '+33', nom: 'France', flag: '🇫🇷' },
  { code: '+32', nom: 'Belgique', flag: '🇧🇪' },
  { code: '+41', nom: 'Suisse', flag: '🇨🇭' },
  { code: '+1', nom: 'Canada / USA', flag: '🇨🇦' },
];

const digits = (v) => String(v || '').replace(/\D/g, '');

function formatCode(raw) {
  const d = digits(raw).slice(0, 4);
  return d ? `+${d}` : '+';
}

function combinePhone(code, localRaw) {
  const c = digits(code);
  const trimmed = String(localRaw || '').trim();
  const n = digits(trimmed);
  if (!n) return '';
  if (trimmed.startsWith('+')) {
    return n;
  }
  if (trimmed.startsWith('00')) {
    return n.slice(2);
  }
  if (c && n.startsWith(c) && n.length >= c.length + 8 && n.length <= 15) {
    return n;
  }
  return c + n;
}

export default function PhoneInput({
  value,
  onChange,
  required = false,
  placeholder = '01 90 11 22 33',
  className = '',
  defaultCode = '+229',
}) {
  const [code, setCode] = useState(defaultCode);
  const [local, setLocal] = useState('');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const boxRef = useRef(null);

  useEffect(() => {
    if (!value) {
      setLocal('');
    }
  }, [value]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const matchPays = PAYS_INDICATIFS.find((p) => p.code === code);

  const handleCodeChange = (e) => {
    const nextCode = formatCode(e.target.value);
    setCode(nextCode);
    onChange(combinePhone(nextCode, local));
  };

  const handleLocalChange = (e) => {
    const raw = e.target.value;
    if (raw.trim().startsWith('+')) {
      const all = digits(raw);
      const found = PAYS_INDICATIFS.slice()
        .sort((a, b) => b.code.length - a.code.length)
        .find((p) => all.startsWith(digits(p.code)));
      if (found) {
        const rest = all.slice(digits(found.code).length);
        setCode(found.code);
        setLocal(rest);
        onChange(combinePhone(found.code, rest));
        return;
      }
    }
    setLocal(raw);
    onChange(combinePhone(code, raw));
  };

  const choisirPays = (p) => {
    setCode(p.code);
    setOpen(false);
    setSearch('');
    onChange(combinePhone(p.code, local));
  };

  const q = search.trim().toLowerCase();
  const filtres = PAYS_INDICATIFS.filter(
    (p) => !q || p.nom.toLowerCase().includes(q) || p.code.includes(q.replace(/^\+?/, '')),
  );

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      <div className="flex items-stretch border border-gray-300 rounded-xl bg-white focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-100 overflow-hidden">
        <div className="flex items-center bg-gray-50 border-r border-gray-200 pl-2.5 pr-1 shrink-0">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="flex items-center gap-1 py-2 text-base select-none"
            title="Choisir un pays"
            aria-label="Choisir l'indicatif pays"
          >
            <span className="text-lg leading-none">{matchPays ? matchPays.flag : '🌍'}</span>
          </button>
          <input
            type="tel"
            inputMode="tel"
            aria-label="Indicatif pays"
            value={code}
            onChange={handleCodeChange}
            onFocus={(e) => e.target.select()}
            className="w-14 bg-transparent py-3 pl-1 text-sm font-bold text-gray-800 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="p-1 text-gray-400 hover:text-gray-700"
            aria-label="Ouvrir la liste des pays"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
        </div>

        <input
          type="tel"
          inputMode="numeric"
          placeholder={placeholder}
          value={local}
          onChange={handleLocalChange}
          required={required}
          className="flex-1 min-w-0 px-3 py-3 text-base bg-transparent focus:outline-none"
        />
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-1 bg-white border border-gray-200 rounded-2xl shadow-xl z-50 overflow-hidden">
          <div className="p-2 border-b border-gray-100 bg-gray-50">
            <input
              type="text"
              placeholder="Rechercher pays ou indicatif (ex : Togo, 228)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoFocus
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-600"
            />
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-gray-50">
            {filtres.length === 0 && (
              <p className="text-xs text-gray-500 p-3 text-center">
                Aucun pays trouvé — tu peux saisir directement l'indicatif dans le champ (ex : +229).
              </p>
            )}
            {filtres.map((p) => (
              <button
                key={`${p.code}-${p.nom}`}
                type="button"
                onClick={() => choisirPays(p)}
                className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between text-sm hover:bg-blue-50 ${
                  p.code === code ? 'bg-blue-50/70 font-bold text-blue-900' : 'text-gray-800'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span className="text-lg leading-none">{p.flag}</span>
                  <span>{p.nom}</span>
                </span>
                <span className="font-mono text-xs font-bold text-gray-500">{p.code}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
