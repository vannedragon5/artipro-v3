/* global __BUILD_ID__ */
// Identifiant du build, injecté par vite.config.js à chaque compilation.
// Permet de vérifier quelle version de l'app tourne réellement sur l'appareil.
export const VERSION = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev';
