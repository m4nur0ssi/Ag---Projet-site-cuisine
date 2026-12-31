/**
 * Retire l'écran d'attente HTML (voir layout.tsx).
 *
 * Trois conditions, toutes requises :
 *  1. au moins DUREE_MIN ms depuis le DÉBUT du chargement de la page (pas depuis
 *     l'affichage de l'écran) : la marque se lit, mais on ne rallonge pas ;
 *  2. l'accueil est monté (c'est l'appelant qui nous lance) ;
 *  3. les photos de ce qu'on voit sont chargées — sinon on passerait d'une marque
 *     à des cadres noirs. Plafonné à ATTENTE_PHOTOS_MAX : une photo lente ne doit
 *     pas garder l'écran indéfiniment.
 *
 * Sortie en fondu. Sans effet si déjà lancé.
 */
const DUREE_MIN = 2500;
const ATTENTE_PHOTOS_MAX = 2000;
const FONDU = 600;
const PAUSE_APRES_ANIM = 150;
// Filet : jamais plus de 9 s, quoi qu'il arrive (page cachée, script absent).
const PLAFOND = 9000;

/** Les photos visibles à l'écran (hors écran d'attente) existent et sont arrivées. */
function photosPretes(): boolean {
    const visibles = Array.from(document.images).filter((img) => {
        if (img.closest('#app-boot')) return false;
        const r = img.getBoundingClientRect();
        return r.width > 40 && r.height > 40 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
    });
    return visibles.length > 0 && visibles.every((img) => img.complete && img.naturalWidth > 0);
}

export function retirerEcranAttente(): void {
    if (typeof document === 'undefined') return;
    const w = window as unknown as { __bootRetire?: boolean };
    const racine = document.documentElement;
    if (w.__bootRetire || racine.classList.contains('app-ready')) return;
    w.__bootRetire = true;
    const montee = performance.now();
    const attendre = () => {
        const maintenant = performance.now();
        // L'animation du titre puis le cadre doré (script de layout.tsx) vont jusqu'au bout, plus une courte pause.
        // Si la page est encore cachée, elle n'a pas démarré : on attend qu'elle soit visible.
        const finAnim = (w as unknown as { __bootAnimFin?: number }).__bootAnimFin;
        const animFinie = maintenant >= PLAFOND || (!document.hidden && (finAnim === undefined || maintenant >= finAnim + PAUSE_APRES_ANIM));
        const dureeAtteinte = maintenant >= DUREE_MIN && animFinie;
        const photosOk = photosPretes() || maintenant - montee >= ATTENTE_PHOTOS_MAX;
        if (dureeAtteinte && photosOk) {
            racine.classList.add('app-boot-out');
            // La couleur de la barre redevient celle du téléphone (clair/sombre) : elle est noire pendant l'attente.
            try {
                const m = document.querySelector('meta[name="theme-color"]');
                if (m) m.setAttribute('content', window.matchMedia('(prefers-color-scheme: light)').matches ? '#f5f5f7' : '#000000');
            } catch { /* sans effet */ }
            setTimeout(() => racine.classList.add('app-ready'), FONDU);
        } else {
            setTimeout(attendre, 100);
        }
    };
    attendre();
}
