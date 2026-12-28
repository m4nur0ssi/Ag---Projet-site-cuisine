/**
 * Le mouvement du site, en UN endroit.
 *
 * Avant : une vingtaine de réglages de ressort différents, éparpillés dans les
 * écrans. Un volet, une carte et un bouton ne réagissaient pas pareil. Désormais
 * trois réglages seulement, à utiliser partout où Framer Motion anime :
 *
 *   • RESSORT_RAPIDE   — retour au toucher, petits éléments (pastille, cœur).
 *   • RESSORT_STANDARD — changements d'écran, listes, cartes.
 *   • RESSORT_AMPLE    — feuilles et fiches qui s'ouvrent.
 *
 * Les durées CSS correspondantes sont dans src/app/globals.css (--dur-*).
 */
import type { Transition } from 'framer-motion';

export const RESSORT_RAPIDE: Transition = { type: 'spring', stiffness: 500, damping: 34 };
export const RESSORT_STANDARD: Transition = { type: 'spring', stiffness: 360, damping: 30 };
export const RESSORT_AMPLE: Transition = { type: 'spring', stiffness: 300, damping: 30 };

/** Retour au toucher, le même partout. */
export const APPUI = { scale: 0.96 };

/**
 * Origine d'une ouverture de fiche : la vignette touchée dans une rangée.
 * La fiche s'en sert pour que la photo grandisse DEPUIS cette vignette.
 * Consommée une seule fois, à l'ouverture de la bonne recette.
 */
export const origine: { id?: string; rect?: DOMRect } = {};

// Toute carte qui porte `data-recipe-id` (rangées, grilles) note sa vignette au toucher,
// avant que la fiche ne s'ouvre. Écoute en phase de capture : passe avant les clics des écrans.
if (typeof window !== 'undefined' && !(window as unknown as { __origineEcoute?: boolean }).__origineEcoute) {
    (window as unknown as { __origineEcoute?: boolean }).__origineEcoute = true;
    document.addEventListener('click', (e) => {
        const cible = e.target as HTMLElement | null;
        const carte = cible?.closest?.('[data-recipe-id]') as HTMLElement | null;
        if (!carte) return;
        const image = carte.querySelector('img') as HTMLElement | null;
        origine.id = carte.getAttribute('data-recipe-id') || undefined;
        origine.rect = (image ?? carte).getBoundingClientRect();
    }, true);
}
