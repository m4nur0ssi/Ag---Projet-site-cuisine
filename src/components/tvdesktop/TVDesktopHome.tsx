'use client';

/**
 * Accueil DESKTOP « façon Apple TV+ » (app Mac) — TEST DE DESIGN (route /tv-desktop).
 * Logique de la maquette Mac : barre latérale fixe à gauche, contenu à droite.
 *  - Sidebar : recherche, navigation, bibliothèque, catégories, compte en bas.
 *  - Contenu : héros carrousel large + rangées de cartes (flèches au survol).
 * Cohérent avec la version mobile /tv : même identité, gestes traduits en desktop
 * (survol au lieu de l'appui long, clic droit pour le menu contextuel).
 * Ouvre les fiches via l'event global `openRecipeFromPlanner` (GlobalRecipeSheet
 * du desktop de prod) — aucune modification de la prod.
 */

import { retirerEcranAttente } from '@/lib/boot-ready';
import { Fragment, createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence } from 'framer-motion';
import { Recipe } from '@/mobile/types';
/*
 * Chargé AVEC l'écran, pas à la demande.
 *
 * En import différé, taper « Ajouter au planificateur » réclamait un morceau de
 * code au réseau — le seul de l'écran à partir après le démarrage. Une
 * microcoupure suffisait à le perdre, et l'application se relançait. Le volet
 * est petit : il voyage avec le reste.
 */
import PlanPicker from '@/mobile/components/PlanPicker/PlanPicker';
// Catalogue allégé (comme l'accueil mobile) : sans étapes, ingrédients ni
// embeds, mais avec les rangées thématiques pré-calculées au build. Le
// catalogue complet n'arrive qu'à l'ouverture d'une fiche (GlobalRecipeSheet).
import { homeRecipes as mockRecipes } from '@/mobile/data/home-recipes';
import { decodeHtml } from '@/mobile/lib/utils';
import { useRatingStats, type RatingStat } from '@/mobile/lib/ratings';
import { useAuth } from '@/hooks/useAuth';
import { THEMES, matchesTag, isSavoryMiscat, collectionTagOf, minimumRangee } from '@/mobile/screens/tv/themes';
import { ageAAfficher, estRecetteBebe, pourAdultes } from '@/lib/bebe';
import { timingOf, totalMinutes, formatMinutes } from '@/mobile/screens/tv/timing';
import { OUVRIR_TAG, type OuvrirTagDetail } from '@/lib/ouvrirTag';
import { estUneBase, estUnEntremet, estUnGateau, estUneTarte, estUnBiscuit } from '@/lib/bases-patisserie';

/** Sous-types de la pâtisserie : mêmes listes que les hashtags de la fiche. */
const TYPES_PATISSERIE = {
    bases: { label: 'Les bases', test: estUneBase },
    entremets: { label: 'Entremets', test: estUnEntremet },
    gateaux: { label: 'Gâteaux', test: estUnGateau },
    tartes: { label: 'Tartes', test: estUneTarte },
    biscuits: { label: 'Biscuits', test: estUnBiscuit },
};
import { tiktokAllowed, tiktokPlayed, tiktokFailed, tiktokSignal } from '@/lib/tiktok-consent';
import { startScrollReveal } from '@/lib/scrollReveal';
import { useAmbianceImage } from '@/lib/useAmbianceImage';
import { startSectionSnap, SnapController } from '@/lib/sectionSnap';
import { personalizedRecipes } from '@/lib/personalize';
import { inProgressRecipes, clearProgress, PROGRESS_EVENT } from '@/mobile/screens/tv/progress';
import { planifiable, OUVRIR_PLANIFICATEUR } from '@/mobile/screens/tv/plan';
import { CATEGORY_OPTIONS, SOUS_TYPE_OPTIONS, avecSousTypes } from '@/mobile/screens/tv/filters';
import styles from './tvd.module.css';
import Tip from '@/components/Tip/Tip';
import SiteFooter from '@/components/SiteFooter/SiteFooter';

const TVAuthGate = dynamic(() => import('./TVAuthGate'), { ssr: false });
const TVSpotlight = dynamic(() => import('@/mobile/screens/tv/TVSpotlight'), { ssr: false });
const MesRecettes = dynamic(() => import('@/mobile/screens/tv/MesRecettes'), { ssr: false });
const ProfilHote = dynamic(() => import('@/components/Profil/ProfilHote'), { ssr: false });
import { listerMesRecettes, versFiche } from '@/mobile/lib/mesRecettes';
import { ouvrirProfil } from '@/components/Profil/ProfilHote';
const AuthButton = dynamic(() => import('@/components/AuthButton/AuthButton'), { ssr: false });
// Visite guidée du site (version desktop) : composant autonome, habillé en ligne de menu.
const TutorialCinema = dynamic(() => import('./TutorialCinema'), { ssr: false });
const InstallerApp = dynamic(() => import('@/components/InstallerApp/InstallerApp'), { ssr: false });
const ExtensionGuide = dynamic(() => import('@/mobile/screens/tv/ExtensionGuide'), { ssr: false });
import { ecrireStock } from '@/lib/stockage';
import { titreTop, libelleTop, NB_MIEUX_NOTEES, NOTE_MIN_MIEUX_NOTEES } from '@/lib/classement';
import BulleEnvois from '@/components/BulleEnvois/BulleEnvois';
// Partage d'un thème : même bouton que sur l'accueil actuel, même lien /?tag=…
const ShareButton = dynamic(() => import('@/components/ShareButton/ShareButton'), { ssr: false });
// Planificateur / Liste de courses : rendus DANS le contenu (la sidebar reste à gauche),
// au lieu de naviguer vers une page pleine (mode `embedded`).
const TVPlanner = dynamic(() => import('@/mobile/screens/tv/TVPlanner'), { ssr: false });
const TVCourses = dynamic(() => import('@/mobile/screens/tv/TVCourses'), { ssr: false });
const TVTrophies = dynamic(() => import('@/mobile/screens/tv/TVTrophies'), { ssr: false });
const MaCave = dynamic(() => import('@/mobile/screens/tv/MaCave'), { ssr: false });
const Favoris = dynamic(() => import('@/mobile/screens/favorites/page'), { ssr: false });
const TasteOnboarding = dynamic(() => import('@/mobile/components/TasteOnboarding/TasteOnboarding'), { ssr: false });
const RecipeShareCard = dynamic(() => import('@/mobile/components/RecipeShareCard/RecipeShareCard'), { ssr: false });

// ── Helpers ────────────────────────────────────────────────────────────────

const CATEGORY_LABEL: Record<string, string> = {
    aperitifs: 'Apéritif', entrees: 'Entrée', plats: 'Plat', accompagnements: 'Accompagnement',
    desserts: 'Dessert', patisserie: 'Pâtisserie', restaurant: 'Comme au resto',
    glaces: 'Glace', boissons: 'Boisson', sauces: 'Sauce',
    rafraichissements: 'Rafraîchissement',
    cocktails: 'Cocktail',
};

/**
 * Nom d'une catégorie prise comme COLLECTION — au pluriel.
 *
 * `CATEGORY_LABEL` nomme UNE recette ; une affiche de partage nomme les
 * vingt-cinq. Le repli d'avant écrivait « RECETTE » en travers de l'affiche dès
 * que la catégorie manquait à la table.
 */
const COLLECTION_LABEL: Record<string, string> = {
    aperitifs: 'Apéritifs', entrees: 'Entrées', plats: 'Plats',
    accompagnements: 'Accompagnements', desserts: 'Desserts', patisserie: 'Pâtisseries',
    restaurant: 'Comme au resto', glaces: 'Glaces', boissons: 'Boissons',
    sauces: 'Sauces', rafraichissements: 'Rafraîchissements', cocktails: 'Cocktails',
};
/**
 * Collection d'où l'on partage : la rangée ou la page où se trouvait la carte
 * (thème, catégorie, pays), et non la catégorie de la recette cliquée.
 */
type Coll = { label: string; tag: string; count: number; photos?: string[] };
/** Photos de la collection pour les cartes du fond de l'affiche de partage. */
const photosDe = (list: Recipe[], sauf?: string): string[] =>
    list.filter((r) => r.image && r.image !== sauf).slice(0, 3).map((r) => r.image as string);
const collOf = (title: string, recipes: Recipe[], tag?: string): Coll | undefined => {
    const t = collectionTagOf(tag || title);
    return t ? { label: title, tag: t, count: recipes.length, photos: photosDe(recipes) } : undefined;
};
/*
 * Les notes, partagées à toutes les cartes de l'écran — même parti pris qu'à
 * l'accueil mobile : l'écran s'abonne UNE fois, les cartes lisent le résultat.
 */
const NotesCtx = createContext<Map<string, RatingStat> | null>(null);

/**
 * La note moyenne, posée sur la photo.
 *
 * Pastille de verre sombre au gabarit des autres marques de la carte, en haut
 * à gauche — le bas appartient au titre incrusté. Rien ne s'affiche tant que
 * la recette n'a pas d'avis, et la coche « déjà faite » garde son coin.
 */
function NoteCarte({ id }: { id: string }) {
    const notes = useContext(NotesCtx);
    const note = notes?.get(String(id));
    if (!note || !note.count) return null;
    const valeur = note.avg.toFixed(1).replace('.', ',');
    return (
        <span
            className={styles.cardNote}
            aria-label={`Note moyenne : ${valeur} sur 5, ${note.count} avis`}
        >
            <svg viewBox="0 0 24 24" width="10" height="10" aria-hidden>
                <path
                    d="M12 2.6l2.9 5.9 6.5.95-4.7 4.6 1.1 6.45L12 17.45 6.2 20.5l1.1-6.45-4.7-4.6 6.5-.95L12 2.6z"
                    fill="currentColor"
                />
            </svg>
            {valeur}
        </span>
    );
}

/**
 * L'âge, posé sur la photo d'une recette de bébé : « À partir de 6 mois ».
 * Servir une purée trop tôt n'est pas une erreur de goût : l'information
 * voyage donc avec l'image, accueil et catégorie comprises.
 */
function AgeBebe({ recipe }: { recipe: Recipe }) {
    const age = ageAAfficher(recipe);
    if (!age) return null;
    return <span className={styles.ageBebe}>{age}</span>;
}

const label = (r: Recipe) => decodeHtml(r.title || '');
const catLabel = (r: Recipe) => CATEGORY_LABEL[(r.category || '').toLowerCase()] || 'Recette';
// Temps et difficulté viennent de l'ESTIMATEUR, comme sur mobile. Les champs
// WordPress valent 15 + 30 sur les 617 recettes (valeurs par défaut du sync,
// jamais renseignées) : le bureau affichait donc « 45 min » et « Moyen » sur
// absolument tout, y compris là où le thème « Express » promettait moins.
const timeLabel = (r: Recipe) => formatMinutes(totalMinutes(r));
const diffLabel = (r: Recipe) => {
    const d = timingOf(r).difficulty;
    return d === 'facile' ? 'Facile' : d === 'moyen' ? 'Moyen' : 'Difficile';
};

/* Listes de navigation de la barre latérale — constantes : hors du composant,
   sinon elles sont recréées à chaque rendu et les dépendances du `useMemo` qui
   les utilise deviennent mensongères. */
const CATS: { key: string; label: string }[] = [
    { key: 'aperitifs', label: 'Apéritifs' }, { key: 'entrees', label: 'Entrées' },
    { key: 'plats', label: 'Plats' }, { key: 'accompagnements', label: 'Accompagnements' },
    { key: 'desserts', label: 'Desserts' }, { key: 'patisserie', label: 'Pâtisseries' },
    { key: 'restaurant', label: 'Comme au resto' },
];

/* Pays, en ordre alphabétique français (accents et casse ignorés). */
const COUNTRIES: { tag: string; label: string }[] = [
    { tag: 'afrique', label: 'Afrique' }, { tag: 'asie', label: 'Asie' },
    { tag: 'espagne', label: 'Espagne' }, { tag: 'france', label: 'France' },
    { tag: 'grece', label: 'Grèce' }, { tag: 'italie', label: 'Italie' },
    { tag: 'liban', label: 'Liban' }, { tag: 'mexique', label: 'Mexique' },
    { tag: 'orient', label: 'Orient' }, { tag: 'portugal', label: 'Portugal' },
    { tag: 'usa', label: 'USA' },
];

