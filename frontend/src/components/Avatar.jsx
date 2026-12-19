import React from 'react';
import { imgUrl } from '../util';

// Avatar utilisateur : photo de profil si elle existe, sinon initiales.
export default function Avatar({ user, size = 40, carre = false, className = '' }) {
  const nom = String(user?.nom || '?').trim();
  const photo = user?.photo_url;
  // Rayon intérieur = rayon du cadre parent (16px) - padding (4px) quand l'avatar
  // est posé dans un conteneur blanc p-1, sinon les coins débordent du cadre.
  const forme = carre ? 'rounded-xl' : 'rounded-full';
  const style = { width: size, height: size };

  if (photo) {
    return (
      <img
        src={imgUrl(photo)}
        alt={nom}
        style={style}
        className={`${forme} object-cover shrink-0 shadow-sm bg-gray-100 ${className}`}
      />
    );
  }
  return (
    <span
      style={{ ...style, fontSize: Math.max(10, Math.round(size * 0.32)) }}
      className={`${forme} bg-gradient-to-br from-blue-900 to-blue-700 text-white flex items-center justify-center font-black shrink-0 shadow-sm ${className}`}
    >
      {nom.slice(0, 2).toUpperCase()}
    </span>
  );
}
