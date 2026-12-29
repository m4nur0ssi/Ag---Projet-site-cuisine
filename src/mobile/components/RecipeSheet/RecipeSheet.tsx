'use client';
import { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { flushSync } from 'react-dom';
import { motion, AnimatePresence, useMotionValue, animate } from 'framer-motion';
import { Recipe } from '@/mobile/types';
import Portal from '@/mobile/components/Portal';
import styles from './RecipeSheet.module.css';
import { estRetourInterne } from '@/mobile/screens/tv/retour';
import RecipeDetails from '@/mobile/components/RecipeDetails/RecipeDetails';
import { demarrerDiagnosticAnimations } from '@/mobile/lib/diag-animations';
import { chargerVideos, completer, detailsPrets } from '@/mobile/data/videos-embed';

interface RecipeSheetProps {
    recipe: Recipe;
    isOpen: boolean;
    onClose: () => void;
    allRecipes?: Recipe[];
    recipeIndex?: number;
    onAddToPlanner?: (recipe: Recipe) => void;
    /**
     * Flèches ‹ › visibles AUSSI sur téléphone. Ouverte depuis la recherche,
     * la fiche fait défiler toute la sélection : le balayage seul ne se devine
     * pas, les flèches le disent.
     */
    fleches?: boolean;
    /** Rectangle de l'affiche d'où la fiche s'ouvre : elle s'en déploie (sinon, glissement). */
    origine?: { x: number; y: number; w: number; h: number } | null;
}

/** Ouverture « déployée » : la fiche part du cadre de l'affiche et s'étend à tout l'écran. */
function cadreDe(o: { x: number; y: number; w: number; h: number }) {
    const W = window.innerWidth, H = window.innerHeight;
    return `inset(${o.y}px ${Math.max(0, W - o.x - o.w)}px ${Math.max(0, H - o.y - o.h)}px ${o.x}px round 16px)`;
}
const PLEIN = 'inset(0px 0px 0px 0px round 0px)';

/** Au-delà, une rangée de points déborde de l'écran : on affiche « 3 / 42 ». */
const MAX_POINTS = 15;

// Distance au-delà de laquelle un glissement lent ferme la fiche. Un geste
// rapide n'a pas à l'atteindre : la vitesse suffit (voir handleTouchEnd).
const DISMISS_Y = 120;
const DISMISS_V = 600;
const SWIPE_THRESHOLD = 0.25; 
const SWIPE_VELOCITY = 400;

export default function RecipeSheet({ recipe, isOpen, onClose, allRecipes, recipeIndex = 0, onAddToPlanner, fleches = false, origine = null }: RecipeSheetProps) {
    // Ouverture depuis une affiche : une fois seulement, à la première apparition.
    const [deploiement] = useState(() => (origine && typeof window !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? cadreDe(origine) : null));
    // Le zoom se pose depuis le centre de la photo touchée : la fiche « sort » de l'image.
    const centre = origine ? `${Math.round(origine.x + origine.w / 2)}px ${Math.round(origine.y + origine.h / 2)}px` : '50% 50%';
    const baseRecipes = useMemo(() => allRecipes && allRecipes.length > 0 ? allRecipes : [recipe], [allRecipes, recipe]);
    const [recipes, setRecipes] = useState(baseRecipes);
    const [currentIdx, setCurrentIdx] = useState(recipeIndex);
    const sheetRef = useRef<HTMLDivElement>(null);
    // Resync quand on ouvre une nouvelle fiche (props changent).
    useEffect(() => { setRecipes(baseRecipes.map(completer)); }, [baseRecipes]);
    /*
     * La sélection BOUCLE : après la dernière recette, la suivante est la première ; avant
     * la première, la dernière. Il faut au moins trois recettes (avec deux, la précédente
     * et la suivante seraient la même fiche).
     */
    const boucle = recipes.length >= 3;
    const voisin = (i: number, ecart: number) => boucle ? (((i + ecart) % recipes.length) + recipes.length) % recipes.length : i + ecart;

    /*
     * Rendre à la recette ses étapes, ses ingrédients et sa VIDÉO.
     *
     * L'accueil ne transporte plus ces trois-là — ils pèsent les trois quarts du
     * catalogue et ne servent qu'ici. Ils reviennent d'un module chargé à part.
     * C'était à l'appelant de les recoller, et un seul le faisait : la fiche
     * ouverte depuis le planificateur, la recherche, les favoris ou la barre du
     * bas arrivait sans `videoHtml`, donc SANS L'ONGLET VIDÉO.
     *
     * On le fait donc ici, une bonne fois : plus personne ne peut l'oublier.
     */
    useEffect(() => {
        if (!isOpen || detailsPrets()) return;
        let vivant = true;
        chargerVideos().then(() => {
            if (vivant) setRecipes((liste) => liste.map(completer));
        });
        return () => { vivant = false; };
    }, [isOpen, baseRecipes]);
    const [shouldRender, setShouldRender] = useState(isOpen);

    /*
     * Au bureau, la fiche s'arrête PILE sous la rangée note / calories, comme
     * partout ailleurs sur le site. À hauteur fixe (92 % de l'écran), elle
     * coupait la rangée en deux sur certaines recettes. La mesure se fait sur
     * le contenu réel, et se répète le temps que la photo et les polices
     * s'installent. Sur téléphone, rien ne change : la fiche reste pleine.
     */
    const [hauteur, setHauteur] = useState<number | null>(null);
    useEffect(() => {
        if (!isOpen || typeof window === 'undefined'
            || !window.matchMedia('(min-width: 1024px)').matches) { setHauteur(null); return; }
        const mesurer = () => {
            const zone = scrollRefs.current[currentIdx];
            /* Cette fiche-ci range le prix, la note et les calories dans un
               cadre sous les trois durées : c'est le BAS de la bande entière
               qui marque la fin, pas la seule ligne des durées. */
            const rangee = (zone?.querySelector('[class*="metaContent"]')
                || zone?.querySelector('[class*="metaStrip"]')) as HTMLElement | null;
            if (!zone || !rangee) return;
            const bas = rangee.getBoundingClientRect().bottom
                - zone.getBoundingClientRect().top + zone.scrollTop + 16;
            const plafond = window.innerHeight * 0.96;
            const cible = Math.round(Math.max(420, Math.min(plafond, bas + (onAddToPlanner ? 88 : 0))));
            setHauteur((v) => (v === cible ? v : cible));
        };
        mesurer();
        const battement = setInterval(mesurer, 140);
        const fin = setTimeout(() => clearInterval(battement), 2200);
        window.addEventListener('resize', mesurer);
        return () => {
            clearInterval(battement);
            clearTimeout(fin);
            window.removeEventListener('resize', mesurer);
        };
    }, [isOpen, currentIdx, recipes, onAddToPlanner]);
    /**
     * Les recettes déjà construites, par identifiant.
     *
     * Une carte montée ne se démonte JAMAIS tant que la fiche est ouverte : la
     * remonter rejouerait ses animations d'entrée — le fondu des onglets, le
     * compteur de votes — et un balayage enchaîné retomberait dessus en pleine
     * apparition. Seule une carte encore inconnue attend une frame avant de se
     * construire, pour ne pas se bâtir dans le même bloc synchrone que la fin de
     * l'animation.
     */
    const [montees, setMontees] = useState<string[]>([]);

    const scrollYRef = useRef(0);
    const containerRef = useRef<HTMLDivElement>(null);
    /** La piste horizontale : on lui écrit sa transformation à la main au changement de recette. */
    const trackRef = useRef<HTMLDivElement | null>(null);
    const scrollRefs = useRef<Record<number, HTMLDivElement | null>>({});

    // MotionValues
    const y = useMotionValue(0);
    const x = useMotionValue(0); // Offset relatif au centre (0 = centré sur currentIdx)
    /*
     * Teintes des fiches. Chaque fiche a un halo coloré (lu dans sa photo) qui s'arrête net
     * à son bord : côte à côte pendant le glissé, deux halos de couleurs différentes faisaient
     * un trait vertical. On relève la teinte de chaque fiche montée, puis une bande continue
     * (voir plus bas) passe d'une teinte à l'autre, tandis que les halos se fondent sur leurs
     * bords. Résultat : un dégradé de couleurs d'une recette à l'autre, sans trait.
     */
    const [teintes, setTeintes] = useState<Record<string, string>>({});
    // Pendant le glissé, les halos de chaque fiche sont éteints : leur bord, coupé à la limite
    // de la fiche, faisait un trait. Seule la bande continue reste, et elle n'a pas de bord.
    const [glisse, setGlisse] = useState(false);
    useEffect(() => x.on('change', (v) => { const g = Math.abs(v) > 0.5; setGlisse((p) => (p === g ? p : g)); }), [x]);

    // Relève la teinte (déjà lue dans la photo par la fiche) de chaque fiche montée.
    useEffect(() => {
        if (!isOpen) return;
        const lire = () => {
            const piste = trackRef.current;
            if (!piste) return;
            const trouvees: Record<string, string> = {};
            piste.querySelectorAll<HTMLElement>('[data-slot-id]').forEach((slot) => {
                const page = slot.querySelector<HTMLElement>('[style*="dynamic-accent-rgb"]');
                const rgb = page ? getComputedStyle(page).getPropertyValue('--dynamic-accent-rgb').trim() : '';
                if (rgb) trouvees[slot.dataset.slotId as string] = rgb;
            });
            setTeintes((prev) => {
                const diff = Object.keys(trouvees).some((k) => prev[k] !== trouvees[k]);
                return diff ? { ...prev, ...trouvees } : prev;
            });
        };
        lire();
        const t = [120, 400, 1000, 2000].map((ms) => setTimeout(lire, ms));
        return () => t.forEach(clearTimeout);
    }, [isOpen, currentIdx, montees]);

    // Gesture tracking
    const touchStartX = useRef(0);
    const touchStartY = useRef(0);
    const touchLastX = useRef(0);
    const touchLastY = useRef(0);
    const touchLastT = useRef(0);
    /** Vitesse verticale du doigt en px/ms, sur les dernières millisecondes. */
    const vitesseY = useRef(0);
    const gestureType = useRef<'none' | 'horizontal' | 'vertical'>('none');
    const ignorerGeste = useRef(false);
    const isDraggingY = useRef(false);
    const isDraggingX = useRef(false);

    useEffect(() => {
        setCurrentIdx(recipeIndex);
    }, [recipeIndex, recipe]);

    // Clic sur une recette similaire → l'ouvrir DANS le sheet (même UX), pas une navigation.
    useEffect(() => {
        if (!isOpen) return;
        const onOpenRecipe = (e: Event) => {
            const r = (e as CustomEvent).detail;
            if (!r) return;
            const idx = recipes.findIndex(x => String(x.id) === String(r.id));
            if (idx >= 0) {
                setCurrentIdx(idx);
            } else {
                setRecipes(prev => [...prev, r]);
                setCurrentIdx(recipes.length);
            }
            x.jump(0);
            y.set(0);
            requestAnimationFrame(() => {
                Object.values(scrollRefs.current).forEach(el => { if (el) el.scrollTop = 0; });
            });
        };
        window.addEventListener('openRecipe', onOpenRecipe);
        return () => window.removeEventListener('openRecipe', onOpenRecipe);
    }, [isOpen, recipes, x, y]);

    // Safety cleanup on unmount — ensures body is never left locked
    useEffect(() => {
        return () => { delete document.body.dataset.fiche; };
    }, []);

    // Scroll lock and History State — only depends on isOpen
    useEffect(() => {
        if (isOpen) {
            setShouldRender(true);
            y.set(0);
            x.set(0);
            scrollYRef.current = window.scrollY;
            /*
             * Derrière la fiche, on voit TOUJOURS le haut du site.
             *
             * Le verrou figeait la page là où le doigt l'avait laissée : ouvrir
             * une recette depuis le héros montrait la signature et le nombre de
             * recettes, l'ouvrir depuis le bas de l'accueil montrait un bout de
             * rangée quelconque. La fiche flottait donc sur un fond différent à
             * chaque fois, alors que c'est un décor : il doit être le même.
             *
             * `scrollYRef` garde la vraie position pour la rendre à la fermeture
             * — on revient exactement là où on avait cliqué.
             */
            /*
             * Plus de verrou `position: fixed` sur le corps.
             *
             * Une page qui ne défile plus fait réafficher à Safari sa barre
             * d'outils du bas en entier : à l'ouverture d'une fiche, la barre du
             * menu remontait au-dessus d'elle au lieu de rester tout en bas, là où
             * elle est sur l'accueil. Le corps reste donc défilable ; le fond, lui,
             * ne bouge pas parce que le voile avale les gestes (`touch-action:
             * none`) et que la fiche ne les rend pas au corps (`overscroll-behavior`).
             * La page reste où elle était : plus de saut en haut, plus de retour.
             */
            document.body.dataset.fiche = 'ouverte';

            // Push a temporary state to handle "Back" button/swipe
            if (!onAddToPlanner) window.history.pushState({ modal: 'recipe' }, '');

            const handlePopState = () => {
                /*
                 * Un calque posé PAR-DESSUS la fiche (le volet « Ajouter au
                 * planificateur ») rend son entrée d'historique en se fermant.
                 * Le `popstate` qui en résulte ne nous concerne pas : sans ce
                 * garde-fou, fermer ce volet refermait la fiche avec lui, et la
                 * pile perdait une entrée à chaque fois.
                 */
                if (estRetourInterne()) return;
                onClose();
            };

            // Fermeture forcée depuis l'extérieur (ex. clic Accueil dans la barre du bas)
            const handleForceClose = () => onClose();

            if (!onAddToPlanner) window.addEventListener('popstate', handlePopState);
            window.addEventListener('magic-close-sheet', handleForceClose);
            return () => {
                window.removeEventListener('popstate', handlePopState);
                window.removeEventListener('magic-close-sheet', handleForceClose);
                delete document.body.dataset.fiche;
            };
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    const handleAnimationComplete = () => { if (!isOpen) setShouldRender(false); };

    // Relevé embarqué : inerte sans `?diag=anim` dans l'adresse.
    useEffect(() => { if (isOpen) demarrerDiagnosticAnimations(); }, [isOpen]);

    /*
     * Les voisines rejoignent la liste juste après la carte demandée. Deux
     * déclencheurs : la frame suivante, et un minuteur de secours — dans un
     * onglet en arrière-plan, requestAnimationFrame est gelé, et sans ce filet
     * les cartes voisines ne se monteraient jamais.
     */
    useEffect(() => {
        if (!isOpen) { setMontees([]); return; }
        const monter = () => setMontees((deja) => {
            const voulues = [voisin(currentIdx, -1), currentIdx, voisin(currentIdx, 1)]
                .map((i) => recipes[i]?.id)
                .filter(Boolean)
                .map(String);
            const manquantes = voulues.filter((id) => !deja.includes(id));
            return manquantes.length ? [...deja, ...manquantes] : deja;
        });
        const frame = requestAnimationFrame(monter);
        const secours = setTimeout(monter, 120);
        return () => { cancelAnimationFrame(frame); clearTimeout(secours); };
    }, [isOpen, currentIdx, recipes, onAddToPlanner]);

    /**
     * Sortie de la fiche.
     *
     * La durée n'est plus fixe : elle se déduit de la vitesse du doigt et de ce
     * qu'il reste à parcourir. Un geste franc rendait la main en 400 ms — le
     * temps que la fiche descende à sa propre allure, sans rapport avec celle du
     * poignet. On garde la même courbe, on la parcourt au rythme du geste, entre
     * 130 et 260 ms.
     */
    const dismiss = useCallback((vitesse = 0) => {
        if (navigator.vibrate) navigator.vibrate(30);
        const reste = window.innerHeight + 100 - y.get();
        // vitesse en px/ms ; on plafonne pour ne pas obtenir d'animation nulle.
        const duree = Math.min(0.26, Math.max(0.13, reste / Math.max(vitesse, 1.2) / 1000));
        animate(y, window.innerHeight + 100, {
            type: 'tween', ease: [0.32, 0.72, 0, 1], duration: duree, onComplete: onClose,
        });
    }, [y, onClose]);

    const snapBack = useCallback(() => {
        animate(y, 0, { type: 'tween', ease: [0.32, 0.72, 0, 1], duration: 0.3 });
        animate(x, 0, { type: 'tween', ease: [0.32, 0.72, 0, 1], duration: 0.3 });
    }, [x, y]);

    const goToIndex = useCallback((newIdx: number, sens?: 1 | -1) => {
        if (newIdx === currentIdx) {
            snapBack();
            return;
        }
        
        const direction = sens ?? (newIdx > currentIdx ? 1 : -1);
        const width = pasDuCarrousel();
        
        if (navigator.vibrate) navigator.vibrate(10);

        // Animation de transition ultra-fluide
        animate(x, -direction * width, { 
            type: 'tween',
            ease: [0.25, 0.1, 0.25, 1], // Ease standard plus stable
            duration: 0.3,
            onComplete: () => {
                /*
                 * Le rebond en changeant de recette venait d'ici.
                 *
                 * flushSync monte bien la nouvelle carte tout de suite, mais
                 * `x.jump(0)` ne fait que poser la valeur : framer n'écrit la
                 * transformation qu'à sa frame suivante. Le navigateur peignait
                 * donc une image avec le NOUVEAU contenu encore décalé d'une
                 * largeur d'écran — on apercevait la recette d'après — avant que
                 * tout ne revienne en place. Seize millisecondes, largement assez
                 * pour lire un à-coup.
                 *
                 * On écrit donc la transformation nous-mêmes, dans le même bloc
                 * synchrone : la première image peinte est déjà la bonne. Framer
                 * réécrira la même valeur à sa frame suivante, sans effet visible.
                 */
                flushSync(() => setCurrentIdx(newIdx));
                x.jump(0);
                if (trackRef.current) trackRef.current.style.transform = 'translateX(0px)';
            }
        });
    }, [currentIdx, x, snapBack]);

    // Clavier : ← → parcourent la sélection, comme les flèches à l'écran.
    useEffect(() => {
        if (!isOpen || recipes.length < 2) return;
        const onKey = (e: KeyboardEvent) => {
            const cible = e.target as HTMLElement | null;
            if (cible && /^(INPUT|TEXTAREA|SELECT)$/.test(cible.tagName)) return;
            if (e.key === 'ArrowRight' && (boucle || currentIdx < recipes.length - 1)) goToIndex(voisin(currentIdx, 1), 1);
            else if (e.key === 'ArrowLeft' && (boucle || currentIdx > 0)) goToIndex(voisin(currentIdx, -1), -1);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isOpen, recipes.length, currentIdx, goToIndex]);

    // ─── Touch Handlers ──────────────────────────────────────────────────
    const handleTouchStart = useCallback((e: TouchEvent) => {
        // Un geste né sur un contrôle qui règle une valeur (les étoiles) lui
        // appartient : ni changement de recette, ni fermeture de la fiche.
        ignorerGeste.current = !!(e.target as HTMLElement | null)?.closest?.('[data-no-swipe]');
        if (ignorerGeste.current) { gestureType.current = 'none'; return; }
        touchStartX.current = e.touches[0].clientX;
        touchStartY.current = e.touches[0].clientY;
        touchLastX.current = e.touches[0].clientX;
        touchLastY.current = e.touches[0].clientY;
        touchLastT.current = performance.now();
        vitesseY.current = 0;
        gestureType.current = 'none';
        isDraggingY.current = false;
        isDraggingX.current = false;
    }, []);

    const handleTouchMove = useCallback((e: TouchEvent) => {
        if (ignorerGeste.current) return;
        const cx = e.touches[0].clientX;
        const cy = e.touches[0].clientY;
        const dx = cx - touchStartX.current;
        const dy = cy - touchStartY.current;
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);

        // Vitesse instantanée : c'est elle qui distingue un geste franc d'un
        // glissement hésitant, et elle vaut mieux qu'une distance seuil.
        const maintenant = performance.now();
        const dt = maintenant - touchLastT.current;
        if (dt > 0) vitesseY.current = (cy - touchLastY.current) / dt;
        touchLastX.current = cx;
        touchLastY.current = cy;
        touchLastT.current = maintenant;

        const currentScrollEl = scrollRefs.current[currentIdx];
        const atTop = currentScrollEl ? currentScrollEl.scrollTop <= 0 : true;

        if (gestureType.current === 'none') {
            if (absDx > absDy && absDx > 7) gestureType.current = 'horizontal';
            else if (absDy > absDx && absDy > 7) gestureType.current = 'vertical';
        }

        if (gestureType.current === 'vertical') {
            if (atTop && dy > 0) {
                isDraggingY.current = true;
                e.preventDefault();
                y.set(dy * 0.5); // Plus de résistance pour un feeling pro
            }
        }

        if (gestureType.current === 'horizontal') {
            e.preventDefault();
            isDraggingX.current = true;
            
            // Résistance aux bords (plus faible à gauche pour le geste de retour)
            let dragX = dx;
            if (!boucle && currentIdx === recipes.length - 1 && dx < 0) {
                dragX = dx * 0.2;
            } else if (!boucle && currentIdx === 0 && dx > 0) {
                // On laisse plus de liberté au début pour le swipe de retour
                dragX = dx * 0.8; 
            }
            x.set(dragX);
        }
    }, [currentIdx, recipes.length, x, y]);

    const handleTouchEnd = useCallback((e: TouchEvent) => {
        if (ignorerGeste.current) { ignorerGeste.current = false; return; }
        const dx = x.get();
        const dy = y.get();
        const width = pasDuCarrousel();
        const vx = (touchLastX.current - touchStartX.current) / 100; // Estimation simple

        if (gestureType.current === 'vertical' && isDraggingY.current) {
            // DISMISS_V existait sans jamais servir : seule la distance comptait,
            // si bien qu'un geste vif mais court ramenait la fiche en place.
            const lance = vitesseY.current * 1000 > DISMISS_V && dy > 24;
            if (dy > DISMISS_Y || lance) dismiss(vitesseY.current);
            else snapBack();
        }

        if (gestureType.current === 'horizontal' && isDraggingX.current) {
            if (dx < -width * SWIPE_THRESHOLD || vx < -2) {
                if (boucle) goToIndex(voisin(currentIdx, 1), 1);
                else if (currentIdx < recipes.length - 1) goToIndex(currentIdx + 1);
                else snapBack();
            } else if (dx > width * SWIPE_THRESHOLD || vx > 2) {
                if (boucle) {
                    goToIndex(voisin(currentIdx, -1), -1);
                } else if (currentIdx > 0) {
                    goToIndex(currentIdx - 1);
                } else {
                    // Geste de retour : on ferme la fiche
                    dismiss();
                }
            } else {
                snapBack();
            }
        }

        gestureType.current = 'none';
        isDraggingY.current = false;
        isDraggingX.current = false;
    }, [currentIdx, dismiss, recipes.length, snapBack, goToIndex, x, y]);

    /*
     * Les gestes sont branchés À LA MAIN sur la piste, en `passive: false`.
     *
     * React attache `touchmove` en mode PASSIF : le `preventDefault()` du
     * gestionnaire horizontal n'avait aucun effet — mesuré en envoyant un
     * touchmove annulable, `defaultPrevented` restait faux. Safari gardait donc
     * son propre traitement du geste par-dessus le déplacement JS, et c'est son
     * rebond élastique que l'on voyait à chaque changement de recette.
     *
     * Le branchement se fait depuis la RÉFÉRENCE de la piste et non depuis un
     * effet : l'élément y est garanti, sans dépendre de l'ordre des rendus.
     * Les enveloppes ci-dessous sont créées une fois pour toutes et lisent le
     * gestionnaire courant, ce qui évite de tout re-brancher à chaque frappe.
     */
    const gestes = useRef({ start: handleTouchStart, move: handleTouchMove, end: handleTouchEnd });
    gestes.current = { start: handleTouchStart, move: handleTouchMove, end: handleTouchEnd };

    const enveloppes = useRef({
        start: (e: TouchEvent) => gestes.current.start(e),
        move: (e: TouchEvent) => gestes.current.move(e),
        end: (e: TouchEvent) => gestes.current.end(e),
    });

    /**
     * Largeur d'un pas du carrousel.
     *
     * C'est celle de LA PISTE, pas celle de l'écran : les emplacements voisins
     * sont posés à `left: ±100%` de la piste, et la piste vit dans une fiche
     * large de 94 %. On mesurait le conteneur, qui occupe tout l'écran — 375
     * contre 351 sur un iPhone, 402 contre 378 sur un grand modèle. L'animation
     * emmenait donc la carte 24 pixels trop loin, et le basculement la recalait
     * d'un coup : l'à-coup dans le sens du geste, à chaque changement de recette.
     */
    const pasDuCarrousel = useCallback(
        () => trackRef.current?.offsetWidth || containerRef.current?.offsetWidth || window.innerWidth,
        [],
    );

    const brancherPiste = useCallback((el: HTMLDivElement | null) => {
        const precedent = trackRef.current;
        if (precedent === el) return;
        const { start, move, end } = enveloppes.current;
        if (precedent) {
            precedent.removeEventListener('touchstart', start);
            precedent.removeEventListener('touchmove', move);
            precedent.removeEventListener('touchend', end);
            precedent.removeEventListener('touchcancel', end);
        }
        trackRef.current = el;
        if (el) {
            const opts = { passive: false } as AddEventListenerOptions;
            el.addEventListener('touchstart', start, opts);
            el.addEventListener('touchmove', move, opts);
            el.addEventListener('touchend', end, opts);
            el.addEventListener('touchcancel', end, opts);
        }
    }, []);


    if (!shouldRender) return null;

    const currentRecipe = recipes[currentIdx];
    // On ne rend QUE 3 slots pour la performance, mais on les positionne de façon relative
    const prevRecipe = currentIdx > 0 ? recipes[currentIdx - 1] : null;
    const nextRecipe = currentIdx < recipes.length - 1 ? recipes[currentIdx + 1] : null;

    return (
        <Portal>
            <AnimatePresence onExitComplete={handleAnimationComplete}>
                {isOpen && (
                    <div className={`${styles.container} ${onAddToPlanner ? styles.plannerPreview : ''}`} ref={containerRef}>
                        <motion.div
                            className={styles.backdrop}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            /*
                             * L'opacité NE SUIT PLUS la position de la fiche.
                             * Elle était pilotée par le `y` du glisser : à
                             * l'ouverture ce `y` vaut encore la hauteur de
                             * l'écran, la transformation retournait 0, et le
                             * voile restait invisible — le site derrière
                             * n'était donc ni assombri ni flouté.
                             */
                            onClick={onClose}
                        />

                        <motion.div
                            className={styles.sheet}
                            data-glisse={glisse ? '1' : '0'}
                            ref={sheetRef}
                            initial={deploiement ? { y: 0, clipPath: deploiement, scale: 1.07 } : { y: '100%' }}
                            animate={deploiement ? { y: 0, clipPath: PLEIN, scale: 1 } : { y: 0 }}
                            /*
                             * Sortie en tween court plutôt qu'au ressort : après un
                             * balayage, la fiche est DÉJÀ hors écran (dismiss l'y a
                             * emmenée) et le ressort ne faisait qu'ajouter trois cents
                             * millisecondes avant de rendre la main. L'entrée garde
                             * son ressort, elle.
                             */
                            exit={{ y: '105%', transition: { type: 'tween', ease: [0.32, 0.72, 0, 1], duration: 0.18 } }}
                            style={hauteur ? { y, height: `${hauteur}px`, ...(deploiement ? { transformOrigin: centre, willChange: 'clip-path, transform' } : null) } : { y, ...(deploiement ? { transformOrigin: centre, willChange: 'clip-path, transform' } : null) }}
                            transition={deploiement ? { clipPath: { type: 'tween', duration: 0.62, ease: [0.22, 1, 0.36, 1] }, scale: { type: 'tween', duration: 0.7, ease: [0.22, 1, 0.36, 1] }, y: { type: 'spring', damping: 35, stiffness: 400, mass: 0.6 } } : { type: 'spring', damping: 35, stiffness: 400, mass: 0.6 }}
                        >
                            <div className={styles.dragHandleContainer} />
                            {/* La croix vit sur la FICHE, pas dans le contenu qui défile :
                                elle reste visible quoi qu'on fasse défiler. */}
                            <button className={styles.closeBtn} onClick={onClose} aria-label="Fermer la recette">✕</button>

                            {/* Pas de pastille « n / total » : le balayage suffit. */}

                            {/* TRACK PRINCIPAL */}
                            <motion.div 
                                className={styles.swipeTrack}
                                ref={brancherPiste}
                                style={{ x, display: 'flex', width: '100%', height: onAddToPlanner ? 'calc(100% - 88px - env(safe-area-inset-bottom, 0px))' : '100%', position: 'relative' }}
                            >
                                {/*
                                 * LES TROIS EMPLACEMENTS — précédent, courant, suivant.
                                 *
                                 * Ils étaient écrits en trois blocs distincts, avec des clés
                                 * portant leur RÔLE (`prev-`, `curr-`, `next-`). En changeant
                                 * de recette, celle qu'on venait de faire glisser passait de
                                 * `next-1234` à `curr-1234` : pour React, deux éléments sans
                                 * rapport. Il démontait donc la carte affichée et en
                                 * remontait une neuve, à l'identique — le temps de reconstruire
                                 * une fiche entière, images comprises, dans le même bloc
                                 * synchrone que la fin de l'animation. D'où la secousse, à
                                 * chaque passage.
                                 *
                                 * Une seule liste, des clés portant l'IDENTIFIANT de la
                                 * recette, une position calculée depuis l'écart à l'index
                                 * courant : React reconnaît les cartes déjà montées et se
                                 * contente de les déplacer.
                                 */}
                                {/* Bande de teinte continue : de la couleur de la fiche précédente à celle de
                                    la suivante, en passant par la courante. Elle suit la piste. */}
                                {(() => {
                                    const c = teintes[String(recipes[currentIdx]?.id)];
                                    if (!c) return null;
                                    const p = teintes[String(recipes[voisin(currentIdx, -1)]?.id)] || c;
                                    const n = teintes[String(recipes[voisin(currentIdx, 1)]?.id)] || c;
                                    const al = 0.32;
                                    return (
                                        <div
                                            aria-hidden
                                            style={{
                                                position: 'absolute', top: 0, left: '-100%', width: '300%', height: '100%',
                                                pointerEvents: 'none',
                                                background: `linear-gradient(to right, rgba(${p},${al}) 0%, rgba(${p},${al}) 26%, rgba(${c},${al}) 40%, rgba(${c},${al}) 60%, rgba(${n},${al}) 74%, rgba(${n},${al}) 100%)`,
                                                WebkitMaskImage: 'linear-gradient(to bottom, #000 0%, rgba(0,0,0,0.6) 55%, rgba(0,0,0,0.3) 100%)',
                                                maskImage: 'linear-gradient(to bottom, #000 0%, rgba(0,0,0,0.6) 55%, rgba(0,0,0,0.3) 100%)',
                                            }}
                                        />
                                    );
                                })()}
                                {[-1, 0, 1].map((ecart) => {
                                    const idx = voisin(currentIdx, ecart);
                                    const r = recipes[idx];
                                    if (!r) return null;
                                    const courante = ecart === 0;
                                    return (
                                        <div
                                            key={r.id}
                                            data-slot-id={String(r.id)}
                                            style={{
                                                position: 'absolute',
                                                left: `${ecart * 100}%`,
                                                width: '100%',
                                                height: '100%',
                                                overflow: 'hidden',
                                            }}
                                        >
                                            <div
                                                className={styles.scrollArea}
                                                ref={courante ? (el) => { scrollRefs.current[currentIdx] = el; } : undefined}
                                            >
                                                {/*
                                                 * La carte voisine qui vient d'apparaître attend une
                                                 * image avant de se construire : sans ça, elle se
                                                 * monte pendant la frame où l'on recentre la piste.
                                                 */}
                                                {(courante || montees.includes(String(r.id))) && <RecipeDetails recipe={r} isModal={true} hidePlanButton={!!onAddToPlanner} />}
                                            </div>
                                        </div>
                                    );
                                })}
                            </motion.div>

                            {onAddToPlanner && (
                                <div className={styles.plannerActions}>
                                    <button type="button" onClick={onClose}>Retour aux résultats</button>
                                    <button type="button" className={styles.plannerAdd} onClick={() => onAddToPlanner(recipes[currentIdx])}>Planifier</button>
                                </div>
                            )}

                            {/* Plus de flèches sur la photo : on change de recette en balayant. */}
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>
        </Portal>
    );
}