const LATER_KEY = 'tv-later-v1';
const readIds = (key: string): string[] => { try { return JSON.parse(localStorage.getItem(key) || '[]').map(String); } catch { return []; } };

// « Bibliothèque » personnalisée : raccourcis épinglés par glisser-déposer.
// Chaque entrée est un token au format du volet mobile (`c:`/`t:`/`p:`) + libellé,
// pour que la liste soit RELUE telle quelle sur mobile (même clé de stockage).
const LIBRARY_KEY = 'tv-library-v1';
const LIBRARY_EVENT = 'tv-library-change';
interface LibraryItem { token: string; label: string }
function readLibrary(): LibraryItem[] {
    try {
        const raw = JSON.parse(localStorage.getItem(LIBRARY_KEY) || '[]');
        return Array.isArray(raw) ? raw.filter((x) => x && typeof x.token === 'string') : [];
    } catch { return []; }
}
function writeLibrary(items: LibraryItem[]) {
    try { localStorage.setItem(LIBRARY_KEY, JSON.stringify(items)); } catch { /* noop */ }
    window.dispatchEvent(new Event(LIBRARY_EVENT));
}

// Identifiant de la vidéo TikTok d'une recette (même règle que le mobile).
const tiktokId = (recipe: Recipe) =>
    (recipe as { tiktokId?: string }).tiktokId || recipe.videoHtml?.match(/data-video-id="(\d+)"/)?.[1] || null;
// Deux secondes de photo fixe avant que la vidéo prenne le relais.
const AUTOPLAY_DELAY = 2000;

/** Ouvre la fiche recette flottante du desktop (RecipeSheet via GlobalRecipeSheet). */
const openRecipe = (r: Recipe, liste?: Recipe[], index?: number) => window.dispatchEvent(new CustomEvent('openRecipeFromPlanner', {
    // Depuis la recherche : la sélection entière voyage avec, pour les flèches de la fiche.
    detail: liste && liste.length > 1 && typeof index === 'number' ? { ...r, __liste: liste, __index: index } : r,
}));

// ── Icônes (trait fin, esprit SF Symbols) ──────────────────────────────────

const Ic = ({ d }: { d: string }) => (
    <svg className={styles.navIcon} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d={d} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
);
const ICONS = {
    search: 'M21 21l-4.3-4.3M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z',
    home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    planner: 'M7 3v3m10-3v3M3.5 9h17M5 5h14a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 19 21H5a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 5 5z',
    cart: 'M3 4h2l2.2 10.5a1.5 1.5 0 0 0 1.5 1.2h7.9a1.5 1.5 0 0 0 1.5-1.2L20 7H6M9 20h.01M17 20h.01',
    heart: 'M20.8 6.6a4.6 4.6 0 0 0-6.5 0L12 8.9 9.7 6.6a4.6 4.6 0 1 0-6.5 6.5l1 1L12 21l7.8-6.9 1-1a4.6 4.6 0 0 0 0-6.5z',
    clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
    star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z',
    resto: 'M4 3v7a3 3 0 0 0 6 0V3M7 10v11M17 3c-1.7 0-3 2-3 5s1.3 4 3 4m0 0v9m0-9c1.7 0 3-1 3-4s-1.3-5-3-5z',
    book: 'M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H5.5A1.5 1.5 0 0 1 4 15.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h4.5a1.5 1.5 0 0 0 1.5-1.5z',
};

/** Coche d'un filtre actif (façon liste à choix multiple). */
const Check = () => (
    <svg className={styles.navCheck} viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden>
        <path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
);

// ── Carte ──────────────────────────────────────────────────────────────────

// Formats de carte, comme sur mobile : le feed ne doit jamais être monotone.
// `posterXL` = grande verticale mise en avant ; `wideXL` = large et plus haute.
type CardShape = 'wide' | 'poster' | 'square' | 'posterXL' | 'wideXL';

// Motif de la mosaïque « catégorie » : chaque nom pointe une classe CSS qui
// donne à la cellule sa taille (colonnes × rangées). Le motif se répète, si bien
// que la grille alterne grandes verticales, larges, standards et petites — jamais
// une grille uniforme. 12 cases avant de boucler : l'œil ne repère pas la répétition.
const MOSAIC = [
    'mTall', 'mStd', 'mWide', 'mStd',
    'mStd', 'mWide', 'mSmall', 'mTall',
    'mWide', 'mStd', 'mStd', 'mSmall',
] as const;

function Card({ recipe, shape, onMenu, later, onToggleLater, rank, inlaid, coll, liste }: {
    recipe: Recipe; shape: CardShape;
    /** Recettes voisines (catégorie, rangée, filtres) : la fiche les parcourt avec ‹ ›. */
    liste?: Recipe[];
    onMenu: (r: Recipe, x: number, y: number, coll?: Coll) => void;
    /** Collection de la rangée / page qui porte cette carte (voir `Coll`). */
    coll?: Coll;
    /** Recette déjà dans « À faire plus tard » (croix → coche). */
    later?: boolean;
    onToggleLater?: (r: Recipe) => void;
    /** Rang 1..10 affiché en grand sur le visuel (rangée Top 10). */
    rank?: number;
    /**
     * Carte à titre INCRUSTÉ (rangée Desserts de l'accueil) : cinq cartes
     * remplissent l'écran, le titre est posé en bas DANS le visuel et n'en
     * bouge plus — la vidéo se lance derrière lui, sans aucune interface du
     * lecteur (ni boutons de côté, ni logo, ni barre).
     */
    inlaid?: boolean;
}) {
    const ouvrir = () => {
        const index = liste ? liste.findIndex((x) => String(x.id) === String(recipe.id)) : -1;
        openRecipe(recipe, index >= 0 ? liste : undefined, index >= 0 ? index : undefined);
    };
    const vid = tiktokId(recipe);
    // Survol prolongé (1,5 s) → la vidéo se lance dans le visuel. Elle porte SES
    // contrôles (son + barre de progression) : la souris avance et recule dedans.
    const [playing, setPlaying] = useState(false);
    const [ready, setReady] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Appui long (≈ 0,5 s) au doigt → le MÊME menu que le clic droit. iPadOS reçoit la
    // version bureau du site et Safari n'y émet pas d'évènement « contextmenu » à
    // l'appui long : sans ce geste, l'iPad n'avait aucun moyen d'ouvrir le menu.
    const appui = useRef<{ t: ReturnType<typeof setTimeout>; x: number; y: number; fait: boolean } | null>(null);
    const finAppui = (e?: React.TouchEvent) => {
        const a = appui.current;
        if (!a) return;
        clearTimeout(a.t);
        // Le relâchement qui suit un appui long ne doit pas ouvrir la fiche.
        if (a.fait && e?.cancelable) e.preventDefault();
        appui.current = null;
    };
    const debutAppui = (e: React.TouchEvent) => {
        if (e.touches.length !== 1) { finAppui(); return; }
        const { clientX: x, clientY: y } = e.touches[0];
        finAppui();
        const a = { x, y, fait: false, t: setTimeout(() => { a.fait = true; onMenu(recipe, x, y, coll); }, 500) };
        appui.current = a;
    };
    const bougeAppui = (e: React.TouchEvent) => {
        const a = appui.current;
        if (!a || a.fait) return;
        const { clientX: x, clientY: y } = e.touches[0];
        if (Math.hypot(x - a.x, y - a.y) > 10) finAppui(); // le doigt défile : ce n'est plus un appui long
    };

    const enter = () => {
        // Navigateur qui n'a jamais réussi à lire : on ne tente rien, la photo
        // vaut mieux qu'un bandeau de cookies en travers de la carte.
        if (!vid || !tiktokAllowed()) return;
        timer.current = setTimeout(() => setPlaying(true), 1500);
    };
    const leave = () => {
        if (timer.current) clearTimeout(timer.current);
        setPlaying(false);
        setReady(false);
    };
    useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

    // Le lecteur ne se montre qu'une fois qu'il joue vraiment (postMessage) — sinon
    // il afficherait son bandeau de cookies à la place de la recette.
    useEffect(() => {
        if (!playing) return;
        const onMessage = (e: MessageEvent) => {
            const sig = tiktokSignal(e);
            if (sig === 'play') { setReady(true); tiktokPlayed(); }
            // Le lecteur annonce qu'il ne lira pas : on le retire tout de suite
            // au lieu d'attendre 6 s avec son bandeau en travers de la carte.
            else if (sig === 'error') { tiktokFailed(); setPlaying(false); }
        };
        window.addEventListener('message', onMessage);
        // Silence au bout de 6 s = bandeau de cookies ou lecture refusée.
        const giveUp = setTimeout(() => setReady((r) => { if (!r) tiktokFailed(); return r; }), 6000);
        return () => { window.removeEventListener('message', onMessage); clearTimeout(giveUp); };
    }, [playing]);

    return (
        <div
            className={`${styles.card} ${styles[shape]} ${rank ? styles.cardRanked : ''} ${inlaid ? styles.cardInlaid : ''}`}
            onContextMenu={(e) => { e.preventDefault(); onMenu(recipe, e.clientX, e.clientY, coll); }}
            onTouchStart={debutAppui}
            onTouchMove={bougeAppui}
            onTouchEnd={finAppui}
            onTouchCancel={() => finAppui()}
            style={{ WebkitTouchCallout: 'none' } as React.CSSProperties}
            onMouseEnter={enter}
            onMouseLeave={leave}
        >
            {rank && <span className={styles.cardRank}>{rank}</span>}
            {/* Le visuel ouvre la recette. Jusqu'ici seul le TITRE le faisait :
                on cliquait la photo, il ne se passait rien, et il fallait viser
                une ligne de texte de quelques pixels sous la carte. Quand la
                vidéo tourne, elle recouvre le visuel et reçoit les clics — on
                la pilote donc toujours au lieu d'ouvrir la fiche par mégarde. */}
            <div
                className={styles.thumb}
                role="button"
                tabIndex={0}
                aria-label={`Ouvrir ${label(recipe)}`}
                onClick={() => ouvrir()}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ouvrir(); } }}
            >
                <img src={recipe.image} alt={label(recipe)} className={styles.thumbImg} loading="lazy" decoding="async" draggable={false} />
                {playing && vid && (
                    <iframe
                        className={`${styles.thumbVideo} ${ready ? styles.thumbVideoOn : ''}`}
                        // Lecteur nu partout : aucun bouton latéral, aucun logo,
                        // aucune barre — une carte qui s'anime, pas un lecteur.
                        src={`https://www.tiktok.com/player/v1/${vid}?autoplay=1&controls=0&progress_bar=0&play_button=0&volume_control=1&fullscreen_button=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0`}
                        allow="autoplay; encrypted-media"
                        title={label(recipe)}
                    />
                )}
                {/* La note, si la recette en a une : elle dit à elle seule que
                    la recette a été faite — la coche verte faisait doublon. */}
                <NoteCarte id={recipe.id} />
                {/* Recette de bébé : l'âge minimum, sur la photo. */}
                <AgeBebe recipe={recipe} />
            </div>

            {/* Le titre, DANS la carte : même police et même texte que sous les
                autres cartes, mais posé en bas du visuel. La vidéo passe
                derrière lui, il ne bouge pas d'un pixel. */}
            {inlaid && (
                <>
                    <div className={styles.inlaidScrim} aria-hidden />
                    <div
                        className={styles.inlaidLabel}
                        role="button"
                        tabIndex={0}
                        onClick={() => ouvrir()}
                        onKeyDown={(e) => { if (e.key === 'Enter') ouvrir(); }}
                    >{label(recipe)}</div>
                    {/* Le seul bouton du site s'efface dès que ça tourne. */}
                    {onToggleLater && !playing && (
                        <button
                            className={`${styles.inlaidLater} ${later ? styles.laterBtnOn : ''}`}
                            onClick={(e) => { e.stopPropagation(); onToggleLater(recipe); }}
                            aria-label={later ? 'Retirer de « À faire plus tard »' : 'Ajouter à « À faire plus tard »'}
                            title={later ? 'À faire plus tard : ajouté' : 'À faire plus tard'}
                        >
                            {later ? (
                                <svg viewBox="0 0 24 24" width="15" height="15" fill="none"><path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                            ) : (
                                <svg viewBox="0 0 24 24" width="15" height="15" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
                            )}
                        </button>
                    )}
                </>
            )}

            {/* Titre + bouton « À faire plus tard » (croix → coche). Le titre ouvre
                la fiche ; cliquer la vidéo ne fait que la piloter. */}
            {!inlaid && (
            <div className={styles.cardLabelRow}>
                <div
                    className={styles.cardLabel}
                    role="button"
                    tabIndex={0}
                    onClick={() => ouvrir()}
                    onKeyDown={(e) => { if (e.key === 'Enter') ouvrir(); }}
                >{label(recipe)}</div>
                {onToggleLater && (
                    <button
                        className={`${styles.laterBtn} ${later ? styles.laterBtnOn : ''}`}
                        onClick={(e) => { e.stopPropagation(); onToggleLater(recipe); }}
                        aria-label={later ? 'Retirer de « À faire plus tard »' : 'Ajouter à « À faire plus tard »'}
                        title={later ? 'À faire plus tard : ajouté' : 'À faire plus tard'}
                    >
                        {later ? (
                            <svg viewBox="0 0 24 24" width="15" height="15" fill="none"><path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        ) : (
                            <svg viewBox="0 0 24 24" width="15" height="15" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
                        )}
                    </button>
                )}
            </div>
            )}
            {!inlaid && <div className={styles.cardSub}>{[catLabel(recipe), timeLabel(recipe)].filter(Boolean).join(' · ')}</div>}
        </div>
    );
}

