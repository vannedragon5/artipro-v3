import React, { useState, useEffect } from 'react';
import {
  getInstallPrompt,
  clearInstallPrompt,
  subscribeInstallPrompt,
  isStandaloneMode,
  isIOS,
} from '../pwa';
import { Close } from '../icons';

const KEY_NEVER = 'artipro_pwa_never';

export default function InstallPrompt() {
  const [visible, setVisible] = useState(() => {
    if (isStandaloneMode()) return false;
    try {
      return localStorage.getItem(KEY_NEVER) !== '1';
    } catch {
      return true;
    }
  });
  const [hasNativePrompt, setHasNativePrompt] = useState(() => Boolean(getInstallPrompt()));
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    return subscribeInstallPrompt((avail) => {
      setHasNativePrompt(avail);
      if (!avail && isStandaloneMode()) setVisible(false);
    });
  }, []);

  if (!visible || isStandaloneMode()) return null;

  const nePlusAfficher = () => {
    try {
      localStorage.setItem(KEY_NEVER, '1');
    } catch { /* ignore */ }
    setVisible(false);
  };

  const installer = async () => {
    const prompt = getInstallPrompt();
    if (prompt) {
      try {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        clearInstallPrompt();
        if (choice && choice.outcome === 'accepted') {
          setVisible(false);
        }
      } catch {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <div className="fixed top-16 left-3 right-3 z-40 max-w-xl mx-auto animate-fade-in">
      <div className="bg-slate-900 text-white border border-amber-400/40 rounded-2xl p-3.5 shadow-2xl space-y-2.5">
        <div className="flex items-start gap-3">
          <img
            src="/icon-192.png"
            alt="ArtiPro"
            className="w-11 h-11 rounded-xl shrink-0 border border-white/15"
          />
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <p className="font-extrabold text-sm text-white">Installer l'application ArtiPro</p>
              <button
                type="button"
                onClick={() => setVisible(false)}
                className="text-slate-400 hover:text-white p-1 -mr-1 -mt-1"
                aria-label="Fermer pour cette session"
              >
                <Close size={16} />
              </button>
            </div>
            <p className="text-xs text-blue-200 leading-snug mt-0.5">
              Accède directement à tes chantiers, checklists et devis depuis ton écran d'accueil.
            </p>
          </div>
        </div>

        {showGuide && (
          <div className="bg-slate-800/90 border border-white/10 rounded-xl p-2.5 text-xs text-slate-200 space-y-1">
            {isIOS() ? (
              <p>
                Sur iPhone/iPad (Safari) : touche le bouton <strong className="text-amber-300">Partager</strong> en bas de l'écran, puis choisis <strong className="text-amber-300">« Sur l'écran d'accueil »</strong>.
              </p>
            ) : (
              <p>
                Ouvre le menu de ton navigateur (<strong className="text-amber-300">⋮</strong> en haut à droite) et appuie sur <strong className="text-amber-300">« Installer l'application »</strong> ou <strong className="text-amber-300">« Ajouter à l'écran d'accueil »</strong>.
              </p>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={installer}
            className="flex-1 bg-amber-400 text-slate-950 font-extrabold text-xs py-2.5 px-3 rounded-xl active:scale-[0.98] transition-transform"
          >
            {hasNativePrompt ? "Installer l'appli" : 'Installer maintenant'}
          </button>
          <button
            type="button"
            onClick={nePlusAfficher}
            className="px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-white/10"
          >
            Ne plus afficher
          </button>
        </div>
      </div>
    </div>
  );
}
