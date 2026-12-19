import React, { useState, useRef } from 'react';
import { imgUrl } from '../util';
import { Close, ChevronLeft, ChevronRight, Picture } from '../icons';

function Vignette({ src, className, onClick }) {
  const [ko, setKo] = useState(false);
  if (ko) {
    return <div className={`${className} bg-gray-100 text-gray-400 flex items-center justify-center`}><Picture size={28} /></div>;
  }
  return <img src={imgUrl(src)} alt="" loading="lazy" onClick={onClick} onError={() => setKo(true)} className={className} />;
}

export function Lightbox({ photos, debut, onClose }) {
  const [i, setI] = useState(debut);
  const n = photos.length;
  const nav = 'absolute top-1/2 -translate-y-1/2 text-white bg-black bg-opacity-50 rounded-full p-2';
  return (
    <div className="fixed inset-0 z-[60] bg-black flex items-center justify-center" onClick={onClose}>
      <img src={imgUrl(photos[i])} alt="" className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
      <button onClick={onClose} className="absolute top-4 right-4 text-white bg-black bg-opacity-50 rounded-full p-2" aria-label="Fermer"><Close size={22} /></button>
      {n > 1 && (
        <>
          <button onClick={(e) => { e.stopPropagation(); setI((i + n - 1) % n); }} className={`${nav} left-3`} aria-label="Précédente"><ChevronLeft size={22} /></button>
          <button onClick={(e) => { e.stopPropagation(); setI((i + 1) % n); }} className={`${nav} right-3`} aria-label="Suivante"><ChevronRight size={22} /></button>
          <span className="absolute bottom-6 left-1/2 -translate-x-1/2 text-white text-sm font-semibold bg-black bg-opacity-50 px-3 py-1 rounded-full">{i + 1}/{n}</span>
        </>
      )}
    </div>
  );
}

export function Carrousel({ photos }) {
  const [idx, setIdx] = useState(0);
  const [ouvert, setOuvert] = useState(null);
  const ref = useRef(null);
  const n = photos.length;
  if (!n) return null;

  const surScroll = () => {
    const el = ref.current;
    if (!el || n < 2) return;
    setIdx(Math.min(n - 1, Math.max(0, Math.round(el.scrollLeft / (el.scrollWidth / n)))));
  };

  return (
    <div className="relative">
      {n === 1 ? (
        <Vignette src={photos[0]} onClick={() => setOuvert(0)} className="w-full h-56 object-cover" />
      ) : (
        <div ref={ref} onScroll={surScroll} className="flex gap-2 overflow-x-auto snap-x snap-mandatory px-3 py-1" style={{ scrollbarWidth: 'none' }}>
          {photos.map((p, i) => (
            <Vignette key={`${p}-${i}`} src={p} onClick={() => setOuvert(i)} className="snap-center shrink-0 w-[85%] h-56 object-cover rounded-lg" />
          ))}
        </div>
      )}
      {n > 1 && <span className="absolute bottom-3 right-4 bg-black bg-opacity-60 text-white text-xs font-semibold px-2 py-0.5 rounded-full">{idx + 1}/{n}</span>}
      {ouvert !== null && <Lightbox photos={photos} debut={ouvert} onClose={() => setOuvert(null)} />}
    </div>
  );
}