// ── Rangée horizontale (flèches au survol) ─────────────────────────────────

/** Cartes montées d'emblée dans une rangée (≈ deux écrans). */
const PREMIERES_CARTES = 14;

function Row({ title, recipes, shape, shareTag, onSeeAll, onMenu, isLater, onToggleLater, ranked, inlaid }: {
    title: string; recipes: Recipe[]; shape: CardShape;
    /** Thème partageable : ajoute le bouton « Partager » (lien /?tag=…). */
    shareTag?: string;
    onSeeAll: (title: string, recipes: Recipe[]) => void;
    onMenu: (r: Recipe, x: number, y: number, coll?: Coll) => void;
    isLater?: (id: string) => boolean;
    onToggleLater?: (r: Recipe) => void;
    /** Rangée Top 10 : numérote les cartes de 1 à 10. */
    ranked?: boolean;
    /** Rangée à titre incrusté : cinq grandes cartes par écran (voir `Card`). */
    inlaid?: boolean;
}) {
    const scroller = useRef<HTMLDivElement>(null);
    // La rangée SAIT ce qu'elle est : son titre (ou son tag de thème) suffit à
    // nommer la collection que ses cartes partagent.
    const coll = collOf(title, recipes, shareTag);
    // Une rangée n'affiche d'abord que ce qui tient sur deux écrans : l'accueil
    // montait sinon ~3 000 cartes d'un coup. Le reste arrive dès que la souris
    // approche, qu'on fait défiler la rangée ou qu'on touche une flèche.
    const [tout, setTout] = useState(false);
    if (!recipes.length) return null;
    const visibles = tout ? recipes : recipes.slice(0, PREMIERES_CARTES);
    const toutMonter = () => { if (!tout && recipes.length > PREMIERES_CARTES) setTout(true); };
    const nudge = (dir: number) => {
        toutMonter();
        const el = scroller.current;
        if (!el) return;
        // Avance d'un nombre ENTIER de cartes : la rangée s'arrête pile sur un bord.
        const [a, b] = [el.children[0], el.children[1]] as HTMLElement[];
        const pas = a && b ? b.offsetLeft - a.offsetLeft : el.clientWidth;
        const parPage = Math.max(1, Math.floor((el.clientWidth - 88) / pas));
        const cible = (Math.round(el.scrollLeft / pas) + dir * parPage) * pas;
        el.scrollTo({ left: Math.max(0, Math.min(cible, el.scrollWidth - el.clientWidth)), behavior: 'smooth' });
    };
    return (
        <section className={styles.row} data-reveal data-snap onPointerEnter={toutMonter} onFocus={toutMonter}>
            <div className={styles.rowHeadWrap}>
                <button className={styles.rowHead} onClick={() => onSeeAll(title, recipes)}>
                    <h2 className={styles.rowTitle}>{title}</h2>
                    <svg className={styles.rowChevron} viewBox="0 0 8 14" fill="none"><path d="M1 1l6 6-6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
                {shareTag && (
                    <span className={styles.rowShare}>
                        <ShareButton
                            url={typeof window !== 'undefined' ? `${window.location.origin}/?tag=${encodeURIComponent(shareTag)}` : undefined}
                            title={`Thème : ${title}`}
                        />
                    </span>
                )}
            </div>
            <div className={styles.rowWrap}>
                <button className={`${styles.rowArrow} ${styles.rowArrowL}`} onClick={() => nudge(-1)} aria-label="Précédent">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none"><path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
                <div className={`${styles.rowScroll} ${ranked ? styles.rowScrollRanked : ''}`} ref={scroller} onScroll={toutMonter}>
                    {visibles.map((r, i) => (
                        <Card
                            key={r.id}
                            recipe={r}
                            shape={shape}
                            onMenu={onMenu}
                            coll={coll}
                            later={isLater?.(String(r.id))}
                            onToggleLater={onToggleLater}
                            rank={ranked ? i + 1 : undefined}
                            inlaid={inlaid}
                            liste={recipes}
                        />
                    ))}
                </div>
                <button className={`${styles.rowArrow} ${styles.rowArrowR}`} onClick={() => nudge(1)} aria-label="Suivant">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none"><path d="M9 5l7 7-7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
            </div>
        </section>
    );
}

// ── Héros carrousel ─────────────────────────────────────────────────────────

/* Géométrie de la bande : l'affiche active fait 300 px, ses voisines 170. */
const AFFICHE_ON = 300;
const AFFICHE = 170;
const ECART_AFFICHES = 20;
/** Positions montées autour de l'active : de quoi remplir un très grand écran. */
const DECALAGES_HERO = Array.from({ length: 17 }, (_, i) => i - 8);
const modulo = (n: number, m: number) => ((n % m) + m) % m;
/** Tout passe par `transform` : la carte glisse sans recalcul de mise en page. */
const transformAffiche = (d: number) => {
    if (d === 0) return 'translate3d(0, 0, 0) scale(1)';
    const x = Math.sign(d) * (AFFICHE_ON / 2 + ECART_AFFICHES + AFFICHE / 2 + (Math.abs(d) - 1) * (AFFICHE + ECART_AFFICHES));
    return `translate3d(${x}px, 0, 0) scale(${AFFICHE / AFFICHE_ON})`;
};

function Hero({ recipes, total, onMenu }: { recipes: Recipe[]; total: number; onMenu: (r: Recipe, x: number, y: number, coll?: Coll) => void }) {
    // Position sans fin (…, -1, 0, 1, 2, …) ; la recette affichée en est le modulo.
    const [pos, setPos] = useState(0);
    const index = recipes.length ? modulo(pos, recipes.length) : 0;
    const [paused, setPaused] = useState(false);
    // La vidéo ne part pas d'emblée : deux secondes de photo, puis elle prend la
    // place du visuel dans le même cadre — et seulement si elle joue vraiment
    // (sinon le lecteur TikTok afficherait son bandeau de cookies à la place).
    const [playing, setPlaying] = useState(false);
    const [videoOn, setVideoOn] = useState(false);

    const current = recipes[Math.min(index, recipes.length - 1)];
    // Couleur de la photo à l'affiche, publiée pour tout ce qui est SOUS le héros (--tvd-amb,
    // voir .content) : en descendant, le fond garde la teinte de la recette, il ne retombe plus au noir.
    const ambiance = useAmbianceImage(current?.image);
    useEffect(() => {
        const racine = document.documentElement;
        if (ambiance) racine.style.setProperty('--tvd-amb', ambiance.accent);
        return () => { racine.style.removeProperty('--tvd-amb'); };
    }, [ambiance]);
    const currentVid = current ? tiktokId(current) : null;

    // Rotation auto : suspendue au survol du héros, et pendant une lecture vidéo.
    useEffect(() => {
        if (recipes.length < 2 || paused || (playing && videoOn)) return;
        // Le délai repart à chaque changement : un clic n'est jamais suivi d'un saut.
        const id = setTimeout(() => setPos((p) => p + 1), 5000);
        return () => clearTimeout(id);
    }, [pos, recipes.length, paused, playing, videoOn]);

    // 2 s d'image fixe, puis on tente la vidéo. Changer de recette repart de zéro.
    useEffect(() => {
        setPlaying(false);
        setVideoOn(false);
        if (!currentVid || !tiktokAllowed()) return;
        const t = setTimeout(() => { if (!document.hidden) setPlaying(true); }, AUTOPLAY_DELAY);
        return () => clearTimeout(t);
    }, [currentVid]);

    // Le lecteur TikTok parle (postMessage) = il joue pour de bon : on révèle la
    // vidéo à ce moment-là. Silence après 6 s = cookies/refus, la photo reprend.
    useEffect(() => {
        if (!playing) return;
        const onMessage = (e: MessageEvent) => {
            const sig = tiktokSignal(e);
            if (sig === 'play') { setVideoOn(true); tiktokPlayed(); }
            else if (sig === 'error') { tiktokFailed(); setPlaying(false); }
        };
        window.addEventListener('message', onMessage);
        const giveUp = setTimeout(() => setPlaying((p) => {
            if (!videoOn) tiktokFailed();
            return videoOn ? p : false;
        }), 6000);
        return () => { window.removeEventListener('message', onMessage); clearTimeout(giveUp); };
    }, [playing, videoOn]);

    if (!current) return null;
    const go = (d: number) => setPos((p) => p + d);

    return (
        <div data-hero data-snap data-snap-label="À la une" className={styles.hero} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
            {/* Fond cinéma : la photo courante, très floutée et assombrie, remplit
               tout le cadre — fini le pavé noir, on baigne dans la recette. */}
            <div className={styles.heroBackdrop} aria-hidden>
                <AnimatePresence>
                    <motion.img
                        key={current.id}
                        className={styles.heroBackdropImg}
                        src={current.image}
                        alt=""
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 1.1, ease: [0.32, 0.72, 0, 1] }}
                        draggable={false}
                    />
                </AnimatePresence>
                <div className={styles.heroBackdropVeil} />
                {/* Halo : la même photo, énorme et très floutée, posée derrière le
                    visuel. C'est elle qui teinte la moitié droite du cadre — sans
                    elle, ce côté-là restait un pavé noir. */}
                <AnimatePresence>
                    <motion.img
                        key={current.id}
                        className={styles.heroHalo}
                        src={current.image}
                        alt=""
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 0.42 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 1.1, ease: [0.32, 0.72, 0, 1] }}
                        draggable={false}
                    />
                </AnimatePresence>
            </div>

            {/* Bandeau haut : la signature et le compteur de recettes. */}
            <div className={styles.heroTopBar}>
                <div className={styles.heroBrandKicker}>Les recettes</div>
                <div className={styles.heroBrandRow}>
                    <span className={styles.heroBrandWord}>Magiques</span>
                    <span className={styles.heroBrandCount}>{total} recettes</span>
                </div>
            </div>

            {/* Galerie d'affiches : toutes les recettes du héros sont là, côte à
                côte. Celle du milieu est l'affiche active — plus grande, nette,
                et c'est elle qui prend la vidéo au bout de 2 s. Les voisines
                restent en retrait ; un clic les ramène au centre. */}
            <div className={styles.heroGallery}>
                <button className={`${styles.heroNav} ${styles.heroNavL}`} onClick={() => go(-1)} aria-label="Précédent">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="none"><path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>

                {/* Bande sans fin : chaque affiche porte un numéro de position qui
                    ne revient jamais en arrière. Après la sixième, la suivante est
                    de nouveau la première, sans retour de la bande. */}
                <div className={styles.heroTrack}>
                    {DECALAGES_HERO.map((d) => {
                        const slot = pos + d;
                        const r = recipes[modulo(slot, recipes.length)];
                        const on = d === 0;
                        const doublon = d < -2 || d > 3;
                        return (
                            <button
                                key={slot}
                                className={`${styles.heroPoster} ${on ? styles.heroPosterOn : ''}`}
                                style={{ transform: transformAffiche(d) }}
                                onClick={() => (on ? openRecipe(r, recipes, Math.max(0, recipes.indexOf(r))) : setPos(slot))}
                                aria-label={on ? `Voir ${label(r)}` : label(r)}
                                aria-current={on || undefined}
                                aria-hidden={doublon ? true : undefined}
                                tabIndex={doublon ? -1 : 0}
                            >
                                <img className={styles.heroPosterImg} src={r.image} alt="" decoding="async" draggable={false} />
                                {on && playing && currentVid && (
                                    <iframe
                                        className={`${styles.heroShotVideo} ${videoOn ? styles.heroShotVideoOn : ''}`}
                                        src={`https://www.tiktok.com/player/v1/${currentVid}?autoplay=1&controls=0&progress_bar=0&play_button=0&volume_control=1&fullscreen_button=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0`}
                                        allow="autoplay; encrypted-media"
                                        title={label(r)}
                                    />
                                )}
                                <div className={styles.heroPosterVeil} aria-hidden />
                            </button>
                        );
                    })}
                </div>

                <button className={`${styles.heroNav} ${styles.heroNavR}`} onClick={() => go(1)} aria-label="Suivant">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="none"><path d="M9 5l7 7-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>

                {/* Les deux bouts de la bande se fondent dans le décor : elle
                    continue hors champ au lieu de s'arrêter net. */}
            </div>

            {/* Le texte, sous la galerie : il désigne l'affiche active. */}
            <motion.div
                key={current.id}
                className={styles.heroBody}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, ease: [0.32, 0.72, 0, 1] }}
            >
                <div className={styles.heroKicker}>Nº {index + 1} des dernières recettes</div>
                {/* Mot par mot : l'inclinaison porte sur chaque mot, sinon le
                    skew du bloc décale chaque ligne et les premières lettres
                    ne s'alignent plus. */}
                <h1
                    className={`${styles.heroTitle} ${styles.heroTitleLien}`}
                    role="link"
                    tabIndex={0}
                    onClick={() => openRecipe(current, recipes, Math.max(0, recipes.indexOf(current)))}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); openRecipe(current, recipes, Math.max(0, recipes.indexOf(current))); } }}
                >
                    {label(current).split(/\s+/).filter(Boolean).map((w, n, all) => (
                        <Fragment key={`${w}-${n}`}>
                            <span className={styles.heroTitleWord}>{w}</span>
                            {n < all.length - 1 ? ' ' : ''}
                        </Fragment>
                    ))}
                </h1>
                <div className={styles.heroMeta}>
                    <span>{catLabel(current)}</span>
                    {timeLabel(current) && (<><i className={styles.dot} />{timeLabel(current)}</>)}
                    <i className={styles.dot} />{diffLabel(current)}
                    <span className={styles.heroBadge}>{current.servings || 4} pers.</span>
                </div>
                <div className={styles.heroActions}>
                    <button className={styles.heroPlay} onClick={() => openRecipe(current, recipes, Math.max(0, recipes.indexOf(current)))}>
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                        Voir la recette
                    </button>
                    <button className={styles.heroPlus} onClick={(e) => onMenu(current, e.clientX, e.clientY)} aria-label="Plus">
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
                    </button>
                </div>
            </motion.div>

        </div>
    );
}

