'use client';

/**
 * Planificateur « Apple TV+ » — TEST DE DESIGN (route /tv-planner, local).
 *
 * Parti pris : UN JOUR PAR ÉCRAN, balayé horizontalement, au lieu de la grille
 * 7 × 2 qui écrasait quatorze cases sur la largeur d'un téléphone.
 *
 * Deux modes, comme le planificateur du site :
 *   • Semaine — Lun→Dim, deux créneaux (Midi / Soir), uniquement des PLATS.
 *     Un plat servi nu (viande ou poisson sans féculent ni légume) ouvre une
 *     ligne « Accompagnement », stockée dans `recipe.side` comme en prod.
 *   • Menu spécial  — un repas complet : apéritif, entrée, plat, accompagnement,
 *     dessert, pâtisserie. Chaque carte n'accepte que sa catégorie.
 *
 * Les données restent CELLES DU PLANIFICATEUR EXISTANT : même clé locale
 * `meal-planner-week`, même table Supabase `meal_plans`, même événement
 * `shoppingListUpdated`. Les deux écrans sont interchangeables.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence } from 'framer-motion';
import { useRouter, useSearchParams } from 'next/navigation';
import { Recipe } from '@/mobile/types';
import { mockRecipes } from '@/mobile/data/mockData';
import { decodeHtml } from '@/mobile/lib/utils';
import PrixMoyen from '@/components/PrixMoyen/PrixMoyen';
import { prixRecette, additionner } from '@/lib/recipe-price';
import { normalizeIng, parseIngredient, buildConsolidatedItems } from '@/mobile/lib/ingredients';
import { rayonOf } from '@/lib/rayons';
import { rendreListe } from '@/lib/videeCourses';
import { isCookable, hasSideIncluded, isSweet, proteinOf, assietteOf, aDeLaViande, type Assiette } from '@/lib/mealClassify';
import { empreinteDe, choisir, penaliteAccompagnement, type Empreinte } from '@/lib/composerSemaine';
import { isTVSide, isTVMain, sidePool } from './sides';
import { TAG_SAISON, estRecetteDeSaison } from '@/lib/saison';
import {
    DAYS, DAY_FULL, MEALS, JOUR_J, COURSES, todayIndex,
    chargerPlan, enregistrerPlan, poserRecette, oublierCoches, barrerCoursesDuCreneau, PLAN_EVENT,
    posableEnSemaine, recetteEnMain, prendreEnMain, origineEnMain, reposer, creneauAccepte, EN_MAIN_EVENT,
    type Plan, type Slot,
} from './plan';
import { matchesTag } from './themes';
import { pourAdultes } from '@/lib/bebe';

/*
 * Ce que le planificateur a le droit de piocher TOUT SEUL : pas de recette de
 * bébé dans un menu composé pour la table. Poser une recette de bébé à la main
 * reste possible — c'est un choix, pas un tirage.
 */
const CATALOGUE_AUTO = mockRecipes.filter(pourAdultes);

/*
 * Ce que le panneau de gauche raconte de la semaine.
 *
 * Les quatre protéines reconnues par `proteinOf` se rangent en trois familles
 * lisibles d'un coup d'œil : on veut voir « cinq viandes, zéro poisson », pas
 * un camembert à sept parts.
 */
const FAMILLE_PROTEINE: Record<string, string> = {
    boeuf: 'Viande', agneau: 'Viande', porc: 'Viande', poulet: 'Viande',
    poisson: 'Poisson', vege: 'Végé',
};
const FAMILLES = ['Viande', 'Poisson', 'Végé', 'Légumes'] as const;

/* Les barres du téléphone, à droite du prix : ce que la semaine met dans
   l'assiette, compté en repas (un plat et sa garniture font un repas). */
const STATS: { cle: keyof Assiette; nom: string; couleur: string }[] = [
    { cle: 'proteines', nom: 'Protéines', couleur: 'linear-gradient(90deg,#ffd08e,#ff9d5c)' },
    { cle: 'viandeRouge', nom: 'Viande rouge', couleur: 'linear-gradient(90deg,#ff8a7a,#d8434b)' },
    { cle: 'viandeBlanche', nom: 'Viande blanche', couleur: 'linear-gradient(90deg,#ffe2c2,#f0b98a)' },
    { cle: 'poisson', nom: 'Poisson', couleur: 'linear-gradient(90deg,#9fd8ff,#4a9fe0)' },
    { cle: 'legumes', nom: 'Légumes', couleur: 'linear-gradient(90deg,#b8ee9a,#5cbf5a)' },
    { cle: 'feculents', nom: 'Féculents', couleur: 'linear-gradient(90deg,#f4e3a1,#d9b45a)' },
];

/* Les pays que les étiquettes des recettes savent nommer. */
const PAYS_LABEL: Record<string, string> = {
    france: 'France', italie: 'Italie', espagne: 'Espagne', portugal: 'Portugal',
    grece: 'Grèce', liban: 'Liban', maroc: 'Maroc', afrique: 'Afrique',
    orient: 'Orient', asie: 'Asie', japon: 'Japon', inde: 'Inde',
    mexique: 'Mexique', usa: 'USA',
};
import { FILTER_GROUPS, type FilterGroup } from '@/lib/searchFilters';
import { partagerMenu, preparerMenu } from '@/lib/partage-menu';
import { supabase } from '@/mobile/lib/supabase';
import { totalMinutes, formatMinutes } from './timing';
import { haptic } from './TVHome';
import { readCart, removeCartRecipe, CART_EVENT, type CartRecipe } from './recipeCart';
import { timingFromSteps, passiveLabelFor, COURSE_OFFSET, type TimelineInput } from '@/lib/cooking-timeline';
import styles from './tv.module.css';
import Tip from '@/components/Tip/Tip';
import TVToast from './TVToast';
import { ecrireStock } from '@/lib/stockage';
import { ouvrirClavier } from '@/lib/clavier';
import { RESSORT_STANDARD } from '@/lib/mouvement';

const TVSpotlight = dynamic(() => import('./TVSpotlight'), { ssr: false });
const CookingTimeline = dynamic(() => import('@/mobile/components/CookingTimeline/CookingTimeline'), { ssr: false });
const DemarrageBandeau = dynamic(() => import('@/mobile/components/CookingTimeline/DemarrageBandeau'), { ssr: false });
const RecipeSheet = dynamic(() => import('@/mobile/components/RecipeSheet/RecipeSheet'), { ssr: false });


const label = (r: Recipe) => decodeHtml(r.title || '');

/** Hauteur de la zone d'encoche / barre d'état en haut de l'écran (iPhone en PWA), en px. */
function zoneHaute(): number {
    const sonde = document.createElement('div');
    sonde.style.cssText = 'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top, 0px);visibility:hidden;pointer-events:none';
    document.body.appendChild(sonde);
    const h = sonde.getBoundingClientRect().height;
    sonde.remove();
    return Math.round(h) || 0;
}

