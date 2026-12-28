/**
 * Retire l'écran d'attente HTML (voir layout.tsx), mais jamais avant
 * DUREE_MIN ms d'affichage : il doit pouvoir se lire. Sortie en fondu.
 * Appelé quand l'accueil est monté ; sans effet si déjà lancé.
 */
const DUREE_MIN = 2000;
const FONDU = 600;

export function retirerEcranAttente(): void {
    if (typeof document === 'undefined') return;
    const w = window as unknown as { __bootDebut?: number; __bootRetire?: boolean };
    const racine = document.documentElement;
    if (w.__bootRetire || racine.classList.contains('app-ready')) return;
    w.__bootRetire = true;
    const ecoule = performance.now() - (w.__bootDebut ?? 0);
    setTimeout(() => {
        racine.classList.add('app-boot-out');
        setTimeout(() => racine.classList.add('app-ready'), FONDU);
    }, Math.max(0, DUREE_MIN - ecoule));
}