// ── Ascenseur par sections ──────────────────────────────────────────────────

/**
 * Ascenseur maison, à droite du cadre. La barre du navigateur ne dit rien
 * d'utile ici : un accueil de trente-neuf rangées n'est pas une longueur, c'est
 * une liste. Chaque cran est donc une RANGÉE — on la survole pour lire son nom,
 * on clique pour y aller, on glisse le long de l'échelle pour la parcourir d'un
 * trait. Les deux chevrons avancent d'une rangée.
 *
 * Discret au repos (la barre s'efface), net au survol et le temps d'un
 * changement de section.
 */
/**
 * Titre de page en deux temps, comme la signature de l'accueil : le début en
 * petites capitales espacées, le dernier mot en grand. « Les recettes »
 * / « MAGIQUES » ; « Les » / « DESSERTS » ; un mot seul prend « Les recettes ».
 */
function TitreDeux({ titre }: { titre: string }) {
    const mots = titre.trim().split(/\s+/).filter(Boolean);
    const grand = mots.length > 1 ? mots[mots.length - 1] : (mots[0] || '');
    const petit = mots.length > 1 ? mots.slice(0, -1).join(' ') : 'Les recettes';
    return (
        <>
            <span className={styles.collTitleKicker}>{petit}</span>
            <span className={styles.collTitleWord}>{grand}</span>
        </>
    );
}