export default function TVPlanner({ embedded = false }: { embedded?: boolean }) {
    const router = useRouter();
    const params = useSearchParams();
    const [mode, setMode] = useState<'semaine' | 'jourj' | 'panier'>(params.get('mode') === 'jourj' ? 'jourj' : 'semaine');
    // « Mes recettes » : ingrédients choisis à la main dans les fiches (magic-shopping-list).
    const [cart, setCart] = useState<CartRecipe[]>([]);
    useEffect(() => {
        const load = () => setCart(readCart());
        load();
        window.addEventListener(CART_EVENT, load);
        window.addEventListener('storage', load);
        return () => { window.removeEventListener(CART_EVENT, load); window.removeEventListener('storage', load); };
    }, []);
    const [plan, setPlan] = useState<Plan>({});
    const [index, setIndex] = useState(todayIndex);
    // `side` : le choix vise l'accompagnement du plat de ce créneau.
    // `saison` : accompagnement limité aux légumes de saison (règle des deux tiers).
    // Favoris (cache local des identifiants, tenu à jour par le bouton cœur) : un cœur s'affiche sur
    // les cartes des recettes favorites.
    const [favoris, setFavoris] = useState<Set<string>>(new Set());
    useEffect(() => {
        const lire = () => {
            try { setFavoris(new Set((JSON.parse(localStorage.getItem('favorites') || '[]') as unknown[]).map(String))); }
            catch { setFavoris(new Set()); }
        };
        lire();
        window.addEventListener('storage', lire);
        window.addEventListener('magic-favorite-change', lire);
        return () => { window.removeEventListener('storage', lire); window.removeEventListener('magic-favorite-change', lire); };
    }, []);

    const [picker, setPicker] = useState<{ day: string; meal: string; side?: boolean; saison?: boolean } | null>(null);
    /*
     * Sur grand écran, ajouter une recette n'ouvre pas la loupe mobile (une
     * liste qui déroule en bas) mais la PAGE Recherche : sur-titre discret,
     * grand titre doré en haut à gauche, résultats en colonnes.
     */
    // Même règle que la liste de courses : un ordinateur, quelle que soit la largeur de la fenêtre.
    const surOrdinateur = typeof navigator !== 'undefined'
        && !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    const [grandEcran, setGrandEcran] = useState(false);
    useEffect(() => {
        const mq = window.matchMedia('(min-width: 1024px)');
        const suivre = () => setGrandEcran(mq.matches);
        suivre();
        mq.addEventListener('change', suivre);
        return () => mq.removeEventListener('change', suivre);
    }, []);
    const [detail, setDetail] = useState<Recipe | null>(null);
    const [recap, setRecap] = useState<{ total: number; rayons: { id: string; n: number }[] } | null>(null);
    /*
     * La recette apportée depuis une carte ou une fiche.
     *
     * On arrive ici en la tenant : tous les créneaux qui l'acceptent affichent
     * « Coller », et une barre en bas rappelle ce qu'on a dans la main tant
     * qu'on ne l'a pas posée.
     */
    const [enMain, setEnMain] = useState<Recipe | null>(null);
    /** Partage : « ça part… », puis le lien copié ou la feuille du système. */
    const [partage, setPartage] = useState<'repos' | 'en-cours'>('repos');
    useEffect(() => {
        setEnMain(recetteEnMain());
        const suivre = (e: Event) => setEnMain((e as CustomEvent).detail as Recipe | null);
        window.addEventListener(EN_MAIN_EVENT, suivre);
        return () => window.removeEventListener(EN_MAIN_EVENT, suivre);
    }, []);
    const pagerRef = useRef<HTMLDivElement | null>(null);
    // Le carrousel peut être démonté puis remonté (choix d'une recette) : l'écoute du défilement
    // doit suivre l'élément courant, pas celui du premier rendu.
    const cibleJour = useRef<number | null>(null);
    const delaiCible = useRef(0);
    const [pagerEl, setPagerEl] = useState<HTMLDivElement | null>(null);
    const poserPager = useCallback((el: HTMLDivElement | null) => { pagerRef.current = el; setPagerEl(el); }, []);

    /*
     * Les deux pastilles du bureau (actions à gauche, recettes à droite) doivent
     * commencer et finir exactement à la même hauteur. Impossible à obtenir en
     * CSS seul : elles vivent dans deux branches différentes de la page, et
     * toute valeur écrite « à la main » se décale dès que la fenêtre, le zoom ou
     * la coquille changent. On MESURE donc la pastille des recettes du jour
     * affiché, et on pose ses dimensions sur celle des actions.
     */
    const railRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const rail = railRef.current;
        const page = rail?.parentElement;
        if (!rail || !page) return;
        let dernier = '';
        const caler = () => {
            if (!window.matchMedia('(min-width: 1024px)').matches) {
                if (dernier !== 'mobile') { rail.style.removeProperty('top'); rail.style.removeProperty('height'); dernier = 'mobile'; }
                return;
            }
            const grilles = page.querySelectorAll<HTMLElement>(`.${styles.semaineGrid}, .${styles.jourjGrid}`);
            const cible = grilles[Math.min(index, grilles.length - 1)] || grilles[0];
            if (!cible) return;
            const r = cible.getBoundingClientRect();
            const p = page.getBoundingClientRect();
            // Le panneau finit avec la pastille des recettes mais monte jusque sous
            // l'en-tête : calé sur elle, il coupait le récapitulatif et ses pays.
            const entete = page.querySelector<HTMLElement>(':scope > header');
            const hautRecettes = r.top - p.top;
            const hautPanneau = entete ? Math.min(hautRecettes, entete.getBoundingClientRect().bottom - p.top + 14) : hautRecettes;
            const valeur = `${Math.round(hautPanneau)}|${Math.round(r.bottom - p.top - hautPanneau)}`;
            if (valeur === dernier) return;   // rien n'a bougé : on n'écrit pas
            dernier = valeur;
            const [haut, hauteur] = valeur.split('|');
            rail.style.top = `${haut}px`;
            rail.style.height = `${hauteur}px`;
        };
        caler();
        /*
         * Une seule mesure ne suffit pas : la page se remplit (photos, prix du
         * jour, plan relu du stockage) APRÈS le premier rendu, et la pastille
         * des recettes descend alors sans changer de taille — un ResizeObserver
         * ne voit rien. On re-mesure donc à intervalle court ; l'écriture n'a
         * lieu que si la valeur a vraiment changé.
         */
        const battement = window.setInterval(caler, 250);
        const ro = new ResizeObserver(caler);
        ro.observe(page);
        window.addEventListener('resize', caler);
        return () => {
            window.clearInterval(battement);
            ro.disconnect();
            window.removeEventListener('resize', caler);
        };
    }, [index, mode, plan, cart.length]);

    // ── Chargement : Supabase si connecté, sinon cache local ───────────────
    useEffect(() => {
        let vivant = true;
        chargerPlan().then((p) => { if (vivant) setPlan(p); });
        return () => { vivant = false; };
    }, []);

    /* La semaine se remplit aussi d'ailleurs (volet « Ajouter au
       planificateur » d'une carte ou d'une fiche). L'écran, s'il est déjà
       ouvert derrière, doit montrer le créneau qui vient d'être pris. */
    useEffect(() => {
        const onPlan = (e: Event) => setPlan((e as CustomEvent).detail as Plan);
        window.addEventListener(PLAN_EVENT, onPlan);
        return () => window.removeEventListener(PLAN_EVENT, onPlan);
    }, []);

    /** Enregistre partout : local, Supabase, et prévient la liste de courses. */
    const save = useCallback(async (next: Plan) => {
        setPlan(next);
        await enregistrerPlan(next);
    }, []);

    const setSlot = (day: string, meal: string, recipe: Recipe | null) => {
        save(poserRecette(plan, day, meal, recipe));
    };

    /* ── Déplacer un repas d'un jour à l'autre ───────────────────────────────
     *
     * Jusqu'ici, changer un plat de jour demandait de le retirer, d'aller au
     * bon créneau, puis de le rechercher. On l'attrape désormais et on le
     * dépose : au doigt, l'appui tenu décolle la carte ; à la souris, trois
     * pixels suffisent. Le créneau visé s'allume, et s'il est déjà pris les
     * deux repas s'échangent — jamais rien ne disparaît en route.
     *
     * DEUX PRÉCAUTIONS qui expliquent la forme du code :
     *
     *   • ce qui suit le doigt est un SOSIE posé dans la page, pas la carte
     *     elle-même. L'écran se redessine sans prévenir (la semaine change, un
     *     message passe) et la vraie carte est alors reconstruite : elle
     *     repartait à sa place au milieu du geste ;
     *   • les mouvements sont écoutés sur la FENÊTRE, pas sur la carte. Sans
     *     ça, dès que la carte est reconstruite, plus personne ne reçoit la
     *     suite du glissé.
     */
    const tirage = useRef<{
        day: string; meal: string; rect: DOMRect; sosie: HTMLElement | null;
        x: number; y: number; touch: boolean;
        presse: ReturnType<typeof setTimeout> | null; actif: boolean;
    } | null>(null);
    const vise = useRef<HTMLElement | null>(null);
    /** Instant du dernier lâcher : le clic qui suit appartient au glissé. */
    const apresTirage = useRef(0);
    /** Dernier changement de jour pendant un glissé (le pager ne saute pas en boucle). */
    const dernierSaut = useRef(0);
    const defile = useRef<ReturnType<typeof setInterval> | null>(null);

    const creneauSous = (x: number, y: number): HTMLElement | null => {
        const el = document.elementFromPoint(x, y) as HTMLElement | null;
        return (el?.closest('[data-creneau]') as HTMLElement | null) || null;
    };

    const viser = (el: HTMLElement | null) => {
        if (vise.current === el) return;
        vise.current?.classList.remove(styles.planSlotCible);
        const t = tirage.current;
        if (el && el.dataset.creneau !== `${t?.day}|${t?.meal}`) {
            el.classList.add(styles.planSlotCible);
            vise.current = el;
        } else {
            vise.current = null;
        }
    };

    /** Poser le repas ailleurs. Créneau occupé : les deux s'échangent. */
    const deplacer = (de: { day: string; meal: string }, vers: { day: string; meal: string }) => {
        if (de.day === vers.day && de.meal === vers.meal) return;
        const source = plan[de.day]?.[de.meal];
        if (!source) return;
        const cible = plan[vers.day]?.[vers.meal];
        let next = poserRecette(plan, de.day, de.meal, (cible as Recipe) || null);
        next = poserRecette(next, vers.day, vers.meal, source as Recipe);
        save(next);
        reposer();   // le geste est allé au bout : la main se rouvre
        haptic(14);
    };

    /*
     * Défilement automatique près des bords : une semaine ne tient pas dans un
     * écran. En haut et en bas, la page défile ; à gauche et à droite, on
     * change de JOUR — c'est ce qui permet d'emmener un plat de lundi à
     * dimanche sans lâcher.
     */
    const arreterDefilement = () => {
        if (defile.current) { clearInterval(defile.current); defile.current = null; }
    };
    const bordsPendantLeGlisse = (x: number, y: number) => {
        const marge = 110;
        const pas = y < marge ? -14 : y > window.innerHeight - marge ? 14 : 0;
        if (!pas) arreterDefilement();
        else if (!defile.current) defile.current = setInterval(() => window.scrollBy(0, pas), 16);

        if (mode !== 'semaine') return;
        const el = pagerRef.current;
        if (!el) return;
        // Les bords du CARROUSEL, pas ceux de la fenêtre : au bureau, la semaine
        // n'occupe qu'un panneau, et l'écran est large.
        const cadre = el.getBoundingClientRect();
        const bord = 54;
        const sens = x < cadre.left + bord ? -1 : x > cadre.right - bord ? 1 : 0;
        if (!sens || Date.now() - dernierSaut.current < 700) return;
        const courant = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
        const suivant = Math.max(0, Math.min(DAYS.length - 1, courant + sens));
        if (suivant === courant) return;
        dernierSaut.current = Date.now();
        haptic(8);
        goToDay(suivant);
    };

    /** Le sosie : la carte que l'on voit voyager sous le doigt. */
    const creerSosie = (source: HTMLElement, rect: DOMRect) => {
        const sosie = source.cloneNode(true) as HTMLElement;
        sosie.style.cssText = [
            'position:fixed', `left:${rect.left}px`, `top:${rect.top}px`,
            `width:${rect.width}px`, `height:${rect.height}px`,
            'margin:0', 'z-index:30000', 'pointer-events:none',
            'opacity:0.94', 'transform:scale(1.03)', 'transition:none',
            'box-shadow:0 24px 60px rgba(0,0,0,.6)', 'border-radius:18px',
        ].join(';');
        document.body.appendChild(sosie);
        return sosie;
    };

    const finTirage = (x?: number, y?: number) => {
        arreterDefilement();
        const t = tirage.current;
        tirage.current = null;
        window.removeEventListener('pointermove', enMouvement);
        window.removeEventListener('pointerup', auLacher);
        window.removeEventListener('pointercancel', auLacher);
        window.removeEventListener('touchmove', bloquerDefilement);
        if (t?.presse) clearTimeout(t.presse);
        t?.sosie?.remove();
        const cible = t?.actif
            ? (vise.current || (x != null && y != null ? creneauSous(x, y) : null))
            : null;
        if (t?.actif) apresTirage.current = Date.now();
        vise.current?.classList.remove(styles.planSlotCible);
        vise.current = null;
        const dest = cible?.dataset.creneau?.split('|');
        if (t?.actif && dest && dest.length === 2) deplacer({ day: t.day, meal: t.meal }, { day: dest[0], meal: dest[1] });
    };

    /*
     * Les écouteurs posés sur la fenêtre doivent garder la MÊME identité pour
     * pouvoir être retirés — mais lire, eux, l'état du rendu courant. D'où ce
     * relais : une enveloppe stable, un contenu remis à jour à chaque rendu.
     */
    const bougerRef = useRef<(e: PointerEvent) => void>(() => {});
    const lacherRef = useRef<(e: PointerEvent) => void>(() => {});
    const enMouvement = useCallback((e: PointerEvent) => bougerRef.current(e), []);
    const auLacher = useCallback((e: PointerEvent) => lacherRef.current(e), []);
    /*
     * Carte décollée au doigt : le navigateur ne doit plus faire défiler la
     * page, sinon il annule le geste (pointercancel) et la carte retombe. Avant
     * le décollage, rien n'est bloqué — un glissé rapide reste un défilement.
     */
    const bloquerDefilement = useCallback((e: TouchEvent) => {
        if (tirage.current?.actif && e.cancelable) e.preventDefault();
    }, []);

    bougerRef.current = (e: PointerEvent) => {
        const t = tirage.current;
        if (!t) return;
        const dx = e.clientX - t.x;
        const dy = e.clientY - t.y;
        if (!t.actif) {
            if (!t.touch) { if (Math.hypot(dx, dy) > 3) demarrerTirage(); return; }
            // Le doigt bouge avant que la carte décolle : c'est un défilement.
            if (Math.hypot(dx, dy) > 12) { if (t.presse) clearTimeout(t.presse); finTirage(); }
            return;
        }
        // La page ne défile plus sous la carte qu'on tient.
        if (e.cancelable) e.preventDefault();
        if (t.sosie) t.sosie.style.transform = `translate(${dx}px, ${dy}px) scale(1.03)`;
        viser(creneauSous(e.clientX, e.clientY));
        bordsPendantLeGlisse(e.clientX, e.clientY);
    };
    lacherRef.current = (e: PointerEvent) => finTirage(e.clientX, e.clientY);

    const demarrerTirage = () => {
        const t = tirage.current;
        if (!t || t.actif) return;
        const source = document.querySelector(`[data-creneau="${t.day}|${t.meal}"] button[class*="planCard"]`) as HTMLElement | null;
        const repas = plan[t.day]?.[t.meal];
        if (!source || !repas) return;
        t.actif = true;
        t.presse = null;
        haptic(12);
        t.sosie = creerSosie(source, t.rect);
        /*
         * L'appui long fait DEUX choses à la fois, et c'est voulu : la carte
         * décolle pour qui veut la faire glisser, et la recette passe « en
         * main » pour qui préfère lâcher, changer de jour tranquillement, puis
         * toucher un créneau. Un seul geste, deux façons de s'en servir — la
         * semaine défile un jour par écran, viser à l'aveugle en tenant le
         * doigt appuyé n'est pas donné à tout le monde.
         */
        prendreEnMain(repas as Recipe, { jour: t.day, repas: t.meal });
    };

    /** Les gestes de la carte d'un créneau, prêts à étaler sur le bouton. */
    const prises = (day: string, meal: string) => ({
        onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
            if (e.button === 2) return;
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            const touch = e.pointerType !== 'mouse';
            const t = {
                day, meal, rect, sosie: null as HTMLElement | null,
                x: e.clientX, y: e.clientY, touch,
                presse: null as ReturnType<typeof setTimeout> | null, actif: false,
            };
            tirage.current = t;
            window.addEventListener('pointermove', enMouvement, { passive: false });
            window.addEventListener('pointerup', auLacher);
            window.addEventListener('pointercancel', auLacher);
            if (touch) window.addEventListener('touchmove', bloquerDefilement, { passive: false });
            // Au doigt, l'appui TENU décolle la carte : un glissé immédiat doit
            // rester un défilement de la page.
            if (touch) t.presse = setTimeout(() => { if (tirage.current === t) demarrerTirage(); }, 300);
        },
    });

    /** Coche « déjà cuisiné » : la carte se grise, un second appui l'annule. */
    const basculerFait = (day: string, meal: string) => {
        const slot = plan[day]?.[meal];
        if (!slot) return;
        const next: Plan = { ...plan, [day]: { ...(plan[day] || {}) } };
        if (slot.fait) { const { fait: _drop, ...rest } = slot; next[day][meal] = rest as Slot; }
        else next[day][meal] = { ...slot, fait: true };
        // Cuisinée ⇒ ses ingrédients sont barrés dans la liste de courses ; décochée
        // ⇒ on rend exactement ce que ce geste avait barré (voir plan.ts).
        barrerCoursesDuCreneau(day, meal, slot, !slot.fait);
        save(next);
    };

    /** Accompagnement rattaché au plat du créneau (même forme qu'en prod). */
    const setSide = (day: string, meal: string, side: Recipe | null) => {
        const main = plan[day]?.[meal];
        if (!main) return;
        const next: Plan = { ...plan, [day]: { ...(plan[day] || {}) } };
        if (side) { next[day][meal] = { ...main, side }; oublierCoches(day, meal); }
        else { const { side: _drop, ...rest } = main; next[day][meal] = rest as Slot; }
        save(next);
    };

    /**
     * Retire le PLAT sans toucher à l'accompagnement.
     *
     * Le créneau ne sait porter qu'une recette principale : quand une garniture
     * l'accompagnait, c'est elle qui devient la recette du créneau (on peut alors
     * la « Changer » pour un vrai plat). Rien n'est perdu, rien n'est retiré en
     * douce.
     */
    const retirerPlat = (day: string, meal: string) => {
        const slot = plan[day]?.[meal];
        if (!slot) return;
        if (slot.side) {
            const next: Plan = { ...plan, [day]: { ...(plan[day] || {}) } };
            next[day][meal] = { ...(slot.side as Recipe) } as Slot;
            oublierCoches(day, meal);
            save(next);
        } else setSlot(day, meal, null);
    };

    const sideableSlot = (day: string) => day !== JOUR_J;

    /** Remplace le plat en gardant son accompagnement. */
    const changerPlat = (day: string, meal: string, r: Recipe) => {
        const slot = plan[day]?.[meal];
        const side = slot?.side;
        const next: Plan = { ...plan, [day]: { ...(plan[day] || {}) } };
        next[day][meal] = (side ? { ...r, side } : r) as Slot;
        oublierCoches(day, meal);
        save(next);
    };

    const clearAll = () => {
        const isJourJ = mode === 'jourj';
        // Plus de fenêtre système : elle cassait net l'écran TV+. On efface, et
        // on DIT ce qui vient de disparaître — c'est le message qui rassure,
        // pas la question posée avant.
        haptic(12);
        const next: Plan = { ...plan };
        if (isJourJ) delete next[JOUR_J];
        else DAYS.forEach((d) => delete next[d]);
        // Suppression DÉFINITIVE et SILENCIEUSE (décision du 2026-12-28) : ni bouton
        // « Annuler », ni bulle — le planning vide suffit à le dire.
        save(next);
        setRecap(null);
    };

    /*
     * Largeur d'UNE page : celle d'une diapo, pas celle du cadre. Les deux se
     * confondent sur téléphone ; au bureau, une règle a longtemps borné la
     * diapo à 1 040 px dans un cadre plus large, et compter en largeurs de
     * cadre faisait dériver le carrousel d'un jour.
     */
    const largeurPage = (el: HTMLDivElement) =>
        Math.max(1, (el.firstElementChild as HTMLElement | null)?.offsetWidth || el.clientWidth);

    // ── Jour courant : lu sur le défilement natif du pager ────────────────
    useEffect(() => {
        const el = pagerEl;
        if (!el || mode !== 'semaine') return;
        const telephone = window.matchMedia('(max-width: 700px)').matches;
        let raf = 0;
        /*
         * Boucle dimanche → lundi, en défilement NATIF : une copie « image » de lundi est posée après
         * dimanche. Le doigt la fait défiler comme n'importe quel jour ; dès qu'elle est posée, on
         * revient d'un coup sur le vrai lundi (identique, donc sans à-coup). Elle est inerte (ni clic,
         * ni identifiant) et refaite à chaque changement de lundi.
         */
        const ecouteCopie = telephone && !embedded;
        let copie: HTMLElement | null = null;
        let refait = 0;
        const refaireCopie = () => {
            const lundi = el.children[0] as HTMLElement | undefined;
            if (!lundi || lundi === copie) return;
            const c = lundi.cloneNode(true) as HTMLElement;
            c.setAttribute('aria-hidden', 'true');
            c.setAttribute('data-copie-lundi', '');
            c.style.pointerEvents = 'none';
            c.style.opacity = '';
            c.style.transform = '';
            c.querySelectorAll('[data-creneau],[id],[data-plan-jours],[data-plan-modes]').forEach((n) => {
                n.removeAttribute('data-creneau'); n.removeAttribute('id'); n.removeAttribute('data-plan-jours'); n.removeAttribute('data-plan-modes');
            });
            c.querySelectorAll('button,a,input').forEach((n) => n.setAttribute('tabindex', '-1'));
            if (copie && copie.parentNode === el) el.replaceChild(c, copie); else el.appendChild(c);
            copie = c;
        };
        let veilleLundi: MutationObserver | null = null;
        if (ecouteCopie) {
            refaireCopie();
            veilleLundi = new MutationObserver(() => {
                cancelAnimationFrame(refait);
                refait = requestAnimationFrame(() => {
                    if (el.scrollLeft / largeurPage(el) > DAYS.length - 1.02) return;   // on est dessus : pas maintenant
                    refaireCopie();
                });
            });
            const lundi = el.children[0];
            if (lundi) veilleLundi.observe(lundi, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
        }
        /*
         * Téléphone : pendant le glissement d'un jour à l'autre, chaque jour s'efface et rétrécit un
         * peu en s'éloignant du centre (au lieu de montrer deux jours coupés côte à côte). Au repos,
         * on retire tout style pour ne pas laisser de couche de composition inutile.
         */
        const animer = () => {
            raf = 0;
            const L = largeurPage(el);
            Array.from(el.children).forEach((c, k) => {
                const n = c as HTMLElement;
                const a = Math.abs(k - el.scrollLeft / L);
                if (a < 0.003) { n.style.opacity = ''; n.style.transform = ''; return; }
                const t = Math.min(1, a);
                n.style.opacity = String(Math.max(0, 1 - t * 1.15).toFixed(3));
                n.style.transform = `scale(${(1 - t * 0.06).toFixed(4)})`;
                n.style.transformOrigin = 'center top';
            });
            // Pendant le glissement, le pager prend la hauteur du plus haut des DEUX jours visibles :
            // sinon le jour qui arrive, plus long que l'autre, était coupé net (une carte à moitié).
            const f = el.scrollLeft / L;
            const bas = el.children[Math.max(0, Math.floor(f + 0.001))] as HTMLElement | undefined;
            const haut = el.children[Math.min(el.children.length - 1, Math.ceil(f - 0.001))] as HTMLElement | undefined;
            if (telephone && bas && haut) el.style.height = `${Math.max(bas.offsetHeight, haut.offsetHeight)}px`;
        };
        // Jour posé (glissement fini) : s'il a changé, la page se recale en douceur sur
        // « Semaine / Menu spécial », comme à l'arrivée — même si on avait défilé dans le jour d'avant.
        let jourPose = Math.round(el.scrollLeft / largeurPage(el));
        let repos = 0;
        let doigtPose = false;
        let vu = -1;
        const poseJour = () => {
            const L = largeurPage(el);
            const f = el.scrollLeft / L;
            if (doigtPose) return;
            /*
             * On n'agit qu'une fois le pager VRAIMENT immobile (même position à deux relevés de suite).
             * Pendant l'élan, iOS laisse parfois passer plus de 90 ms entre deux événements de
             * défilement : on prenait cet instant pour un arrêt et on tirait le pager vers un autre
             * point en pleine course — d'où la carte qui flotte un peu à gauche ou à droite avant de
             * se caler.
             */
            if (Math.abs(el.scrollLeft - vu) > 0.3) {
                vu = el.scrollLeft;
                clearTimeout(repos);
                repos = window.setTimeout(poseJour, 110);
                return;
            }
            vu = -1;
            if (copie && Math.abs(f - (DAYS.length)) < 0.01) {
                // Posé sur la copie de lundi : retour d'un coup sur le vrai lundi (même image).
                el.style.scrollSnapType = 'none';
                el.scrollLeft = 0;
                requestAnimationFrame(() => { el.style.scrollSnapType = ''; });
                jourPose = 6;   // dimanche → lundi compte comme un changement de jour
                requestAnimationFrame(() => poseJour());
                return;
            }
            const ecart = Math.abs(f - Math.round(f));
            if (ecart > 0.004) {
                // Arrêté entre deux jours (le défilement a été interrompu) : le jour le plus proche se
                // pose d'un coup, sans glissement visible. (Le défilement qu'on en tire relance poseJour.)
                el.style.scrollSnapType = 'none';
                el.scrollLeft = Math.round(f) * L;
                requestAnimationFrame(() => { el.style.scrollSnapType = ''; });
                return;
            }
            const j = Math.round(f);
            if (j === jourPose) return;
            jourPose = j;
            const m = document.querySelector<HTMLElement>('[data-plan-modes]');
            if (!m) return;
            const cible = Math.max(0, Math.round(m.getBoundingClientRect().top + window.scrollY - 8 - zoneHaute()));
            if (Math.abs(window.scrollY - cible) > 2) window.scrollTo({ top: cible, behavior: 'smooth' });
        };
        const onScroll = () => {
            const brut = Math.min(el.children.length - 1, Math.max(0, Math.round(el.scrollLeft / largeurPage(el))));
            const i = brut % DAYS.length;   // la copie de lundi (après dimanche) compte pour lundi
            // Clic sur un jour : il s'allume tout de suite et reste allumé pendant le glissement
            // (sinon les jours traversés s'allument l'un après l'autre avant d'arriver).
            if (cibleJour.current !== null) {
                if (i !== cibleJour.current) return;
                cibleJour.current = null;
            }
            setIndex((prev) => (prev === i ? prev : i));
            if (telephone && !raf) raf = requestAnimationFrame(animer);
            if (telephone) { clearTimeout(repos); repos = window.setTimeout(poseJour, 90); }
        };
        el.addEventListener('scroll', onScroll, { passive: true });
        /*
         * Boucle : dernier jour (dimanche) + glissement vers la gauche → lundi ; premier jour + glissement
         * vers la droite → dimanche. Le défilement natif butte aux extrémités : on saute d'un coup à
         * l'autre bout, avec un fondu qui rentre du bon côté.
         */
        let dep: { x: number; y: number; debut: number; dx: number; dy: number } | null = null;
        const touchDebut = (e: TouchEvent) => {
            const t = e.touches[0];
            doigtPose = true;
            dep = { x: t.clientX, y: t.clientY, debut: Math.round(el.scrollLeft / largeurPage(el)), dx: 0, dy: 0 };
        };
        const touchBouge = (e: TouchEvent) => {
            if (!dep) return;
            const t = e.touches[0];
            dep.dx = t.clientX - dep.x;
            dep.dy = t.clientY - dep.y;
        };
        // Sur iPhone le navigateur reprend parfois la main (touchcancel) : on se fie au dernier point suivi.
        const touchFin = () => {
            doigtPose = false;
            clearTimeout(repos);
            repos = window.setTimeout(poseJour, 120);
            const d = dep; dep = null;
            if (!d) return;
            const { dx, dy } = d;
            const L = largeurPage(el);
            const dernier = DAYS.length - 1;
            if (Math.abs(dx) < 35 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
            const maintenant = Math.round(el.scrollLeft / L);
            let vers = -1;
            if (d.debut === 0 && maintenant === 0 && dx > 0) vers = dernier;
            if (vers < 0) return;
            const sens = vers === 0 ? 1 : -1;   // d'où le nouveau jour arrive
            el.style.scrollSnapType = 'none';
            el.scrollLeft = vers * L;
            requestAnimationFrame(() => { el.style.scrollSnapType = ''; });
            el.animate(
                [{ opacity: 0, transform: `translateX(${sens * 56}px)` }, { opacity: 1, transform: 'none' }],
                { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
            );
        };
        el.addEventListener('touchstart', touchDebut, { passive: true });
        el.addEventListener('touchmove', touchBouge, { passive: true });
        el.addEventListener('touchend', touchFin, { passive: true });
        el.addEventListener('touchcancel', touchFin, { passive: true });
        return () => {
            veilleLundi?.disconnect();
            cancelAnimationFrame(refait);
            if (copie && copie.parentNode === el) el.removeChild(copie);
            el.removeEventListener('touchstart', touchDebut);
            el.removeEventListener('touchmove', touchBouge);
            el.removeEventListener('touchend', touchFin);
            el.removeEventListener('touchcancel', touchFin);
            el.removeEventListener('scroll', onScroll);
            if (raf) cancelAnimationFrame(raf);
            clearTimeout(repos);
            Array.from(el.children).forEach((c) => { (c as HTMLElement).style.opacity = ''; (c as HTMLElement).style.transform = ''; });
        };
    }, [mode, pagerEl]);

    const goToDay = (i: number) => {
        const el = pagerRef.current;
        cibleJour.current = i;
        setIndex(i);
        window.clearTimeout(delaiCible.current);
        delaiCible.current = window.setTimeout(() => { cibleJour.current = null; }, 1800);
        if (el) el.scrollTo({ left: i * largeurPage(el), behavior: 'smooth' });
    };

    // Ouverture : on se place sur AUJOURD'HUI, pas sur lundi.
    useEffect(() => {
        if (mode !== 'semaine') return;
        const el = pagerRef.current;
        if (!el) return;
        const i = todayIndex();
        // Sans délai, la largeur du pager n'est pas encore connue.
        const t = setTimeout(() => { el.scrollLeft = i * largeurPage(el); setIndex(i); }, 60);
        return () => clearTimeout(t);
    }, [mode]);

    /*
     * Retour du choix d'une recette : sur téléphone et en panneau, le choix prend toute la
     * place et le carrousel des jours est démonté ; en revenant, il repart sur lundi alors que
     * l'onglet du jour (samedi…) est toujours allumé — la recette changée semblait ne pas l'être,
     * il fallait changer de jour et revenir. On recale le carrousel sur le jour sélectionné.
     */
    const indexRef = useRef(index);
    indexRef.current = index;
    const pickerOuvert = !!picker;
    const pickerOuvertAvant = useRef(false);
    useEffect(() => {
        const etaitOuvert = pickerOuvertAvant.current;
        pickerOuvertAvant.current = pickerOuvert;
        if (!etaitOuvert || pickerOuvert || mode !== 'semaine') return;
        const recaler = () => {
            const el = pagerRef.current;
            if (el) el.scrollLeft = indexRef.current * largeurPage(el);
        };
        recaler();
        const t = setTimeout(recaler, 60);
        return () => clearTimeout(t);
    }, [pickerOuvert, mode]);

    const planned = useMemo(() => (mode === 'jourj'
        ? Object.keys(plan[JOUR_J] || {}).length
        : DAYS.reduce((n, d) => n + Object.keys(plan[d] || {}).length, 0)), [plan, mode]);

    /**
     * Ce que le plan coûte.
     *
     * Les accompagnements comptent comme les plats — ils finissent dans le même
     * caddie. Le prix d'une recette est calculé une seule fois par identifiant :
     * le même plat peut revenir deux fois dans la semaine, mais il ne se relit
     * pas deux fois.
     */
    const prixParJour = useMemo(() => {
        const cache = new Map<string, ReturnType<typeof prixRecette>>();
        const prixDe = (r: Recipe) => {
            const k = String(r.id);
            if (!cache.has(k)) cache.set(k, prixRecette(r));
            return cache.get(k) || null;
        };
        const duJour = (jour: string, repas: readonly string[]) => additionner(
            repas
                .map((m) => plan[jour]?.[m] as Slot | undefined)
                .filter(Boolean)
                .flatMap((slot) => (slot!.side ? [slot!, slot!.side as Recipe] : [slot!]))
                .map(prixDe),
        );
        const jours: Record<string, ReturnType<typeof additionner>> = {};
        DAYS.forEach((d) => { jours[d] = duJour(d, MEALS); });
        return {
            jours,
            semaine: additionner(DAYS.map((d) => jours[d])),
            jourJ: duJour(JOUR_J, COURSES.map((c) => c.label)),
        };
    }, [plan]);

    const prixCourant = mode === 'jourj' ? prixParJour.jourJ : prixParJour.semaine;

    /**
     * Le portrait de la semaine, affiché dans le panneau de gauche au bureau :
     * l'équilibre des assiettes, les pays traversés, le poids des courses et
     * les créneaux encore libres. Tout se déduit du plan — rien à saisir.
     */
    const apercu = useMemo(() => {
        const jours: string[] = mode === 'jourj' ? [JOUR_J] : [...DAYS];
        const creneaux: string[] = mode === 'jourj' ? COURSES.map((c) => c.label) : [...MEALS];
        const plats: Recipe[] = [];
        const vides: { day: string; meal: string }[] = [];
        jours.forEach((d) => creneaux.forEach((m) => {
            const slot = plan[d]?.[m] as Slot | undefined;
            if (!slot) { vides.push({ day: d, meal: m }); return; }
            plats.push(slot);
            if (slot.side) plats.push(slot.side);
        }));

        const familles: Record<string, number> = { Viande: 0, Poisson: 0, 'Végé': 0, 'Légumes': 0 };
        plats.forEach((r) => {
            const famille = FAMILLE_PROTEINE[proteinOf(r)];
            if (famille) familles[famille] += 1;
            // Compté à part : un poulet aux légumes est une viande ET des légumes.
            if (assietteOf(r).legumes) familles['Légumes'] += 1;
        });

        const pays: string[] = [];
        plats.forEach((r) => ((r as any).tags || []).forEach((t: string) => {
            const k = String(t).toLowerCase();
            if (PAYS_LABEL[k] && !pays.includes(k)) pays.push(k);
        }));

        let lignes = 0;
        const rayons = new Set<string>();
        if (plats.length) {
            try {
                const items = buildConsolidatedItems(
                    plan as any, new Set<string>(), {}, mode === 'jourj', mode !== 'jourj',
                );
                lignes = items.length;
                items.forEach((it) => rayons.add(rayonOf(it.name, {})));
            } catch { /* le portrait est un bonus : jamais il ne casse la page */ }
        }
        return { total: plats.length, familles, pays, vides, lignes, rayons: rayons.size };
    }, [plan, mode]);

    /** Les barres du téléphone : pour chaque repas posé, ce qu'il contient. */
    const assiettes = useMemo(() => {
        const jours: string[] = mode === 'jourj' ? [JOUR_J] : [...DAYS];
        const creneaux: string[] = mode === 'jourj' ? COURSES.map((c) => c.label) : [...MEALS];
        const compte: Record<keyof Assiette, number> = {
            viandeRouge: 0, viandeBlanche: 0, poisson: 0, proteines: 0, legumes: 0, feculents: 0,
        };
        let repas = 0;
        jours.forEach((d) => creneaux.forEach((m) => {
            const slot = plan[d]?.[m] as Slot | undefined;
            if (!slot) return;
            repas += 1;
            const parts = [assietteOf(slot), ...(slot.side ? [assietteOf(slot.side)] : [])];
            (Object.keys(compte) as (keyof Assiette)[]).forEach((k) => {
                if (parts.some((a) => a[k])) compte[k] += 1;
            });
        }));
        return { repas, compte };
    }, [plan, mode]);

    /** Ce que le choix en cours doit accepter. */
    const pickerFilter = useMemo(() => {
        if (!picker) return undefined;
        // Accompagnement « 100 % de saison » : la règle est imposée ici, en plus de
        // la catégorie accompagnement (le filtre de la loupe ne peut pas la lever).
        if (picker.side && picker.saison) return (r: Recipe) => isTVSide(r) && estRecetteDeSaison(r);
        // Accompagnement : la loupe s'ouvre sur la catégorie « Accompagnements » (puce allumée, voir
        // `tagsInitiaux`) ; la retirer rend TOUTES les recettes — une salade, un reste de plat…
        if (picker.side) return posableEnSemaine;
        if (picker.day === JOUR_J) return COURSES.find((c) => c.label === picker.meal)?.accepts;
        // Créneau de semaine : tout ce qui se cuisine. On y met ce qu'on veut —
        // c'est « Composer » qui reste discipliné, pas la main de l'utilisateur.
        return posableEnSemaine;
    }, [picker]);

    /**
     * « Valider » : même logique que le planificateur existant — la liste
     * fusionnée relit les ingrédients DEPUIS le plan, on purge donc les
     * anciennes entrées issues du planificateur au lieu de les dupliquer.
     */
    const validate = () => {
        const slots = mode === 'jourj'
            ? COURSES.map((c) => plan[JOUR_J]?.[c.label]).filter(Boolean) as Slot[]
            : DAYS.flatMap((d) => MEALS.map((m) => plan[d]?.[m]).filter(Boolean) as Slot[]);
        // Les accompagnements comptent aussi dans les courses.
        const recipes: Recipe[] = slots.flatMap((s) => (s.side ? [s, s.side] : [s]));
        if (!recipes.length) return;
        haptic(12);
        // Remplir la liste = on la veut : si elle avait été vidée, elle revient d'abord.
        rendreListe();
        /*
         * Et on lève le masque « déjà consommé ». L'ancien « Vider » marquait toutes
         * les lignes du plan comme prises : ce masque survivait au remplissage, si
         * bien que la liste s'ouvrait VIDE, et que « Par jour » aussi. Remplir la
         * liste, c'est la vouloir : on repart des ingrédients du plan. Les cases
         * barrées (`shop-done`) ne bougent pas.
         */
        try {
            localStorage.removeItem('meal-week-checked');
            localStorage.removeItem('meal-week-checked-sig');
        } catch { /* noop */ }

        let data: Record<string, any> = {};
        try { data = JSON.parse(localStorage.getItem('magic-shopping-list') || '{}'); } catch { /* vide */ }
        Object.keys(data).forEach((k) => {
            if (data[k]?.source === 'planner' || data[k]?.count != null) delete data[k];
        });

        const lines = new Set<string>();
        const rayonCount = new Map<string, number>();
        const items: { name: string; checked: boolean }[] = [];
        recipes.forEach((recipe) => {
            (recipe.ingredients || []).forEach((i: any) => {
                if (!i?.name) return;
                const p = parseIngredient(`${i.quantity || ''} ${i.name || ''}`.trim());
                if (!p.name) return;
                const k = `${normalizeIng(p.name)}|${p.unit}`;
                if (lines.has(k)) return;
                lines.add(k);
                const rid = rayonOf(p.name, {});
                rayonCount.set(rid, (rayonCount.get(rid) || 0) + 1);
                // Libellé lisible (quantité + nom) réellement stocké dans la liste.
                const label = `${i.quantity ? i.quantity + ' ' : ''}${i.name}`.trim();
                items.push({ name: label, checked: false });
            });
        });

        // On écrit RÉELLEMENT le menu dans la liste (bug : seule la purge était sauvée
        // → liste vide). Une entrée « planner » agrégée, dédoublonnée par rayon.
        if (items.length) {
            data['planner-menu'] = {
                title: 'Mon menu planifié',
                source: 'planner',
                count: items.length,
                ingredients: items,
            };
        }

        ecrireStock('magic-shopping-list', JSON.stringify(data));
        /*
         * Pas de message : on va DIRECTEMENT à la liste, réglée sur ce qu'on vient
         * de planifier — le menu spécial seul depuis l'onglet Menu spécial, la
         * semaine seule depuis l'onglet Semaine. Les bascules de la liste
         * permettent ensuite d'afficher l'autre.
         */
        const jourJ = mode === 'jourj';
        ecrireStock('week-in-fused', jourJ ? 'false' : 'true');
        ecrireStock('jourj-in-fused', jourJ ? 'true' : 'false');
        try { sessionStorage.setItem('courses-vue', 'semaine'); } catch { /* noop */ }
        window.dispatchEvent(new Event('shoppingListUpdated'));
        setRecap(null);
        // Au bureau, le planificateur est un panneau : la liste s'ouvre à sa place.
        if (embedded) window.dispatchEvent(new Event('magic-open-courses'));
        else router.push('/tv-courses');
    };

    /**
     * Sélection du compositeur : trois familles, cumulables.
     * Entre familles c'est un ET (Italie ET Express), dans une famille un OU
     * (Italie OU Grèce) — comme les filtres du menu.
     */
    type Sel = Record<FilterGroup, string[]>;
    const EMPTY_SEL: Sel = { categorie: [], pays: [], tendances: [] };
    const [sel, setSel] = useState<Sel>(EMPTY_SEL);
    const [fam, setFam] = useState<FilterGroup>('tendances');
    const [famQuery, setFamQuery] = useState('');
    const [famAll, setFamAll] = useState(false);
    // La liste de la famille se replie dès qu'un choix est fait.
    const [famOpen, setFamOpen] = useState(true);
    const selCount = sel.categorie.length + sel.pays.length + sel.tendances.length;

    const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const FAM_LABEL: Record<FilterGroup, string> = { tendances: 'Tendances', pays: 'Pays', categorie: 'Catégories' };
    /** Les libellés partagés portent un emoji de tête ; le compositeur n'en veut pas. */
    const plain = (label: string) => label.replace(/^[^\p{L}]+/u, '').trim();

    /** Une recette passe si CHAQUE famille cochée trouve au moins un de ses tags. */
    const selFits = useCallback((r: Recipe, s: Sel) => {
        const groups = [s.categorie, s.pays, s.tendances].filter((g) => g.length);
        if (!groups.length) return true;
        // L'utilisateur a coché une catégorie lui-même : les garde-fous des thèmes
        // (« Express » écarte les desserts) n'ont plus lieu d'être.
        const opts = { ignoreCategoryGuards: !!s.categorie.length };
        return groups.every((g) => g.some((t) => matchesTag(r, t, opts)));
    }, []);

    // Combien de recettes répondent VRAIMENT à la sélection, dans le rôle attendu
    // (un créneau de semaine veut un plat). Sans ce compte, on coche trois filtres
    // et on découvre après coup que la semaine est hors sujet.
    const [smart, setSmart] = useState({ express: false });

    /* Durée totale (préparation + cuisson) : c'est elle que « Express » regarde,
       et c'est EXACTEMENT celle qu'affiche la fiche du planning (totalMinutes,
       arrondie à 5 min) : un plat annoncé « 35 min » ne doit jamais passer le
       filtre. Plafond strict, sans palier de repli : « Express » = 30 min max. */
    const dureeTotale = useCallback((r: Recipe) => totalMinutes(r), []);
    const EXPRESS_MAX = 30;

    const selMatches = useMemo(() => {
        const accepts = mode === 'semaine' ? isTVMain : (r: Recipe) => isCookable(r);
        const base = mockRecipes.filter((r) => r.image && accepts(r) && selFits(r, sel));
        // Express se CUMULE avec les tendances cochées : le compte annoncé sur le
        // bouton doit le montrer, sinon rien ne dit que l'option sert à quelque chose.
        if (!smart.express || mode !== 'semaine') return base.length;
        return base.filter((r) => dureeTotale(r) <= EXPRESS_MAX).length;
    }, [sel, mode, selFits, smart.express, dureeTotale]);

    // Nombre de créneaux à remplir : sert à prévenir quand la sélection est trop
    // étroite pour la semaine (14 repas) ou le menu du Menu spécial.
    const NEEDED = mode === 'semaine' ? DAYS.length * MEALS.length : COURSES.filter((c) => c.label !== 'Accompagnement').length;

    // Recettes admissibles dans ce mode, avant tout filtre : la base des comptes.
    const famPool = useMemo(() => {
        const accepts = mode === 'semaine' ? isTVMain : (r: Recipe) => isCookable(r);
        return mockRecipes.filter((r) => r.image && accepts(r));
    }, [mode]);

    const famItems = useMemo(() => {
        // Une puce n'apparaît que si, combinée aux AUTRES familles cochées, elle
        // donne au moins une recette (un plat + un pays → seules les tendances
        // qui ont des recettes). Une puce déjà cochée reste, pour pouvoir la retirer.
        const all = FILTER_GROUPS[fam].filter((i) =>
            sel[fam].includes(i.tag) || famPool.some((r) => selFits(r, { ...sel, [fam]: [i.tag] })),
        );
        const q = norm(famQuery.trim());
        return q ? all.filter((i) => norm(i.label).includes(q)) : all;   // l'emoji ne gêne pas : norm() le laisse hors des lettres
    }, [fam, famQuery, sel, famPool, selFits]);

    const toggleSel = (tag: string) => {
        haptic(6);
        setSel((prev) => {
            const cur = prev[fam];
            return { ...prev, [fam]: cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag] };
        });
        // Pays et catégories se replient une fois le choix fait ; les tendances
        // restent ouvertes pour en cumuler plusieurs, jusqu'à un nouvel appui sur
        // l'onglet « Tendances ».
        if (fam !== 'tendances') setFamOpen(false);
    };

    // Le menu du Menu spécial se remplit course par course (apéritif, entrée, plat…) :
    // choisir une « catégorie » n'a pas de sens, on ne propose que pays et tendances.
    useEffect(() => {
        if (mode !== 'jourj') return;
        setSel((p) => (p.categorie.length ? { ...p, categorie: [] } : p));
        setFam((f) => (f === 'categorie' ? 'tendances' : f));
    }, [mode]);

    const [composer, setComposer] = useState(false);
    /*
     * Téléphone : la page s'ouvre sur la barre des jours, collée en haut ; l'en-tête
     * (titre, prix, bilan, Semaine / Menu spécial) se découvre en remontant.
     * Une seule fois à l'arrivée sur la page : on ne reprend jamais la main sur le
     * doigt de l'utilisateur ensuite.
     */
    /*
     * Barre des jours : transparente tant qu'elle est à sa place (le dégradé de la page passe
     * dessous, sans coupure), opaque seulement une fois collée en haut (rien ne doit passer
     * derrière). Le CSS lit `data-colle`.
     */
    useEffect(() => {
        if (embedded || mode !== 'semaine') return;
        let raf = 0;
        const maj = () => {
            raf = 0;
            const sentinelle = document.querySelector<HTMLElement>('[data-plan-sentinelle]');
            const jours = document.querySelector<HTMLElement>('[data-plan-jours]');
            if (!sentinelle || !jours) return;
            const colle = sentinelle.getBoundingClientRect().top <= 0.5;
            if (jours.dataset.colle !== (colle ? '1' : '0')) jours.dataset.colle = colle ? '1' : '0';
        };
        const planifier = () => { if (!raf) raf = requestAnimationFrame(maj); };
        maj();
        const iv = window.setInterval(maj, 250);   // filet : l'en-tête peut changer de taille sans défilement
        window.addEventListener('scroll', planifier, { passive: true });
        window.addEventListener('resize', planifier);
        return () => {
            if (raf) cancelAnimationFrame(raf);
            clearInterval(iv);
            window.removeEventListener('scroll', planifier);
            window.removeEventListener('resize', planifier);
        };
    }, [embedded, mode]);

    const ouvertureFaite = useRef(false);
    useEffect(() => {
        if (embedded || mode !== 'semaine') return;
        if (!window.matchMedia('(max-width: 700px)').matches) return;
        // Place naturelle de la barre des jours (le repère sans hauteur n'est jamais collé).
        const haut = () => {
            // On cale la page sur « Semaine / Menu spécial » (collé en haut), la barre des
            // jours et les deux premières cartes juste dessous : rien d'autre à l'écran.
            const m = document.querySelector<HTMLElement>('[data-plan-modes]');
            return m ? Math.max(0, Math.round(m.getBoundingClientRect().top + window.scrollY - 8 - zoneHaute())) : null;
        };
        let cible = -1;        // où la page était calée la dernière fois
        const poser = (h: number) => {
            // Peu de repas : la page est trop courte pour caler « Semaine / Menu spécial » en
            // haut. On la rallonge juste ce qu'il faut, UNE fois, à l'arrivée.
            const page = document.querySelector<HTMLElement>('[data-plan-page]');
            if (page && document.documentElement.scrollHeight < h + window.innerHeight) {
                page.style.minHeight = `${h + window.innerHeight}px`;
            }
            window.scrollTo(0, h);
            cible = h;
        };
        // Plus de saut vers le repas du soir : on arrive TOUJOURS calé sur « Semaine / Menu spécial »,
        // les deux premières cartes dessous (voir l'ajustement des cartes plus haut).
        const aller = () => {
            const h = haut();
            if (h === null) return false;
            poser(h);
            return true;
        };
        // Le pager et les polices arrivent un peu après le premier rendu : on recale
        // tant que la main n'a pas bougé.
        const ids: number[] = [];
        let derniere = -1;
        const tick = () => { if (aller()) derniere = window.scrollY; };
        if (!ouvertureFaite.current) {
            tick();
            // Jusqu'à 1,6 s : le planning (cartes midi / soir) se charge après le premier rendu.
            [80, 250, 600, 1000, 1600].forEach((d) => ids.push(window.setTimeout(() => {
                if (Math.abs(window.scrollY - derniere) < 2 || window.scrollY < 2) tick();
                if (d === 1600) ouvertureFaite.current = true;
            }, d)));
        }
        /*
         * Ensuite : l'en-tête change de taille (« Semaine / Menu spécial » et le bilan n'existent
         * qu'une fois un repas posé ; ils disparaissent avec « Effacer »). La barre des jours
         * descend ou monte, mais le défilement, lui, ne bouge pas : on la voyait quitter le haut.
         * Tant que l'on est calé sur elle (à 4 px près), on suit sa nouvelle place. Si la main
         * est ailleurs (remontée dans l'en-tête, ou plus bas dans les repas), on n'y touche pas.
         */
        // Le navigateur « ancre » le défilement sur un élément visible et le décale quand l'en-tête grandit
        // (164 → 207 sans que la main bouge) : on le coupe, la barre suit par le code ci-dessous.
        const ancrage = document.documentElement.style.overflowAnchor;
        document.documentElement.style.overflowAnchor = 'none';
        const suivre = window.setInterval(() => {
            // Planning vide à l'ouverture : « Semaine / Menu spécial » n'existait pas encore, donc pas de
            // calage. Dès que le premier repas est posé, on cale la page dessus, comme à l'arrivée
            // (sinon on voyait le bilan et les cartes d'en-tête au-dessus du jour).
            if (cible < 0) {
                const h0 = haut();
                if (h0 !== null) poser(h0);
                return;
            }
            const h = haut();
            if (h === null || cible < 0 || h === cible) return;
            // Calée : sur la place mémorisée, ou rabattue contre le bas d'une page devenue plus courte
            // (le navigateur ramène alors le défilement sous la cible, sans que la main y soit pour rien).
            const bas = document.documentElement.scrollHeight - window.innerHeight;
            const calee = Math.abs(window.scrollY - cible) < 4 || (window.scrollY <= cible && window.scrollY >= bas - 2);
            if (calee) poser(h);
            else cible = h;       // on mémorise la nouvelle place sans bouger
        }, 120);
        return () => { ids.forEach(clearTimeout); clearInterval(suivre); document.documentElement.style.overflowAnchor = ancrage; };
    }, [embedded, mode]);

    /*
     * La feuille « Composer » part dans <body>. Posée dans la page, elle
     * atterrissait EN BAS : le planificateur crée son propre contexte (verre
     * dépoli, calques fixes) et `position: fixed` n'y couvre plus l'écran.
     */
    const [monte, setMonte] = useState(false);
    useEffect(() => { setMonte(true); }, []);
    const [showTimeline, setShowTimeline] = useState(false);
    // Semaine intelligente : express en semaine.

    // Déroulé de la soirée (Menu spécial) : un item par plat du menu, avec sa part
    // active (prépa) et passive (four/frigo) devinée depuis les étapes.
    const timelineItems = useMemo<TimelineInput[]>(() => {
        if (mode !== 'jourj') return [];
        const out: TimelineInput[] = [];
        COURSES.forEach((c) => {
            const slot = plan[JOUR_J]?.[c.label] as Slot | undefined;
            if (!slot) return;
            const push = (r: any, label: string) => {
                const { active, passive } = timingFromSteps(r.steps);
                out.push({
                    key: `${label}-${r.id}`, label, title: decodeHtml(r.title || ''),
                    active, passive, activeLabel: 'Prépa', passiveLabel: passiveLabelFor(r.steps),
                    readyOffset: COURSE_OFFSET[label] ?? 20,
                });
            };
            push(slot, c.label);
            if (slot.side) push(slot.side, 'Accompagnement');
        });
        return out;
    }, [mode, plan]);

    // La recette derrière chaque étape du déroulé : toucher l'étape ouvre sa fiche.
    const recettesDuDeroule = useMemo(() => {
        const m = new Map<string, Recipe>();
        COURSES.forEach((c) => {
            const slot = plan[JOUR_J]?.[c.label] as Slot | undefined;
            if (!slot) return;
            m.set(`${c.label}-${slot.id}`, slot);
            if (slot.side) m.set(`Accompagnement-${slot.side.id}`, slot.side as Recipe);
        });
        return m;
    }, [plan]);
    // La fiche ouverte DEPUIS le déroulé : celui-ci s'efface derrière elle et
    // revient dès qu'on la ferme (il se tient à 26000, la fiche à 20000).
    const [ficheDuDeroule, setFicheDuDeroule] = useState(false);
    const ouvrirRecetteDuDeroule = (key: string) => {
        const r = recettesDuDeroule.get(key);
        if (!r) return;
        haptic(8);
        setFicheDuDeroule(true);
        setDetail(r);
    };

    const shuffle = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5);

    /**
     * Compose tout le menu d'un coup, sur une tendance facultative. Les plats ne
     * se répètent pas, les protéines alternent, et un plat servi nu reçoit sa
     * garniture — comme le ferait un menu proposé à la main.
     */
    const compose = (chosen: Sel | null) => {
        haptic(12);
        setComposer(false);
        const sub = chosen || EMPTY_SEL;
        const tagged = !!(sub.categorie.length || sub.pays.length || sub.tendances.length);
        // Nouveau menu = liste fraîche : on efface les marques « déjà pris » qui
        // masqueraient les créneaux réécrits dans « La semaine ».
        try { localStorage.removeItem('meal-week-checked'); } catch { /* noop */ }
        const fits = (r: Recipe) => selFits(r, sub);

        const next: Plan = { ...plan };
        const used = new Set<string>();
        const dejaMains: Empreinte[] = [];
        const dejaSides: Empreinte[] = [];
        let precEmp: Empreinte | undefined;
        const memeJourEmp: Empreinte[] = [];
        const sides = shuffle(sidePool(CATALOGUE_AUTO).filter(fits).length >= 6
            ? sidePool(CATALOGUE_AUTO).filter(fits)
            : sidePool(CATALOGUE_AUTO));


        // Combien de créneaux la tendance n'a PAS pu remplir. On ne peut pas
        // laisser un trou dans la semaine, mais on doit le dire : sinon on
        // annonce « Express » et on sert un plat de trois quarts d'heure.
        let offTrend = 0;
        /* Combien de créneaux n'ont aucune recette de 30 min max malgré « Express ». */
        let offExpress = 0;

        const pickFrom = (accepts: (r: Recipe) => boolean, opts?: { lastProtein?: string; express?: boolean; viande?: boolean }): Recipe | null => {
            /*
             * Express resserre le vivier AVANT tout le reste, en même temps que
             * les tendances : les deux se cumulent. Appliqué après coup, il
             * tombait dès que la variété des protéines avait déjà fait son tri.
             */
            const resserrer = (liste: Recipe[]): Recipe[] => {
                if (!opts?.express) return liste;
                // Plafond STRICT : jamais de repli sur du plus long. Vide = on le dira.
                return liste.filter((r) => dureeTotale(r) <= EXPRESS_MAX);
            };
            /*
             * Le plat principal d'un repas contient TOUJOURS de la viande ou du poisson :
             * jamais un plat de légumes seul. S'il n'en reste aucun dans ce que
             * l'utilisateur a demandé (tendance végétarienne…), on garde sa demande.
             */
            const avecViande = (liste: Recipe[]): Recipe[] => {
                if (!opts?.viande) return liste;
                const v = liste.filter(aDeLaViande);
                return v.length ? v : liste;
            };
            const onTrend = avecViande(resserrer(CATALOGUE_AUTO.filter((r) => r.image && accepts(r) && fits(r))));
            if (!onTrend.length && tagged) offTrend++;
            const pool = onTrend.length ? onTrend : avecViande(resserrer(CATALOGUE_AUTO.filter((r) => r.image && accepts(r))));
            if (!pool.length) {
                if (opts?.express) offExpress++;   // aucune recette de 30 min max : créneau laissé vide
                return null;
            }

            const fresh = pool.filter((r) => !used.has(String(r.id)));
            let from = fresh.length ? fresh : pool;

            // Protéine différente de la veille (préférence, pas obligation).
            const varied = from.filter((r) => proteinOf(r) !== opts?.lastProtein);
            if (varied.length) from = varied;

            // Choix par empreinte : protéine, pays, féculent, type et mots du titre
            // déjà présents dans la semaine sont pénalisés (voir composerSemaine.ts).
            const pick = choisir(from, empreinteDe, dejaMains,
                { precedent: precEmp, memeJour: memeJourEmp, paysImposes: sub.pays, garnitures: dejaSides }) ?? from[0];
            used.add(String(pick.id));
            const emp = empreinteDe(pick);
            dejaMains.push(emp);
            precEmp = emp;
            memeJourEmp.push(emp);
            return pick;
        };

        const usedSides = new Set<string>();
        const withSide = (main: Recipe, express = false): Slot => {
            if (hasSideIncluded(main) || isSweet(main)) return main as Slot;
            // Express : l'accompagnement compte aussi, il s'affiche avec sa durée.
            const poolSides = express ? sides.filter((r) => dureeTotale(r) <= EXPRESS_MAX) : sides;
            // Garniture : celle qui complète le plat, sans féculent en double.
            let side: Recipe | undefined;
            let min = Infinity;
            for (const s of poolSides) {
                if (usedSides.has(String(s.id))) continue;
                const sc = penaliteAccompagnement(s, main, dejaSides, dejaMains) + Math.random() * 4;
                if (sc < min) { min = sc; side = s; }
            }
            if (side) { usedSides.add(String(side.id)); dejaSides.push(empreinteDe(side)); }
            return side ? ({ ...main, side } as Slot) : (main as Slot);
        };

        if (mode === 'jourj') {
            next[JOUR_J] = {};
            COURSES.forEach((c) => {
                if (c.label === 'Accompagnement') return; // rattaché au plat
                const pick = pickFrom(c.accepts);
                if (pick) next[JOUR_J][c.label] = c.label === 'Plat' ? withSide(pick) : (pick as Slot);
            });
        } else {
            let last: string | undefined;
            DAYS.forEach((d, di) => {
                next[d] = {};
                memeJourEmp.length = 0;
                // Express en SEMAINE (Lun→Ven), plats plus libres le week-end.
                const express = smart.express && di < 5;
                MEALS.forEach((m) => {
                    const pick = pickFrom(isTVMain, { lastProtein: last, express, viande: true });
                    if (!pick) return;
                    last = proteinOf(pick);
                    next[d][m] = withSide(pick, express);
                });
                if (!Object.keys(next[d]).length) delete next[d];
            });
        }
        save(next);
        setRecap(null);

        // Plus de bulle de succès (« Au hasard · 14 repas composés ») : décision du
        // 2026-12-28. On ne parle QUE si la promesse n'a pas pu être tenue — un
        // créneau hors filtre ou laissé vide faute de recette de 30 min max.
        const labelOf = (g: FilterGroup, t: string) =>
            plain(FILTER_GROUPS[g].find((i) => i.tag === t)?.label || t) || t;
        if (mode !== 'jourj' && (offTrend > 0 || offExpress > 0)) {
            const what = tagged
                ? ([...sub.categorie.map((t) => labelOf('categorie', t)),
                    ...sub.pays.map((t) => labelOf('pays', t)),
                    ...sub.tendances.map((t) => labelOf('tendances', t))].join(' + '))
                : 'Au hasard';
            const enTete = smart.express ? `Express · ${what}` : what;
            const msg = offTrend > 0
                ? `${enTete} — ${offTrend} créneau${offTrend > 1 ? 'x' : ''} hors filtre, faute de recette`
                : `${enTete} — ${offExpress} créneau${offExpress > 1 ? 'x' : ''} laissé${offExpress > 1 ? 's' : ''} vide${offExpress > 1 ? 's' : ''}, faute de recette de 30 min max`;
            window.dispatchEvent(new CustomEvent('magic-toast-notify', { detail: msg }));
        }
    };

    /**
     * « Voilà ce qu'on mange samedi » : le menu part sous forme de LIEN.
     *
     * On envoie un instantané — le menu partagé ne bougera plus quand on
     * réorganisera sa semaine. La liste de courses est calculée ici, avec le
     * moteur du site : la page publique se contente d'afficher.
     */
    const partagerCeMenu = async () => {
        if (partage === 'en-cours' || !planned) return;
        haptic(10);
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
            window.dispatchEvent(new CustomEvent('magic-toast-notify', { detail: 'Connecte-toi pour partager ton menu.' }));
            return;
        }
        setPartage('en-cours');
        let liste: Record<string, any> = {};
        try { liste = JSON.parse(localStorage.getItem('magic-shopping-list') || '{}'); } catch { /* liste vide */ }
        const instantane = preparerMenu(plan, {
            mode: mode === 'jourj' ? 'jourj' : 'semaine',
            titre: mode === 'jourj' ? 'Le menu du grand jour' : 'Le menu de la semaine',
            liste,
        });
        const { url, erreur } = await partagerMenu(instantane, session.access_token);
        setPartage('repos');
        if (!url) {
            window.dispatchEvent(new CustomEvent('magic-toast-notify', { detail: erreur || 'Le partage n’a pas abouti.' }));
            return;
        }
        const texte = mode === 'jourj' ? 'Voilà le menu du grand jour' : 'Voilà ce qu’on mange cette semaine';
        try {
            if (navigator.share) await navigator.share({ title: instantane.titre, text: texte, url });
            else {
                await navigator.clipboard.writeText(url);
                window.dispatchEvent(new CustomEvent('magic-toast-notify', { detail: 'Lien copié — il n’attend qu’à être envoyé.' }));
            }
        } catch { /* partage annulé : le lien existe, on n'insiste pas */ }
    };

    /**
     * Remplit un créneau au hasard, dans la bonne catégorie.
     *
     * Créneau « plat » (sideable) : le plat tiré contient TOUJOURS de la viande ou du poisson
     * (jamais des pommes de terre ou un plat de légumes seul, que la catégorie « plats »
     * laisse pourtant passer), et s'il ne porte pas déjà sa garniture, on lui en pose une.
     * Sans viande ni poisson dans le catalogue autorisé, on ne tire rien plutôt que de se tromper.
     */
    const surprise = (day: string, meal: string, accepts: (r: Recipe) => boolean, sideable = false) => {
        let pool = CATALOGUE_AUTO.filter((r) => r.image && accepts(r));
        if (sideable) pool = pool.filter(aDeLaViande);
        const pick = pool[Math.floor(Math.random() * pool.length)];
        if (!pick) return;
        haptic(8);
        if (sideable && !hasSideIncluded(pick) && !isSweet(pick)) {
            // La garniture qui complète le mieux ce plat (pas de féculent en double), avec un peu de hasard.
            let side: Recipe | undefined;
            let min = Infinity;
            for (const c of sidePool(CATALOGUE_AUTO)) {
                const sc = penaliteAccompagnement(c, pick, [], []) + Math.random() * 4;
                if (sc < min) { min = sc; side = c; }
            }
            setSlot(day, meal, side ? ({ ...pick, side } as Slot) : pick);
            return;
        }
        setSlot(day, meal, pick);
    };

    /** « Surprends-moi » pour l'accompagnement : la garniture qui complète le mieux le plat du créneau. */
    const surpriseSide = (day: string, meal: string) => {
        const main = plan[day]?.[meal];
        if (!main) return;
        let side: Recipe | undefined;
        let min = Infinity;
        for (const c of sidePool(CATALOGUE_AUTO)) {
            if (!c.image || c.id === main.side?.id) continue;
            const sc = penaliteAccompagnement(c, main, [], []) + Math.random() * 4;
            if (sc < min) { min = sc; side = c; }
        }
        if (!side) return;
        haptic(8);
        setSide(day, meal, side);
    };

    // ── Rendu d'un créneau (semaine ou Menu spécial) ─────────────────────────────
    /**
     * Poser la recette qu'on tient dans ce créneau.
     *
     * On repose la main tout de suite : le geste est fini, et la barre du bas
     * doit disparaître au moment où la carte apparaît, pas après.
     */
    const poserEnMain = (day: string, meal: string) => {
        if (!enMain) return;
        const remplace = plan[day]?.[meal];
        const venue = origineEnMain();
        haptic(14);
        /*
         * Une recette prise DANS la semaine se DÉPLACE : sa case de départ se
         * vide, et si la case d'arrivée était prise, les deux repas
         * s'échangent. Sans ça, prendre lundi pour poser jeudi laissait le plat
         * aux deux endroits.
         */
        if (venue && (venue.jour !== day || venue.repas !== meal)) {
            let next = poserRecette(plan, venue.jour, venue.repas, (remplace as Recipe) || null);
            next = poserRecette(next, day, meal, enMain);
            save(next);
        } else if (sideableSlot(day) && remplace && isTVSide(enMain)) {
            setSide(day, meal, enMain);        // un accompagnement copié se pose en accompagnement du plat
        } else if (sideableSlot(day)) {
            changerPlat(day, meal, enMain);   // le plat est remplacé, sa garniture reste
        } else {
            setSlot(day, meal, enMain);
        }
        // Une recette collée est posée : la main se referme, un seul collage par copie.
        reposer();
    };

    const SlotView = ({ day, meal, accepts, surprend, sideable }: {
        day: string; meal: string;
        accepts: (r: Recipe) => boolean;
        /** Ce que « Surprends-moi » a le droit de tirer (par défaut, ce que le créneau accepte). */
        surprend?: (r: Recipe) => boolean;
        sideable?: boolean;
    }) => {
        const slot = plan[day]?.[meal];
        // Viande ou poisson servi nu → on propose une garniture.
        const needsSide = !!slot && !!sideable && !hasSideIncluded(slot) && !isSweet(slot);

        return (
            <div className={styles.planSlot} data-creneau={`${day}|${meal}`}>
                <div className={styles.planSlotHead}>
                    <span className={styles.planMeal}>{meal}</span>
                </div>

                {slot ? (
                    <div className={`${styles.planPair} ${sideable ? styles.planPairSplit : ''}`}>
                        <div className={styles.planCardWrap}>
                        {/* Un tap sur la carte ouvre la fiche complète de la recette. */}
                        <button
                            className={`${styles.planCard} ${slot.fait ? styles.planCardFait : ''}`}
                            onClick={() => {
                                // Le clic qui suit un glissé n'ouvre pas la fiche.
                                if (Date.now() - apresTirage.current < 400) return;
                                // Une recette est en main : toucher la carte occupée la remplace.
                                if (enMain && creneauAccepte(enMain, day, meal)) { poserEnMain(day, meal); return; }
                                haptic(8); setDetail(slot);
                            }}
                            {...prises(day, meal)}
                        >
                            <img src={slot.image} alt="" className={styles.planCardImg} draggable={false} />
                            <div className={styles.planCardScrim} />
                            {/* Coche discrète « déjà cuisiné ». Un <span> et non un
                                <button> : elle vit DANS la carte, qui en est un. Elle
                                arrête l'appui pour ne ni ouvrir la fiche ni décoller
                                la carte. */}
                            <span
                                role="button"
                                tabIndex={0}
                                aria-pressed={!!slot.fait}
                                aria-label={slot.fait ? 'Marquer comme pas encore cuisiné' : 'Marquer comme cuisiné'}
                                className={`${styles.planFait} ${slot.fait ? styles.planFaitOn : ''}`}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => { e.stopPropagation(); haptic(slot.fait ? 8 : 14); basculerFait(day, meal); }}
                                onKeyDown={(e) => {
                                    if (e.key !== 'Enter' && e.key !== ' ') return;
                                    e.preventDefault(); e.stopPropagation(); basculerFait(day, meal);
                                }}
                            >
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                            </span>
                            {favoris.has(String(slot.id)) && (
                                <span className={styles.planFavori} aria-label="Dans tes favoris" role="img">
                                    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 2.7 5 6 5c2 0 3.2 1 4 2.2h4C14.8 6 16 5 18 5c3.3 0 5.1 3.4 3.6 6.8C19.5 16.4 12 21 12 21Z" /></svg>
                                </span>
                            )}
                            <div className={styles.planCardText} style={favoris.has(String(slot.id)) ? { right: 46 } : undefined}>
                                <div className={styles.planCardTitle}>{label(slot)}</div>
                                <div className={styles.planCardMeta}>
                                    {formatMinutes(totalMinutes(slot))} · Voir la recette ›
                                </div>
                            </div>
                        </button>
                        {/* Les actions sont des pastilles SUR la photo, comme celles de
                            l'accompagnement — plus une rangée de liens au-dessus. */}
                        <div className={styles.planCardPills}>
                            <button className={styles.planPill} aria-label="Copier" title="Copier" onClick={() => { haptic(8); prendreEnMain(slot, undefined, true); }}>
                                <IconePastille nom="copier" />
                            </button>
                            {enMain && creneauAccepte(enMain, day, meal) && (
                                <button className={`${styles.planPill} ${styles.planPillPoser}`} aria-label="Coller" title="Coller" onClick={() => poserEnMain(day, meal)}>
                                    <IconePastille nom="coller" />
                                </button>
                            )}
                            <button className={styles.planPill} aria-label="Changer" title="Changer" onClick={() => { haptic(8); ouvrirClavier(); setPicker({ day, meal }); }}>
                                <IconePastille nom="changer" />
                            </button>
                            <button className={`${styles.planPill} ${styles.planPillSurprise}`} aria-label="Surprends-moi" title="Surprends-moi" onClick={() => surprise(day, meal, surprend || accepts, !!sideable)}>
                                <IconePastille nom="surprise" />
                            </button>
                            <button className={`${styles.planPill} ${styles.planPillDanger}`} aria-label="Retirer" title="Retirer" onClick={() => { haptic(10); sideable ? retirerPlat(day, meal) : setSlot(day, meal, null); }}>
                                <IconePastille nom="retirer" />
                            </button>
                        </div>
                        </div>

                        {sideable && (
                            /* Sans accompagnement, TOUTE la case est un bouton : il fallait
                               viser le petit « + » au milieu d'un grand cadre vide. */
                            <div
                                className={`${styles.planSide} ${!slot.side && !needsSide ? styles.planSideTap : ''}`}
                                {...(!slot.side && !needsSide ? {
                                    role: 'button' as const,
                                    tabIndex: 0,
                                    onClick: () => { haptic(8); ouvrirClavier(); setPicker({ day, meal, side: true }); },
                                    onKeyDown: (e: ReactKeyboardEvent) => {
                                        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); haptic(8); ouvrirClavier(); setPicker({ day, meal, side: true }); }
                                    },
                                } : {})}
                            >
                                {slot.side ? (
                                    <>
                                        {/* La garniture est une carte à part entière, de la
                                            taille du plat : une vignette de 104 px à côté
                                            d'une photo pleine largeur ne se regardait pas. */}
                                        <button className={styles.planSideCard} onClick={() => { haptic(8); setDetail(slot.side!); }}>
                                            <img src={slot.side.image} alt="" className={styles.planCardImg} draggable={false} />
                                            <div className={styles.planCardScrim} />
                                            {/* Coche « déjà cuisiné » reportée du plat : quand le
                                                repas est fait, l'accompagnement l'est aussi. */}
                                            {slot.fait && (
                                                <span
                                                    className={`${styles.planFait} ${styles.planFaitOn}`}
                                                    aria-label="Cuisiné"
                                                >
                                                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                                                </span>
                                            )}
                                            <div className={styles.planCardText}>
                                                <div className={styles.planSideKicker}>Accompagnement</div>
                                                <div className={styles.planCardTitle}>{label(slot.side)}</div>
                                                <div className={styles.planCardMeta}>
                                                    {formatMinutes(totalMinutes(slot.side))} · Voir la recette ›
                                                </div>
                                            </div>
                                        </button>
                                        {/* Mêmes pastilles, au même endroit que sur la carte du plat. */}
                                        <div className={styles.planCardPills}>
                                            <button className={styles.planPill} aria-label="Copier" title="Copier" onClick={() => { haptic(8); prendreEnMain(slot.side as Recipe, undefined, true); }}>
                                                <IconePastille nom="copier" />
                                            </button>
                                            <button className={styles.planPill} aria-label="Changer" title="Changer" onClick={() => { haptic(8); ouvrirClavier(); setPicker({ day, meal, side: true }); }}>
                                                <IconePastille nom="changer" />
                                            </button>
                                            <button className={`${styles.planPill} ${styles.planPillSurprise}`} aria-label="Surprends-moi" title="Surprends-moi" onClick={() => surpriseSide(day, meal)}>
                                                <IconePastille nom="surprise" />
                                            </button>
                                            <button className={`${styles.planPill} ${styles.planPillDanger}`} aria-label="Retirer" title="Retirer" onClick={() => { haptic(10); setSide(day, meal, null); }}>
                                                <IconePastille nom="retirer" />
                                            </button>
                                        </div>
                                    </>
                                ) : needsSide ? (
                                    /* Deux choix, côte à côte dans la même case :
                                       « tous les accompagnements » (inchangé) et
                                       « 100 % légumes de saison » (même loupe, préfiltrée). */
                                    <div className={styles.planSideChoix}>
                                        <button
                                            type="button"
                                            className={`${styles.planSideAdd} ${styles.planSideTap}`}
                                            onClick={() => { haptic(8); ouvrirClavier(); setPicker({ day, meal, side: true }); }}
                                        >
                                            <span className={styles.planPlus}>+</span>
                                            Ajouter un accompagnement
                                            <span className={styles.planSideWhy}>ce plat est servi nu</span>
                                        </button>
                                        <button
                                            type="button"
                                            className={styles.planSideSaison}
                                            onClick={() => { haptic(8); ouvrirClavier(); setPicker({ day, meal, side: true, saison: true }); }}
                                        >
                                            100 % légumes de saison
                                        </button>
                                        <button
                                            type="button"
                                            className={styles.planSideSaison}
                                            onClick={() => surpriseSide(day, meal)}
                                        >
                                            Surprends-moi
                                        </button>
                                    </div>
                                ) : (
                                    /* Le plat porte déjà sa garniture (gratin, salade
                                       composée, plat complet) : on le DIT, plutôt que
                                       de laisser une moitié vide sans explication. */
                                    <div className={styles.planSideNone}>
                                        <span className={styles.planSideKicker}>Accompagnement</span>
                                        <span className={styles.planSideNoneText}>Ce plat {meal === MEALS[0] ? 'du midi' : 'du soir'} se suffit à lui-même.</span>
                                        <span className={styles.planSideAddLite}>
                                            + En ajouter un quand même
                                        </span>
                                        <button
                                            type="button"
                                            className={styles.planSideSaison}
                                            onClick={(e) => { e.stopPropagation(); surpriseSide(day, meal); }}
                                            onKeyDown={(e) => e.stopPropagation()}
                                        >
                                            Surprends-moi
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                ) : (
                    <div className={`${styles.planEmpty} ${enMain && creneauAccepte(enMain, day, meal) ? styles.planEmptyCible : ''}`}>
                        {enMain && creneauAccepte(enMain, day, meal) ? (
                            /* Une recette est en main : ce créneau ne propose plus de
                               choisir ni de tirer au sort — il propose de la recevoir. */
                            <button className={styles.planPoserGrand} onClick={() => poserEnMain(day, meal)}>
                                <img src={enMain.image} alt="" className={styles.planPoserVignette} draggable={false} />
                                <span className={styles.planPoserTexte}>
                                    <span className={styles.planPoserQuoi}>Coller ici</span>
                                    <span className={styles.planPoserNom}>{label(enMain)}</span>
                                </span>
                            </button>
                        ) : (
                            <>
                                <button className={styles.planAdd} onClick={() => { haptic(8); ouvrirClavier(); setPicker({ day, meal }); }}>
                                    <span className={styles.planPlus}>+</span>
                                    Choisir {meal === 'Plat' ? 'un plat' : 'une recette'}
                                </button>
                                <button className={styles.planSurprise} onClick={() => surprise(day, meal, surprend || accepts, !!sideable)}>
                                    Surprends-moi
                                </button>
                            </>
                        )}
                    </div>
                )}
            </div>
        );
    };

    /*
     * Barre du menu, repliée (on remonte la page) : « Composer », « Effacer » et « Liste de
     * courses » prennent la place de la dernière recette. La barre du menu n'a pas accès à
     * ces fonctions : elle envoie un signal, on y répond ici avec l'état du moment.
     */
    const actionsBarre = useRef({ composer: () => {}, vider: () => {}, courses: () => {} });
    actionsBarre.current = {
        composer: () => { haptic(8); setFamOpen(true); setComposer(true); },
        vider: () => { if (planned) clearAll(); },
        courses: () => { if (planned) validate(); },
    };
    useEffect(() => {
        const composerFn = () => actionsBarre.current.composer();
        const viderFn = () => actionsBarre.current.vider();
        const coursesFn = () => actionsBarre.current.courses();
        window.addEventListener('planner-composer', composerFn);
        window.addEventListener('planner-vider', viderFn);
        window.addEventListener('planner-courses', coursesFn);
        return () => {
            window.removeEventListener('planner-composer', composerFn);
            window.removeEventListener('planner-vider', viderFn);
            window.removeEventListener('planner-courses', coursesFn);
        };
    }, []);
    useEffect(() => {
        window.dispatchEvent(new CustomEvent('planner-etat', { detail: { planne: !!planned } }));
    }, [planned]);

    // Desktop : choisir une recette se fait EN PLACE dans le panneau, comme la
    // page Recherche (barre latérale à gauche), pas en calque plein écran.
    // La croix en haut à droite ramène au planificateur.
    /*
     * Téléphone : les deux premières cartes du jour affiché doivent finir JUSTE au-dessus de la
     * barre du menu, quand la page est calée sur « Semaine / Menu spécial » (voir `haut()` plus
     * bas). On mesure la vraie barre et la vraie zone d'encoche au lieu de les supposer : la
     * hauteur des cartes (`--carte-h`) est corrigée d'après l'écart constaté.
     */
    useEffect(() => {
        if (embedded || mode !== 'semaine' || !window.matchMedia('(max-width: 700px)').matches) return;
        /*
         * TOUS les jours sont réglés d'avance, pas seulement celui qu'on regarde : régler le jour à
         * l'arrivée changeait la hauteur de sa carte pendant — et après — le glissement (mesure prise
         * pendant que le jour s'estompe et rétrécit, puis refaite au repos), donc la photo bougeait,
         * se recadrait, avant de se fixer. Là, le jour arrive déjà à sa taille définitive.
         */
        const ajuster = () => {
            const pager = pagerRef.current;
            const modes = document.querySelector<HTMLElement>('[data-plan-modes]');
            const barre = document.getElementById('bottom-nav')?.querySelector<HTMLElement>('[class*="multiPillContainer"]');
            if (!pager || !modes || !barre) return;
            Array.from(pager.children).forEach((page) => {
                const pg = page as HTMLElement;
                const grille = pg.querySelector<HTMLElement>('[class*="semaineGrid"]');
                if (!grille) return;
                // Les jours voisins sont réduits pendant le glissement : on mesure à taille réelle.
                const transform = pg.style.transform;
                pg.style.transform = 'none';
                try { ajusterUne(grille, modes, barre); } finally { pg.style.transform = transform; }
            });
        };
        const ajusterUne = (grille: HTMLElement, modes: HTMLElement, barre: HTMLElement) => {
            const pose = (h: number) => grille.style.setProperty('--carte-h', `${Math.round(h)}px`);
            const calage = modes.getBoundingClientRect().top + window.scrollY - 8 - zoneHaute();   // scrollY d'arrivée
            const cibleBas = calage + barre.getBoundingClientRect().top - 8;                          // en coordonnées de page
            const nomExact = (e: HTMLElement, nom: string) => Array.from(e.classList).some((c) => c === nom || c.includes(`_${nom}__`));
            /*
             * UN SEUL repas posé (l'autre est une ligne « Ajouter le repas du… ») : tout le jour tient
             * au-dessus de la barre — la carte en grand, la case d'accompagnement (« se suffit à
             * lui-même » ou « Ajouter… » + pastilles) et la ligne d'ajout. Avant, on ne comptait que
             * deux blocs et la case d'accompagnement tombait derrière la barre.
             */
            const unSeul = !!grille.querySelector('[class*="planAjoutLigne"]') && !!grille.querySelector('[class*="planCardWrap"]');
            const items = () => {
                const liste = Array.from(grille.querySelectorAll<HTMLElement>('div, button'))
                    .filter((e) => (nomExact(e, 'planCardWrap') || nomExact(e, 'planSide') || nomExact(e, 'planAjoutLigne'))
                        && (unSeul || !e.querySelector('[class*="planSideNone"]')) && e.getBoundingClientRect().height > 20)
                    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
                return unSeul ? liste : liste.slice(0, 2);
            };
            const mesurer = () => {
                const deux = items();
                if (deux.length < 2) return null;
                const bas = deux[deux.length - 1].getBoundingClientRect().bottom + window.scrollY;
                const nb = deux.filter((e) => nomExact(e, 'planCardWrap') || !!e.querySelector('[class*="planSideCard"]')).length;
                return { ecart: cibleBas - bas, nb };
            };
            let h = parseFloat(getComputedStyle(grille).getPropertyValue('--carte-h')) || 200;
            for (let i = 0; i < 2; i++) {
                const m = mesurer();
                if (!m || !m.nb || Math.abs(m.ecart) < 1) break;
                h = Math.max(110, Math.min(560, h + m.ecart / m.nb));
                pose(h);
            }
        };
        let r1 = 0, r2 = 0;
        const planifier = () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(ajuster); }); };
        planifier();
        const t = window.setTimeout(planifier, 700);   // polices et images arrivent un peu après
        window.addEventListener('resize', planifier);
        return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); clearTimeout(t); window.removeEventListener('resize', planifier); };
    }, [mode, plan, embedded]);

    /*
     * Téléphone : quand le doigt s'arrête dans l'en-tête (entre le haut de page et « Semaine / Menu
     * spécial »), la page glisse doucement vers l'un des deux — plus de bas de tuiles à moitié
     * visible. Ce n'est PAS de l'aimantation CSS : elle retenait le défilement et obligeait à
     * insister. Ici on ne fait rien tant que le doigt bouge, ni plus bas dans les repas.
     */
    useEffect(() => {
        if (embedded || mode !== 'semaine' || !window.matchMedia('(max-width: 700px)').matches) return;
        let doigt = false;
        let minuteur = 0;
        const calage = () => {
            const m = document.querySelector<HTMLElement>('[data-plan-modes]');
            return m ? Math.max(0, Math.round(m.getBoundingClientRect().top + window.scrollY - 8 - zoneHaute())) : null;
        };
        const poser = () => {
            if (doigt) return;
            const c = calage();
            const y = window.scrollY;
            if (c === null || y < 2 || y > c - 4) return;
            window.scrollTo({ top: y < c / 2 ? 0 : c, behavior: 'smooth' });
        };
        const onScroll = () => { clearTimeout(minuteur); minuteur = window.setTimeout(poser, 160); };
        const debut = () => { doigt = true; clearTimeout(minuteur); };
        const fin = () => { doigt = false; clearTimeout(minuteur); minuteur = window.setTimeout(poser, 160); };
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('touchstart', debut, { passive: true });
        window.addEventListener('touchend', fin, { passive: true });
        window.addEventListener('touchcancel', fin, { passive: true });
        return () => {
            clearTimeout(minuteur);
            window.removeEventListener('scroll', onScroll);
            window.removeEventListener('touchstart', debut);
            window.removeEventListener('touchend', fin);
            window.removeEventListener('touchcancel', fin);
        };
    }, [embedded, mode]);

    /*
     * Téléphone : le pager prend la hauteur du jour AFFICHÉ, pas celle du jour le plus
     * rempli de la semaine. Sinon un lundi à deux cartes se défilait sur la hauteur d'un
     * mercredi à quatre, avec du vide sous la dernière carte.
     */
    useEffect(() => {
        const pager = pagerRef.current;
        if (!pager || window.innerWidth >= 1024) return;
        const jour = pager.children[index] as HTMLElement | undefined;
        if (!jour) return;
        const ajuster = () => {
            // En plein glissement (deux jours à moitié visibles) on garde la hauteur du plus haut des
            // deux : changer d'index à mi-course raccourcissait le cadre et coupait la carte qui arrive.
            const L = largeurPage(pager);
            const f = pager.scrollLeft / L;
            const enGlisse = Math.abs(f - Math.round(f)) > 0.004;
            if (enGlisse) {
                const a = pager.children[Math.floor(f)] as HTMLElement | undefined;
                const b = pager.children[Math.ceil(f)] as HTMLElement | undefined;
                if (a && b) pager.style.height = `${Math.max(a.offsetHeight, b.offsetHeight)}px`;
                return;
            }
            pager.style.height = `${(pager.children[Math.round(f)] as HTMLElement | undefined)?.offsetHeight ?? jour.offsetHeight}px`;
            // La page est toujours assez haute pour être calée sur « Semaine / Menu spécial » : sur un
            // jour court, le navigateur ne ramène plus la position tout en haut à l'arrivée du jour.
            const m = document.querySelector<HTMLElement>('[data-plan-modes]');
            const page = document.querySelector<HTMLElement>('[data-plan-page]');
            if (m && page) {
                const calage = Math.max(0, m.getBoundingClientRect().top + window.scrollY - 8 - zoneHaute());
                page.style.minHeight = `${Math.ceil(calage + window.innerHeight)}px`;
            }
            const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
            if (window.scrollY > maxY) window.scrollTo(0, maxY);
        };
        ajuster();
        const veille = new ResizeObserver(ajuster);
        veille.observe(jour);
        return () => { veille.disconnect(); pager.style.height = ''; };
    }, [index, mode]);

    if (embedded && picker) {
        const quoi = picker.side ? 'un accompagnement' : picker.meal === 'Plat' ? 'un plat' : 'une recette';
        return (
            <div className={`${styles.page} ${styles.embedded}`}>
                <TVSpotlight
                    embedded
                    fermable
                    open
                    onClose={() => setPicker(null)}
                    filter={pickerFilter}
                    tagsInitiaux={picker.side ? (picker.saison ? [TAG_SAISON] : ['accompagnements']) : []}
                    hint="Retour au planificateur"
                    previewBeforeSelect
                    entete={{
                        surTitre: picker.day === JOUR_J ? 'Planificateur · Menu spécial' : `Planificateur · ${picker.day}`,
                        titre: `Choisir ${quoi}`,
                        sousTitre: `${picker.meal} — par mot, par ingrédients, ou en décrivant ton envie.`,
                    }}
                    onRecipeSelect={(r) => {
                        if (picker.side) setSide(picker.day, picker.meal, r);
                        else changerPlat(picker.day, picker.meal, r);
                        setPicker(null);
                    }}
                />
                {detail && (
                    <RecipeSheet recipe={detail} isOpen={true} onClose={() => { setDetail(null); setFicheDuDeroule(false); }} />
                )}
            </div>
        );
    }

    // Desktop : le déroulé s'ouvre EN PLACE dans le panneau (sidebar conservée à
    // gauche), pas en modale plein écran. Même composant/interface que le mobile.
    if (embedded && showTimeline) {
        return (
            <div className={`${styles.page} ${styles.embedded}`}>
                <header className={styles.planHead}>
                    <button className={styles.planBack} onClick={() => setShowTimeline(false)} aria-label="Retour au planificateur">
                        <svg viewBox="0 0 8 14" fill="none" width="13" height="13"><path d="M7 1L1 7l6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </button>
                    <div>
                        <div className={styles.planKicker}>Planificateur · Menu spécial</div>
                        <h1 className={styles.planTitle}>Déroulé de la soirée</h1>
                    </div>
                </header>
                <div style={{ padding: '4px 4px 40px' }}>
                    <CookingTimeline items={timelineItems} onOpenRecipe={ouvrirRecetteDuDeroule} />
                </div>
                {/* La fiche ouverte depuis une étape du déroulé : ce rendu desktop
                    sort avant celui du bas, il lui faut donc sa propre fiche. */}
                {detail && (
                    <RecipeSheet recipe={detail} isOpen={true} onClose={() => { setDetail(null); setFicheDuDeroule(false); }} />
                )}
            </div>
        );
    }

    // Le bouton de partage, écrit une fois : il se loge dans la pastille de prix,
    // et repart seul quand il n'y a pas de prix à afficher.
    const boutonPartage = (
        <button
            className={styles.planPartage}
            onClick={partagerCeMenu}
            disabled={partage === 'en-cours'}
            aria-label="Partager ce menu"
        >
            {partage === 'en-cours' ? (
                <span className={styles.planPartageRond} />
            ) : (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 15V3" /><path d="m8 7 4-4 4 4" />
                    <path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" />
                </svg>
            )}
        </button>
    );

    return (
        <div data-plan-page {...(embedded ? {} : { 'data-fond-recette': '' })} className={`${styles.page} ${styles.pagePlanner} ${embedded ? styles.embedded : ''} ${enMain ? styles.pageEnMain : ''}`}>
            <header className={styles.planHead}>
                {/* Dans le shell desktop, la sidebar gère le retour : pas de flèche ici. */}
                {!embedded && (
                    <button className={styles.planBack} onClick={() => router.push('/')} aria-label="Retour">
                        <svg viewBox="0 0 8 14" fill="none" width="13" height="13">
                            <path d="M7 1L1 7l6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </button>
                )}
                {/* Même titre, même police, mêmes marges que « Ma liste de courses » et les autres pages. */}
                <div className={styles.courseTitreBloc}>
                    {embedded && <div className={styles.pageKicker}>Menus</div>}
                    <h1 className={`${styles.planTitle} ${styles.courseTitreLong}`}>Planificateur</h1>
                </div>
                <div className={styles.planCount}>
                    {planned} {mode === 'jourj' ? 'plat' : 'repas'}<br />planifié{planned > 1 ? 's' : ''}
                </div>
            </header>

            {/* Ce que le plan coûte : la question vient tout de suite après « combien
                de repas ». Rien de planifié, rien à afficher.

                Le partage vit DANS cette pastille, à droite du chiffre : c'est le
                même objet — « voilà ce qu'on mange, et voilà ce que ça coûte » —
                et l'en-tête n'a plus deux boutons qui se disputent le coin droit.
                Le prix peut manquer (recettes sans ingrédients chiffrables) ; le
                bouton, lui, doit rester : il part alors seul sur la même ligne. */}
            {/* Colonne de droite au bureau : le prix, puis les trois actions
                juste dessous. Sur téléphone, `display: contents` rend ce
                conteneur transparent — le prix reste sous le titre et la barre
                d'actions reste fixée en bas de l'écran. */}
            <div className={styles.planRail} ref={railRef}>
            {mode !== 'panier' && planned > 0 && (
                <div className={`${styles.planPrix} ${!grandEcran ? styles.planPrixStats : ''}`}>
                    {prixCourant ? (
                        <PrixMoyen
                            prix={prixCourant}
                            libelle={mode === 'jourj' ? 'Prix du menu' : (grandEcran ? 'Prix de la semaine' : 'Prix moyen semaine')}
                            taille="grande"
                            sombre
                            action={boutonPartage}
                        />
                    ) : boutonPartage}
                    {/* Téléphone : le prix à gauche, l'assiette de la semaine à
                        droite. Au bureau, le panneau « Équilibre » fait ce travail. */}
                    {!grandEcran && assiettes.repas > 0 && (
                        <div className={styles.planStats} aria-label="Ce que contient le menu">
                            {STATS.map(({ cle, nom, couleur }) => (
                                <div key={cle} className={styles.planStat}>
                                    <span className={styles.planStatNom}>{nom}</span>
                                    <span className={styles.planStatPiste}>
                                        <span style={{ width: `${(assiettes.compte[cle] / assiettes.repas) * 100}%`, background: couleur }} />
                                    </span>
                                    <span className={styles.planStatN}>{assiettes.compte[cle]}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Les trois actions. Au bureau elles vivent dans le panneau de
                droite, sous le prix ; sur téléphone, la barre reste fixée en
                bas de l'écran. */}
            {/* Téléphone : AUCUN bouton dans la page. Composer / Effacer / Liste de courses ne vivent
                que dans la barre du menu, repliée quand on remonte la page (voir BottomNav.tsx). */}
            {mode !== 'panier' && surOrdinateur && (
                <div className={styles.planFooter}>
                    {/* Téléphone : de petites bulles avec un logo (le mot reste pour les lecteurs d'écran et le bureau). */}
                    <button className={styles.planCompose} aria-label="Composer" title="Composer" onClick={() => { haptic(8); setFamOpen(true); setComposer(true); }}>
                        <svg className={styles.planBtnIco} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <path d="M16 3h5v5" />
                            <path d="M4 20L21 3" />
                            <path d="M21 16v5h-5" />
                            <path d="M15 15l6 6" />
                            <path d="M4 4l5 5" />
                        </svg>
                        <span className={styles.planBtnLib}>Composer</span>
                    </button>
                    <button className={styles.planClear} aria-label="Effacer" title="Effacer" onClick={clearAll} disabled={!planned}>
                        <svg className={styles.planBtnIco} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
                        </svg>
                        <span className={styles.planBtnLib}>Effacer</span>
                    </button>
                    <button className={styles.planValidate} aria-label={planned ? 'Remplir ma liste de courses' : 'Rien de planifié'} title={planned ? 'Liste de courses' : 'Rien de planifié'} onClick={validate} disabled={!planned}>
                        <svg className={styles.planBtnIco} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <path d="M3 4h2.2l2.1 10.2a1.5 1.5 0 0 0 1.5 1.2h8.2a1.5 1.5 0 0 0 1.5-1.1L20 8H6.2" />
                            <circle cx="9.5" cy="19.5" r="1.3" />
                            <circle cx="17" cy="19.5" r="1.3" />
                        </svg>
                        {/* Au téléphone, « Remplir ma liste de courses » ne tient pas sur la
                            ligne des trois boutons : il passait à trois lignes et la barre
                            grimpait au milieu des cartes. Le libellé court prend le relais
                            sous 430 px, le long reste au-dessus (voir tv.module.css). */}
                        {planned ? (
                            <>
                                <span className={styles.planValidateLong}>Remplir ma liste de courses</span>
                                <span className={styles.planValidateShort}>Liste de courses</span>
                            </>
                        ) : <span className={styles.planBtnLib}>Rien de planifié</span>}
                    </button>
                    {/* Ce que ce bouton va déverser dans la liste, annoncé
                        avant de cliquer : le nombre de lignes fusionnées et
                        le nombre de rayons à parcourir. */}
                    {grandEcran && apercu.lignes > 0 && (
                        <div className={styles.planCoursesHint}>
                            {apercu.lignes} ingrédient{apercu.lignes > 1 ? 's' : ''} · {apercu.rayons} rayon{apercu.rayons > 1 ? 's' : ''}
                        </div>
                    )}
                </div>
            )}

            {/* ── Le portrait de la semaine ─────────────────────────────────
                Sous les trois boutons, le panneau restait vide sur la moitié
                de sa hauteur. Il dit maintenant ce que le plan contient :
                l'équilibre des assiettes, les pays traversés, le poids des
                courses et les créneaux qui manquent (cliquables). Réservé au
                bureau : sur téléphone ce panneau n'existe pas. */}
            {grandEcran && mode !== 'panier' && (
                <div className={styles.planApercu}>
                    <section className={styles.planBloc}>
                        <div className={styles.planBlocTitre}>Équilibre</div>
                        {FAMILLES.map((nom) => (
                            <div key={nom} className={styles.planBarre}>
                                <span className={styles.planBarreNom}>{nom}</span>
                                <span className={styles.planBarrePiste}>
                                    <span style={{ width: `${apercu.total ? (apercu.familles[nom] / apercu.total) * 100 : 0}%` }} />
                                </span>
                                <span className={styles.planBarreN}>{apercu.familles[nom]}</span>
                            </div>
                        ))}
                    </section>

                    {apercu.vides.length > 0 && (
                    <section className={styles.planBloc}>
                        <div className={styles.planBlocTitre}>
                            {apercu.vides.length} créneau{apercu.vides.length > 1 ? 'x' : ''} libre{apercu.vides.length > 1 ? 's' : ''}
                        </div>
                        <div className={styles.planVides}>
                            {apercu.vides.slice(0, 4).map((v) => (
                                    <button
                                        key={`${v.day}|${v.meal}`}
                                        className={styles.planVideTag}
                                        onClick={() => {
                                            haptic(6);
                                            const i = (DAYS as readonly string[]).indexOf(v.day);
                                            if (i >= 0) { setIndex(i); goToDay(i); }
                                            setPicker({ day: v.day, meal: v.meal });
                                        }}
                                    >
                                        {v.day} {v.meal.toLowerCase()}
                                    </button>
                                ))}
                            {apercu.vides.length > 4 && (
                                <span className={styles.planVideReste}>+{apercu.vides.length - 4}</span>
                            )}
                        </div>
                    </section>
                    )}

                    {apercu.pays.length > 0 && (
                        <section className={styles.planBloc}>
                            <div className={styles.planBlocTitre}>Tour du monde</div>
                            <div className={styles.planPays}>
                                {apercu.pays.slice(0, 8).map((p) => (
                                    <span key={p} className={styles.planPaysTag}>{PAYS_LABEL[p]}</span>
                                ))}
                                {apercu.pays.length > 8 && (
                                    <span className={styles.planVideReste}>+{apercu.pays.length - 8}</span>
                                )}
                            </div>
                        </section>
                    )}
                </div>
            )}
            </div>

            <div className={styles.planModes} data-plan-modes>
                {(['semaine', 'jourj'] as const).map((m) => (
                    <button
                        key={m}
                        className={`${styles.planMode} ${mode === m ? styles.planModeOn : ''}`}
                        onClick={() => { haptic(6); setMode(m); setRecap(null); }}
                    >
                        {m === 'semaine' ? 'Semaine' : 'Menu spécial'}
                    </button>
                ))}
                {/* 3ᵉ onglet : n'apparaît que si on a choisi des ingrédients dans une recette. */}
                {cart.length > 0 && (
                    <button
                        className={`${styles.planMode} ${mode === 'panier' ? styles.planModeOn : ''}`}
                        onClick={() => { haptic(6); setMode('panier'); setRecap(null); }}
                    >
                        Mes recettes
                    </button>
                )}
            </div>


            {mode === 'panier' ? (
                <section className={styles.planSlide}>
                    <h2 className={styles.planDayTitle}>Mes recettes</h2>
                    <div className={styles.cartList}>
                        {cart.map((r) => (
                            <div key={r.id} className={styles.cartCard}>
                                <div className={styles.cartCardHead}>
                                    {r.image && <img src={r.image} alt="" className={styles.cartThumb} draggable={false} />}
                                    <div className={styles.cartTitle}>{decodeHtml(r.title)}</div>
                                    <button className={styles.cartRemove} onClick={() => { haptic(8); removeCartRecipe(r.id); }}>Retirer</button>
                                </div>
                                <ul className={styles.cartIngs}>
                                    {r.ingredients.map((ing, i) => (
                                        <li key={i} className={styles.cartIng}>{ing.replace(/^-\s*/, '')}</li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                    </div>
                </section>
            ) : mode === 'semaine' ? (
                <>
                    {/* Repère sans hauteur : la place NATURELLE de la barre des jours, même quand elle est collée en haut. */}
                    <div data-plan-sentinelle aria-hidden className={styles.planSentinelle} />
                    {/* Barre des jours : repère fixe pendant qu'on balaie. */}
                    <div className={styles.planDays} data-plan-jours>
                        {DAYS.map((d, i) => (
                            <button
                                key={d}
                                className={`${styles.planDay} ${i === index ? styles.planDayOn : ''}`}
                                onClick={() => { haptic(6); goToDay(i); }}
                            >
                                {d}
                                {Object.keys(plan[d] || {}).length > 0 && (
                                    /* Rouge tant qu'il reste un plat à cuisiner ; vert quand tous les plats du jour sont cochés « fait ». */
                                    <i className={`${styles.planDot} ${Object.values(plan[d] || {}).every((s: any) => s?.fait) ? styles.planDotFait : ''}`} />
                                )}
                            </button>
                        ))}
                    </div>

                    <div className={styles.planPager} ref={poserPager}>
                        {DAYS.map((day) => (
                            <section className={styles.planSlide} key={day}>
                                <div className={styles.planDayHead}>
                                    <h2 className={styles.planDayTitle}>{DAY_FULL[day]}</h2>
                                    {/* Le prix du jour : c'est à cette échelle qu'on
                                        décide de remplacer un plat par un autre. */}
                                    <PrixMoyen prix={prixParJour.jours[day]} libelle="Ce jour" taille="petite" sombre />
                                </div>
                                {/* Même grille que le Menu spécial : les cartes du jour gardent
                                    le format affiche plutôt que le bandeau pleine largeur. */}
                                <div className={styles.semaineGrid}>
                                {(() => {
                                    /*
                                     * Un jour à moitié rempli ne montre que ce qu'il
                                     * contient. Avant, les deux créneaux s'affichaient
                                     * toujours : planifier le seul dîner du lundi
                                     * laissait un grand midi vide en tête de page, et
                                     * il fallait défiler pour voir son propre repas.
                                     * Le créneau manquant se rappelle en une ligne,
                                     * qui ouvre le choix des recettes.
                                     *
                                     * Deux exceptions, où l'on remontre tout : le jour
                                     * entièrement vide (il faut bien commencer), et la
                                     * recette tenue en main (elle doit pouvoir se poser
                                     * n'importe où).
                                     */
                                    const remplis = MEALS.filter((m) => plan[day]?.[m]);
                                    if (!remplis.length || enMain) {
                                        return MEALS.map((meal) => (
                                            <SlotView key={meal} day={day} meal={meal} accepts={posableEnSemaine} surprend={isTVMain} sideable />
                                        ));
                                    }
                                    /*
                                     * Midi TOUJOURS avant soir. Avant, le repas rempli
                                     * passait en tête : un plat glissé du midi au soir
                                     * revenait s'afficher à la même place, seule
                                     * l'étiquette changeait — on croyait que le geste
                                     * n'avait rien fait. La ligne « Ajouter » porte
                                     * aussi `data-creneau` : on peut lâcher dessus.
                                     */
                                    return (
                                        <>
                                            {MEALS.map((meal) => plan[day]?.[meal] ? (
                                                <SlotView key={meal} day={day} meal={meal} accepts={posableEnSemaine} surprend={isTVMain} sideable />
                                            ) : (
                                                <div key={meal} data-creneau={`${day}|${meal}`} className={styles.planAjoutLigne}>
                                                    <button
                                                        className={styles.planAjoutRepas}
                                                        onClick={() => { haptic(8); ouvrirClavier(); setPicker({ day, meal }); }}
                                                    >
                                                        <span className={styles.planPlus}>+</span>
                                                        Ajouter le repas du {meal.toLowerCase()}
                                                    </button>
                                                    <button
                                                        className={styles.planAjoutSurprise}
                                                        onClick={() => surprise(day, meal, isTVMain, true)}
                                                    >
                                                        Surprends-moi
                                                    </button>
                                                </div>
                                            ))}
                                        </>
                                    );
                                })()}
                                </div>
                            </section>
                        ))}
                    </div>
                </>
            ) : (
                <section className={styles.planSlide}>
                    <div className={styles.jourjHead}>
                        <h2 className={styles.planDayTitle}>Le menu</h2>
                        <span className={styles.jourjCount}>
                            {planned} plat{planned > 1 ? 's' : ''} sur {COURSES.length}
                        </span>
                    </div>
                    {/* En grille sur grand écran : six cartes pleine largeur
                        étiraient des photos de 640 px sur 483 — soit le double en
                        pixels réels sur un écran Retina, d'où le flou. */}
                    <div className={styles.jourjGrid}>
                        {COURSES.map((c) => (
                            <SlotView
                                key={c.label}
                                day={JOUR_J}
                                meal={c.label}
                                accepts={c.accepts}
                                /* Pas de garniture accolée ici : « Accompagnement »
                                   est un service du menu, avec sa propre carte. Les
                                   deux se superposaient dans la même case. */
                            />
                        ))}
                    </div>
                    {timelineItems.length > 0 && (
                        <button className={styles.planTimelineBtn} onClick={() => { haptic(8); setShowTimeline(true); }}>
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                            Déroulé de la soirée
                        </button>
                    )}
                </section>
            )}


            <AnimatePresence>
                {recap && (
                    <motion.div
                        className={styles.planRecap}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 20 }}
                        onClick={() => router.push('/tv-courses')}
                    >
                        <strong>{recap.total} ingrédients</strong> dans ta liste
                        <span className={styles.planRecapGo}>Voir la liste ›</span>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Composer : des filtres cumulables, et tout le menu se remplit. */}
            {monte && createPortal(
            <AnimatePresence>
                {composer && (
                    <motion.div
                        className={styles.menuBackdrop}
                        onClick={() => setComposer(false)}
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        transition={{ duration: 0.2 }}
                    >
                        <motion.div
                            className={styles.composeCard}
                            onClick={(e) => e.stopPropagation()}
                            initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
                            transition={RESSORT_STANDARD}
                        >
                            <div className={styles.composeHead}>
                                <div>
                                    <div className={styles.composeKicker}>
                                        {mode === 'jourj' ? 'Menu du Menu spécial' : 'Sept jours, quatorze repas'}
                                    </div>
                                    <div className={styles.composeTitle}>
                                        Composer {mode === 'jourj' ? 'le menu' : 'la semaine'}
                                    </div>
                                </div>
                                <button className={styles.composeClose} onClick={() => setComposer(false)} aria-label="Fermer">
                                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                                </button>
                            </div>
                            <div className={styles.composeHint}>
                                {mode === 'jourj'
                                    ? 'Coche ce que tu veux — pays et tendances se combinent — et chaque plat du menu se remplit.'
                                    : 'Coche ce que tu veux — catégories, pays, tendances se combinent — et les quatorze repas se remplissent.'}
                            </div>
                            {mode === 'semaine' && (
                                <div className={styles.smartRow}>
                                    <button
                                        className={`${styles.smartToggle} ${smart.express ? styles.smartOn : ''}`}
                                        onClick={() => { haptic(6); setSmart((s) => ({ ...s, express: !s.express })); }}
                                        aria-pressed={smart.express}
                                    >
                                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2 3 14h7l-1 8 10-12h-7z" /></svg>
                                        <span className={styles.smartTexte}>
                                            <span className={styles.smartLabel}>Express en semaine</span>
                                            {/* Un interrupteur qui ne dit pas ce qu'il fait n'est pas
                                                un interrupteur : la règle est écrite sous le nom, et
                                                l'effet se produit au moment de composer. */}
                                            <span className={styles.smartSous}>
                                                Du lundi au vendredi, des plats en moins de 30 min
                                            </span>
                                        </span>
                                        <span className={styles.smartSwitch} aria-hidden><i /></span>
                                    </button>
                                </div>
                            )}
                            {/* Cinquante et quelques filtres ne tiennent pas à plat :
                                on montre une famille à la fois, filtrable, repliée
                                aux douze premiers. Cocher n'ENVOIE rien — c'est le
                                bouton du bas qui lance. */}
                            <div className={styles.famTabs}>
                                {((mode === 'jourj' ? ['tendances', 'pays'] : ['tendances', 'pays', 'categorie']) as FilterGroup[]).map((g) => (
                                    <button
                                        key={g}
                                        className={`${styles.famTab} ${fam === g ? styles.famTabOn : ''}`}
                                        onClick={() => { haptic(5); setFamOpen(fam === g ? !famOpen : true); setFam(g); setFamQuery(''); setFamAll(false); }}
                                    >
                                        {FAM_LABEL[g]}
                                        {sel[g].length > 0 && <span className={styles.famTabCount}>{sel[g].length}</span>}
                                    </button>
                                ))}
                            </div>

                            {famOpen && (
                                <>
                                    <input
                                        className={styles.famSearch}
                                        value={famQuery}
                                        onChange={(e) => { setFamQuery(e.target.value); setFamAll(true); }}
                                        placeholder={`Filtrer ${FAM_LABEL[fam].toLowerCase()}…`}
                                    />

                                    <div className={styles.composeChips}>
                                        {(famAll ? famItems : famItems.slice(0, 12)).map((it) => (
                                            <button
                                                key={it.tag}
                                                className={`${styles.composeChip} ${sel[fam].includes(it.tag) ? styles.composeChipOn : ''}`}
                                                onClick={() => toggleSel(it.tag)}
                                            >
                                                {plain(it.label)}
                                            </button>
                                        ))}
                                        {!famAll && famItems.length > 12 && (
                                            <button className={`${styles.composeChip} ${styles.composeChipMore}`} onClick={() => setFamAll(true)}>
                                                +{famItems.length - 12} autres
                                            </button>
                                        )}
                                        {!famItems.length && <div className={styles.composeHint}>{famQuery.trim() ? 'Aucun filtre à ce nom.' : 'Aucune recette avec les filtres déjà choisis.'}</div>}
                                    </div>
                                </>
                            )}

                            {/* Ce qui est coché, toutes familles confondues, et ce que
                                ça laisse réellement comme recettes. */}
                            {selCount > 0 && (
                                <div className={styles.selRecap}>
                                    <div className={styles.selPills}>
                                        {(['categorie', 'pays', 'tendances'] as FilterGroup[]).flatMap((g) =>
                                            sel[g].map((t) => (
                                                <button
                                                    key={`${g}-${t}`}
                                                    className={styles.selPill}
                                                    onClick={() => { haptic(5); setSel((p) => ({ ...p, [g]: p[g].filter((x) => x !== t) })); }}
                                                >
                                                    {plain(FILTER_GROUPS[g].find((i) => i.tag === t)?.label || t)} ✕
                                                </button>
                                            )))}
                                        <button className={styles.selClear} onClick={() => { haptic(6); setSel(EMPTY_SEL); }}>Tout effacer</button>
                                    </div>
                                </div>
                            )}

                            {/* Pied épinglé : le compte et le bouton ne doivent jamais
                                partir sous le pli quand les pastilles défilent. */}
                            <div className={styles.composeFooter}>
                                {mode !== 'jourj' && (selCount > 0 || smart.express) && selMatches < NEEDED && (
                                    <div className={styles.selCountLow}>
                                        Trop peu pour {NEEDED} créneaux — certains sortiront du filtre.
                                    </div>
                                )}
                                <button
                                    className={styles.composeLaunch}
                                    onClick={() => compose(selCount ? sel : null)}
                                    disabled={selMatches === 0 && (selCount > 0 || smart.express)}
                                >
                                    {selCount || (smart.express && mode === 'semaine')
                                        ? `Composer · ${selMatches} recette${selMatches > 1 ? 's' : ''}`
                                        : 'Composer au hasard'}
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>,
                document.body,
            )}

            {/* Déroulé de la soirée : sur MOBILE, feuille modale ; sur DESKTOP, vue
                inline dans le panneau (gérée par le retour anticipé plus haut). */}
            <AnimatePresence>
                {showTimeline && !embedded && (
                    <motion.div
                        className={styles.menuBackdrop}
                        onClick={() => setShowTimeline(false)}
                        style={ficheDuDeroule && detail ? { visibility: 'hidden' } : undefined}
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        transition={{ duration: 0.2 }}
                    >
                        <motion.div
                            className={styles.timelineSheet}
                            onClick={(e) => e.stopPropagation()}
                            initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }}
                            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
                        >
                            <div className={styles.timelineHead}>
                                <div>
                                    <div className={styles.composeTitle}>Déroulé de la soirée</div>
                                    <div className={styles.composeHint}>Quand lancer chaque plat pour tout servir à l’heure.</div>
                                </div>
                                <button className={styles.timelineClose} onClick={() => setShowTimeline(false)} aria-label="Fermer">
                                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                                </button>
                            </div>
                            <CookingTimeline items={timelineItems} onOpenRecipe={ouvrirRecetteDuDeroule} />
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Le choix réutilise la loupe TV, restreinte à la bonne famille. */}
            <TVSpotlight
                open={!!picker && !embedded}
                onClose={() => setPicker(null)}
                filter={pickerFilter}
                tagsInitiaux={picker?.side ? (picker.saison ? [TAG_SAISON] : ['accompagnements']) : []}
                panneau={grandEcran}
                hint="Annuler"
                previewBeforeSelect
                onRecipeSelect={(r) => {
                    if (picker?.side) setSide(picker.day, picker.meal, r);
                    else if (picker) changerPlat(picker.day, picker.meal, r);
                    setPicker(null);
                }}
            />

            {detail && (
                <RecipeSheet recipe={detail} isOpen={true} onClose={() => { setDetail(null); setFicheDuDeroule(false); }} />
            )}

            {/* Déroulé démarré : la prochaine étape, l'heure qui sonne, OK / dans 10 min. */}
            {timelineItems.length > 0 && <DemarrageBandeau items={timelineItems} />}
            {/* ── La recette qu'on tient ─────────────────────────────────────
                Tant qu'elle n'est pas posée, elle reste visible : c'est ce qui
                explique pourquoi les créneaux disent « Coller », et c'est la
                seule sortie si on change d'avis. */}
            <AnimatePresence>
                {enMain && (
                    <motion.div
                        className={styles.enMainBar}
                        initial={{ y: 90, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: 90, opacity: 0 }}
                        transition={RESSORT_STANDARD}
                    >
                        <img src={enMain.image} alt="" className={styles.enMainVignette} draggable={false} />
                        <div className={styles.enMainTexte}>
                            <div className={styles.enMainKicker}>Choisissez un créneau</div>
                            <div className={styles.enMainNom}>{label(enMain)}</div>
                        </div>
                        <button
                            className={styles.enMainAnnuler}
                            onClick={() => { haptic(8); reposer(); }}
                            aria-label="Reposer la recette"
                        >
                            Annuler
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>

            <Tip id="planner" />
            <TVToast />
        </div>
    );
}


/** Icônes des pastilles posées sur les photos du planificateur (trait arrondi, comme le reste du site). */
function IconePastille({ nom }: { nom: 'copier' | 'coller' | 'changer' | 'surprise' | 'retirer' }) {
    const props = { viewBox: '0 0 24 24', width: 17, height: 17, fill: 'none', stroke: 'currentColor', strokeWidth: 2.1, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
    switch (nom) {
        case 'copier':
            return <svg {...props}><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" /></svg>;
        case 'coller':
            return <svg {...props}><rect x="6" y="5" width="12" height="16" rx="2.5" /><path d="M9.5 5V4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1" /></svg>;
        case 'changer':
            return <svg {...props}><path d="M17 4l3 3-3 3M20 7H8a4 4 0 0 0-4 4M7 20l-3-3 3-3M4 17h12a4 4 0 0 0 4-4" /></svg>;
        case 'surprise':
            // Même icône que « Composer » dans la barre du menu : « au hasard » se dessine pareil partout.
            return <svg {...props}><path d="M16 3h5v5" /><path d="M4 20L21 3" /><path d="M21 16v5h-5" /><path d="M15 15l6 6" /><path d="M4 4l5 5" /></svg>;
        case 'retirer':
            return <svg {...props}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>;
    }
}