function SectionRail({ titres, index, ctl, ouvrir }: { titres: string[]; index: number; ctl: SnapController | null; ouvrir?: (i: number) => boolean }) {
    const piste = useRef<HTMLDivElement>(null);
    const glisse = useRef(false);
    // Clic simple (sans glissé) = ouvrir la catégorie ; glissé = parcourir.
    const depart = useRef({ y: 0, bouge: false });
    // Réveil : l'ascenseur se montre franchement pendant qu'on change de rangée,
    // puis retourne à sa discrétion.
    const [eveille, setEveille] = useState(false);
    const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => {
        setEveille(true);
        if (minuteur.current) clearTimeout(minuteur.current);
        minuteur.current = setTimeout(() => setEveille(false), 1100);
        return () => { if (minuteur.current) clearTimeout(minuteur.current); };
    }, [index]);

    if (titres.length < 3) return null;

    /** Rangée visée par un point de l'échelle (glissé compris). */
    const viser = (clientY: number) => {
        const el = piste.current;
        if (!el) return 0;
        const r = el.getBoundingClientRect();
        const p = (clientY - r.top) / Math.max(1, r.height);
        return Math.max(0, Math.min(titres.length - 1, Math.round(p * (titres.length - 1))));
    };

    return (
        <div className={`${styles.rail} ${eveille ? styles.railOn : ''}`}>
            <button className={styles.railArrow} onClick={() => ctl?.step(-1)} aria-label="Rangée précédente">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none"><path d="M5 15l7-7 7 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>

            <div
                className={styles.railTrack}
                ref={piste}
                onPointerDown={(e) => {
                    glisse.current = true;
                    depart.current = { y: e.clientY, bouge: false };
                    e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                    if (!glisse.current) return;
                    if (!depart.current.bouge && Math.abs(e.clientY - depart.current.y) < 5) return;
                    depart.current.bouge = true;
                    ctl?.goTo(viser(e.clientY), true);
                }}
                onPointerUp={(e) => {
                    const etaitClic = glisse.current && !depart.current.bouge;
                    glisse.current = false;
                    e.currentTarget.releasePointerCapture(e.pointerId);
                    if (!etaitClic) return;
                    // Le pointeur est capturé par la piste : c'est elle qui reçoit le
                    // clic, pas la graduation. On retrouve la rangée visée au point.
                    const i = viser(e.clientY);
                    if (!ouvrir?.(i)) ctl?.goTo(i);
                }}
                onPointerCancel={() => { glisse.current = false; }}
            >
                {titres.map((t, i) => (
                    <button
                        key={`${t}-${i}`}
                        className={`${styles.railTick} ${i === index ? styles.railTickOn : ''}`}
                        aria-label={t}
                        aria-current={i === index}
                    >
                        <span className={styles.railTickBar} />
                        <span className={styles.railTip}>{t}</span>
                    </button>
                ))}
            </div>

            <button className={styles.railArrow} onClick={() => ctl?.step(1)} aria-label="Rangée suivante">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none"><path d="M5 9l7 7 7-7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
        </div>
    );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function TVDesktopHome() {
    // L'accueil est monté : on retire l'écran d'attente HTML (voir layout.tsx).
    useEffect(() => { retirerEcranAttente(); }, []);
    // Révélation des rangées au défilement (voir src/lib/scrollReveal.ts).
    useEffect(() => startScrollReveal(), []);

    // Colonne de contenu : c'est ELLE qui défile (le shell tient en 100 vh).
    const contentRef = useRef<HTMLElement>(null);

    const router = useRouter();
    const stats = useRatingStats();
    const { user } = useAuth();
    // `classement` : c'est le Top, qui se trie par note ou par date de note.
    const [collection, setCollection] = useState<{ title: string; recipes: Recipe[]; classement?: boolean } | null>(null);
    const [triTop, setTriTop] = useState<'note' | 'date'>('note');
    const [sousType, setSousType] = useState<'bases' | 'entremets' | 'gateaux' | 'tartes' | 'biscuits' | null>(null);
    const [inProgress, setInProgress] = useState<{ recipe: Recipe; pct: number }[]>([]);
    const [laterIds, setLaterIds] = useState<string[]>([]);
    const [menu, setMenu] = useState<{ recipe: Recipe; x: number; y: number; coll?: Coll } | null>(null);
    // Recette à caser dans la semaine (volet « Ajouter au planificateur »).
    const [planFor, setPlanFor] = useState<Recipe | null>(null);
    const [nav, setNav] = useState<'accueil' | string>('accueil');
    // Barre latérale repliable : on agrandit la page d'un clic.
    const [sidebarOpen, setSidebarOpen] = useState(true);
    // Groupes de filtres repliables (comme mobile) : Catégories déployé par défaut,
    // Tendances / Pays repliés → on ne montre que les filtres cochés tant que fermé.
    const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ 'Catégories': true });
    // Visite guidée « Apple TV+ » (même composant que le mobile), en modale.
    const [shareCard, setShareCard] = useState<{ recipe: Recipe; category?: { label: string; tag: string; count: number } } | null>(null);
    // Raccourcis épinglés dans « Bibliothèque » (glisser-déposer), + survol du drop.
    const [library, setLibrary] = useState<LibraryItem[]>([]);
    const [dragOver, setDragOver] = useState(false);
    // Multi-filtre : sélection cumulative de catégories / tendances / pays (tokens
    // c:/t:/p:). ET entre groupes, OU dans un groupe — même logique que le mobile.
    const [filters, setFilters] = useState<string[]>([]);
    // Panneau ouvert dans le contenu (sidebar conservée) : planificateur ou courses.
    const [panel, setPanel] = useState<'none' | 'planner' | 'courses' | 'trophies' | 'cave' | 'favoris' | 'search' | 'tuto' | 'gouts' | 'extension' | 'mesvideos'>('none');
    /*
     * « Mes vidéos » : les recettes que la personne s'est faites depuis une
     * vidéo. Elles ne sont pas dans le catalogue (compilé au build) — on va les
     * chercher à l'exécution, et la rangée n'existe que s'il y en a.
     */
    const [mesVideos, setMesVideos] = useState<Recipe[]>([]);

    useEffect(() => {
        // Au retour du panneau : une recette qui vient d'être importée doit
        // apparaître sur l'accueil sans recharger la page.
        if (panel === 'mesvideos') return;
        let vivant = true;
        listerMesRecettes().then((liste) => {
            if (vivant) setMesVideos(liste.map(versFiche).filter(Boolean) as unknown as Recipe[]);
        });
        return () => { vivant = false; };
    }, [panel]);
    /*
     * Recherche amorcée par un lien extérieur (« /?q=… », « /?ingredients=… »,
     * « /?italien=1 ») : le panneau Rechercher s'ouvre pré-rempli. Sert aux liens
     * partagés, aux newsletters et aux sites partenaires (une épicerie envoie
     * l'ingrédient de sa fiche produit). C'est l'accueil qui reçoit ces liens.
     */
    const [seed, setSeed] = useState<{ q: string; ing: string; italien: boolean } | null>(null);

    /*
     * Défilement PAR SECTION sur l'accueil (voir src/lib/sectionSnap.ts) : un cran
     * de molette amène la rangée suivante en haut du cadre, comme si on avait
     * cliqué son onglet. Uniquement sur l'accueil : une collection, un panneau ou
     * une grille filtrée sont des pages qu'on parcourt normalement.
     */
    const accueilPlein = panel === 'none' && !collection && filters.length === 0;
    const [snap, setSnap] = useState<SnapController | null>(null);
    const [rail, setRail] = useState<{ index: number; titres: string[] }>({ index: 0, titres: [] });
    useEffect(() => {
        if (!accueilPlein) { setSnap(null); setRail({ index: 0, titres: [] }); return; }
        const el = contentRef.current;
        if (!el) return;
        const ctl = startSectionSnap(el, 18);
        setSnap(ctl);
        // Les rangées arrivent après coup (« Pour toi », thèmes, images qui posent
        // enfin leur hauteur) : on republie tant que la liste bouge encore.
        const off = ctl.subscribe((index, titres) => setRail({ index, titres }));
        return () => { off(); ctl.detach(); setSnap(null); };
    }, [accueilPlein]);

    /**
     * Clic sur un cran de l'ascenseur : ouvre la catégorie de la rangée (comme
     * le titre « Les glaces › »). Même ordre que les crans : `[data-snap]`.
     * Faux si la section n'a pas de titre cliquable (la une) : on défile alors.
     */
    const ouvrirRangee = (i: number): boolean => {
        const sec = contentRef.current?.querySelectorAll<HTMLElement>('[data-snap]')[i];
        const bouton = sec?.querySelector('h2')?.closest('button');
        if (!bouton) return false;
        bouton.click();
        return true;
    };

    // « Pour toi » : recommandations déduites en silence des favoris / vues / cuisinées.
    const [forYou, setForYou] = useState<Recipe[]>([]);
    useEffect(() => {
        const load = () => setForYou((personalizedRecipes(mockRecipes) as Recipe[]).filter(pourAdultes));
        load();
        const evts = ['tv-seen-change', 'magic-favorite-change', PROGRESS_EVENT, 'focus', 'storage'];
        evts.forEach((e) => window.addEventListener(e, load));
        return () => evts.forEach((e) => window.removeEventListener(e, load));
    }, []);

    useEffect(() => {
        const sync = () => setLaterIds(readIds(LATER_KEY));
        // « Reprendre la cuisine » = recettes en cours (étapes entamées, pas finies).
        const loadProgress = () => setInProgress(inProgressRecipes(mockRecipes));
        const loadLibrary = () => setLibrary(readLibrary());
        sync();
        loadProgress();
        loadLibrary();
        window.addEventListener('tv-later-change', sync);
        window.addEventListener('storage', sync);
        window.addEventListener('storage', loadLibrary);
        window.addEventListener(LIBRARY_EVENT, loadLibrary);
        window.addEventListener(PROGRESS_EVENT, loadProgress);
        window.addEventListener('focus', loadProgress);
        return () => {
            window.removeEventListener('tv-later-change', sync);
            window.removeEventListener('storage', sync);
            window.removeEventListener('storage', loadLibrary);
            window.removeEventListener(LIBRARY_EVENT, loadLibrary);
            window.removeEventListener(PROGRESS_EVENT, loadProgress);
            window.removeEventListener('focus', loadProgress);
        };
    }, []);

    // Le badge panier d'une fiche recette ouvre la liste de courses DANS le shell.
    useEffect(() => {
        const open = () => { setCollection(null); setFilters([]); setPanel('courses'); };
        window.addEventListener('magic-open-courses', open);
        return () => window.removeEventListener('magic-open-courses', open);
    }, []);

    /*
     * Le volet « Ajouter au planificateur » d'une fiche ouverte DANS ce shell
     * n'a pas d'adresse où aller : ici le planificateur est un panneau, pas une
     * page. Il le demande, on l'affiche.
     */
    useEffect(() => {
        const open = () => { setCollection(null); setFilters([]); setPanel('planner'); };
        window.addEventListener(OUVRIR_PLANIFICATEUR, open);
        return () => window.removeEventListener(OUVRIR_PLANIFICATEUR, open);
    }, []);

    // Ferme le menu contextuel sur clic ailleurs / Échap. Plus sur le défilement :
    // le héros et les vidéos des cartes défilent tout seuls, et le menu
    // disparaissait sous la souris. Il ne part plus qu'en quittant sa tuile.
    useEffect(() => {
        if (!menu) return;
        const close = () => setMenu(null);
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null); };
        window.addEventListener('click', close);
        window.addEventListener('keydown', esc);
        return () => { window.removeEventListener('click', close); window.removeEventListener('keydown', esc); };
    }, [menu]);

    const openCollection = useCallback((title: string, recipes: Recipe[], opts?: { classement?: boolean }) => {
        // Ouvrir une collection reprend la main : on quitte le planificateur/courses
        // et les filtres (un seul lien du menu actif à la fois).
        setPanel('none');
        setFilters([]);
        setTriTop('note');
        setSousType(null);
        setCollection({ title, recipes, classement: !!opts?.classement });
        // Remonter tout en haut (le titre de la catégorie) APRÈS le rendu de la
        // collection — un scroll synchrone se ferait avant et resterait sans effet.
        requestAnimationFrame(() => {
            const el = document.querySelector(`.${styles.content}`);
            if (el) el.scrollTo({ top: 0, behavior: 'auto' });
        });
    }, []);

    const onMenu = useCallback((recipe: Recipe, x: number, y: number, coll?: Coll) => setMenu({ recipe, x, y, coll }), []);

    const toggleLater = (id: string): boolean => {
        const list = readIds(LATER_KEY);
        const has = list.includes(id);
        const next = has ? list.filter((x) => x !== id) : [...list, id];
        ecrireStock(LATER_KEY, JSON.stringify(next));
        window.dispatchEvent(new Event('tv-later-change'));
        return !has; // true = vient d'être ajoutée
    };

    // Petit message central façon Apple TV+, 1,5 s.
    const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [toast, setToast] = useState<{ text: string; corner?: boolean } | null>(null);
    const flash = useCallback((text: string, corner = false) => {
        setToast({ text, corner });
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), 1500);
    }, []);
    const handleToggleLater = useCallback((r: Recipe) => {
        flash(toggleLater(String(r.id)) ? 'Ajouté' : 'Supprimé');
    }, [flash]);
    const isLater = useCallback((id: string) => laterIds.includes(id), [laterIds]);

    // Partage d'un lien (feuille native ou copie). Catégorie ou recette.
    const shareLink = async (url: string, title: string) => {
        try {
            if (navigator.share) await navigator.share({ title, url });
            else { await navigator.clipboard.writeText(url); flash('Lien copié'); }
        } catch { /* annulé */ }
    };
    /*
     * « Marquer comme visionné » a quitté le menu des cartes.
     *
     * Le bouton n'affichait rien : il ajoutait seulement la recette à
     * l'historique, qui pèse pour 1 dans les recommandations « Pour toi »
     * (contre 3 pour un favori). Le signal continue d'être enregistré tout
     * seul à l'ouverture d'une fiche : rien n'est perdu.
     */

    // ── Données des rangées ──
    // Une recette de bébé ne s'affiche que dans « Pour les bébés » : ni héros,
    // ni nouveautés, ni Top, ni catégories.
    const heroRecipes = useMemo(() => mockRecipes.filter((r) => r.category !== 'restaurant' && r.image && pourAdultes(r)).slice(0, 6), []);
    const newest = useMemo(() => mockRecipes.filter((r) => r.category !== 'restaurant' && r.image && pourAdultes(r)).slice(0, 20), []);
    const resume = useMemo(() => inProgress.map((x) => x.recipe), [inProgress]);
    // Les mieux notées : les dix meilleures, sur l'accueil (chiffres en tête) comme dans la
    // collection, triables par note ou par date de la dernière note.
    const top = useMemo(() => {
        const rated = stats
            ? mockRecipes.filter(pourAdultes).map((r) => ({ r, s: stats.get(String(r.id)) })).filter((x) => x.s && x.s.count > 0 && x.s.avg >= NOTE_MIN_MIEUX_NOTEES)
                .sort((a, b) => b.s!.avg - a.s!.avg || b.s!.count - a.s!.count).map((x) => x.r)
            : [];
        if (rated.length >= 3) return rated;
        return mockRecipes.filter(pourAdultes).sort((a, b) => (b.votes || 0) - (a.votes || 0)).slice(0, 10);
    }, [stats]);
    const laterRecipes = useMemo(() => laterIds.map((id) => mockRecipes.find((r) => String(r.id) === id)).filter(Boolean) as Recipe[], [laterIds]);
    // Collection affichée : le Top trié par date de dernière note si demandé.
    const collListe = useMemo(() => {
        if (!collection) return [] as Recipe[];
        const choisi = sousType ? collection.recipes.filter(TYPES_PATISSERIE[sousType].test) : collection.recipes;
        if (!collection.classement || triTop === 'note' || !stats) return choisi;
        const quand = (r: Recipe) => stats.get(String(r.id))?.last || 0;
        return [...choisi].sort((a, b) => quand(b) - quand(a));
    }, [collection, triTop, stats, sousType]);
    const titreAffiche = sousType && collection ? TYPES_PATISSERIE[sousType].label : (collection?.title ?? '');
    /** La collection « Pâtisseries » (et elle seule) propose ses sous-types. */
    const sousTypes = useMemo(() => {
        if (!collection || collection.classement || !/p[âa]tisserie/i.test(collection.title)) return [];
        const patisserie = collection.recipes.filter((r) => r.category === 'patisserie').length;
        if (!patisserie || patisserie < collection.recipes.length * 0.6) return [];
        return (Object.keys(TYPES_PATISSERIE) as Array<keyof typeof TYPES_PATISSERIE>)
            .map((k) => ({ k, label: TYPES_PATISSERIE[k].label, n: collection.recipes.filter(TYPES_PATISSERIE[k].test).length }))
            .filter((t) => t.n > 0);
    }, [collection]);
    const byCat = useMemo(() => {
        const g: Record<string, Recipe[]> = {};
        mockRecipes.forEach((r) => {
            if (!r.image) return;
            if (isSavoryMiscat(r)) return; // salées mal rangées en pâtisserie
            if (estRecetteBebe(r)) return; // bébé : seulement dans « Pour les bébés »
            const tags = (r.tags || []).map((t) => t.toLowerCase());
            const cat = tags.some((t) => t === 'accompagnement' || t === 'accompagnements') ? 'accompagnements' : (r.category || 'autres').toLowerCase();
            (g[cat] ||= []).push(r);
        });
        return g;
    }, []);
    const themeRows = useMemo(() => {
        const SHAPES: CardShape[] = ['poster', 'wideXL', 'square', 'posterXL', 'wide'];
        const sorted = [...THEMES].sort((a, b) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' }));
        return sorted.map((theme, i) => ({
            title: theme.title,
            tag: theme.tag,
            recipes: mockRecipes.filter((r) => r.category !== 'restaurant' && r.image && matchesTag(r, theme.tag)),
            shape: SHAPES[i % SHAPES.length],
        })).filter((row) => row.recipes.length >= minimumRangee(row.tag));
    }, []);

    /*
     * `/?panel=planner` (favoris, courses, trophies…) : les anciennes pages
     * (/meal-planner, /profile, /favorites) renvoient ici, où ces écrans sont
     * des panneaux. On ouvre le bon, puis on nettoie l'URL.
     */
    useEffect(() => {
        let raw: string | null = null;
        try { raw = new URLSearchParams(window.location.search).get('panel'); } catch { return; }
        if (!raw) return;
        const PANNEAUX = ['planner', 'courses', 'trophies', 'cave', 'favoris', 'search', 'tuto', 'gouts', 'extension', 'mesvideos'] as const;
        const p = PANNEAUX.find((x) => x === raw);
        if (p) setPanel(p);
        try {
            const u = new URL(window.location.href);
            u.searchParams.delete('panel');
            window.history.replaceState({}, '', u.pathname + u.search + u.hash);
        } catch { /* noop */ }
    }, []);

    // Lien de thème partagé (/?tag=…) : on ouvre la collection correspondante,
    // puis on nettoie l'URL — un rafraîchissement ne doit pas la rouvrir. Les
    // liens déjà envoyés (tag interne « dolce-vita » ou libellé WordPress
    // « Italie ») doivent continuer de fonctionner : on essaie les deux.
    useEffect(() => {
        let raw: string | null = null;
        try { raw = new URLSearchParams(window.location.search).get('tag'); } catch { return; }
        if (!raw) return;
        const low = raw.toLowerCase();
        const theme = THEMES.find((t) => t.tag.toLowerCase() === low)
            || THEMES.find((t) => t.title.toLowerCase() === low);
        const list = mockRecipes.filter((r) => r.image && matchesTag(r, theme?.tag || raw!));
        if (list.length) openCollection(
            theme?.title
            // Ancienne adresse /category/<clé> : son vrai nom (« Plats », pas « plats »).
            || CATEGORY_OPTIONS.find((o) => o.token === `c:${low}`)?.label
            || raw.charAt(0).toUpperCase() + raw.slice(1),
            list,
        );
        try {
            const u = new URL(window.location.href);
            u.searchParams.delete('tag');
            window.history.replaceState({}, '', u.pathname + u.search + u.hash);
        } catch { /* noop */ }
    }, [openCollection]);

    // Sélection partagée depuis la recherche (/?selection=12,48,7&titre=…).
    useEffect(() => {
        let sp: URLSearchParams;
        try { sp = new URLSearchParams(window.location.search); } catch { return; }
        const brut = sp.get('selection');
        if (!brut) return;
        const parId = new Map(mockRecipes.map((r) => [String(r.id), r]));
        const list = brut.split(',').map((id) => parId.get(id.trim())).filter(Boolean) as Recipe[];
        if (list.length) openCollection((sp.get('titre') || '').trim().slice(0, 80) || 'Sélection partagée', list);
        try {
            const u = new URL(window.location.href);
            u.searchParams.delete('selection');
            u.searchParams.delete('titre');
            window.history.replaceState({}, '', u.pathname + u.search + u.hash);
        } catch { /* noop */ }
    }, [openCollection]);

    // Hashtag cliqué (fiche, affiche du héros) : même grille que /?tag=…, sans recharger.
    useEffect(() => {
        const ouvrir = (e: Event) => {
            const d = (e as CustomEvent<OuvrirTagDetail>).detail;
            if (!d?.tag) return;
            const low = d.tag.toLowerCase();
            const theme = THEMES.find((t) => t.tag.toLowerCase() === low)
                || THEMES.find((t) => t.title.toLowerCase() === low);
            const list = mockRecipes.filter((r) => r.image && matchesTag(r, theme?.tag || d.tag));
            if (!list.length) return;
            d.pris = true;
            openCollection(theme?.title || d.tag.charAt(0).toUpperCase() + d.tag.slice(1), list);
        };
        window.addEventListener(OUVRIR_TAG, ouvrir);
        return () => window.removeEventListener(OUVRIR_TAG, ouvrir);
    }, [openCollection]);

    /*
     * Lien de recherche externe : /?q=parmesan, /?ingredients=parmesan,pesto,
     * avec &italien=1 pour ne proposer que la cuisine italienne. On ouvre le
     * panneau Rechercher pré-rempli, puis on nettoie l'URL — un rafraîchissement
     * ne doit pas rejouer la recherche de quelqu'un d'autre.
     */
    useEffect(() => {
        let sp: URLSearchParams;
        try { sp = new URLSearchParams(window.location.search); } catch { return; }
        const q = (sp.get('q') || '').trim();
        const ing = (sp.get('ingredients') || '').trim();
        if (!q && !ing) return;
        setSeed({ q, ing, italien: sp.get('italien') === '1' });
        setPanel('search');
        try {
            const u = new URL(window.location.href);
            // `pastalya` : marqueur de provenance d'un partenaire, retiré comme le reste.
            ['q', 'ingredients', 'italien', 'pastalya'].forEach((k) => u.searchParams.delete(k));
            window.history.replaceState({}, '', u.pathname + u.search + u.hash);
        } catch { /* noop */ }
    }, []);

    // Pool restreint à l'Italie quand le lien le demande : une épicerie italienne
    // n'envoie pas ses clients sur un chorizo espagnol.
    const seedFilter = useMemo(
        () => (seed?.italien ? (r: Recipe) => (r.tags || []).some((t: string) => /italie|dolce/i.test(t)) : undefined),
        [seed?.italien]
    );

    // Tendances (thèmes du feed) et Pays — mêmes listes que le volet mobile, pour
    // que la barre latérale desktop propose exactement la même navigation.
    const TRENDS = useMemo(
        () => [...THEMES].sort((a, b) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' })),
        []
    );
    const goCategory = (key: string, lbl: string) => {
        setNav(key);
        openCollection(lbl, byCat[key] || []);
    };
    // Tendance ou pays : on ouvre la collection des recettes correspondantes,
    // via les mêmes règles de correspondance que le reste du site.
    const goTag = (tag: string, lbl: string) => {
        setNav(`tag:${tag}`);
        openCollection(lbl, mockRecipes.filter((r) => r.image && r.category !== 'restaurant' && matchesTag(r, tag)));
    };
    const goHome = () => { setNav('accueil'); setCollection(null); setFilters([]); setPanel('none'); };

    // ── Multi-filtre ────────────────────────────────────────────────────────
    const toggleFilter = (token: string) => {
        setPanel('none');
        setCollection(null); // les résultats combinés priment sur une collection simple
        setFilters((prev) => prev.includes(token) ? prev.filter((t) => t !== token) : [...prev, token]);
    };
    const ALL_OPTIONS = useMemo(
        () => [
            ...CATS.filter((c) => c.key !== 'restaurant').map((c) => ({ token: `c:${c.key}`, label: c.label })),
            ...SOUS_TYPE_OPTIONS,
            ...TRENDS.map((t) => ({ token: `t:${t.tag}`, label: t.title })),
            ...COUNTRIES.map((c) => ({ token: `p:${c.tag}`, label: c.label })),
        ],
        [TRENDS] // CATS et COUNTRIES vivent hors du composant : stables
    );
    const labelOf = (token: string) => ALL_OPTIONS.find((o) => o.token === token)?.label || token.slice(2);
    // Recettes correspondant à TOUS les groupes cochés (ET), OU dans un groupe.
    const filtered = useMemo(() => {
        if (!filters.length) return [] as Recipe[];
        const byGroup: Record<string, string[]> = {};
        filters.forEach((t) => { (byGroup[t.slice(0, 1)] ||= []).push(t.slice(2)); });
        const hasCategory = !!byGroup['c']?.length;
        // Recette de bébé : seulement si « Pour les bébés » est coché.
        const bebeDemande = filters.includes('t:bebe');
        return mockRecipes.filter((r) => {
            if (!r.image) return false;
            if (!bebeDemande && estRecetteBebe(r)) return false;
            return Object.entries(byGroup).every(([g, values]) =>
                values.some((v) => {
                    if (g !== 'c') return matchesTag(r, v, { ignoreCategoryGuards: hasCategory });
                    const tags = (r.tags || []).map((t) => t.toLowerCase());
                    if (v === 'accompagnements') return tags.includes('accompagnement') || tags.includes('accompagnements');
                    return (r.category || '').toLowerCase() === v;
                })
            );
        });
    }, [filters]);

    // Ouvre un raccourci épinglé selon son préfixe de token (c: / t: / p:).
    /**
     * Raccourcis épinglables : mêmes entrées que le haut du menu, mais qu'on
     * peut ranger dans la bibliothèque pour se composer sa propre barre.
     * Jeton « s: » (raccourci), aux côtés de c: / t: / p:.
     */
    const SHORTCUTS: Record<string, () => void> = {
        planner: () => { setCollection(null); setFilters([]); setPanel('planner'); },
        courses: () => { setCollection(null); setFilters([]); setPanel('courses'); },
        trophies: () => { setCollection(null); setFilters([]); setPanel('trophies'); },
        cave: () => { setCollection(null); setFilters([]); setPanel('cave'); },
        favoris: () => { setCollection(null); setFilters([]); setPanel('favoris'); },
        recherche: () => { setCollection(null); setFilters([]); setPanel('search'); },
        mesvideos: () => { setCollection(null); setFilters([]); setPanel('mesvideos'); },
        tutoriel: () => { setCollection(null); setFilters([]); setPanel('tuto'); },
        gouts: () => { setCollection(null); setFilters([]); setPanel('gouts'); },
    };

    const openToken = (token: string, label: string) => {
        const kind = token.slice(0, 1);
        const id = token.slice(2);
        if (kind === 's') SHORTCUTS[id]?.();
        else if (kind === 'c') goCategory(id, label);
        else goTag(id, label); // t: (tendance) ou p: (pays) — même résolution
    };
    // Dépose un élément glissé dans la bibliothèque (sans doublon).
    const dropToLibrary = (e: React.DragEvent) => {
        e.preventDefault();
        setDragOver(false);
        let data: LibraryItem | null = null;
        try { data = JSON.parse(e.dataTransfer.getData('application/x-tv-item') || e.dataTransfer.getData('text/plain')); } catch { return; }
        if (!data || !data.token) return;
        setLibrary((prev) => {
            if (prev.some((x) => x.token === data!.token)) return prev;
            const next = [...prev, data!];
            writeLibrary(next);
            return next;
        });
    };
    const removeFromLibrary = (token: string) => {
        setLibrary((prev) => { const next = prev.filter((x) => x.token !== token); writeLibrary(next); return next; });
    };
    // Rend un bouton de liste (catégorie/tendance/pays) déplaçable vers la bibliothèque.
    const dragProps = (token: string, label: string) => ({
        draggable: true,
        onDragStart: (e: React.DragEvent) => {
            const payload = JSON.stringify({ token, label });
            e.dataTransfer.setData('application/x-tv-item', payload);
            e.dataTransfer.setData('text/plain', payload);
            e.dataTransfer.effectAllowed = 'copy';
        },
    });

    // `tour` : repère utilisé par la visite guidée, qui montre ces entrées en
    // exemple (elle cherche `[data-tour="planner"]` et `[data-tour="shopping"]`).
    // `token` rend l'entrée déplaçable vers la bibliothèque, exactement comme
    // une catégorie : on se compose ainsi sa propre barre de raccourcis.
    const NavItem = ({ icon, children, active, tour, token, onClick, badge }: { icon: string; children: React.ReactNode; active?: boolean; tour?: string; token?: string; onClick: () => void; badge?: React.ReactNode }) => (
        <button
            className={`${styles.navRow} ${active ? styles.navRowOn : ''} ${token ? styles.navDraggable : ''}`}
            data-tour={tour}
            onClick={onClick}
            {...(token ? dragProps(token, String(children)) : {})}
        >
            <Ic d={icon} /><span>{children}</span>{badge}
        </button>
    );

    // Groupe de filtres repliable (Catégories / Tendances / Pays) — même logique
    // que le volet mobile : replié, on ne montre que les filtres cochés.
    const NavGroup = ({ title, items, onPick }: { title: string; items: { token: string; label: string; sub?: boolean }[]; onPick?: (token: string, label: string) => void }) => {
        // `onPick` : le groupe NAVIGUE (ex. Catégories → page de la catégorie)
        // au lieu de cocher un filtre cumulatif. La ligne active est alors celle
        // de la page ouverte (`nav`), et la liste reste dépliée pour changer.
        const estOn = (tok: string) => onPick ? (!filters.length && nav === tok.slice(2)) : filters.includes(tok);
        const selCount = items.filter((it) => estOn(it.token)).length;
        const expanded = !!openGroups[title];
        const visible = expanded ? items : items.filter((it) => estOn(it.token));
        return (
            <>
                <button
                    className={styles.navGroupHead}
                    onClick={() => setOpenGroups((g) => ({ ...g, [title]: !g[title] }))}
                    aria-expanded={expanded}
                >
                    <span className={styles.navLabel}>{title}</span>
                    {selCount > 0 && <span className={styles.navGroupCount}>{selCount}</span>}
                    <span className={`${styles.navChevron} ${expanded ? styles.navChevronOpen : ''}`}>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
                    </span>
                </button>
                {visible.length > 0 && (
                    <nav className={styles.navGroup}>
                        {visible.map((it) => (
                            <button
                                key={it.token}
                                {...dragProps(it.token, it.label)}
                                className={`${styles.navRow} ${styles.navRowSmall} ${styles.navDraggable} ${it.sub ? styles.navRowSub : ''} ${estOn(it.token) ? styles.navRowOn : ''}`}
                                onClick={() => {
                                    if (onPick) { onPick(it.token, it.label); return; }
                                    const etaitCoche = filters.includes(it.token);
                                    toggleFilter(it.token);
                                    // Choix fait : la liste se replie, seule la sélection reste.
                                    // Décocher, en revanche, laisse le groupe OUVERT : on est en train
                                    // de changer de filtre, pas d'en avoir fini avec la liste.
                                    setOpenGroups((g) => ({ ...g, [title]: etaitCoche }));
                                }}
                            >
                                <span className={styles.navBullet} /><span>{it.label}</span>
                                {estOn(it.token) && <Check />}
                            </button>
                        ))}
                    </nav>
                )}
            </>
        );
    };

    return (
        <NotesCtx.Provider value={stats}>
        <div className={`${styles.shell} ${sidebarOpen ? '' : styles.shellClosed} ${panel !== 'none' ? styles.shellBrun : ''}`}>
            {/* Rouvrir la barre latérale quand elle est repliée. */}
            {!sidebarOpen && (
                <button className={styles.sidebarOpenBtn} onClick={() => setSidebarOpen(true)} aria-label="Ouvrir le menu">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none"><path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h11" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" /></svg>
                </button>
            )}

            {/* Connexion : tout en haut à droite, à côté du titre. */}
            <div className={styles.topAuth}>
                <AuthButton />
            </div>
            <ProfilHote />

            {/* ── Barre latérale ── */}
            <aside className={styles.sidebar}>
                <div className={styles.brandBar}>
                    {/* Le titre ramène à l'accueil, comme sur mobile. */}
                    <button className={styles.brand} onClick={goHome} aria-label="Retour à l'accueil">
                        <div className={styles.brandKicker}>Les recettes</div>
                        <div className={styles.brandWord}>Magiques</div>
                    </button>
                    <button className={styles.sidebarToggle} onClick={() => setSidebarOpen(false)} aria-label="Replier le menu">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none"><path d="M15 5l-7 7 7 7M20 5l-7 7 7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </button>
                </div>

                {/* La recherche est un PANNEAU du shell (menu à gauche, résultats à
                    droite), plus un calque qui recouvre tout. */}
                <button
                    className={`${styles.searchBtn} ${panel === 'search' ? styles.searchBtnOn : ''}`}
                    onClick={SHORTCUTS.recherche}
                >
                    <Ic d={ICONS.search} /><span>Rechercher</span>
                </button>

                <nav className={styles.navGroup}>
                    <NavItem icon={ICONS.home} active={nav === 'accueil' && panel === 'none'} onClick={goHome}>Accueil</NavItem>
                    <NavItem icon="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" token="s:profil" active={false} onClick={() => ouvrirProfil()}>Mon profil</NavItem>
                    <NavItem icon={ICONS.planner} tour="planner" token="s:planner" active={panel === 'planner'} onClick={SHORTCUTS.planner}>Planificateur</NavItem>
                    <NavItem icon={ICONS.cart} tour="shopping" token="s:courses" active={panel === 'courses'} onClick={SHORTCUTS.courses}>Liste de courses</NavItem>
                    {/* L'assistant magasin : à quoi il sert, comment l'installer. */}
                    <NavItem icon="M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5zM9.5 8h5M9.5 12h5M9.5 16h3" active={panel === 'extension'} onClick={() => { setPanel('extension'); setNav('accueil'); }}>Extension Chrome</NavItem>
                    <NavItem icon={ICONS.heart} tour="favorites" token="s:favoris" active={panel === 'favoris'} onClick={SHORTCUTS.favoris}>Favoris</NavItem>
                    <NavItem icon="M8 22h8M12 15v7M5 3h14l-1 6a6 6 0 0 1-12 0z" token="s:cave" active={panel === 'cave'} onClick={SHORTCUTS.cave}>Ma cave</NavItem>
                    {/* Visite guidée : le bouton porte son propre libellé, on ne
                        fournit que l'icône et la ligne de menu. */}
                    <NavItem icon={ICONS.book} token="s:tutoriel" active={panel === 'tuto'} onClick={SHORTCUTS.tutoriel}>Tutoriel</NavItem>
                    {/* La visite guidée du bureau finit sur « installe-le » : sans
                        cette ligne, elle désignerait un bouton absent. Le composant
                        se retire tout seul quand l'app est déjà installée. */}
                    <InstallerApp
                        classeDeclencheur={styles.navRow}
                        contenuDeclencheur={<>
                            <Ic d="M12 3v11m-4-4 4 4 4-4M5 17v2a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2" />
                            <span>Installer l’application</span>
                        </>}
                    />
                    <NavItem
                        icon="M4 6.5A1.5 1.5 0 0 1 5.5 5h8A1.5 1.5 0 0 1 15 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 4 17.5zM15 10l4.2-2.6a.6.6 0 0 1 .9.5v8.2a.6.6 0 0 1-.9.5L15 14z"
                        token="s:mesvideos" active={panel === 'mesvideos'} onClick={SHORTCUTS.mesvideos} badge={<BulleEnvois />}
                    >Mes recettes</NavItem>
                </nav>

                {/* Bibliothèque : zone de dépôt. On y glisse une catégorie / tendance /
                    pays depuis les listes ci-dessous ; ça s'enregistre tout seul. */}
                <div className={styles.navLabel}>Bibliothèque</div>
                <nav
                    className={`${styles.navGroup} ${styles.libraryDrop} ${dragOver ? styles.libraryDropOver : ''}`}
                    onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (!dragOver) setDragOver(true); }}
                    onDragLeave={(e) => { if (e.currentTarget === e.target) setDragOver(false); }}
                    onDrop={dropToLibrary}
                >
                    <NavItem icon={ICONS.clock} active={nav === 'recents' && panel === 'none'} onClick={() => { setNav('recents'); openCollection('Nouveautés', newest); }}>Ajouts récents</NavItem>
                    <NavItem icon={ICONS.star} active={nav === 'top100' && panel === 'none'} onClick={() => { setNav('top100'); openCollection(titreTop(top.length), top, { classement: true }); }}>{libelleTop(top.length)}</NavItem>
                    <NavItem icon={ICONS.resto} active={nav === 'restaurant' && panel === 'none'} onClick={() => goCategory('restaurant', 'Comme au resto')}>Comme au resto</NavItem>
                    {library.map((it) => (
                        <div key={it.token} className={`${styles.navRow} ${styles.libraryItem} ${panel === 'none' && (nav === `tag:${it.token.slice(2)}` || nav === it.token.slice(2)) ? styles.navRowOn : ''}`}>
                            <button className={styles.libraryItemBtn} onClick={() => openToken(it.token, it.label)}>
                                <span className={styles.navBullet} /><span>{it.label}</span>
                            </button>
                            <button className={styles.libraryRemove} onClick={(e) => { e.stopPropagation(); removeFromLibrary(it.token); }} aria-label={`Retirer ${it.label}`}>
                                <svg viewBox="0 0 24 24" width="13" height="13" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
                            </button>
                        </div>
                    ))}
                    {library.length === 0 && (
                        <div className={styles.libraryHint}>Glisse ici une catégorie, une tendance, un pays — ou un raccourci du menu (Palmarès, Ma cave, Tutoriel…).</div>
                    )}
                </nav>

                {/* Catégories / Tendances / Pays : un clic COCHE le filtre (cumulatif),
                    et l'élément reste déplaçable vers la Bibliothèque. Les trois groupes
                    se combinent (ET entre groupes, OU dans un groupe) : « Apéritifs » +
                    « Noël » donne les apéritifs de Noël. Une pastille, sur le titre de
                    chaque groupe, compte ce qui y est coché. Les Catégories naviguaient
                    jusqu'ici vers une page à part, ce qui interdisait de les combiner. */}
                <NavGroup title="Catégories" items={avecSousTypes(CATS.filter((c) => c.key !== 'restaurant').map((c) => ({ token: `c:${c.key}`, label: c.label })))} />
                <NavGroup title="Tendances" items={TRENDS.map((t) => ({ token: `t:${t.tag}`, label: t.title }))} />
                <NavGroup title="Pays" items={COUNTRIES.map((c) => ({ token: `p:${c.tag}`, label: c.label }))} />

                {/* Dernier bloc : ce qui sert moins souvent, mais qu'on veut sous la main. */}
                <div className={styles.navLabel}>Petits plus</div>
                <nav className={styles.navGroup}>
                    <NavItem icon="M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3m10-4h3v1a3 3 0 0 1-3 3" token="s:trophies" active={panel === 'trophies'} onClick={SHORTCUTS.trophies}>Palmarès</NavItem>
                    <NavItem icon="M12 20s-7-4.3-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.7-7 9-7 9z" token="s:gouts" active={panel === 'gouts'} onClick={SHORTCUTS.gouts}>Affine mes goûts</NavItem>
                </nav>

            </aside>

            {/* ── Contenu ── */}
            <main className={`${styles.content} ${accueilPlein ? styles.contentRailed : ''}`} ref={contentRef}>
                {panel !== 'none' ? (
                    <div className={styles.panelHost}>
                        {!user && panel !== 'trophies' && panel !== 'cave' && panel !== 'search' && panel !== 'tuto' && panel !== 'gouts' && panel !== 'extension' ? (
                            <TVAuthGate
                                subtitle={panel === 'planner'
                                    ? 'Le planificateur de la semaine est réservé aux membres connectés.'
                                    : panel === 'favoris'
                                        ? 'Tes recettes favorites sont liées à ton compte.'
                                        : 'Ta liste de courses est réservée aux membres connectés.'}
                            />
                        ) : panel === 'planner' ? <TVPlanner embedded />
                            : panel === 'trophies' ? <TVTrophies embedded />
                                : panel === 'cave' ? <MaCave embedded />
                                : panel === 'favoris' ? <Favoris embedded />
                                    : panel === 'tuto' ? <TutorialCinema onClose={() => setPanel('none')} />
                                    : panel === 'gouts' ? <TasteOnboarding embedded onClose={() => setPanel('none')} />
                                    : panel === 'extension' ? <ExtensionGuide embedded onClose={() => setPanel('none')} />
                                    : panel === 'mesvideos' ? <MesRecettes embedded />
                                    : panel === 'search' ? (
                                        <TVSpotlight
                                            embedded
                                            open
                                            onClose={() => setPanel('none')}
                                            onRecipeSelect={(r, liste, index) => openRecipe(r, liste, index)}
                                            initialQuery={seed?.q}
                                            initialIngredients={seed?.ing}
                                            filter={seedFilter}
                                        />
                                    )
                                        : <TVCourses embedded />}
                    </div>
                ) : filters.length > 0 ? (
                    <div className={styles.collection}>
                        <div className={styles.collHead}>
                            <button className={styles.collBack} onClick={goHome}>
                                <svg viewBox="0 0 24 24" width="20" height="20" fill="none"><path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                Accueil
                            </button>
                            <h1 className={styles.collTitle}><TitreDeux titre="Filtres" /></h1>
                            <span className={styles.collCount}>{filtered.length} recette{filtered.length > 1 ? 's' : ''}</span>
                        </div>
                        {/* Barre des filtres actifs : chaque puce se retire d'un clic. */}
                        <div className={styles.filterBar}>
                            {filters.map((t) => (
                                <button key={t} className={styles.filterChip} onClick={() => toggleFilter(t)}>
                                    <span>{labelOf(t)}</span>
                                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
                                </button>
                            ))}
                            <button className={styles.filterClear} onClick={() => setFilters([])}>Tout effacer</button>
                        </div>
                        {filtered.length > 0 ? (
                            <div className={styles.mosaic}>
                                {filtered.map((r, i) => (
                                    <div key={r.id} className={`${styles.mosaicCell} ${styles[MOSAIC[i % MOSAIC.length]]}`}>
                                        <Card recipe={r} shape="wide" onMenu={onMenu} later={isLater(String(r.id))} onToggleLater={handleToggleLater} liste={filtered} />
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className={styles.filterEmpty}>Aucune recette ne coche tous ces filtres à la fois.</div>
                        )}
                    </div>
                ) : collection ? (
                    <div className={styles.collection}>
                        <div className={styles.collHead}>
                            <button className={styles.collBack} onClick={goHome}>
                                <svg viewBox="0 0 24 24" width="20" height="20" fill="none"><path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                Accueil
                            </button>
                            <AnimatePresence mode="wait" initial={false}>
                                <motion.h1
                                    key={titreAffiche}
                                    className={styles.collTitle}
                                    initial={{ opacity: 0, y: 10, filter: 'blur(5px)' }}
                                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                                    exit={{ opacity: 0, y: -10, filter: 'blur(5px)' }}
                                    transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
                                >
                                    <TitreDeux titre={titreAffiche} />
                                </motion.h1>
                            </AnimatePresence>
                            <span className={styles.collCount}>{collListe.length} recette{collListe.length > 1 ? 's' : ''}</span>
                        </div>
                        {sousTypes.length > 0 && (
                            <div className={styles.collTri} role="tablist" aria-label="Type de pâtisserie">
                                {([{ k: null, label: 'Tout', n: collection.recipes.length }, ...sousTypes] as Array<{ k: 'bases' | 'entremets' | 'gateaux' | 'tartes' | 'biscuits' | null; label: string; n: number }>).map((t) => (
                                    <button
                                        key={t.label}
                                        role="tab"
                                        aria-selected={sousType === t.k}
                                        className={`${styles.collTriBtn} ${sousType === t.k ? styles.collTriOn : ''}`}
                                        onClick={() => setSousType(t.k)}
                                    >
                                        {t.label}
                                    </button>
                                ))}
                            </div>
                        )}
                        {/* Le Top se trie par note (le classement) ou par date de
                            la dernière note. Pas de chiffre sur les visuels ici. */}
                        {collection.classement && (
                            <div className={styles.collTri} role="tablist" aria-label="Trier">
                                {([['note', 'Par note'], ['date', 'Notées récemment']] as const).map(([v, lib]) => (
                                    <button
                                        key={v}
                                        role="tab"
                                        aria-selected={triTop === v}
                                        className={`${styles.collTriBtn} ${triTop === v ? styles.collTriOn : ''}`}
                                        onClick={() => setTriTop(v)}
                                    >
                                        {lib}
                                    </button>
                                ))}
                            </div>
                        )}
                        {/* Mosaïque : les cartes ne sont pas toutes de la même
                            taille — grande verticale, large, standard, petite —
                            selon un motif qui se répète, comme sur mobile. */}
                        <motion.div
                            key={sousType ?? 'tout'}
                            className={styles.mosaic}
                            initial={{ opacity: 0, y: 16 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.32, ease: [0.32, 0.72, 0, 1] }}
                        >
                            {collListe.map((r, i) => (
                                <div key={r.id} className={`${styles.mosaicCell} ${styles[MOSAIC[i % MOSAIC.length]]}`}>
                                    <Card recipe={r} shape="wide" onMenu={onMenu} coll={collOf(collection.title, collection.recipes)} liste={collListe} />
                                </div>
                            ))}
                        </motion.div>
                    </div>
                ) : (
                    <>
                        <Hero recipes={heroRecipes} total={mockRecipes.filter((r) => r.category !== 'restaurant').length} onMenu={onMenu} />
                        <div className={styles.rows}>
                            <Row title={titreTop(top.length)} recipes={top.slice(0, NB_MIEUX_NOTEES)} shape="poster" ranked onSeeAll={() => openCollection(titreTop(top.length), top, { classement: true })} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                            {resume.length > 0 && <Row title="Reprendre la cuisine" recipes={resume} shape="wide" onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />}
                            {laterRecipes.length > 0 && <Row title="À faire plus tard" recipes={laterRecipes} shape="wide" onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />}
                            {forYou.length >= 4 && <Row title="Pour toi" recipes={forYou} shape="poster" onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />}
                            {mesVideos.length > 0 && (
                                <Row title="Mes vidéos" recipes={mesVideos} shape="wide" onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                            )}
                            <Row title="Nouveautés" recipes={newest} shape="wide" onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                            <Row title="Apéritifs" recipes={byCat['aperitifs'] || []} shape="square" onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                            <Row title="Entrées" recipes={byCat['entrees'] || []} shape="poster" onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                            <Row title="Plats" recipes={byCat['plats'] || []} shape="wideXL" onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                            <Row title="Accompagnements" recipes={byCat['accompagnements'] || []} shape="square" onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                            <Row title="Desserts" recipes={byCat['desserts'] || []} shape="posterXL" inlaid onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                            <Row title="Pâtisseries" recipes={byCat['patisserie'] || []} shape="wide" onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                            {themeRows.map((row) => (
                                <Row key={row.title} title={row.title} recipes={row.recipes} shape={row.shape} shareTag={row.tag} onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                            ))}
                            <Row title="Comme au resto" recipes={byCat['restaurant'] || []} shape="poster" onSeeAll={openCollection} onMenu={onMenu} isLater={isLater} onToggleLater={handleToggleLater} />

                            {/* Fin du feed : mentions légales, contact, statut des vidéos.
                                `data-snap` : le pied de page est le dernier cran du
                                défilement par section, sinon il resterait inatteignable. */}
                            <div data-snap data-snap-label="Informations">
                                <SiteFooter />
                            </div>
                        </div>
                    </>
                )}
            </main>

            {/* ── Ascenseur par rangées (accueil seulement) ── */}
            {accueilPlein && <SectionRail titres={rail.titres} index={rail.index} ctl={snap} ouvrir={ouvrirRangee} />}

            {/* ── Menu contextuel (clic droit / bouton +) ── */}
            <AnimatePresence>
                {menu && (
                    <motion.div
                        className={styles.ctx}
                        // Le menu s'ouvre SOUS la souris (décalé de 12 px) : elle est
                        // déjà dans la tuile, et c'est en la quittant qu'il se ferme.
                        style={{
                            left: Math.max(8, Math.min(menu.x - 12, (typeof window !== 'undefined' ? window.innerWidth : 9999) - 282)),
                            top: Math.max(8, Math.min(menu.y - 12, (typeof window !== 'undefined' ? window.innerHeight : 9999) - 460)),
                        }}
                        onMouseLeave={() => setMenu(null)}
                        initial={{ opacity: 0, scale: 0.94, y: -6 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96 }}
                        transition={{ duration: 0.16 }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className={styles.ctxTitle}>{label(menu.recipe)}</div>
                        {(() => {
                            const r = menu.recipe;
                            // Une recette de bébé n'a qu'une catégorie : la sienne.
                            const bebe = estRecetteBebe(r);
                            const cat = bebe ? 'bebe' : (r.category || '').toLowerCase();
                            const catName = bebe ? 'Pour les bébés' : catLabel(r);
                            // Sans contexte (héros, rangée « Nouveautés »…), on retombe
                            // sur la catégorie de la recette.
                            // Sans contexte de rangée, la collection est la catégorie
                            // de la recette — nommée au pluriel.
                            const memeCat = bebe
                                ? mockRecipes.filter((x) => estRecetteBebe(x))
                                : mockRecipes.filter((x) => (x.category || '').toLowerCase() === cat);
                            const coll: Coll = menu.coll || {
                                label: COLLECTION_LABEL[cat] || catName,
                                tag: cat,
                                count: memeCat.length,
                                photos: photosDe(memeCat as Recipe[], r.image),
                            };
                            const origin = typeof window !== 'undefined' ? window.location.origin : '';
                            const inLater = laterIds.includes(String(r.id));
                            const CtxIc = ({ d }: { d: string }) => (
                                <svg className={styles.ctxIcon} viewBox="0 0 24 24" fill="none" aria-hidden>
                                    <path d={d} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                            );
                            return (
                                <>
                                    <button className={styles.ctxAction} onClick={() => { setMenu(null); openRecipe(r); }}>
                                        <CtxIc d="M8 5v14l11-7z" /><span>Voir la recette</span>
                                    </button>
                                    {/* Une recette qui n'entre dans aucun créneau (restaurant,
                                        sauce…) n'a rien à faire dans le planificateur. */}
                                    {planifiable(r) && (
                                        <button className={styles.ctxAction} onClick={() => { const rr = r; setMenu(null); setPlanFor(rr); }}>
                                            <CtxIc d="M8 3v3M16 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM12 12v5M9.5 14.5h5" /><span>Planifier</span>
                                        </button>
                                    )}
                                    <button className={styles.ctxAction} onClick={() => { setMenu(null); if (bebe) goTag('bebe', catName); else goCategory(cat, catName); }}>
                                        <CtxIc d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8h.01M11 12h1v4h1" /><span>Accéder à {catName}</span>
                                    </button>
                                    <button className={styles.ctxAction} onClick={() => { const rr = r; setMenu(null); setShareCard({ recipe: rr, category: coll }); }}>
                                        <CtxIc d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13" /><span>Partager « {coll.label} »</span>
                                    </button>
                                    {/* Une seule entrée de partage : la carte image porte DÉJÀ le
                                        lien, le titre et le QR code. Deux lignes voisines qui
                                        partagent la même recette ne servaient qu'à hésiter. */}
                                    <button className={styles.ctxAction} onClick={() => { const rr = r; setMenu(null); setShareCard({ recipe: rr }); }}>
                                        <CtxIc d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13" /><span>Partager la recette</span>
                                    </button>
                                    <button className={styles.ctxAction} onClick={() => { setMenu(null); handleToggleLater(r); }}>
                                        {inLater
                                            ? <CtxIc d="M5 12h14" />
                                            : <CtxIc d="M12 5v14M5 12h14" />}
                                        <span>{inLater ? 'Retirer de la liste' : 'À faire plus tard'}</span>
                                    </button>
                                    {resume.some((x) => String(x.id) === String(r.id)) && (
                                        <button className={styles.ctxAction} onClick={() => { setMenu(null); clearProgress(String(r.id)); }}>
                                            <CtxIc d="M5 12h14" /><span>Retirer de « Reprendre la cuisine »</span>
                                        </button>
                                    )}
                                </>
                            );
                        })()}
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Message central « Ajouté » / « Supprimé », façon Apple TV+ (1,5 s). */}
            <AnimatePresence>
                {toast && (toast.corner ? (
                    <motion.div
                        className={styles.toastCorner}
                        initial={{ opacity: 0, y: -12 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.2 }}
                    >
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none"><path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        <span>{toast.text}</span>
                    </motion.div>
                ) : (
                    <motion.div
                        className={styles.toast}
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ duration: 0.18 }}
                    >
                        <svg viewBox="0 0 24 24" width="46" height="46" fill="none"><path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        <span>{toast.text}</span>
                    </motion.div>
                ))}
            </AnimatePresence>

            {/* Ajouter au planificateur : la semaine s'ouvre au centre, on clique le créneau. */}
            {planFor && (
                <PlanPicker
                    recipe={planFor}
                    open={true}
                    onClose={() => setPlanFor(null)}
                    ouvrirPlanificateur={() => SHORTCUTS.planner()}
                />
            )}

            <Tip id="accueil" bureau />
            {shareCard && (
                <RecipeShareCard
                    recipe={shareCard.recipe}
                    category={shareCard.category}
                    onClose={() => setShareCard(null)}
                />
            )}
        </div>
        </NotesCtx.Provider>
    );
}
