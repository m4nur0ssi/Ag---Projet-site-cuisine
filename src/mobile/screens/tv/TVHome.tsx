'use client';

/**
 * Accueil mobile « façon Apple TV+ » — TEST DE DESIGN (route /tv, local uniquement).
 * - Héros plein écran = la dernière recette, pagination horizontale au doigt (snap natif).
 * - Le héros est sticky : la feuille de contenu remonte par-dessus au scroll (fondu + zoom).
 * - Sous le héros : plus de carte-titre, uniquement du texte + un chevron « tout afficher ».
 * - Cartes volontairement de tailles différentes (large / affiche / carré / classement).
 */

import { Fragment, createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence, useScroll, useTransform } from 'framer-motion';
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
import { homeRecipes as mockRecipes, type HomeRecipe } from '@/mobile/data/home-recipes';
import { chargerVideos, completer, detailsPrets } from '@/mobile/data/videos-embed';
import { retirerEcranAttente } from '@/lib/boot-ready';
import { useAmbianceImage } from '@/lib/useAmbianceImage';
import { listerMesRecettes, oublierRecette, versFiche } from '@/mobile/lib/mesRecettes';
import { decodeHtml } from '@/mobile/lib/utils';
import { startScrollReveal } from '@/lib/scrollReveal';
import { useRatingStats, type RatingStat } from '@/mobile/lib/ratings';
import { supabase } from '@/mobile/lib/supabase';
import { ouvrirTag, OUVRIR_TAG, type OuvrirTagDetail } from '@/lib/ouvrirTag';
import { THEMES, matchesTag, isSavoryMiscat, collectionTagOf, minimumRangee } from './themes';
import { ageAAfficher, estRecetteBebe, pourAdultes } from '@/lib/bebe';
import { consentementAccepte } from '@/lib/consentement';
import { tiktokAllowed, tiktokPlayed, tiktokFailed, tiktokSignal, tiktokDemandeExplicite } from '@/lib/tiktok-consent';
import { personalizedRecipes } from '@/lib/personalize';
const TasteOnboarding = dynamic(() => import('@/mobile/components/TasteOnboarding/TasteOnboarding'), { ssr: false });
const RecipeShareCard = dynamic(() => import('@/mobile/components/RecipeShareCard/RecipeShareCard'), { ssr: false });
import { timingOf, totalMinutes, formatMinutes } from './timing';
import { useBackToClose } from './retour';
import { planifiable } from './plan';
import { inProgressRecipes, clearProgress, PROGRESS_EVENT } from './progress';
import styles from './tv.module.css';

// ── Helpers ────────────────────────────────────────────────────────────────

const CATEGORY_LABEL: Record<string, string> = {
    aperitifs: 'Apéritif',
    entrees: 'Entrée',
    plats: 'Plat',
    accompagnements: 'Accompagnement',
    desserts: 'Dessert',
    patisserie: 'Pâtisserie',
    restaurant: 'Comme au resto',
    vegetarien: 'Végétarien',
    glaces: 'Glace',
    boissons: 'Boisson',
    sauces: 'Sauce',
    rafraichissements: 'Rafraîchissement',
    cocktails: 'Cocktail',
};

/**
 * Nom d'une catégorie prise comme COLLECTION — au pluriel.
 *
 * `CATEGORY_LABEL` nomme UNE recette (« Rafraîchissement · 5 min ») ; une
 * affiche de partage nomme les vingt-cinq. Le repli d'avant écrivait « RECETTE »
 * en travers de l'affiche dès que la catégorie manquait à la table.
 */
const COLLECTION_LABEL: Record<string, string> = {
    aperitifs: 'Apéritifs', entrees: 'Entrées', plats: 'Plats',
    accompagnements: 'Accompagnements', desserts: 'Desserts', patisserie: 'Pâtisseries',
    restaurant: 'Comme au resto', vegetarien: 'Végétarien', glaces: 'Glaces',
    boissons: 'Boissons', sauces: 'Sauces', rafraichissements: 'Rafraîchissements', cocktails: 'Cocktails',
};

/*
 * Les notes, partagées à toutes les cartes de l'écran.
 *
 * `useRatingStats` pose un écouteur et garde son propre état : appelé dans
 * chacune des ~480 cartes de l'accueil, il en poserait autant. L'écran s'abonne
 * donc UNE fois, tout en haut, et fait descendre le résultat par ici.
 */
const NotesCtx = createContext<Map<string, RatingStat> | null>(null);

/**
 * La note moyenne, posée sur la photo.
 *
 * Discrète : une pastille de verre sombre au format des autres marques de la
 * carte (« déjà faite », le « + »), en haut à gauche — le bas est pris par le
 * titre incrusté et la barre de progression.
 *
 * Elle ne s'affiche que si la recette a des avis : une note inventée vaut moins
 * que pas de note du tout.
 */
/**
 * L'âge, posé sur la photo d'une recette de bébé : « À partir de 6 mois ».
 *
 * Ici, ce n'est pas une décoration : servir une purée à un enfant trop jeune
 * n'est pas une erreur de goût. L'information doit donc voyager AVEC l'image,
 * sur l'accueil comme dans la catégorie, sans qu'il faille ouvrir la fiche.
 */
function AgeBebe({ recipe }: { recipe: Recipe }) {
    const age = ageAAfficher(recipe);
    if (!age) return null;
    return <span className={styles.ageBebe}>{age}</span>;
}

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

const label = (r: Recipe) => decodeHtml(r.title || '');
const catLabel = (r: Recipe) => CATEGORY_LABEL[(r.category || '').toLowerCase()] || 'Recette';
/** Sans accents ni casse : « Grèce » matche « grece ». */
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/**
 * Retour haptique. `navigator.vibrate` n'existe PAS sur iOS — c'est pourquoi
 * l'appui long n'a jamais vibré sur iPhone. Depuis iOS 17.4, basculer un
 * `<input type="checkbox" switch>` déclenche en revanche le retour haptique
 * système : on garde donc un commutateur invisible qu'on actionne au besoin.
 */
let hapticSwitch: HTMLLabelElement | null = null;
function iosHaptic() {
    if (typeof document === 'undefined') return;
    if (!hapticSwitch) {
        const hidden = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;opacity:0;pointer-events:none';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.setAttribute('switch', '');
        input.id = 'tv-haptic-switch';
        input.style.cssText = hidden;
        const label = document.createElement('label');
        label.htmlFor = 'tv-haptic-switch';
        label.style.cssText = hidden;
        document.body.append(input, label);
        hapticSwitch = label;
    }
    hapticSwitch.click();
}

export const haptic = (ms = 8) => {
    try {
        // Android / Chrome : API standard. Renvoie false si refusée.
        if (navigator.vibrate?.(ms)) return;
    } catch { /* noop */ }
    iosHaptic();
};
// Temps estimés depuis les étapes : les valeurs WordPress valent 45 min partout.
const timeLabel = (r: Recipe) => formatMinutes(totalMinutes(r));

const RecipeSheet = dynamic(() => import('@/mobile/components/RecipeSheet/RecipeSheet'), { ssr: false });
const FavoriteButton = dynamic(() => import('@/mobile/components/FavoriteButton/FavoriteButton'), { ssr: false });
import { tagsSpeciaux, estUneBase, estUnEntremet, estUnGateau, estUneTarte, estUnBiscuit } from '@/lib/bases-patisserie';
/** Les pays s'affichent en drapeau sur la fiche, jamais en hashtag : le héros fait de même. */
/** Sous-types de la pâtisserie : même listes que les hashtags de la fiche. */
const TYPES_PATISSERIE = {
    bases: { label: 'Les bases', test: estUneBase },
    entremets: { label: 'Entremets', test: estUnEntremet },
    gateaux: { label: 'Gâteaux', test: estUnGateau },
    tartes: { label: 'Tartes', test: estUneTarte },
    biscuits: { label: 'Biscuits', test: estUnBiscuit },
};
const TAGS_PAYS = new Set(['france', 'italie', 'espagne', 'grece', 'portugal', 'liban', 'usa', 'mexique', 'orient', 'autre']);
// Porte le panneau de connexion : sans lui, le cœur d'un visiteur déconnecté
// émet `magic-open-auth` dans le vide (AuthButton ignore l'event s'il est masqué).
const AuthButton = dynamic(() => import('@/mobile/components/AuthButton/AuthButton'), { ssr: false });
const NavDrawer = dynamic(() => import('./NavDrawer'), { ssr: false });
const EdgeHandle = dynamic(() => import('./EdgeHandle'), { ssr: false });
import { CATEGORY_OPTIONS, TREND_OPTIONS, COUNTRY_OPTIONS, SOUS_TYPE_OPTIONS } from './filters';
import Tip from '@/components/Tip/Tip';
import SiteFooter from '@/components/SiteFooter/SiteFooter';
import { ecrireStock } from '@/lib/stockage';
import { titreTop, NB_MIEUX_NOTEES, NOTE_MIN_MIEUX_NOTEES } from '@/lib/classement';
import { RESSORT_STANDARD, origine } from '@/lib/mouvement';
// Loupe modernisée AppleTV+ (mêmes fonctions que SpotlightSearch prod, habillage TV).
const TVSpotlight = dynamic(() => import('./TVSpotlight'), { ssr: false });
// Visite guidée de l'app mobile : même lecteur « cinéma » que le bureau, étapes du téléphone.
const TutorialCinema = dynamic(() => import('@/components/tvdesktop/TutorialCinema'), { ssr: false });
const MesRecettes = dynamic(() => import('./MesRecettes'), { ssr: false });
const ProfilHote = dynamic(() => import('@/components/Profil/ProfilHote'), { ssr: false });
/* Invitation à installer : ne se montre qu'à la 3e visite, et jamais deux fois. */
const InstallInvite = dynamic(() => import('@/mobile/components/InstallInvite/InstallInvite'), { ssr: false });

/**
 * Nombre de fiches chargées dans le sheet autour de celle qu'on ouvre.
 * RecipeSheet affiche un point de pagination PAR recette, sans retour à la ligne :
 * au-delà d'environ 24, la rangée de points déborde de l'écran.
 */
const SHEET_WINDOW = 24;

/** « 10 sept. » — la date d'une note, sans l'année quand c'est cette année. */
const dateCourte = (ms: number) => {
    const d = new Date(ms);
    const memeAnnee = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(memeAnnee ? {} : { year: 'numeric' }) });
};

/** Ouvre une fiche + ses voisines : dans le sheet, on swipe d'une recette à l'autre. */
type OpenSheet = (list: Recipe[], index: number) => void;

/** Rectangle de l'affiche touchée : la fiche s'en détache à l'ouverture. */
export type OrigineAffiche = { x: number; y: number; w: number; h: number };
let origineAffiche: OrigineAffiche | null = null;

// ── Favoris & « À faire plus tard » ────────────────────────────────────────

/** Liste locale « à faire plus tard » (test de design : pas de table dédiée). */
const LATER_KEY = 'tv-later-v1';
/** Historique de consultation (conservé pour d'autres écrans). */
const SEEN_KEY = 'recently-viewed';

/** Enregistre une recette ouverte en tête de l'historique (12 max). */
function pushSeen(id: string) {
    let list: { id: string }[] = [];
    try { list = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { /* vide */ }
    const rest = list.filter((r) => String((r as any)?.id ?? r) !== id);
    localStorage.setItem(SEEN_KEY, JSON.stringify([{ id }, ...rest].slice(0, 12)));
    window.dispatchEvent(new Event('tv-seen-change'));
}

const readIds = (key: string): string[] => {
    try { return JSON.parse(localStorage.getItem(key) || '[]').map(String); } catch { return []; }
};

function toggleLater(id: string): boolean {
    const list = readIds(LATER_KEY);
    const has = list.includes(id);
    localStorage.setItem(LATER_KEY, JSON.stringify(has ? list.filter((x) => x !== id) : [id, ...list]));
    window.dispatchEvent(new Event('tv-later-change'));
    return !has;
}

/**
 * Bascule le favori — même chemin que FavoriteButton : cache localStorage +
 * table Supabase, pour que la recette apparaisse dans l'onglet Favoris.
 * Déconnecté : ouvre le panneau de connexion (porté par AuthButton dans le héros).
 */
async function toggleFavorite(id: string): Promise<'added' | 'removed' | 'auth'> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        window.dispatchEvent(new CustomEvent('magic-toast-notify', { detail: 'Connecte-toi pour enregistrer tes favoris ❤️' }));
        window.dispatchEvent(new Event('magic-open-auth'));
        return 'auth';
    }
    const favs = readIds('favorites');
    const has = favs.includes(id);
    ecrireStock('favorites', JSON.stringify(has ? favs.filter((f) => f !== id) : [...favs, id]));
    if (has) await supabase.from('favorites').delete().eq('user_id', session.user.id).eq('recipe_id', id);
    else await supabase.from('favorites').upsert({ user_id: session.user.id, recipe_id: id });
    window.dispatchEvent(new Event('storage'));
    window.dispatchEvent(new Event('magic-favorite-change'));
    return has ? 'removed' : 'added';
}

/**
 * Appui long (≈ 0,5 s) → menu contextuel, façon « appui fort » iOS.
 * `consumed` empêche le clic de fin de geste d'ouvrir la fiche par-dessus le menu.
 */
function useLongPress(onLong: () => void) {
    const timer = useRef<ReturnType<typeof setTimeout>>();
    const consumed = useRef(false);

    const start = () => {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
            consumed.current = true;
            navigator.vibrate?.(12);
            onLong();
        }, 480);
    };
    const cancel = () => clearTimeout(timer.current);

    useEffect(() => () => clearTimeout(timer.current), []);

    return {
        consumed,
        handlers: {
            onTouchStart: start,
            onTouchMove: cancel,
            onTouchEnd: cancel,
            onTouchCancel: cancel,
            onPointerDown: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') start(); },
            onPointerUp: cancel,
            onPointerLeave: cancel,
            onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); consumed.current = true; onLong(); },
        },
    };
}

/**
 * Sur grand écran, la dernière carte d'une rangée se retrouvait coupée par le
 * bord de la fenêtre. On calcule ici, pour chaque format, une largeur telle
 * qu'un nombre ENTIER de cartes tienne dans la largeur disponible — la dernière
 * visible est donc toujours entière, quelle que soit la taille de l'écran.
 * Sous 760 px (téléphone), on ne touche à rien : l'aperçu partiel y est voulu.
 */
const CARD_TARGET: Record<string, number> = {
    small: 150, poster: 190, square: 200, medium: 230, wide: 320, hugeCard: 360, top10: 200,
};
const ROW_PAD = 40;
const ROW_GAP = 14;

function useFittedCards() {
    useEffect(() => {
        const root = document.documentElement;
        const apply = () => {
            const w = root.clientWidth;
            Object.entries(CARD_TARGET).forEach(([key, target]) => {
                if (w < 760) { root.style.removeProperty(`--card-${key}`); return; }
                // Marge gauche de la rangée (le Top 10 en a une plus large pour
                // loger le chiffre) et écart entre cartes (double pour le Top 10).
                const pad = key === 'top10' ? 46 : ROW_PAD;
                const gap = key === 'top10' ? 28 : ROW_GAP;

                // Chaque carte occupe (largeur + écart). On en fait tenir un
                // nombre entier dans la place disponible…
                // Note : dans le Top 10, le chiffre de la carte suivante déborde
                // 34 px à sa gauche et pointe donc encore un peu. Le corriger
                // rognerait la dernière carte — priorité à la carte entière.
                const avail = w - pad;
                const cols = Math.max(1, Math.round(avail / (target + gap)));
                // …puis on résout : la carte n+1 doit démarrer AU BORD de la
                // fenêtre (donc invisible), ce qui pose largeur = avail/n − écart.
                // Le +1 px absorbe les arrondis de rendu, qui laissaient sinon
                // repasser un filet de la carte suivante.
                const width = avail / cols - gap + 1;
                root.style.setProperty(`--card-${key}`, `${width.toFixed(2)}px`);
            });
        };
        apply();
        window.addEventListener('resize', apply);
        return () => window.removeEventListener('resize', apply);
    }, []);
}

/** Chevron SF-Symbols-like (le caractère « › » rend mal selon la police). */
const Chevron = () => (
    <svg className={styles.rowChevron} viewBox="0 0 8 14" fill="none" aria-hidden>
        <path d="M1 1l6 6-6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
);

// ── Cartes ─────────────────────────────────────────────────────────────────

type CardVariant = 'small' | 'wide' | 'medium' | 'poster' | 'square' | 'hugeCard';

function Card({
    recipe,
    variant,
    overlayTitle = false,
    progress,
    subtitle,
    later,
    onToggleLater,
    onOpen,
    onLongPress,
    showcase = false,
    videoId = null,
    onWantVideo,
    domId,
}: {
    recipe: Recipe;
    variant: CardVariant;
    overlayTitle?: boolean;
    progress?: number;
    subtitle?: string;
    /** Dans « À faire plus tard » (croix → coche). */
    later?: boolean;
    onToggleLater?: (r: Recipe) => void;
    onOpen: () => void;
    onLongPress: () => void;
    /**
     * Vitrine (rangée Desserts) : grande carte, titre incrusté qui NE BOUGE PAS
     * quand la vidéo démarre — il vit à côté du visuel, pas dedans, sinon Safari
     * fait remonter le calque de l'iframe par-dessus.
     */
    showcase?: boolean;
    /** Id TikTok à jouer dans le visuel (vitrine seulement). */
    videoId?: string | null;
    /**
     * Le doigt réclame la vidéo (vitrine seulement).
     *
     * La rangée n'en lance qu'une à la fois : c'est elle qui tranche, la carte
     * ne fait que transmettre le geste.
     */
    onWantVideo?: (on: boolean) => void;
    /** Identifiant posé sur le nœud : la rangée s'en sert pour repérer la carte centrée. */
    domId?: string;
}) {
    const lp = useLongPress(onLongPress);
    const vid = showcase ? tiktokId(recipe) : null;
    // Le lecteur ne se montre QUE s'il joue pour de bon : sans consentement
    // TikTok, il affiche son bandeau de cookies à la place de la vidéo, et la
    // photo de la recette se faisait remplacer par un pavé bleu. Il signale sa
    // lecture par postMessage — tant qu'on n'a rien reçu, la photo reste.
    const [vidReady, setVidReady] = useState(false);
    useEffect(() => {
        setVidReady(false);
        if (!videoId) return;
        const onMessage = (e: MessageEvent) => {
            const sig = tiktokSignal(e);
            if (sig === 'play') { setVidReady(true); tiktokPlayed(); }
            else if (sig === 'error') tiktokFailed();
        };
        window.addEventListener('message', onMessage);
        // Silence au bout de 6 s = bandeau de cookies ou lecture refusée.
        const giveUp = setTimeout(() => setVidReady((r) => { if (!r) tiktokFailed(); return r; }), 6000);
        return () => { window.removeEventListener('message', onMessage); clearTimeout(giveUp); };
    }, [videoId]);

    return (
        <div
            data-id={domId}
            className={`${styles.card} ${styles[variant]} ${showcase ? styles.showcaseCard : ''}`}
            {...lp.handlers}
            // Après un appui long, le clic de relâchement ne doit pas ouvrir la fiche.
            onClick={() => { if (lp.consumed.current) { lp.consumed.current = false; return; } haptic(8); onOpen(); }}
        >
            <div className={styles.thumb}>
                <img
                    src={recipe.image}
                    alt={label(recipe)}
                    className={styles.thumbImg}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                />
                {showcase && videoId && (
                    <iframe
                        className={`${styles.cardVideo} ${vidReady ? styles.cardVideoOn : ''}`}
                        // Lecteur nu : ni commandes, ni barre, ni logo, ni pseudo —
                        // le cadre est agrandi pour que l'habillage sorte du champ.
                        src={`https://www.tiktok.com/player/v1/${videoId}?autoplay=1&muted=1&controls=0&progress_bar=0&play_button=0&volume_control=1&fullscreen_button=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0`}
                        allow="autoplay; encrypted-media"
                        title={label(recipe)}
                    />
                )}
                {!showcase && (overlayTitle || progress !== undefined) && <div className={styles.thumbScrim} />}
                {!showcase && overlayTitle && <div className={styles.overlayLabel}>{label(recipe)}</div>}
                {progress !== undefined && (
                    <div className={styles.progressTrack}>
                        <div className={styles.progressFill} style={{ width: `${progress}%` }} />
                    </div>
                )}
                {/* La note, si la recette en a une : elle dit à elle seule que
                    la recette a été faite — la coche verte faisait doublon. */}
                <NoteCarte id={recipe.id} />
                {/* Recette de bébé : l'âge minimum, sur la photo. */}
                <AgeBebe recipe={recipe} />
                {/* Croix → coche : ajoute/retire de « À faire plus tard ». */}
                {onToggleLater && (
                    <button
                        className={`${styles.laterBtn} ${later ? styles.laterBtnOn : ''}`}
                        onClick={(e) => { e.stopPropagation(); haptic(12); onToggleLater(recipe); }}
                        aria-label={later ? 'Retirer de « À faire plus tard »' : 'Ajouter à « À faire plus tard »'}
                    >
                        {later ? (
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        ) : (
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
                        )}
                    </button>
                )}
                {/* Trois points : ouvre le même menu que l'appui long, pour qui ne le connaît pas. */}
                <button
                    type="button"
                    className={styles.moreBtn}
                    onClick={(e) => { e.stopPropagation(); haptic(10); onLongPress(); }}
                    aria-label="Plus d’actions"
                    aria-haspopup="menu"
                >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden><circle cx="5.5" cy="12" r="2.1" /><circle cx="12" cy="12" r="2.1" /><circle cx="18.5" cy="12" r="2.1" /></svg>
                </button>
            </div>
            {/* Vitrine : le voile et le titre sont FRÈRES du visuel, jamais dedans —
                c'est la seule façon qu'ils restent devant la vidéo sur Safari. */}
            {showcase && (
                <>
                    <div className={styles.thumbScrim} aria-hidden />
                    <div className={styles.overlayLabel}>{label(recipe)}</div>
                </>
            )}

            {!overlayTitle && !showcase && <div className={styles.cardLabel}>{label(recipe)}</div>}
            {subtitle && !showcase && <div className={styles.cardSub}>{subtitle}</div>}
        </div>
    );
}

/*
 * Le son des vignettes : `volume_control=1`.
 *
 * Le lecteur est celui de TikTok, dans un cadre étranger. Safari n'accorde le
 * son qu'à un média démarré par un geste dans SA propre fenêtre : un bouton à
 * nous, posé par-dessus, ne peut pas l'obtenir — recharger en `muted=0` fait
 * repartir la vidéo de zéro, toujours muette, et `unMute` par postMessage ne
 * produit rien (les deux essayés sur iPhone). Le seul bouton qui tienne sa
 * promesse est celui de TikTok, DANS le cadre : le doigt tombe alors du bon
 * côté de la frontière. On garde donc l'interface masquée, sauf ce bouton-là.
 */

/**
 * Carte de la vue « tout afficher » (une catégorie, une tendance).
 *
 * Deux gestes, deux résultats : toucher le VISUEL lance la vidéo — avec son
 * bouton de son —, toucher le TITRE ouvre la fiche. Une seule cible pour les
 * deux obligeait à choisir entre voir et lire.
 */
function CollectionCard({ recipe, subtitle, onOpen, onLongPress, later, onToggleLater }: {
    recipe: Recipe;
    subtitle?: string;
    onOpen: () => void;
    onLongPress: () => void;
    later?: boolean;
    onToggleLater?: (r: Recipe) => void;
}) {
    const lp = useLongPress(onLongPress);
    const vid = tiktokId(recipe);
    const [playing, setPlaying] = useState(false);
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!playing) return;
        const onMessage = (e: MessageEvent) => {
            const sig = tiktokSignal(e);
            if (sig === 'play') { setReady(true); tiktokPlayed(); }
            else if (sig === 'error') { tiktokFailed(); setPlaying(false); }
        };
        window.addEventListener('message', onMessage);
        const giveUp = setTimeout(() => setReady((r) => { if (!r) tiktokFailed(); return r; }), 6000);
        return () => { window.removeEventListener('message', onMessage); clearTimeout(giveUp); };
    }, [playing]);

    return (
        <div className={`${styles.card} ${styles.wide}`} {...lp.handlers}>
            <div
                className={styles.thumb}
                onClick={(e) => {
                    if (lp.consumed.current) { lp.consumed.current = false; return; }
                    haptic(8);
                    // La photo de la fiche grandira depuis cette vignette.
                    origine.id = String(recipe.id);
                    origine.rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    onOpen();   // l'image ouvre toujours la fiche, vidéo ou pas
                }}
            >
                <img src={recipe.image} alt="" className={styles.thumbImg} loading="lazy" decoding="async" draggable={false} />
                {/* La note moyenne, si la recette en a une. */}
                <NoteCarte id={recipe.id} />
                {/* Recette de bébé : l'âge minimum, sur la photo. */}
                <AgeBebe recipe={recipe} />
                {playing && vid && (
                    <iframe
                        className={`${styles.cardVideo} ${ready ? styles.cardVideoOn : ''}`}
                        src={`https://www.tiktok.com/player/v1/${vid}?autoplay=1&muted=1&controls=0&progress_bar=0&play_button=0&volume_control=1&fullscreen_button=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0`}
                        allow="autoplay; encrypted-media"
                        title={label(recipe)}
                    />
                )}
                {onToggleLater && (
                    <button
                        className={`${styles.laterBtn} ${later ? styles.laterBtnOn : ''}`}
                        onClick={(e) => { e.stopPropagation(); haptic(12); onToggleLater(recipe); }}
                        aria-label={later ? 'Retirer de « À faire plus tard »' : 'Ajouter à « À faire plus tard »'}
                    >
                        {later ? (
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        ) : (
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
                        )}
                    </button>
                )}
                {/* Trois points : ouvre le même menu que l'appui long, pour qui ne le connaît pas. */}
                <button
                    type="button"
                    className={styles.moreBtn}
                    onClick={(e) => { e.stopPropagation(); haptic(10); onLongPress(); }}
                    aria-label="Plus d’actions"
                    aria-haspopup="menu"
                >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden><circle cx="5.5" cy="12" r="2.1" /><circle cx="12" cy="12" r="2.1" /><circle cx="18.5" cy="12" r="2.1" /></svg>
                </button>
            </div>
            {/* Le titre ouvre la fiche — c'est lui qu'on vise pour « voir la recette ». */}
            <button
                className={styles.cardLabelBtn}
                onClick={(e) => {
                    e.stopPropagation();
                    if (lp.consumed.current) { lp.consumed.current = false; return; }
                    haptic(8);
                    onOpen();
                }}
            >
                {label(recipe)}
            </button>
            {subtitle && <div className={styles.cardSub}>{subtitle}</div>}
        </div>
    );
}

// ── Top 10 : une recette par écran + lecture auto de la vidéo ──────────────

/**
 * Vrai dès qu'un calque recouvre l'accueil (fiche, recherche, menu…).
 *
 * Au niveau du module : le héros et l'accueil sont deux composants distincts de
 * ce fichier, et un seul accueil vit à la fois.
 */
const calqueOuvert = { current: false };

/**
 * Id TikTok. Les recettes de l'accueil l'apportent déjà (extrait au build) ;
 * l'expression régulière ne sert plus qu'aux recettes venues d'ailleurs.
 */
const tiktokId = (recipe: Recipe) =>
    (recipe as HomeRecipe).tiktokId
    || recipe.videoHtml?.match(/data-video-id="(\d+)"/)?.[1]
    || null;

/** Délai d'affichage avant que la vidéo ne démarre. */
const AUTOPLAY_DELAY = 600;

/**
 * Collection d'où l'on partage : la rangée ou la page « Voir tout » qui porte
 * la carte (thème, catégorie, pays) — pas la catégorie de la recette cliquée.
 */
type Coll = { label: string; tag: string; count: number; photos?: string[] };
/**
 * Deux photos de la collection pour les cartes du fond de l'affiche de partage.
 * La troisième — celle de devant — est la recette d'où l'on partage.
 */
const photosDe = (list: Recipe[], sauf?: string): string[] =>
    // Trois et pas deux : la carte de devant peut être l'une d'elles, et le
    // dédoublonnage en aval mangerait sinon une carte du fond.
    list.filter((r) => r.image && r.image !== sauf).slice(0, 3).map((r) => r.image as string);
const collOf = (title: string, recipes: Recipe[], tag?: string): Coll | undefined => {
    const t = collectionTagOf(tag || title);
    return t ? { label: title, tag: t, count: recipes.length, photos: photosDe(recipes) } : undefined;
};

function TopTenRow({
    recipes: tous,
    title,
    onSeeAll,
    onOpen,
    onLongPress,
    isLater,
    onToggleLater,
}: {
    recipes: Recipe[];
    title: string;
    onSeeAll: (title: string, recipes: Recipe[]) => void;
    onOpen: OpenSheet;
    onLongPress: (recipe: Recipe) => void;
    isLater?: (id: string) => boolean;
    onToggleLater?: (r: Recipe) => void;
}) {
    /*
     * Le classement complet réunit toutes les recettes à 3,5/5 et plus ;
     * l'accueil n'en montre que dix, chiffre en tête. Le chevron les ouvre
     * toutes — sans chiffres, triables.
     */
    const recipes = useMemo(() => tous.slice(0, NB_MIEUX_NOTEES), [tous]);
    const [visibleId, setVisibleId] = useState<string | null>(null);
    const [playingId, setPlayingId] = useState<string | null>(null);
    // Grand écran : la lecture ne part plus toute seule, elle suit la souris.
    const [wide, setWide] = useState(false);
    const hoverTimer = useRef<ReturnType<typeof setTimeout>>();
    const [showControls, setShowControls] = useState(false);
    const [progress, setProgress] = useState({ current: 0, duration: 0 });
    const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
    const frameRef = useRef<HTMLIFrameElement | null>(null);
    const hideTimer = useRef<ReturnType<typeof setTimeout>>();
    // Appui long : un seul doigt à la fois, un timer partagé suffit (pas de hook
    // par carte, ce qui violerait les règles des hooks dans un map).
    const pressTimer = useRef<ReturnType<typeof setTimeout>>();
    const pressConsumed = useRef(false);
    const pressStart = (r: Recipe) => {
        clearTimeout(pressTimer.current);
        pressTimer.current = setTimeout(() => {
            pressConsumed.current = true;
            navigator.vibrate?.(12);
            onLongPress(r);
        }, 480);
    };
    const pressCancel = () => clearTimeout(pressTimer.current);

    /** Commande le lecteur TikTok (API postMessage du player v1). */
    const command = useCallback((type: string, value?: unknown) => {
        frameRef.current?.contentWindow?.postMessage(
            { type, value, 'x-tiktok-player': true },
            '*'
        );
    }, []);

    useEffect(() => {
        const mq = window.matchMedia('(min-width: 760px)');
        const sync = () => setWide(mq.matches);
        sync();
        mq.addEventListener('change', sync);
        return () => mq.removeEventListener('change', sync);
    }, []);

    /** Survol prolongé (1,5 s) → lecture. Quitter la carte l'arrête. */
    const hoverStart = (id: string) => {
        if (!wide) return;
        clearTimeout(hoverTimer.current);
        hoverTimer.current = setTimeout(() => setPlayingId(id), 1500);
    };
    const hoverEnd = (id: string) => {
        if (!wide) return;
        clearTimeout(hoverTimer.current);
        setPlayingId((prev) => (prev === id ? null : prev));
    };
    useEffect(() => () => clearTimeout(hoverTimer.current), []);

    // Quelle carte joue ? Les cartes sont désormais petites : plusieurs tiennent à
    // l'écran, un simple seuil de visibilité en aurait désigné deux à la fois.
    // On prend donc la plus proche du CENTRE de la rangée, et seulement si la
    // rangée elle-même est visible dans la page.
    const scrollerRef = useRef<HTMLDivElement>(null);
    const [rowVisible, setRowVisible] = useState(false);

    useEffect(() => {
        const el = scrollerRef.current;
        if (!el) return;
        const io = new IntersectionObserver(
            ([e]) => setRowVisible(e.isIntersecting && e.intersectionRatio >= 0.6),
            { threshold: [0, 0.6, 1] }
        );
        io.observe(el);
        return () => io.disconnect();
    }, []);

    useEffect(() => {
        const el = scrollerRef.current;
        if (!el) return;
        const pickCentered = () => {
            // Sur téléphone une seule carte tient à l'écran : le centre est le bon
            // repère. Sur grand écran, six cartes cohabitent et le centre tombait
            // sur la 3ᵉ ou la 4ᵉ — d'où une vidéo qui démarrait au milieu de la
            // rangée. On vise alors la première carte de la rangée.
            const wide = window.innerWidth >= 760;
            const mid = wide ? el.scrollLeft + 1 : el.scrollLeft + el.clientWidth / 2;
            let bestId: string | null = null;
            let bestDist = Infinity;
            Object.entries(cardRefs.current).forEach(([id, node]) => {
                if (!node) return;
                const center = node.offsetLeft + node.offsetWidth / 2;
                const dist = Math.abs(center - mid);
                if (dist < bestDist) { bestDist = dist; bestId = id; }
            });
            setVisibleId((prev) => (prev === bestId ? prev : bestId));
        };
        pickCentered();
        el.addEventListener('scroll', pickCentered, { passive: true });
        return () => el.removeEventListener('scroll', pickCentered);
    }, [recipes]);

    // 2 s d'affichage continu → on monte l'iframe. Un seul lecteur à la fois :
    // sortir la carte de l'écran démonte l'iframe (la lecture s'arrête).
    useEffect(() => {
        // Sur grand écran, c'est le survol qui commande : aucune lecture d'office.
        if (wide) { setPlayingId(null); return; }
        // Sans accord aux traceurs (ou sur un navigateur qui ne lit rien), pas de
        // lecteur : la photo reste, comme dans les autres rangées.
        if (!visibleId || !rowVisible || !consentementAccepte()) {
            setPlayingId(null);
            return;
        }
        const t = setTimeout(() => setPlayingId(visibleId), AUTOPLAY_DELAY);
        return () => clearTimeout(t);
    }, [visibleId, rowVisible, wide]);

    // Le lecteur reste invisible tant qu'il n'a pas prouvé qu'il joue : sans
    // cela, son bandeau de cookies ou « Player error » recouvrait la photo.
    const [videoReady, setVideoReady] = useState(false);
    useEffect(() => {
        setVideoReady(false);
        if (!playingId) return;
        const onMessage = (e: MessageEvent) => {
            if (tiktokSignal(e) === 'play') { setVideoReady(true); tiktokPlayed(); }
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, [playingId]);

    // Nouvelle vidéo = état neuf (sans commandes, progression à zéro).
    useEffect(() => {
        setShowControls(false);
        setProgress({ current: 0, duration: 0 });
    }, [playingId]);

    // Le player diffuse sa position et sa durée : de quoi tracer NOTRE barre.
    useEffect(() => {
        const onMessage = (e: MessageEvent) => {
            // Pas de filtre sur e.source : la comparaison de fenêtres cross-origin
            // échouait et TOUS les messages du player étaient jetés (durée jamais
            // reçue → barre figée et seek impossible). Un seul lecteur à la fois,
            // la signature `x-tiktok-player` suffit à identifier la source.
            const d = e.data;
            if (!d || typeof d !== 'object' || !d['x-tiktok-player']) return;
            if (d.type === 'onCurrentTime' && d.value) {
                setProgress({ current: d.value.currentTime || 0, duration: d.value.duration || 0 });
            }
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, []);

    // Le player n'émet `onCurrentTime` qu'aux changements d'état (pas de tic
    // régulier) : on avance la position nous-mêmes, resynchronisée à chaque
    // message reçu et à chaque seek.
    useEffect(() => {
        if (!playingId || !progress.duration) return;
        const id = setInterval(() => {
            setProgress((p) => (p.duration ? { ...p, current: (p.current + 0.25) % p.duration } : p));
        }, 250);
        return () => clearInterval(id);
    }, [playingId, progress.duration]);

    /** Affiche nos commandes puis les masque après 2 s sans interaction. */
    const revealControls = useCallback(() => {
        setShowControls(true);
        clearTimeout(hideTimer.current);
        hideTimer.current = setTimeout(() => setShowControls(false), 2000);
    }, []);

    useEffect(() => () => clearTimeout(hideTimer.current), []);

    // Seek au doigt : on suit le glissement en local puis on envoie la position
    // au lecteur au relâchement (et au clic, pour la souris).
    const barRef = useRef<HTMLDivElement | null>(null);

    const ratioFromX = (clientX: number) => {
        const rect = barRef.current?.getBoundingClientRect();
        if (!rect || !rect.width) return 0;
        return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    };

    const previewSeek = (clientX: number) => {
        if (!progress.duration) return;
        const ratio = ratioFromX(clientX);
        setProgress((p) => ({ ...p, current: ratio * p.duration }));
        revealControls();
    };

    const commitSeek = () => {
        if (!progress.duration) return;
        command('seekTo', progress.current);
        revealControls();
    };

    const clock = (s: number) => {
        const t = Math.max(0, Math.round(s));
        return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    };

    if (!recipes.length) return null;

    return (
        <section className={styles.row} data-reveal>
            <button className={styles.rowHead} onClick={() => { haptic(8); onSeeAll(title, tous); }}>
                <h2 className={styles.rowTitle}>{title}</h2>
                <Chevron />
            </button>
            <div className={`${styles.rowScroll} ${styles.top10Scroll}`} ref={scrollerRef}>
                {recipes.map((r, i) => {
                    const id = String(r.id);
                    const vid = tiktokId(r);
                    const playing = playingId === id && !!vid;
                    return (
                        <div
                            key={id}
                            data-recipe-id={id}
                            ref={(el) => { cardRefs.current[id] = el; }}
                            className={styles.top10Card}
                        >
                            {/* Frère de la vignette, pas enfant : `overflow: hidden`
                                rognait la moitié qui doit déborder à gauche.
                                « 10 » est deux fois plus large → réduit pour que
                                sa moitié tienne dans le même écart. */}
                            <span
                                className={styles.top10Rank}
                                style={i + 1 >= 10 ? { fontSize: 58 } : undefined}
                            >
                                {i + 1}
                            </span>

                            <div
                                className={styles.top10Thumb}
                                onMouseEnter={() => hoverStart(id)}
                                onMouseLeave={() => hoverEnd(id)}
                                onTouchStart={() => pressStart(r)}
                                onTouchMove={pressCancel}
                                onTouchEnd={pressCancel}
                                onTouchCancel={pressCancel}
                                onContextMenu={(e) => { e.preventDefault(); onLongPress(r); }}
                                // Vidéo lancée : le tap sert à nos commandes, pas à ouvrir
                                // la fiche (le titre s'en charge).
                                onClick={() => {
                                    if (pressConsumed.current) { pressConsumed.current = false; return; }
                                    // L'image ouvre toujours la fiche, même avec une vidéo.
                                    onOpen(recipes, i);
                                }}
                            >
                                <img src={r.image} alt={label(r)} className={styles.thumbImg} loading="lazy" decoding="async" draggable={false} />

                                {playing && (
                                    <iframe
                                        ref={frameRef}
                                        className={`${styles.top10Video} ${videoReady ? styles.top10VideoOn : ''}`}
                                        // Toute l'interface TikTok est coupée (controls=0) :
                                        // ni barre de progression, ni colonne like/commentaire.
                                        // On pilote le lecteur par postMessage à la place.
                                        src={`https://www.tiktok.com/player/v1/${vid}?autoplay=1&muted=1&controls=0&progress_bar=0&play_button=0&volume_control=1&fullscreen_button=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0`}
                                        allow="autoplay; encrypted-media"
                                        title={label(r)}
                                    />
                                )}

                                <div className={styles.top10Scrim} />

                                {/* Recette de bébé : l'âge minimum, sur la photo. */}
                                <AgeBebe recipe={r} />

                                {onToggleLater && (
                                    <button
                                        className={`${styles.laterBtn} ${isLater?.(id) ? styles.laterBtnOn : ''}`}
                                        onClick={(e) => { e.stopPropagation(); haptic(12); onToggleLater(r); }}
                                        aria-label={isLater?.(id) ? 'Retirer de « À faire plus tard »' : 'Ajouter à « À faire plus tard »'}
                                    >
                                        {isLater?.(id) ? (
                                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                        ) : (
                                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
                                        )}
                                    </button>
                                )}

                                {playing && (
                                    <>
                                        {/* L'iframe ne remonte pas les taps : cette zone le fait.
                                            Elle ne couvre QUE le bas du cadre — le haut doit rester
                                            libre, c'est là que le lecteur pose son bouton de son. */}
                                        <div className={styles.top10Tap} onClick={revealControls} />

                                        <div className={`${styles.top10Controls} ${showControls ? styles.top10ControlsOn : ''}`}>
                                            <div
                                                ref={barRef}
                                                className={styles.top10Bar}
                                                onTouchStart={(e) => { e.stopPropagation(); previewSeek(e.touches[0].clientX); }}
                                                onTouchMove={(e) => { e.stopPropagation(); previewSeek(e.touches[0].clientX); }}
                                                onTouchEnd={(e) => { e.stopPropagation(); commitSeek(); }}
                                                onClick={(e) => { e.stopPropagation(); previewSeek(e.clientX); commitSeek(); }}
                                            >
                                                <div className={styles.top10BarTrack}>
                                                    <div
                                                        className={styles.top10BarFill}
                                                        style={{ width: `${progress.duration ? (progress.current / progress.duration) * 100 : 0}%` }}
                                                    />
                                                </div>
                                            </div>
                                            <span className={styles.top10Time}>
                                                {clock(progress.current)} / {clock(progress.duration)}
                                            </span>
                                        </div>
                                    </>
                                )}

                                <div className={styles.top10Overlay}>
                                    <div
                                        className={styles.top10Text}
                                        role="button"
                                        tabIndex={0}
                                        onClick={(e) => { e.stopPropagation(); onOpen(recipes, i); }}
                                    >
                                        <div className={styles.top10Title}>{label(r)}</div>
                                        {/* Chevron sur la ligne d'infos : dans le titre
                                            (boîte clampée), il tombait tout seul à la ligne. */}
                                        <div className={styles.top10Sub}>
                                            {[catLabel(r), timeLabel(r)].filter(Boolean).join(' · ')}
                                            <Chevron />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
            <RowArrow scroller={scrollerRef} />
        </section>
    );
}

/**
 * Flèche de défilement : n'apparaît que si la rangée déborde réellement, et
 * disparaît une fois arrivé au bout. Elle signale les cartes hors champ, que
 * plus aucun rognage ne laisse deviner.
 */
function RowArrow({ scroller }: { scroller: React.RefObject<HTMLDivElement> }) {
    const [show, setShow] = useState(false);

    useEffect(() => {
        const el = scroller.current;
        if (!el) return;
        const update = () => setShow(el.scrollWidth - el.clientWidth - el.scrollLeft > 8);
        update();
        el.addEventListener('scroll', update, { passive: true });
        window.addEventListener('resize', update);
        return () => {
            el.removeEventListener('scroll', update);
            window.removeEventListener('resize', update);
        };
    }, [scroller]);

    if (!show) return null;
    return (
        <button
            className={styles.rowArrow}
            aria-label="Voir la suite"
            onClick={() => scroller.current?.scrollBy({ left: scroller.current.clientWidth * 0.82, behavior: 'smooth' })}
        >
            <svg viewBox="0 0 8 14" fill="none" aria-hidden>
                <path d="M1 1l6 6-6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        </button>
    );
}

// ── Rangée ─────────────────────────────────────────────────────────────────

function Row({
    title,
    recipes,
    variant = 'medium',
    overlayTitle = false,
    withProgress = false,
    progressMap,
    subtitleMode,
    shareTag,
    isLater,
    onToggleLater,
    onSeeAll,
    onOpen,
    onLongPress,
    showcase = false,
}: {
    title: string;
    recipes: Recipe[];
    variant?: CardVariant;
    overlayTitle?: boolean;
    withProgress?: boolean;
    /** Progression réelle par recette (id → %), pour « Reprendre la cuisine ». */
    progressMap?: Record<string, number>;
    subtitleMode?: 'time' | 'category';
    /** Thème partageable : ajoute le bouton « Partager » (lien /?tag=…). */
    shareTag?: string;
    isLater?: (id: string) => boolean;
    onToggleLater?: (r: Recipe) => void;
    onSeeAll: (title: string, recipes: Recipe[]) => void;
    onOpen: OpenSheet;
    onLongPress: (recipe: Recipe, coll?: Coll) => void;
    /**
     * Vitrine : grandes cartes à titre incrusté, et la carte arrêtée au CENTRE
     * de la rangée lance sa vidéo au bout d'une seconde et demie — l'équivalent
     * tactile du survol prolongé de la version de bureau.
     */
    showcase?: boolean;
}) {
    const scroller = useRef<HTMLDivElement>(null);
    // La rangée SAIT ce qu'elle est : son titre (ou son tag de thème) nomme la
    // collection que ses cartes partagent.
    const coll = collOf(title, recipes, shareTag);
    // Carte qui joue : la plus proche du centre, une fois le doigt reposé.
    const [playId, setPlayId] = useState<string | null>(null);
    /**
     * Vrai quand c'est le DOIGT qui a désigné la carte qui joue.
     *
     * Le centrage automatique coupe la vidéo au moindre défilement. Sur un
     * choix explicite, ce serait insupportable : la lecture demandée mourait
     * au premier frisson de la rangée. Le geste prime donc, jusqu'à ce que la
     * rangée quitte l'écran.
     */
    const manuel = useRef(false);
    /*
     * Les cartes ne se montent qu'à l'approche de la rangée (600 px avant).
     * L'accueil en compte une vingtaine — 478 cartes et autant d'images créées
     * d'un coup au lancement de la PWA, alors qu'on n'en voit que deux rangées.
     * Une fois montées, elles restent : revenir en arrière ne recharge rien.
     */
    const rangee = useRef<HTMLElement>(null);
    const [proche, setProche] = useState(false);
    useEffect(() => {
        if (proche) return;
        const el = rangee.current;
        if (!el || typeof IntersectionObserver === 'undefined') { setProche(true); return; }
        const io = new IntersectionObserver(([e]) => {
            if (e.isIntersecting) { setProche(true); io.disconnect(); }
        }, { rootMargin: '600px 0px' });
        io.observe(el);
        return () => io.disconnect();
    }, [proche]);
    const shown = proche ? recipes.slice(0, 14) : [];

    useEffect(() => {
        if (!showcase) return;
        const el = scroller.current;
        if (!el) return;
        let timer: ReturnType<typeof setTimeout>;
        let raf = 0;
        let onScreen = false;

        const centred = () => {
            const mid = el.scrollLeft + el.clientWidth / 2;
            let best: string | null = null;
            let dist = Infinity;
            Array.from(el.children).forEach((c) => {
                const n = c as HTMLElement;
                const d = Math.abs(n.offsetLeft + n.offsetWidth / 2 - mid);
                if (d < dist) { dist = d; best = n.dataset.id ?? null; }
            });
            return best;
        };
        const schedule = () => {
            clearTimeout(timer);
            if (manuel.current) return;   // le doigt a choisi : on ne recentre pas
            setPlayId(null);
            // Navigateur qui n'a jamais réussi à lire : on ne tente rien.
            // Seul l'accord aux traceurs compte : le lecteur reste INVISIBLE tant qu'il
            // n'a pas prouvé qu'il joue, la garde « échecs » n'a donc plus de
            // raison de couper une vidéo qui n'a jamais été montrée.
            if (!onScreen || !consentementAccepte()) return;
            timer = setTimeout(() => setPlayId(centred()), 600);
        };
        const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(schedule); };

        // On ne joue que si la rangée est vraiment à l'écran.
        const io = new IntersectionObserver(([e]) => {
            onScreen = e.isIntersecting && e.intersectionRatio >= 0.5;
            // Rangée sortie de l'écran : le choix du doigt est périmé.
            if (!onScreen) { manuel.current = false; setPlayId(null); }
            schedule();
        }, { threshold: [0, 0.5, 1] });
        io.observe(el);
        el.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            io.disconnect();
            el.removeEventListener('scroll', onScroll);
            clearTimeout(timer);
            cancelAnimationFrame(raf);
        };
    }, [showcase, recipes]);

    if (!recipes.length) return null;

    const sub = (r: Recipe) =>
        subtitleMode === 'time' ? [catLabel(r), timeLabel(r)].filter(Boolean).join(' · ')
        : subtitleMode === 'category' ? catLabel(r)
        : undefined;

    // Partage d'un thème : lien /?tag=… qui rouvre la collection à l'arrivée.
    // Sur mobile, la feuille de partage native si elle existe, sinon copie.
    const share = async () => {
        if (!shareTag) return;
        haptic(12);
        const url = `${window.location.origin}/?tag=${encodeURIComponent(shareTag)}`;
        try {
            if (navigator.share) await navigator.share({ title: `Thème : ${title}`, url });
            else await navigator.clipboard.writeText(url);
        } catch { /* partage annulé : rien à signaler */ }
    };

    return (
        <section className={styles.row} data-reveal ref={rangee}>
            <div className={styles.rowHeadWrap}>
                <button className={styles.rowHead} onClick={() => { haptic(8); onSeeAll(title, recipes); }}>
                    <h2 className={styles.rowTitle}>{title}</h2>
                    <Chevron />
                </button>
                {shareTag && (
                    <button className={styles.rowShare} onClick={share} aria-label={`Partager « ${title} »`}>
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                            <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
                        </svg>
                    </button>
                )}
            </div>
            <div
                className={`${styles.rowScroll} ${showcase ? styles.rowScrollShowcase : ''}`}
                ref={scroller}
                // Place réservée tant que les cartes ne sont pas montées : la page ne saute pas.
                style={proche ? undefined : { minHeight: showcase ? 360 : 190 }}
            >
                {shown.map((r, i) => (
                    <Card
                        key={r.id}
                        domId={String(r.id)}
                        recipe={r}
                        variant={variant}
                        showcase={showcase}
                        videoId={showcase && playId === String(r.id) ? tiktokId(r) : null}
                        onWantVideo={showcase ? (on: boolean) => {
                            // Un appui EST une demande de vidéo : on tente, même
                            // si la garde avait renoncé faute de lecture réussie.
                            if (on && !tiktokAllowed()) tiktokDemandeExplicite();
                            manuel.current = on;
                            setPlayId(on ? String(r.id) : null);
                        } : undefined}
                        overlayTitle={overlayTitle}
                        subtitle={sub(r)}
                        progress={withProgress ? (progressMap?.[String(r.id)] ?? 0) : undefined}
                        later={isLater?.(String(r.id))}
                        onToggleLater={onToggleLater}
                        // La liste passée est CELLE DE LA RANGÉE entière (pas les 14
                        // affichées) : dans le sheet, on continue de swiper.
                        onOpen={() => onOpen(recipes, i)}
                        onLongPress={() => onLongPress(r, coll)}
                    />
                ))}
            </div>
            <RowArrow scroller={scroller} />
        </section>
    );
}

// ── Héros ──────────────────────────────────────────────────────────────────

function Hero({ recipes, onOpen, onMenu }: { recipes: Recipe[]; onOpen: OpenSheet; onMenu: () => void }) {
    const pagerRef = useRef<HTMLDivElement>(null);
    const [index, setIndex] = useState(0);
    /** Vrai pendant un défilement que NOUS pilotons (chevrons, rotation, retour au centre). */
    const defilementAuto = useRef(false);
    // Le carrousel ne montre QUE des photos. La vidéo ne part jamais toute
    // seule : elle se lance quand on touche l'affiche du centre.
    const [playing, setPlaying] = useState(false);
    // ...et elle ne se montre QUE si elle joue pour de bon. Sans consentement
    // TikTok dans ce navigateur, le lecteur affiche son bandeau de cookies à la
    // place de la vidéo : la photo du héros se faisait remplacer par un pavé
    // bleu « Allow all ». Le lecteur signale sa lecture par postMessage — tant
    // qu'on n'a rien reçu, l'image reste.
    const [videoOn, setVideoOn] = useState(false);
    const playingRef = useRef(false);
    /*
     * La rotation se suspend dès l'appui, pas seulement quand l'image avance.
     * Entre le toucher et la première image du lecteur, il s'écoule une ou deux
     * secondes : la rotation de 3 s tombait souvent dans ce trou, changeait de
     * recette, et la vidéo demandée était coupée avant d'avoir commencé.
     */
    playingRef.current = playing;
    const { scrollY } = useScroll();

    /*
     * Parallaxe : le héros s'éloigne (zoom + translation) et se fond au noir
     * pendant que la feuille de contenu remonte par-dessus.
     *
     * Les distances suivent la HAUTEUR DE L'ÉCRAN, elles ne sont plus écrites
     * en pixels fixes. Le carrousel s'effaçait au bout de 260 px alors que la
     * feuille, elle, met un plein écran à remonter : entre les deux, on
     * défilait dans un grand vide noir avant de voir le Top 100. Le héros reste
     * maintenant visible jusqu'à ce que la feuille arrive le recouvrir.
     */
    const [hauteurEcran, setHauteurEcran] = useState(800);
    useEffect(() => {
        const mesurer = () => setHauteurEcran(Math.max(420, window.innerHeight));
        mesurer();
        window.addEventListener('resize', mesurer);
        return () => window.removeEventListener('resize', mesurer);
    }, []);
    const heroScale = useTransform(scrollY, [0, hauteurEcran], [1, 1.16]);
    const heroY = useTransform(scrollY, [0, hauteurEcran], [0, 90]);
    const veil = useTransform(scrollY, [0, hauteurEcran * 0.92], [0, 0.9]);
    const contentY = useTransform(scrollY, [0, hauteurEcran * 0.9], [0, -70]);
    const contentOpacity = useTransform(scrollY, [0, hauteurEcran * 0.78], [1, 0]);
    // La signature s'efface plus tôt que le reste : elle appartient au haut de page.
    const brandOpacity = useTransform(scrollY, [0, 140], [1, 0]);
    const brandY = useTransform(scrollY, [0, 300], [0, -40]);

    // La bande d'affiches est répétée trois fois et c'est la copie du MILIEU qui
    // est active : il y a donc toujours des voisines des deux côtés, la bande
    // court d'un bord à l'autre — même mécanique que le héros de bureau.
    const loop = useMemo(() => [...recipes, ...recipes, ...recipes], [recipes]);
    const activeSlot = recipes.length + index;

    /*
     * La bande n'a PLUS d'aimantation native (`scroll-snap`) : c'est ce code qui
     * centre l'affiche, à la fin d'un geste comme à chaque rotation.
     *
     * Pourquoi. Pour animer la rotation, on coupait l'aimantation le temps du
     * trajet puis on la rétablissait. Sur iPhone, Safari recale alors la bande
     * sur l'affiche où elle était aimantée AVANT — la précédente. Ce retour
     * émettait des événements de défilement pris pour un geste du doigt, qui
     * remettaient l'index sur la recette précédente ; trois secondes plus tard
     * la rotation réessayait. Résultat relevé sur l'appareil : la bande part à
     * droite, revient aussitôt, en boucle, et seule la première image reste.
     * Chrome n'a pas ce comportement, d'où un carrousel qui semblait marcher
     * en test. Sans aimantation native, plus rien ne peut tirer en arrière.
     */
    const userScrolling = useRef(false);
    const settleTimer = useRef<ReturnType<typeof setTimeout>>();
    const didInit = useRef(false);
    const animFrame = useRef(0);
    /** Vrai tant que la roue (doigt + élan) mène la bande : le reste du code ne touche à rien. */
    const roue = useRef(false);
    /** Affiche active au tour précédent : sert à reconnaître le bouclage fin → début. */
    const slotPrecedent = useRef(-1);

    /** Rend la main aux événements de défilement une image APRÈS notre dernière écriture. */
    const relacher = () => {
        requestAnimationFrame(() => requestAnimationFrame(() => { defilementAuto.current = false; }));
    };

    /** Centre l'affiche `slot` : sur 450 ms (même courbe que les affiches), ou d'un coup. */
    const centrer = (slot: number, instantane = false) => {
        const el = pagerRef.current;
        const child = el?.children[slot] as HTMLElement | undefined;
        if (!el || !child) return;
        cancelAnimationFrame(animFrame.current);
        const target = child.offsetLeft + child.offsetWidth / 2 - el.clientWidth / 2;
        if (Math.abs(el.scrollLeft - target) < 1) return;
        defilementAuto.current = true;
        if (instantane) {
            el.scrollLeft = target;
            relacher();
            return;
        }
        /*
         * Défilement mené à la main, et non par `behavior: 'smooth'` : la durée
         * du défilement natif est imposée par le navigateur (deux cents
         * millisecondes sur Safari) pendant que les affiches mettent 450 ms à
         * changer d'échelle. Parcourue par nous, la distance arrive en même
         * temps qu'elles.
         */
        const depart = el.scrollLeft;
        const t0 = performance.now();
        // Approche de cubic-bezier(0.32, 0.72, 0, 1) : départ franc, arrivée qui se pose.
        const adoucir = (t: number) => 1 - Math.pow(1 - t, 4);
        const avancer = (maintenant: number) => {
            const k = Math.min(1, (maintenant - t0) / 450);
            // Cible relue à chaque image : si la mise en page bouge en route
            // (police chargée, rotation de l'écran), on arrive quand même au centre.
            const cible = child.offsetLeft + child.offsetWidth / 2 - el.clientWidth / 2;
            el.scrollLeft = depart + (cible - depart) * adoucir(k);
            if (k < 1) animFrame.current = requestAnimationFrame(avancer);
            else relacher();
        };
        animFrame.current = requestAnimationFrame(avancer);
    };

    /** L'affiche la plus proche du centre du cadre. */
    const slotAuCentre = (el: HTMLDivElement) => {
        const mid = el.scrollLeft + el.clientWidth / 2;
        let best = 0;
        let dist = Infinity;
        Array.from(el.children).forEach((c, i) => {
            const n = c as HTMLElement;
            const d = Math.abs(n.offsetLeft + n.offsetWidth / 2 - mid);
            if (d < dist) { dist = d; best = i; }
        });
        return best;
    };

    // Le doigt fait défiler : le texte suit l'affiche du centre en direct. Quand
    // le geste retombe (élan compris), on se replace dans la copie du MILIEU —
    // c'est ce qui rend le carrousel sans fin — puis on centre l'affiche.
    useEffect(() => {
        const el = pagerRef.current;
        if (!el || !recipes.length) return;
        const n = recipes.length;
        let raf = 0;

        // Un doigt posé arrête net un trajet programmé : il reprend la main.
        const surToucher = () => {
            cancelAnimationFrame(animFrame.current);
            if (!roue.current) defilementAuto.current = false;
        };

        const onScroll = () => {
            // Nos propres écritures ne sont pas un geste.
            if (defilementAuto.current || roue.current) return;
            userScrolling.current = true;
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(() => {
                const real = slotAuCentre(el) % n;
                setIndex((prev) => (prev === real ? prev : real));
            });

            clearTimeout(settleTimer.current);
            settleTimer.current = setTimeout(() => {
                let slot = slotAuCentre(el);
                // Sorti de la copie du milieu : on saute sur l'affiche JUMELLE. Le
                // décalage se mesure entre les deux nœuds (les écarts entre copies
                // comptent) ; sans aimantation, le saut tombe exactement.
                const twin = slot < n ? slot + n : slot >= n * 2 ? slot - n : -1;
                if (twin >= 0) {
                    const from = el.children[slot] as HTMLElement | undefined;
                    const to = el.children[twin] as HTMLElement | undefined;
                    if (from && to) {
                        defilementAuto.current = true;
                        el.scrollLeft += to.offsetLeft - from.offsetLeft;
                        slot = twin;
                    }
                }
                userScrolling.current = false;
                slotPrecedent.current = slot;
                setIndex(slot - n);
                centrer(slot);
            }, 170);
        };

        /*
         * LA ROUE. Au doigt, la bande tourne comme une roulette, sans fin :
         *  - le doigt la mène pas à pas ;
         *  - au relâcher, la vitesse du geste décide de la course : un coup sec la lance loin, elle
         *    traverse toutes les recettes autant de fois qu'il le faut (la bande est cyclique : on
         *    recale d'une copie à l'autre sans qu'on le voie) ;
         *  - la course est calculée dès le relâcher POUR ATTERRIR PILE sur une affiche, puis
         *    ralentit d'une seule courbe jusqu'à l'arrêt. Aucun retour en arrière, aucun recalage
         *    après coup : l'arrêt est l'arrivée.
         * Position « virtuelle » x (sans borne) : la position réelle en est déduite modulo une copie.
         */
        let roueRaf = 0;
        let g: { x0: number; px: number; id: number; actif: boolean; pts: { t: number; x: number }[]; pos: number } | null = null;
        let dernierIdx = 0;
        let dernierTemps = 0;
        let apresGeste = 0;
        const geo = () => {
            const a = el.children[n] as HTMLElement | undefined;
            const b = el.children[n * 2] as HTMLElement | undefined;
            if (!a || !b) return null;
            const periode = b.offsetLeft - a.offsetLeft;
            const c0 = a.offsetLeft + a.offsetWidth / 2 - el.clientWidth / 2;
            return { periode, c0, pas: periode / n };
        };
        const poser = (x: number, G: { periode: number; c0: number }) => {
            const m = (((x - G.c0) % G.periode) + G.periode) % G.periode;
            el.scrollLeft = G.c0 + m;
        };
        const indexDe = (x: number, G: { c0: number; pas: number }) => {
            const j = Math.round((x - G.c0) / G.pas);
            return ((j % n) + n) % n;
        };
        const suivreIndex = (x: number, G: { c0: number; pas: number }, force = false) => {
            const now = performance.now();
            const i = indexDe(x, G);
            if (i === dernierIdx) return;
            if (!force && now - dernierTemps < 90) return;
            dernierIdx = i; dernierTemps = now;
            setIndex(i);
        };
        const finRoue = (x: number, G: { periode: number; c0: number; pas: number }) => {
            const i = indexDe(x, G);
            roue.current = true;
            defilementAuto.current = true;
            poser(x, G);
            slotPrecedent.current = n + i;
            userScrolling.current = false;
            setIndex(i);
            roue.current = false;
            relacher();
        };
        const lancer = (x: number, vit: number, G: { periode: number; c0: number; pas: number }) => {
            // vit : px/ms dans le sens du défilement. L'élan seul donnerait vit × τ de course.
            // Course proportionnelle à la vitesse, et PLUS que proportionnelle au-delà d'un geste
            // normal : un doigt qui effleure fait avancer d'une ou deux affiches, un coup sec lance
            // la roue pour plusieurs tours.
            const TAU = 520;
            const fort = Math.max(0, Math.abs(vit) - 0.8);
            const brut = x + vit * TAU * (1 + 0.8 * fort + 0.25 * fort * fort);
            const j = Math.round((brut - G.c0) / G.pas);
            let cible = G.c0 + j * G.pas;
            // Un geste franc va toujours AU MOINS jusqu'à l'affiche suivante, dans son sens.
            if (Math.abs(vit) > 0.25 && Math.sign(cible - x) !== Math.sign(vit)) cible = G.c0 + Math.round((x - G.c0) / G.pas + Math.sign(vit)) * G.pas;
            const dist = cible - x;
            if (Math.abs(dist) < 0.5) { finRoue(cible, G); return; }
            // Quartique : la vitesse initiale vaut 4 × dist / durée ; on cale la durée sur celle du doigt.
            const duree = Math.min(5500, Math.max(380, Math.abs(vit) > 0.05 ? (4 * Math.abs(dist)) / Math.abs(vit) : 380));
            const t0 = performance.now();
            roue.current = true;
            userScrolling.current = true;
            const pas = (now: number) => {
                const k = Math.min(1, (now - t0) / duree);
                const e = 1 - Math.pow(1 - k, 4);
                const xx = x + dist * e;
                defilementAuto.current = true;
                poser(xx, G);
                if (k < 1) { suivreIndex(xx, G); roueRaf = requestAnimationFrame(pas); }
                else finRoue(cible, G);
            };
            roueRaf = requestAnimationFrame(pas);
        };

        const tactile = (e: PointerEvent) => e.pointerType !== 'mouse';
        const surBas = (e: PointerEvent) => {
            if (!tactile(e) || n < 2) return;
            const G = geo();
            if (!G) return;
            // En pleine course : le doigt l'arrête là où elle est (la position virtuelle est relue).
            const enCourse = roue.current;
            cancelAnimationFrame(roueRaf);
            if (!enCourse) cancelAnimationFrame(animFrame.current);
            g = { x0: el.scrollLeft, px: e.clientX, id: e.pointerId, actif: false, pts: [{ t: e.timeStamp, x: e.clientX }], pos: el.scrollLeft };
            if (enCourse) { g.actif = true; roue.current = true; userScrolling.current = true; try { el.setPointerCapture(e.pointerId); } catch { /* noop */ } }
        };
        const surBouge = (e: PointerEvent) => {
            if (!g || e.pointerId !== g.id) return;
            const G = geo();
            if (!G) return;
            const dx = e.clientX - g.px;
            if (!g.actif) {
                if (Math.abs(dx) < 7) return;
                g.actif = true;
                roue.current = true;
                userScrolling.current = true;
                clearTimeout(settleTimer.current);
                try { el.setPointerCapture(e.pointerId); } catch { /* noop */ }
                g.px = e.clientX; g.x0 = g.pos;      // le seuil franchi ne compte pas comme du chemin
                dernierIdx = indexDe(g.pos, G);
            }
            g.pos = g.x0 - (e.clientX - g.px);
            g.pts.push({ t: e.timeStamp, x: e.clientX });
            while (g.pts.length > 2 && e.timeStamp - g.pts[0].t > 110) g.pts.shift();
            defilementAuto.current = true;
            poser(g.pos, G);
            suivreIndex(g.pos, G);
        };
        const surHaut = (e: PointerEvent) => {
            if (!g || e.pointerId !== g.id) return;
            const s = g; g = null;
            if (!s.actif) return;
            const G = geo();
            try { el.releasePointerCapture(e.pointerId); } catch { /* noop */ }
            if (!G) { roue.current = false; return; }
            const a = s.pts[0], b = s.pts[s.pts.length - 1];
            const dt = b.t - a.t;
            // Doigt immobile avant de lever : pas d'élan.
            const reste = e.timeStamp - b.t;
            const vit = dt > 8 && reste < 90 ? -(b.x - a.x) / dt : 0;
            // Un clic fantôme suit parfois le relâcher : on l'écarte.
            apresGeste = performance.now();
            lancer(s.pos, vit, G);
        };
        const surClic = (e: MouseEvent) => {
            if (performance.now() - apresGeste < 350) { e.stopPropagation(); e.preventDefault(); }
        };
        el.addEventListener('pointerdown', surBas, { passive: true });
        el.addEventListener('pointermove', surBouge, { passive: true });
        el.addEventListener('pointerup', surHaut, { passive: true });
        el.addEventListener('pointercancel', surHaut, { passive: true });
        el.addEventListener('click', surClic, true);

        el.addEventListener('scroll', onScroll, { passive: true });
        el.addEventListener('touchstart', surToucher, { passive: true });
        el.addEventListener('pointerdown', surToucher, { passive: true });
        return () => {
            el.removeEventListener('pointerdown', surBas);
            el.removeEventListener('pointermove', surBouge);
            el.removeEventListener('pointerup', surHaut);
            el.removeEventListener('pointercancel', surHaut);
            el.removeEventListener('click', surClic, true);
            cancelAnimationFrame(roueRaf);
            roue.current = false;
            el.removeEventListener('scroll', onScroll);
            el.removeEventListener('touchstart', surToucher);
            el.removeEventListener('pointerdown', surToucher);
            cancelAnimationFrame(raf);
            cancelAnimationFrame(animFrame.current);
            clearTimeout(settleTimer.current);
        };
    }, [recipes.length]);

    // L'index change autrement que par le doigt (rotation, chevrons, fin de
    // vidéo, appui sur une voisine) : l'affiche active vient au centre.
    useEffect(() => {
        // Premier rendu : posé sur la copie du milieu sans animation, sinon la
        // bande traverse l'écran au chargement.
        if (!didInit.current) {
            if (!pagerRef.current?.children[activeSlot]) return;
            didInit.current = true;
            slotPrecedent.current = activeSlot;
            centrer(activeSlot, true);
            return;
        }
        if (userScrolling.current) return;      // le doigt a la main

        /*
         * Bouclage : de la dernière recette à la première (ou l'inverse aux
         * chevrons). L'affiche active est toujours prise dans la copie du
         * milieu, donc passer de la dernière à la première ramenait la bande au
         * DÉBUT de cette copie — elle rembobinait toute la série en un éclair.
         * On saute d'abord, sans animation, sur l'affiche jumelle de la copie
         * voisine ; la nouvelle affiche est alors juste à côté, et l'on n'anime
         * qu'un pas, comme pour n'importe quelle autre recette.
         */
        const el = pagerRef.current;
        const n = recipes.length;
        const avant = slotPrecedent.current;
        slotPrecedent.current = activeSlot;
        if (el && n > 1 && avant >= 0) {
            const versPremiere = avant === n * 2 - 1 && activeSlot === n;
            const versDerniere = avant === n && activeSlot === n * 2 - 1;
            const jumelle = versPremiere ? n - 1 : versDerniere ? n * 2 : -1;
            const from = el.children[avant] as HTMLElement | undefined;
            const to = jumelle >= 0 ? (el.children[jumelle] as HTMLElement | undefined) : undefined;
            if (from && to) {
                cancelAnimationFrame(animFrame.current);
                defilementAuto.current = true;
                el.scrollLeft += to.offsetLeft - from.offsetLeft;
            }
        }
        centrer(activeSlot);
    }, [activeSlot]);

    // La bande change de taille (rotation de l'écran, barre Safari qui se replie) :
    // l'affiche active est recentrée d'un coup, sinon elle reste décalée.
    const activeSlotRef = useRef(activeSlot);
    activeSlotRef.current = activeSlot;
    useEffect(() => {
        const el = pagerRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(() => {
            if (!didInit.current || userScrolling.current) return;
            centrer(activeSlotRef.current, true);
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, [recipes.length]);

    /*
     * Rotation auto toutes les 3 s. Le doigt reprend toujours la main : on met en
     * pause dès qu'on touche le héros, et on relance 6 s après le dernier geste.
     *
     * Elle s'arrête aussi quand une fiche ou un calque recouvre l'accueil. Le
     * garde-fou `scrollY > 240` n'y suffisait pas : à l'ouverture d'une fiche, le
     * corps est figé et le défilement retombe à zéro. Le héros continuait donc de
     * changer d'affiche derrière la fiche — relevé sur l'appareil, une vingtaine
     * d'animations d'opacité et de transformation pendant quelques balayages,
     * dont beaucoup interrompues en cours de route.
     */
    useEffect(() => {
        const el = pagerRef.current;
        if (!el || recipes.length < 2) return;
        let paused = false;
        let resume: ReturnType<typeof setTimeout>;
        const pause = () => {
            paused = true;
            clearTimeout(resume);
            resume = setTimeout(() => { paused = false; }, 6000);
        };
        el.addEventListener('pointerdown', pause, { passive: true });
        el.addEventListener('touchstart', pause, { passive: true });

        const id = setInterval(() => {
            // Ni quand l'onglet est en arrière-plan, ni quand le héros a quitté l'écran,
            // ni pendant la vidéo : on ne coupe pas une lecture en cours.
            if (paused || playingRef.current || document.hidden || window.scrollY > 240) return;
            if (calqueOuvert.current) return;
            setIndex((i) => (i + 1) % recipes.length);
        }, 3000);

        return () => {
            clearInterval(id);
            clearTimeout(resume);
            el.removeEventListener('pointerdown', pause);
            el.removeEventListener('touchstart', pause);
        };
    }, [recipes.length]);

    const current = recipes[Math.min(index, recipes.length - 1)];

    // Changer de recette rend toujours la photo. Plus de lecture automatique :
    // la vidéo n'est lancée que par un appui sur l'affiche active.
    const currentVid = current ? tiktokId(current) : null;
    useEffect(() => {
        setPlaying(false);
        setVideoOn(false);
    }, [currentVid]);

    // Le lecteur TikTok parle : c'est qu'il joue (et non qu'il réclame un
    // consentement). On révèle la vidéo à ce moment-là, et seulement là.
    useEffect(() => {
        if (!playing) return;
        const onMessage = (e: MessageEvent) => {
            const sig = tiktokSignal(e);
            if (sig === 'play') { setVideoOn(true); tiktokPlayed(); }
            else if (sig === 'error') { tiktokFailed(); setPlaying(false); }
        };
        window.addEventListener('message', onMessage);
        // Silence au bout de 6 s = bandeau de cookies ou lecture refusée :
        // on retire le lecteur et la photo reprend la main, sans clignotement.
        const giveUp = setTimeout(() => setPlaying((p) => {
            if (!videoOn) tiktokFailed();
            return videoOn ? p : false;
        }), 6000);
        return () => { window.removeEventListener('message', onMessage); clearTimeout(giveUp); };
    }, [playing, videoOn]);

    // La vidéo va jusqu'au BOUT, et c'est sa fin qui fait tourner le héros.
    // Avant, la rotation de 3 s était simplement suspendue pendant la lecture et
    // plus rien ne la relançait : le héros restait bloqué sur la même recette.
    //
    // Le lecteur TikTok annonce sa position et sa durée (`onCurrentTime`) aux
    // changements d'état. On arme donc un minuteur sur le temps restant. Filet de
    // sécurité : s'il ne dit jamais sa durée, on passe quand même au bout de 25 s
    // — le carrousel ne doit JAMAIS se figer.
    useEffect(() => {
        if (!playing || !videoOn || recipes.length < 2) return;
        const nextCard = () => setIndex((i) => (i + 1) % recipes.length);
        let atEnd: ReturnType<typeof setTimeout>;
        let heardDuration = false;

        const onMessage = (e: MessageEvent) => {
            const d = e.data;
            if (!d || typeof d !== 'object' || !d['x-tiktok-player']) return;
            if (d.type !== 'onCurrentTime' || !d.value) return;
            const { currentTime = 0, duration = 0 } = d.value as { currentTime?: number; duration?: number };
            if (!duration) return;
            heardDuration = true;
            const left = Math.max(0.6, duration - currentTime);
            clearTimeout(atEnd);
            atEnd = setTimeout(nextCard, (left + 0.35) * 1000);
        };

        window.addEventListener('message', onMessage);
        const safety = setTimeout(() => { if (!heardDuration) nextCard(); }, 25000);
        return () => {
            window.removeEventListener('message', onMessage);
            clearTimeout(atEnd);
            clearTimeout(safety);
        };
    }, [playing, videoOn, recipes.length]);

    /** Chevrons du héros : une recette en avant ou en arrière, en boucle. */
    const step = (dir: 1 | -1) => {
        haptic(8);
        setIndex((i) => (i + dir + recipes.length) % recipes.length);
    };

    /*
     * Hauteur du héros = hauteur VISIBLE de l'écran. `100svh` peut être plus court
     * que l'écran (sur iPhone installé, il perd la zone de la barre d'état) : le
     * héros s'arrêtait alors ~60 px trop haut, le texte flottait loin de la
     * barre du bas et le début de la feuille de contenu passait derrière elle.
     * On lit la hauteur d'un élément fixe de 100 % — celle que voit la barre du
     * bas — et on ne la remet à jour que si la LARGEUR change (rotation), pas
     * quand la barre d'adresse de Safari se replie.
     */
    const [hauteurFixe, setHauteurFixe] = useState<number | null>(null);
    useEffect(() => {
        const sonde = document.createElement('div');
        sonde.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100%;visibility:hidden;pointer-events:none';
        document.body.appendChild(sonde);
        let largeur = window.innerWidth;
        const mesurer = () => setHauteurFixe(sonde.offsetHeight || null);
        const surTaille = () => {
            if (window.innerWidth === largeur) return;
            largeur = window.innerWidth;
            mesurer();
        };
        mesurer();
        window.addEventListener('resize', surTaille);
        window.addEventListener('orientationchange', surTaille);
        return () => {
            window.removeEventListener('resize', surTaille);
            window.removeEventListener('orientationchange', surTaille);
            sonde.remove();
        };
    }, []);

    // Couleur de la photo à l'affiche, publiée pour le volet qui monte par-dessus
    // (--tv-amb, voir .sheet) : le héros et le volet parlent de la même recette.
    const ambiance = useAmbianceImage(current?.image);
    useEffect(() => {
        const racine = document.documentElement;
        if (ambiance) racine.style.setProperty('--tv-amb', ambiance.accent);
        return () => { racine.style.removeProperty('--tv-amb'); };
    }, [ambiance]);

    if (!current) return null;

    return (
        <div
            className={styles.heroSticky}
            style={hauteurFixe ? ({ '--hero-h': `${hauteurFixe}px` } as React.CSSProperties) : undefined}
        >
            {/* Fond : la photo de l'affiche active, noyée de flou. Ce n'est plus
                elle qu'on balaye — c'est la galerie, en dessous. */}
            <motion.div className={styles.heroLayer} style={{ scale: heroScale, y: heroY }}>
                <img
                    key={current.id}
                    src={current.image}
                    alt=""
                    className={styles.heroBackdropImg}
                    decoding="async"
                    draggable={false}
                />
                <div className={styles.heroBackdropVeil} />
            </motion.div>

            <motion.div className={styles.heroVeil} style={{ opacity: veil }} />

            {/* Chevrons « Apple TV+ » : discrets, sur les côtés, pour passer aux
                autres recettes sans attendre la rotation ni balayer. */}
            {recipes.length > 1 && (
                <motion.div style={{ opacity: contentOpacity }}>
                    <button className={`${styles.heroNav} ${styles.heroNavPrev}`} aria-label="Recette précédente" onClick={() => step(-1)}>
                        <svg viewBox="0 0 8 14" fill="none" aria-hidden>
                            <path d="M7 1L1 7l6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </button>
                    <button className={`${styles.heroNav} ${styles.heroNavNext}`} aria-label="Recette suivante" onClick={() => step(1)}>
                        <svg viewBox="0 0 8 14" fill="none" aria-hidden>
                            <path d="M1 1l6 6-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </button>
                </motion.div>
            )}

            {/* Signature de marque : disparaît vite au scroll pour laisser la place au feed. */}
            <motion.div className={styles.brand} style={{ opacity: brandOpacity, y: brandY }}>
                <div className={styles.brandKicker}>Les recettes</div>
                <div className={styles.brandRow}>
                    <span className={styles.brandWord}>Magiques</span>
                    <span className={styles.brandCount}>{mockRecipes.filter((r) => r.category !== 'restaurant').length} recettes</span>
                </div>
                <div className={styles.brandRule} />
            </motion.div>

            {/* Volet de navigation : pendant du bouton compte, à gauche. */}
            <motion.button
                className={styles.heroMenuBtn}
                style={{ opacity: brandOpacity }}
                aria-label="Ouvrir le menu"
                onClick={onMenu}
            >
                <svg viewBox="0 0 24 24" fill="none">
                    <path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h11" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                </svg>
            </motion.button>

            {/* Le compte visible a rejoint le menu (à droite du titre). On garde ici
                une instance INVISIBLE mais montée : c'est elle qui porte le panneau
                de connexion quand un cœur déconnecté émet `magic-open-auth` (le menu
                est fermé à ce moment-là, donc son AuthButton ne répondrait pas). */}
            <div className={styles.heroAuthGhost} aria-hidden>
                <AuthButton />
            </div>

            {/* Galerie d'affiches, comme sur ordinateur : celle du milieu est
                active — plus grande, nette. Elle ne montre que sa photo ; un
                appui lance sa vidéo. Un doigt fait défiler la bande. */}
            <motion.div className={styles.heroContent} style={{ y: contentY, opacity: contentOpacity }}>
                <div className={styles.heroTrack} ref={pagerRef}>
                    {loop.map((r, i) => {
                        const real = i % recipes.length;
                        const on = i === activeSlot;
                        const ghost = i < recipes.length || i >= recipes.length * 2;
                        return (
                            <button
                                key={`${r.id}-${i}`}
                                className={`${styles.heroPoster} ${on ? styles.heroPosterOn : ''}`}
                                /*
                                 * Affiche voisine : on l'amène au centre.
                                 * Affiche active : elle lance SA vidéo, et un second
                                 * appui rend la photo. La fiche s'ouvre par le titre
                                 * ou par « Voir la recette », juste en dessous — le
                                 * visuel appartient à la vidéo, comme partout ailleurs.
                                 */
                                onClick={(ev) => {
                                    haptic(8);
                                    if (!on) { setIndex(real); return; }
                                    // Origine visuelle : la fiche se déploie depuis CETTE affiche.
                                    const b = (ev.currentTarget as HTMLElement).getBoundingClientRect();
                                    origineAffiche = { x: b.left, y: b.top, w: b.width, h: b.height };
                                    onOpen(recipes, real);
                                }}
                                aria-label={
                                    !on ? label(r) : `Voir ${label(r)}`
                                }
                                aria-current={on || undefined}
                                aria-hidden={ghost || undefined}
                                tabIndex={ghost ? -1 : 0}
                            >
                                <img
                                    src={r.image}
                                    alt=""
                                    className={styles.heroPosterImg}
                                    loading={real === 0 ? 'eager' : 'lazy'}
                                    decoding="async"
                                    draggable={false}
                                />
                                {on && playing && currentVid && (
                                    <iframe
                                        className={`${styles.heroShotVideo} ${videoOn ? styles.heroShotVideoOn : ''}`}
                                        // Interface TikTok coupée, SAUF le bouton du son : c'est
                                        // le seul qui puisse vraiment le rendre (voir la note plus
                                        // haut). Le cadre reste une image qui s'anime.
                                        src={`https://www.tiktok.com/player/v1/${currentVid}?autoplay=1&muted=1&controls=0&progress_bar=0&play_button=0&volume_control=1&fullscreen_button=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0`}
                                        allow="autoplay; encrypted-media"
                                        title={label(r)}
                                    />
                                )}
                                <div className={styles.heroPosterVeil} aria-hidden />
                            </button>
                        );
                    })}
                </div>

                {/* Le texte désigne l'affiche active : il se substitue en fondu. */}
                {/* Emplacement à hauteur FIXE (téléphone) : les affiches prennent la
                    place restante, elle ne doit donc dépendre ni de la longueur du
                    titre, ni du nombre de hashtags, ni du fondu entre deux textes. */}
                <div className={styles.heroInfoSlot}>
                <AnimatePresence mode="wait">
                    <motion.div
                        key={current.id}
                        className={styles.heroInfo}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
                    >
                        {/* Mot par mot : l'inclinaison porte sur chaque mot, jamais
                            sur le bloc — sinon les lignes s'escaladent vers la
                            droite et la première lettre sort de la colonne. */}
                        <h1
                            className={`${styles.heroTitleSplit} ${styles.heroTitleLien} ${label(current).length > 30 ? styles.heroTitleLong : ''}`}
                            role="link"
                            onClick={() => { haptic(8); onOpen(recipes, index); }}
                        >
                            {label(current).split(/\s+/).filter(Boolean).map((w, n, all) => (
                                <Fragment key={`${w}-${n}`}>
                                    <span className={styles.heroTitleWord}>{w}</span>
                                    {n < all.length - 1 ? ' ' : ''}
                                </Fragment>
                            ))}
                        </h1>

                        <div className={styles.heroMetaSplit}>
                            <span>{catLabel(current)}</span>
                            {timeLabel(current) && (
                                <>
                                    <span className={styles.heroDot}>·</span>
                                    <span>{timeLabel(current)}</span>
                                </>
                            )}
                            <span className={styles.heroDot}>·</span>
                            <span>{(() => {
                                const d = timingOf(current).difficulty;
                                return d === 'facile' ? 'Facile' : d === 'moyen' ? 'Moyen' : 'Difficile';
                            })()}</span>
                            <span className={styles.heroDot}>·</span>
                            <span>{current.servings || 4} pers.</span>
                        </div>

                        <div className={styles.heroActionsSplit}>
                            {/* Les hashtags remplacent « Voir la recette » : la photo ouvre
                                déjà la fiche, eux ouvrent la catégorie entière. */}
                            <div className={styles.heroTagsSplit}>
                                {tagsSpeciaux(current, (current.tags || []).filter((t: string) => !TAGS_PAYS.has(t.toLowerCase()))).slice(0, 2).map((t: string) => (
                                    <button key={t} className={styles.heroTagChip} onClick={() => { haptic(8); ouvrirTag(t); }}>
                                        #{t.toUpperCase()}
                                    </button>
                                ))}
                            </div>
                            <FavoriteButton
                                recipeId={String(current.id)}
                                imageUrl={current.image}
                                alwaysShow
                                grosCoeur
                                className={styles.heroFavSplit}
                            />
                        </div>
                    </motion.div>
                </AnimatePresence>
                </div>
            </motion.div>

        </div>
    );
}

// ── Page ───────────────────────────────────────────────────────────────────

export default function TVHome() {
    // Révélation des rangées au défilement (voir src/lib/scrollReveal.ts).
    useEffect(() => startScrollReveal(), []);

    const stats = useRatingStats();
    /*
     * La vue « tout afficher ». `classement` : c'est le Top, qui se trie par
     * note ou par date de la dernière note — les autres collections gardent
     * leur ordre.
     */
    const [all, setAll] = useState<{ title: string; recipes: Recipe[]; classement?: boolean } | null>(null);
    /** Sous-filtre de la grille Pâtisseries : « Les bases », « Entremets », « Gâteaux ». */
    const [sousType, setSousType] = useState<'bases' | 'entremets' | 'gateaux' | 'tartes' | 'biscuits' | null>(null);
    const [triTop, setTriTop] = useState<'note' | 'date'>('note');
    const [sheet, setSheet] = useState<{ recipes: Recipe[]; index: number; fleches?: boolean; origine?: OrigineAffiche | null } | null>(null);
    const [menu, setMenu] = useState<{ recipe: Recipe; coll?: Coll } | null>(null);
    // Recette à caser dans la semaine (volet « Ajouter au planificateur »).
    const [planFor, setPlanFor] = useState<Recipe | null>(null);
    const [navOpen, setNavOpen] = useState(false);
    /*
     * Sur le héros, la poignée du volet est masquée. Centrée sur le bord gauche,
     * elle tombait pile sur la flèche « recette précédente » et sur l'affiche
     * voisine du carrousel — deux commandes empilées au même endroit. Le héros a
     * déjà son bouton menu en haut à gauche ; la poignée revient quand ce bouton
     * s'est effacé (même seuil de 140 px que la signature).
     */
    const [surHeros, setSurHeros] = useState(true);
    useEffect(() => {
        let raf = 0;
        const lire = () => {
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(() => setSurHeros(window.scrollY < 140));
        };
        lire();
        window.addEventListener('scroll', lire, { passive: true });
        return () => { window.removeEventListener('scroll', lire); cancelAnimationFrame(raf); };
    }, []);
    const [tasteOpen, setTasteOpen] = useState(false);
    const [shareCard, setShareCard] = useState<{ recipe: Recipe; category?: { label: string; tag: string; count: number } } | null>(null);
    // Proposition d'onboarding « goûts » UNE fois, et seulement en PWA installée
    // (vrai contexte « app ») — jamais forcé sur une visite web classique.
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone;
        if (standalone && !localStorage.getItem('taste-onboarded')) {
            const t = setTimeout(() => setTasteOpen(true), 1200);
            return () => clearTimeout(t);
        }
    }, []);
    // Ouverture du menu par glissement gauche→droite depuis une bande à gauche.
    // On laisse les ~22 premiers px au geste « retour » natif d'iOS.
    // Le volet SUIT le doigt pendant le geste (`navPeek`) : on voit ce qu'on tire.
    const [navPeek, setNavPeek] = useState(0);
    const navTouch = useRef<{ x: number; y: number } | null>(null);
    const navPulling = useRef(false);
    const panelW = () => Math.min(window.innerWidth * 0.84, 330);

    const onPageTouchStart = (e: React.TouchEvent) => {
        const t = e.touches[0];
        navTouch.current = { x: t.clientX, y: t.clientY };
        navPulling.current = false;
    };
    const onPageTouchMove = (e: React.TouchEvent) => {
        const s = navTouch.current;
        if (!s || navOpen) return;
        const t = e.touches[0];
        const dx = t.clientX - s.x, dy = t.clientY - s.y;
        // Le geste ne devient « ouverture du volet » que s'il part de la bande
        // de gauche ET s'il est franchement horizontal : sinon c'est un
        // défilement vertical, qu'on laisse tranquille.
        if (!navPulling.current) {
            if (s.x <= 22 || s.x >= 64) return;
            if (dx < 12 || Math.abs(dy) > Math.abs(dx)) return;
            navPulling.current = true;
        }
        setNavPeek(Math.max(0, Math.min(1, dx / panelW())));
    };
    const onPageTouchEnd = (e: React.TouchEvent) => {
        const s = navTouch.current; navTouch.current = null;
        const pulling = navPulling.current; navPulling.current = false;
        if (!s || navOpen) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - s.x, dy = t.clientY - s.y;
        setNavPeek(0);
        if (pulling ? dx > panelW() * 0.32 : (s.x > 22 && s.x < 64 && dx > 55 && Math.abs(dy) < 40)) {
            haptic(10); setNavOpen(true);
        }
    };
    useFittedCards();
    const [filters, setFilters] = useState<string[]>([]);
    const [navQuery, setNavQuery] = useState('');
    const [searchOpen, setSearchOpen] = useState(false);
    /*
     * Recherche amorcée par un lien extérieur (« /?q=… », « /?ingredients=… »,
     * « /?italien=1 ») : la recherche s'ouvre déjà remplie. Liens partagés,
     * newsletters, sites partenaires — tous visent l'accueil.
     */
    const [seed, setSeed] = useState<{ q: string; ing: string; italien: boolean } | null>(null);
    const [tutoOpen, setTutoOpen] = useState(false);
    const [mesRecettesOpen, setMesRecettesOpen] = useState(false);
    /*
     * Les recettes tirées de vidéos par la personne connectée. Elles ne sont
     * PAS dans le catalogue (compilé au build) : on va les chercher à
     * l'exécution. La rangée n'apparaît que s'il y en a — un titre au-dessus
     * du vide n'apprend rien à personne.
     */
    const [mesVideos, setMesVideos] = useState<Recipe[]>([]);
    const [laterIds, setLaterIds] = useState<string[]>([]);
    const [favIds, setFavIds] = useState<string[]>([]);

    // « Reprendre la cuisine » : recettes réellement EN COURS (étapes entamées,
    // pas terminées). Recalculé quand une étape est cochée et au retour sur l'onglet.
    const [inProgress, setInProgress] = useState<{ recipe: Recipe; pct: number }[]>([]);
    useEffect(() => {
        const load = () => setInProgress(inProgressRecipes(mockRecipes));
        load();
        window.addEventListener(PROGRESS_EVENT, load);
        window.addEventListener('focus', load);
        return () => { window.removeEventListener(PROGRESS_EVENT, load); window.removeEventListener('focus', load); };
    }, []);

    // « Pour toi » : recommandations déduites en silence des favoris / vues / cuisinées.
    const [forYou, setForYou] = useState<Recipe[]>([]);
    useEffect(() => {
        // Vrai quand la rangée est à l'écran : en dessous de quatre recettes, on
        // ne l'affiche pas (voir le rendu), et il n'y a donc rien à bousculer.
        let affichee = false;
        const calculer = () => {
            const liste = (personalizedRecipes(mockRecipes) as Recipe[]).filter(pourAdultes);
            affichee = liste.length >= 4;
            setForYou(liste);
        };
        calculer();
        /*
         * La rangée ne se réordonne JAMAIS sous les yeux du lecteur.
         *
         * Ouvrir une recette l'inscrit dans l'historique, et l'historique nourrit
         * ces recommandations : la rangée se recalculait donc dans la demi-seconde
         * qui précédait l'ouverture de la fiche. Les cartes changeaient de place
         * sous le doigt — on voyait la photo et le titre se substituer — avant que
         * la bonne recette ne s'ouvre. Un favori ou une étape cochée produisaient
         * le même sursaut.
         *
         * On note donc qu'il y a du neuf, et on ne l'applique qu'au retour dans
         * l'application. Les recommandations restent stables le temps d'une visite,
         * et changent entre deux — c'est aussi ce qu'on attend d'elles.
         */
        let enAttente = false;
        const appliquer = () => { enAttente = false; calculer(); };
        const marquer = () => {
            enAttente = true;
            // Rangée pas encore à l'écran — première visite, premiers favoris :
            // rien à déplacer sous les yeux, elle peut apparaître tout de suite.
            if (!affichee) appliquer();
        };
        const rafraichir = () => { if (enAttente && !document.hidden) appliquer(); };
        const evts = ['tv-seen-change', 'magic-favorite-change', PROGRESS_EVENT];
        evts.forEach((e) => window.addEventListener(e, marquer));
        window.addEventListener('focus', rafraichir);
        document.addEventListener('visibilitychange', rafraichir);
        return () => {
            evts.forEach((e) => window.removeEventListener(e, marquer));
            window.removeEventListener('focus', rafraichir);
            document.removeEventListener('visibilitychange', rafraichir);
        };
    }, []);

    // Listes locales : « à faire plus tard » et cache des favoris, tenues à jour
    // par les events déjà émis par l'app (favoris) et par le nôtre.
    useEffect(() => {
        const sync = () => {
            setLaterIds(readIds(LATER_KEY));
            setFavIds(readIds('favorites'));
        };
        sync();
        window.addEventListener('tv-later-change', sync);
        window.addEventListener('magic-favorite-change', sync);
        window.addEventListener('storage', sync);
        return () => {
            window.removeEventListener('tv-later-change', sync);
            window.removeEventListener('magic-favorite-change', sync);
            window.removeEventListener('storage', sync);
        };
    }, []);

    // La loupe de la barre du bas ouvre désormais directement la recherche
    // « Apple TV+ » (TVSpotlight branché dans BottomNav) : plus besoin d'intercepter.

    // Un calque plein écran est ouvert (recherche, fiche recette, menu d'appui
    // long) → on masque la barre du bas (BottomNav prod). Sinon son dock
    // (Accueil/loupe) reste tappable par-dessus ou à travers le calque selon le
    // contexte d'empilement, et ses boutons se comportent mal.
    //
    // La grille « tout afficher » (entrer dans une catégorie depuis l'accueil)
    // fait EXCEPTION : c'est un écran de navigation, pas un calque modal, et y
    // perdre les menus était le même piège que la recherche — il fallait deviner
    // qu'on en sortait par le chevron. Elle se dessine sous la barre (z-index) et
    // se réserve sa hauteur en bas de grille.
    const overlayOpen = searchOpen || tutoOpen || mesRecettesOpen || !!sheet || !!menu || !!planFor;
    // La rotation du héros doit s'arrêter quand un calque le recouvre ; elle
    // tourne dans un intervalle, qui ne verrait pas passer un état.
    calqueOuvert.current = overlayOpen;
    useEffect(() => {
        const bar = document.getElementById('bottom-nav');
        if (!bar) return;
        // La fiche recette garde la barre du bas : on y passe d'un onglet à
        // l'autre (Accueil, planificateur, courses) sans la fermer d'abord.
        const masquer = overlayOpen && !sheet;
        bar.style.display = masquer ? 'none' : '';
        return () => { bar.style.display = ''; };
    }, [overlayOpen, sheet]);

    /*
     * Étapes, ingrédients et embeds vidéo ne servent qu'une fois une fiche
     * ouverte : on les récupère quand le navigateur n'a plus rien d'urgent à
     * faire, donc après l'affichage des rangées, et bien avant le premier appui.
     */
    useEffect(() => {
        // Après le chargement complet et quelques secondes de calme : l'accueil
        // doit être servi et utilisable avant que ces 340 ko ne partent.
        const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
        const lancer = () => {
            if (w.requestIdleCallback) w.requestIdleCallback(() => { void chargerVideos(); }, { timeout: 4000 });
            else setTimeout(() => { void chargerVideos(); }, 1200);
        };
        if (document.readyState === 'complete') { const t = setTimeout(lancer, 3000); return () => clearTimeout(t); }
        const onLoad = () => { setTimeout(lancer, 3000); };
        window.addEventListener('load', onLoad, { once: true });
        return () => window.removeEventListener('load', onLoad);
    }, []);

    // L'accueil est monté : on retire l'écran d'attente HTML (voir layout.tsx).
    useEffect(() => { retirerEcranAttente(); }, []);

    const openMenu = useCallback((recipe: Recipe, coll?: Coll) => setMenu({ recipe, coll }), []);

    /*
     * La barre du bas restant visible sur la grille d'une catégorie, ses onglets
     * doivent la refermer : sinon elle demeurait par-dessus l'écran d'arrivée —
     * et « Accueil », qui ne change pas d'adresse, n'aurait rien fait du tout.
     * BottomNav annonce chaque appui d'onglet par cet événement.
     */
    useEffect(() => {
        const fermer = () => setAll(null);
        window.addEventListener('magic-close-sheet', fermer);
        return () => window.removeEventListener('magic-close-sheet', fermer);
    }, []);

    // Le balayage « retour » ferme le calque du dessus au lieu de quitter /tv.
    useBackToClose(!!all, () => setAll(null));
    useBackToClose(!!sheet, () => setSheet(null));
    useBackToClose(!!menu, () => setMenu(null));
    useBackToClose(!!planFor, () => setPlanFor(null));
    useBackToClose(navOpen, () => setNavOpen(false), true);
    useBackToClose(searchOpen, () => setSearchOpen(false));
    useBackToClose(tutoOpen, () => setTutoOpen(false));
    useBackToClose(mesRecettesOpen, () => setMesRecettesOpen(false));
    useEffect(() => {
        // Au montage, et au retour de l'écran d'import : une recette qui vient
        // d'arriver doit se voir sans recharger la page.
        if (mesRecettesOpen) return;
        let vivant = true;
        listerMesRecettes().then((liste) => {
            if (!vivant) return;
            setMesVideos(liste.map(versFiche).filter(Boolean) as unknown as Recipe[]);
        });
        return () => { vivant = false; };
    }, [mesRecettesOpen]);

    const toggleFilter = useCallback((token: string) => {
        setFilters((prev) => (prev.includes(token) ? prev.filter((t) => t !== token) : [...prev, token]));
    }, []);

    /**
     * Résultat des filtres cochés : OU à l'intérieur d'un groupe (Desserts OU
     * Glaces), ET entre groupes (dessert ET espagnol ET express).
     */
    const filterResults = useMemo(() => {
        const q = norm(navQuery.trim());
        if (!filters.length && !q) return [];
        const byGroup: Record<string, string[]> = {};
        filters.forEach((t) => {
            const [g, v] = [t.slice(0, 1), t.slice(2)];
            (byGroup[g] ||= []).push(v);
        });
        // Une catégorie cochée désactive les garde-fous de catégorie des thèmes.
        const hasCategory = !!byGroup['c']?.length;
        // Recette de bébé : seulement si on la cherche — le filtre « Pour les
        // bébés » coché, ou un mot tapé. Cocher « Plats » ne doit pas servir
        // une purée « dès 6 mois ».
        const bebeDemande = filters.includes('t:bebe') || !!q;
        return mockRecipes.filter((r) => {
            if (!r.image) return false;
            if (!bebeDemande && estRecetteBebe(r)) return false;
            // Recherche texte : titre, catégorie ou tag (combiné ET avec les filtres).
            if (q) {
                const hit = norm(label(r)).includes(q)
                    || norm(catLabel(r)).includes(q)
                    || (r.tags || []).some((t) => norm(t).includes(q));
                if (!hit) return false;
            }
            return Object.entries(byGroup).every(([g, values]) =>
                values.some((v) => {
                    if (g !== 'c') return matchesTag(r, v, { ignoreCategoryGuards: hasCategory });
                    // Catégorie : « accompagnements » n'existe que comme tag WordPress.
                    const tags = (r.tags || []).map((t) => t.toLowerCase());
                    if (v === 'accompagnements') return tags.includes('accompagnement') || tags.includes('accompagnements');
                    return (r.category || '').toLowerCase() === v;
                })
            );
        });
    }, [filters, navQuery]);

    /** Intitulé de la sélection : « Recherche · Desserts · Espagne ». */
    const filterTitle = useMemo(() => {
        const all = [...CATEGORY_OPTIONS, ...SOUS_TYPE_OPTIONS, ...TREND_OPTIONS, ...COUNTRY_OPTIONS];
        const parts = filters.map((t) => all.find((o) => o.token === t)?.label).filter(Boolean) as string[];
        const q = navQuery.trim();
        if (q) parts.unshift(`« ${q} »`);
        return parts.join(' · ') || 'Résultats';
    }, [filters, navQuery]);

    const openAll = useCallback((title: string, recipes: Recipe[], opts?: { classement?: boolean }) => {
        setTriTop('note');
        setSousType(null);
        setAll({ title, recipes, classement: !!opts?.classement });
    }, []);

    // Lien de thème partagé (/?tag=…) : la grille du thème s'ouvre à l'arrivée,
    // puis l'URL est nettoyée. Les liens déjà envoyés utilisent tantôt le tag
    // interne (« dolce-vita »), tantôt le libellé WordPress (« Italie ») : on
    // accepte les deux, sinon un lien partagé depuis l'ordinateur tombait sur
    // l'accueil sans explication.
    useEffect(() => {
        let raw: string | null = null;
        try { raw = new URLSearchParams(window.location.search).get('tag'); } catch { return; }
        if (!raw) return;
        const low = raw.toLowerCase();
        const theme = THEMES.find((t) => t.tag.toLowerCase() === low)
            || THEMES.find((t) => t.title.toLowerCase() === low);
        const list = mockRecipes.filter((r) => r.image && matchesTag(r, theme?.tag || raw!));
        if (list.length) openAll(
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
    }, [openAll]);

    /*
     * Sélection partagée depuis la recherche (/?selection=12,48,7&titre=…) :
     * la grille s'ouvre avec EXACTEMENT ces recettes, dans cet ordre.
     */
    useEffect(() => {
        let sp: URLSearchParams;
        try { sp = new URLSearchParams(window.location.search); } catch { return; }
        const brut = sp.get('selection');
        if (!brut) return;
        const parId = new Map(mockRecipes.map((r) => [String(r.id), r]));
        const list = brut.split(',').map((id) => parId.get(id.trim())).filter(Boolean) as Recipe[];
        if (list.length) openAll((sp.get('titre') || '').trim().slice(0, 80) || 'Sélection partagée', list);
        try {
            const u = new URL(window.location.href);
            u.searchParams.delete('selection');
            u.searchParams.delete('titre');
            window.history.replaceState({}, '', u.pathname + u.search + u.hash);
        } catch { /* noop */ }
    }, [openAll]);

    // Hashtag cliqué (fiche, affiche du héros) : même grille que /?tag=…, sans recharger.
    useEffect(() => {
        const ouvrir = (e: Event) => {
            const d = (e as CustomEvent<OuvrirTagDetail>).detail;
            if (!d?.tag) return;
            const low = d.tag.toLowerCase();
            const theme = THEMES.find((t) => t.tag.toLowerCase() === low)
                || THEMES.find((t) => t.title.toLowerCase() === low);
            const list = mockRecipes.filter((r) => r.image && matchesTag(r, theme?.tag || d.tag));
            // L'accueil répond TOUJOURS : sans réponse, ouvrirTag recharge tout le site
            // sur /?tag=…, qui retrouve la même liste vide.
            d.pris = true;
            if (!list.length) {
                window.dispatchEvent(new CustomEvent('magic-toast-notify', { detail: `Aucune recette pour #${d.tag}` }));
                return;
            }
            setSheet(null);
            setSearchOpen(false);
            openAll(theme?.title || d.tag.charAt(0).toUpperCase() + d.tag.slice(1), list);
        };
        window.addEventListener(OUVRIR_TAG, ouvrir);
        return () => window.removeEventListener(OUVRIR_TAG, ouvrir);
    }, [openAll]);

    /*
     * Lien de recherche externe : /?q=parmesan, /?ingredients=parmesan,pesto
     * (+ &italien=1 pour rester en cuisine italienne). On ouvre la recherche
     * pré-remplie, puis on nettoie l'URL.
     */
    useEffect(() => {
        let sp: URLSearchParams;
        try { sp = new URLSearchParams(window.location.search); } catch { return; }
        const q = (sp.get('q') || '').trim();
        const ing = (sp.get('ingredients') || '').trim();
        if (!q && !ing) return;
        setSeed({ q, ing, italien: sp.get('italien') === '1' });
        setSearchOpen(true);
        try {
            const u = new URL(window.location.href);
            // `pastalya` : marqueur de provenance d'un partenaire, retiré comme le reste.
            ['q', 'ingredients', 'italien', 'pastalya'].forEach((k) => u.searchParams.delete(k));
            window.history.replaceState({}, '', u.pathname + u.search + u.hash);
        } catch { /* noop */ }
    }, []);

    // Pool restreint à l'Italie quand le lien le demande.
    const seedFilter = useMemo(
        () => (seed?.italien ? (r: Recipe) => (r.tags || []).some((t: string) => /italie|dolce/i.test(t)) : undefined),
        [seed?.italien]
    );

    // Ouvre la fiche ET ses voisines de la même rangée : swipe horizontal dans le
    // sheet pour parcourir la catégorie sans revenir à l'accueil.
    /*
     * D'où s'ouvre la fiche ? De la PHOTO touchée — carte d'une rangée, d'une
     * catégorie (« Tout afficher »), d'un résultat de recherche ou affiche du
     * héros. On relève son cadre au toucher ; `openSheet` le lit aussitôt.
     */
    useEffect(() => {
        const releve = (e: Event) => {
            // On remonte du point touché jusqu'à la CARTE : le premier ancêtre qui contient
            // une photo (≤ 3, sinon on est dans une liste entière et on s'arrête).
            let el = e.target as HTMLElement | null;
            let img: HTMLImageElement | null = null;
            for (let i = 0; i < 7 && el; i++, el = el.parentElement) {
                const imgs = el.querySelectorAll('img');
                if (imgs.length === 0) continue;
                if (imgs.length <= 3) img = imgs[0];
                break;
            }
            if (!img) return;
            const b = img.getBoundingClientRect();
            if (b.width < 40 || b.height < 40) return;
            origineAffiche = { x: b.left, y: b.top, w: b.width, h: b.height };
            window.setTimeout(() => { origineAffiche = null; }, 700);
        };
        document.addEventListener('click', releve, true);
        return () => document.removeEventListener('click', releve, true);
    }, []);

    const openSheet = useCallback<OpenSheet>((list, index) => {
        // Toute recette consultée alimente « Reprendre la cuisine ».
        const opened = list[index];
        if (opened) pushSeen(String(opened.id));
        const start = Math.max(0, Math.min(index - Math.floor(SHEET_WINDOW / 2), Math.max(0, list.length - SHEET_WINDOW)));
        /*
         * La fiche attend des étapes, des ingrédients et un embed vidéo. Ces
         * trois-là vivent dans des modules chargés à part — ils ne servent
         * qu'ici et pèsent les trois quarts du catalogue — et on les recolle au
         * moment d'ouvrir. S'ils ne sont pas encore arrivés (ouverture dans la
         * première seconde), la fiche s'affiche et se complète juste après.
         */
        const origine = origineAffiche;
        origineAffiche = null;
        setSheet({ recipes: list.slice(start, start + SHEET_WINDOW).map(completer), index: index - start, fleches: list.length > 1, origine });
        if (!detailsPrets()) {
            chargerVideos().then(() => {
                setSheet((ouvert) => (ouvert ? { ...ouvert, recipes: ouvert.recipes.map(completer) } : ouvert));
            });
        }
    }, []);

    /*
     * Fiche ouverte depuis la RECHERCHE : toute la sélection, sans fenêtre de
     * 24 — la fiche affiche « 3 / 42 » au lieu des points quand elle est longue
     * — et des flèches visibles pour passer d'une recette à l'autre.
     */
    const openSelection = useCallback<OpenSheet>((list, index) => {
        const opened = list[index];
        if (opened) pushSeen(String(opened.id));
        const origine = origineAffiche;
        origineAffiche = null;
        setSheet({ recipes: list.map(completer), index, fleches: list.length > 1, origine });
        if (!detailsPrets()) {
            chargerVideos().then(() => {
                setSheet((ouvert) => (ouvert ? { ...ouvert, recipes: ouvert.recipes.map(completer) } : ouvert));
            });
        }
    }, []);

    const byCat = useMemo(() => {
        const g: Record<string, Recipe[]> = {};
        mockRecipes.forEach((r) => {
            // Recettes salées mal rangées en pâtisserie → exclues de la vue.
            if (isSavoryMiscat(r)) return;
            // Une recette de bébé n'appartient qu'à « Pour les bébés ».
            if (estRecetteBebe(r)) return;
            const tags = (r.tags || []).map((t) => t.toLowerCase());
            // Comme sur l'accueil actuel : « accompagnement » prime sur la catégorie
            // WordPress, où ces recettes sont rangées dans « plats ».
            const cat = tags.some((t) => t === 'accompagnement' || t === 'accompagnements')
                ? 'accompagnements'
                : (r.category || 'autres').toLowerCase();
            (g[cat] ||= []).push(r);
        });
        return g;
    }, []);

    // Le héros : les 6 dernières recettes PUBLIÉES. On trie explicitement par
    // identifiant décroissant — l'ordre de `mockData` suit la date de dernière
    // MODIFICATION, si bien qu'une vieille recette retouchée remontait en tête.
    const heroRecipes = useMemo(
        () => mockRecipes
            .filter((r) => r.category !== 'restaurant' && r.image && pourAdultes(r))
            .slice()
            .sort((a, b) => parseInt(String(b.id), 10) - parseInt(String(a.id), 10))
            .slice(0, 6),
        []
    );

    const newest = useMemo(
        () => mockRecipes.filter((r) => r.category !== 'restaurant' && pourAdultes(r)).slice(0, 20),
        []
    );

    /*
     * Les mieux notées : TOUTES les recettes notées par les membres qui
     * atteignent au moins 3,5/5, de la mieux notée à la moins bien notée (à
     * égalité, la plus notée d'abord). L'accueil n'en montre que les dix
     * premières, chiffre en tête ; la page « tout voir » les montre toutes,
     * triables par note ou par date de la dernière note.
     *
     * Tant que moins de trois recettes sont notées, on retombe sur les votes
     * — une rangée « Top » de deux cartes ferait pauvre.
     */
    const top = useMemo(() => {
        const rated = stats
            ? mockRecipes
                  .filter(pourAdultes)
                  .map((r) => ({ r, s: stats.get(String(r.id)) }))
                  .filter((x) => x.s && x.s.count > 0 && x.s.avg >= NOTE_MIN_MIEUX_NOTEES)
                  .sort((a, b) => b.s!.avg - a.s!.avg || b.s!.count - a.s!.count)
                  .map((x) => x.r)
            : [];
        if (rated.length >= 3) return rated;
        return mockRecipes.filter(pourAdultes).sort((a, b) => (b.votes || 0) - (a.votes || 0)).slice(0, 10);
    }, [stats]);

    /*
     * Ce qu'affiche la vue « tout afficher ». Pour le Top : « Par note » garde
     * l'ordre du classement ; « Par date » met en tête la recette notée le
     * plus récemment.
     */
    const allListe = useMemo(() => {
        if (!all) return [];
        const choisi = sousType ? all.recipes.filter(TYPES_PATISSERIE[sousType].test) : all.recipes;
        if (!all.classement || triTop === 'note' || !stats) return choisi;
        const quand = (r: Recipe) => stats.get(String(r.id))?.last || 0;
        return [...choisi].sort((a, b) => quand(b) - quand(a));
    }, [all, triTop, stats, sousType]);

    /** La grille « Pâtisseries » (et elle seule) propose ses sous-types. */
    const sousTypes = useMemo(() => {
        if (!all || all.classement || !/p[âa]tisserie/i.test(all.title)) return [];
        const patisserie = all.recipes.filter((r) => r.category === 'patisserie').length;
        if (!patisserie || patisserie < all.recipes.length * 0.6) return [];
        return (Object.keys(TYPES_PATISSERIE) as Array<keyof typeof TYPES_PATISSERIE>)
            .map((k) => ({ k, label: TYPES_PATISSERIE[k].label, n: all.recipes.filter(TYPES_PATISSERIE[k].test).length }))
            .filter((t) => t.n > 0);
    }, [all]);

    /** Le titre suit le sous-type choisi : « Pâtisseries » → « Biscuits ». */
    const titreAffiche = sousType && all ? TYPES_PATISSERIE[sousType].label : (all?.title ?? '');

    /** Sous-titre d'une carte du Top : l'avis ou la date, selon le tri. */
    const sousTitreTop = (r: Recipe) => {
        const st = stats?.get(String(r.id));
        if (!st) return catLabel(r);
        const info = triTop === 'date' && st.last
            ? `notée le ${dateCourte(st.last)}`
            : `${st.count} avis`;
        return [catLabel(r), info].join(' · ');
    };

    // Rangée « Reprendre la cuisine » = recettes en cours (source réelle).
    const resume = useMemo(() => inProgress.map((x) => x.recipe), [inProgress]);
    const progressMap = useMemo(() => {
        const m: Record<string, number> = {};
        inProgress.forEach((x) => { m[String(x.recipe.id)] = x.pct; });
        return m;
    }, [inProgress]);

    const laterRecipes = useMemo(
        () => laterIds
            .map((id) => mockRecipes.find((r) => String(r.id) === id)
                // Une recette tirée d'une vidéo n'est pas dans le catalogue :
                // sans ce second regard, « À faire plus tard » l'oubliait.
                || mesVideos.find((r) => String(r.id) === id))
            .filter(Boolean) as Recipe[],
        [laterIds, mesVideos]
    );

    // Croix → coche sur les cartes : ajoute/retire de « À faire plus tard »,
    // avec un petit message central « Ajouté » / « Supprimé » (1,5 s).
    const isLater = useCallback((id: string) => laterIds.includes(id), [laterIds]);
    const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [toast, setToast] = useState<{ text: string } | null>(null);
    const flash = useCallback((text: string) => {
        setToast({ text });
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), 1500);
    }, []);
    const handleToggleLater = useCallback((r: Recipe) => {
        flash(toggleLater(String(r.id)) ? 'Ajouté' : 'Supprimé');
    }, [flash]);
    /*
     * « Marquer comme visionné » a quitté le menu des cartes.
     *
     * Le bouton n'affichait rien : il ajoutait seulement la recette à
     * l'historique, qui pèse pour 1 dans les recommandations « Pour toi »
     * (contre 3 pour un favori). Un intitulé qui promet un suivi visible et ne
     * montre rien vaut moins que pas de bouton. Le signal continue d'être
     * enregistré tout seul à l'ouverture d'une fiche : rien n'est perdu.
     */

    // Partage (feuille native ou copie).
    const shareLink = useCallback(async (url: string, title: string) => {
        try {
            if (navigator.share) await navigator.share({ title, url });
            else { await navigator.clipboard.writeText(url); flash('Lien copié'); }
        } catch { /* annulé */ }
    }, [flash]);

    // Thématiques : plus de tuiles illustrées — chaque thème devient une rangée de
    // vraies recettes. Un seul balayage de mockRecipes par thème, mémorisé.
    const themeRows = useMemo(() => {
        // Format par défaut : alternance, pour que le feed ne devienne pas monotone.
        const VARIANTS: CardVariant[] = ['poster', 'wide', 'square', 'medium'];
        // Réglages explicites, thème par thème.
        const FIXED: Record<string, CardVariant> = {
            astuces: 'small',   // fiches courtes : petites vignettes
            airfryer: 'wide',   // thème mis en avant
        };
        // Ordre alphabétique français (accents et casse ignorés) sur le libellé affiché.
        const sorted = [...THEMES].sort((a, b) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' }));
        return sorted.map((theme, i) => ({
            title: theme.title,
            tag: theme.tag,
            // Les restaurants ont leur propre rangée en bas : on les sort des thèmes.
            recipes: mockRecipes.filter((r) => r.category !== 'restaurant' && r.image && matchesTag(r, theme.tag)),
            // Alternance des formats : le feed ne doit jamais devenir monotone.
            variant: FIXED[theme.tag] ?? VARIANTS[i % VARIANTS.length],
        })).filter((row) => row.recipes.length >= minimumRangee(row.tag));
    }, []);

    return (
        <NotesCtx.Provider value={stats}>
        <div className={styles.page} onTouchStart={onPageTouchStart} onTouchMove={onPageTouchMove} onTouchEnd={onPageTouchEnd}>
            <Hero recipes={heroRecipes} onOpen={openSheet} onMenu={() => setNavOpen(true)} />

            <EdgeHandle
                hidden={navOpen || surHeros}
                onOpen={() => setNavOpen(true)}
                onPeek={setNavPeek}
            />

            <NavDrawer
                open={navOpen}
                peek={navPeek}
                onClose={() => setNavOpen(false)}
                selected={filters}
                onToggle={toggleFilter}
                onClear={() => { setFilters([]); setNavQuery(''); }}
                onApply={() => {
                    // La sélection a servi : on ouvre les résultats (la liste est
                    // déjà figée dans `openAll`) PUIS on vide le menu. Sans ça, on
                    // rouvrait le volet plus tard sur des cases encore cochées,
                    // sans rapport avec ce qu'on voulait chercher ce jour-là.
                    setNavOpen(false);
                    openAll(filterTitle, filterResults);
                    setFilters([]);
                    setNavQuery('');
                }}
                onSearch={() => setSearchOpen(true)}
                onTutorial={() => setTutoOpen(true)}
                onMesRecettes={() => setMesRecettesOpen(true)}
                onTaste={() => setTasteOpen(true)}
                resultCount={filterResults.length}
                query={navQuery}
                onQuery={setNavQuery}
            />

            <div className={styles.sheet}>
                <div className={styles.grabber} />

                <TopTenRow title={titreTop(top.length)} recipes={top} onSeeAll={(t, list) => openAll(t, list, { classement: true })} onOpen={openSheet} onLongPress={openMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                {resume.length > 0 && (
                    <Row
                        title="Reprendre la cuisine"
                        recipes={resume}
                        variant="wide"
                        withProgress
                        progressMap={progressMap}
                        subtitleMode="time"
                        onSeeAll={openAll}
                        onOpen={openSheet}
                        onLongPress={openMenu}
                        isLater={isLater}
                        onToggleLater={handleToggleLater}
                    />
                )}
                {laterRecipes.length > 0 && (
                    <Row
                        title="À faire plus tard"
                        recipes={laterRecipes}
                        variant="wide"
                        subtitleMode="time"
                        onSeeAll={openAll}
                        onOpen={openSheet}
                        onLongPress={openMenu}
                        isLater={isLater}
                        onToggleLater={handleToggleLater}
                    />
                )}
                {forYou.length >= 4 && (
                    <Row
                        title="Pour toi"
                        recipes={forYou}
                        variant="poster"
                        onSeeAll={openAll}
                        onOpen={openSheet}
                        onLongPress={openMenu}
                        isLater={isLater}
                        onToggleLater={handleToggleLater}
                    />
                )}
                {mesVideos.length > 0 && (
                    <Row
                        title="Mes vidéos"
                        recipes={mesVideos}
                        variant="medium"
                        subtitleMode="time"
                        onSeeAll={openAll}
                        onOpen={openSheet}
                        onLongPress={openMenu}
                    />
                )}
                <Row title="Nouveautés" recipes={newest} variant="medium" subtitleMode="time" onSeeAll={openAll} onOpen={openSheet} onLongPress={openMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                <Row title="Apéritifs" recipes={byCat['aperitifs'] || []} variant="square" onSeeAll={openAll} onOpen={openSheet} onLongPress={openMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                <Row title="Entrées" recipes={byCat['entrees'] || []} variant="poster" onSeeAll={openAll} onOpen={openSheet} onLongPress={openMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                <Row title="Plats" recipes={byCat['plats'] || []} variant="wide" overlayTitle onSeeAll={openAll} onOpen={openSheet} onLongPress={openMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                <Row title="Accompagnements" recipes={byCat['accompagnements'] || []} variant="square" onSeeAll={openAll} onOpen={openSheet} onLongPress={openMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                <Row title="Desserts" recipes={byCat['desserts'] || []} variant="hugeCard" showcase onSeeAll={openAll} onOpen={openSheet} onLongPress={openMenu} isLater={isLater} onToggleLater={handleToggleLater} />
                <Row title="Pâtisseries" recipes={byCat['patisserie'] || []} variant="medium" subtitleMode="time" onSeeAll={openAll} onOpen={openSheet} onLongPress={openMenu} isLater={isLater} onToggleLater={handleToggleLater} />

                {/* Thématiques : même langage visuel que le reste, plus de tuiles à part. */}
                {themeRows.map((row) => (
                    <Row
                        key={row.title}
                        title={row.title}
                        recipes={row.recipes}
                        variant={row.variant}
                        shareTag={row.tag}
                        subtitleMode={row.variant === 'wide' || row.variant === 'medium' ? 'time' : undefined}
                        onSeeAll={openAll}
                        onOpen={openSheet}
                        onLongPress={openMenu}
                        isLater={isLater}
                        onToggleLater={handleToggleLater}
                    />
                ))}

                {/* Grandes pancartes : la rangée finale du feed. */}
                <Row
                    title="Comme au resto"
                    recipes={byCat['restaurant'] || []}
                    variant="hugeCard"
                    overlayTitle
                    onSeeAll={openAll}
                    onOpen={openSheet}
                    onLongPress={openMenu}
                />

                {/* Fin du feed : mentions légales, contact, statut des vidéos. */}
                <SiteFooter />
            </div>

            <AnimatePresence>
                {all && (
                    <motion.div
                        className={styles.allSheet}
                        initial={{ opacity: 0, y: 40 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 40 }}
                        transition={{ duration: 0.35, ease: [0.32, 0.72, 0, 1] }}
                    >
                        <div className={styles.allHead}>
                            <button className={styles.allBack} onClick={() => setAll(null)}>‹</button>
                            <AnimatePresence mode="wait" initial={false}>
                                <motion.h2
                                    key={titreAffiche}
                                    className={styles.allTitle}
                                    initial={{ opacity: 0, y: 10, filter: 'blur(5px)' }}
                                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                                    exit={{ opacity: 0, y: -10, filter: 'blur(5px)' }}
                                    transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
                                >
                                    {titreAffiche}
                                </motion.h2>
                            </AnimatePresence>
                            {/* Combien de recettes : la question vient toujours. */}
                            <span className={styles.allCount}>
                                {allListe.length} recette{allListe.length > 1 ? 's' : ''}
                            </span>
                        </div>
                        {sousTypes.length > 0 && (
                            <div className={styles.sousTypes} role="tablist" aria-label="Type de pâtisserie">
                                {([{ k: null, label: 'Tout' }, ...sousTypes] as Array<{ k: 'bases' | 'entremets' | 'gateaux' | 'tartes' | 'biscuits' | null; label: string }>).map((t) => {
                                    const actif = sousType === t.k;
                                    return (
                                        <motion.button
                                            key={t.label}
                                            role="tab"
                                            aria-selected={actif}
                                            className={`${styles.sousType} ${actif ? styles.sousTypeOn : ''}`}
                                            whileTap={{ scale: 0.94 }}
                                            onClick={() => { haptic(8); setSousType(t.k); }}
                                        >
                                            {actif && (
                                                <motion.span
                                                    layoutId="fondSousType"
                                                    className={styles.sousTypeFond}
                                                    transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                                                />
                                            )}
                                            <span className={styles.sousTypeLabel}>{t.label}</span>
                                        </motion.button>
                                    );
                                })}
                            </div>
                        )}
                        {/* Le Top se trie : par note (le classement) ou par date
                            de la dernière note. Pas de chiffre sur les photos
                            ici — le rang n'a de sens que dans l'ordre des notes. */}
                        {all.classement && (
                            <div className={styles.allTri} role="tablist" aria-label="Trier">
                                {([['note', 'Par note'], ['date', 'Notées récemment']] as const).map(([v, lib]) => (
                                    <button
                                        key={v}
                                        role="tab"
                                        aria-selected={triTop === v}
                                        className={`${styles.allTriBtn} ${triTop === v ? styles.allTriOn : ''}`}
                                        onClick={() => { haptic(8); setTriTop(v); }}
                                    >
                                        {lib}
                                    </button>
                                ))}
                            </div>
                        )}
                        <motion.div
                            key={sousType ?? 'tout'}
                            className={styles.allGrid}
                            initial={{ opacity: 0, y: 16 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.32, ease: [0.32, 0.72, 0, 1] }}
                        >
                            {allListe.map((r, i) => (
                                <CollectionCard
                                    key={r.id}
                                    recipe={r}
                                    subtitle={all.classement ? sousTitreTop(r) : [catLabel(r), timeLabel(r)].filter(Boolean).join(' · ')}
                                    later={isLater(String(r.id))}
                                    onToggleLater={handleToggleLater}
                                    onOpen={() => openSheet(allListe, i)}
                                    onLongPress={() => openMenu(r, collOf(all.title, all.recipes))}
                                />
                            ))}
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Message central « Ajouté » / « Supprimé », façon Apple TV+ (1,5 s). */}
            <AnimatePresence>
                {toast && (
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
                )}
            </AnimatePresence>

            {/* Appui long sur une carte → actions rapides (façon « appui fort » iOS). */}
            <AnimatePresence>
                {menu && (
                    <motion.div
                        className={styles.menuBackdrop}
                        onClick={() => setMenu(null)}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.2 }}
                    >
                        <motion.div
                            className={styles.menuCard}
                            onClick={(e) => e.stopPropagation()}
                            initial={{ scale: 0.88, opacity: 0, y: 10 }}
                            animate={{ scale: 1, opacity: 1, y: 0 }}
                            exit={{ scale: 0.92, opacity: 0 }}
                            transition={RESSORT_STANDARD}
                        >
                            <img className={styles.menuPreview} src={menu.recipe.image} alt="" draggable={false} />
                            <div className={styles.menuTitle}>{label(menu.recipe)}</div>
                            <div className={styles.menuActions}>
                                {(() => {
                                    const r = menu.recipe;
                                    // Une recette de bébé n'a qu'une catégorie : la sienne.
                                    const bebe = estRecetteBebe(r);
                                    const cat = bebe ? 'bebe' : (r.category || '').toLowerCase();
                                    const catName = bebe ? 'Pour les bébés' : catLabel(r);
                                    // Sans contexte (rangée « Nouveautés », favoris…),
                                    // on retombe sur la catégorie de la recette.
                                    // Sans contexte de rangée, la collection est la
                                    // catégorie de la recette — nommée au pluriel.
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
                                    const fav = favIds.includes(String(r.id));
                                    const lat = laterIds.includes(String(r.id));
                                    const MI = ({ d }: { d: string }) => (
                                        <svg className={styles.menuIcon} viewBox="0 0 24 24" fill="none" aria-hidden><path d={d} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                    );
                                    return (
                                        <>
                                            <button className={styles.menuAction} onClick={() => { haptic(8); setMenu(null); openSheet([r], 0); }}>
                                                <MI d="M8 5v14l11-7z" /><span>Voir la recette</span>
                                            </button>
                                            {(() => {
                                                // Une recette qui n'entre dans aucun créneau (restaurant,
                                                // sauce…) n'a rien à faire dans le planificateur : on ne
                                                // propose pas une porte qui ne mène nulle part.
                                                if (!planifiable(r)) return null;
                                                return (
                                                    <button className={styles.menuAction} onClick={() => { haptic(8); const rr = r; setMenu(null); setPlanFor(rr); }}>
                                                        <MI d="M8 3v3M16 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM12 12v5M9.5 14.5h5" /><span>Planifier</span>
                                                    </button>
                                                );
                                            })()}
                                            <button className={`${styles.menuAction} ${fav ? styles.menuDanger : ''}`} onClick={() => { haptic(12); setMenu(null); toggleFavorite(String(r.id)); }}>
                                                <MI d="M20.8 6.6a4.6 4.6 0 0 0-6.5 0L12 8.9 9.7 6.6a4.6 4.6 0 1 0-6.5 6.5l1 1L12 21l7.8-6.9 1-1a4.6 4.6 0 0 0 0-6.5z" /><span>{fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}</span>
                                            </button>
                                            <button className={styles.menuAction} onClick={() => { haptic(8); setMenu(null); openAll(catName, bebe ? memeCat.filter((x) => x.image) : (byCat[cat] || []).length ? byCat[cat] : mockRecipes.filter((x) => (x.category || '').toLowerCase() === cat && x.image)); }}>
                                                <MI d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8h.01M11 12h1v4h1" /><span>Accéder à {catName}</span>
                                            </button>
                                            {/*
                                              * Partager suppose une page publique. Une recette tirée
                                              * d'une vidéo n'appartient qu'à son auteur et n'en a pas :
                                              * le lien partagé ne mènerait nulle part. On ne propose
                                              * donc pas une porte qui ne s'ouvre pas.
                                              */}
                                            {!(r as any).perso && (
                                                <>
                                                    <button className={styles.menuAction} onClick={() => { haptic(8); const rr = r; setMenu(null); setShareCard({ recipe: rr, category: coll }); }}>
                                                        <MI d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13" /><span>Partager « {coll.label} »</span>
                                                    </button>
                                                    {/* Une seule entrée : la carte image porte déjà le lien,
                                                        le titre et le QR code. */}
                                                    <button className={styles.menuAction} onClick={() => { haptic(8); const rr = r; setMenu(null); setShareCard({ recipe: rr }); }}>
                                                        <MI d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13" /><span>Partager la recette</span>
                                                    </button>
                                                </>
                                            )}
                                            <button className={`${styles.menuAction} ${lat ? styles.menuDanger : ''}`} onClick={() => { haptic(12); setMenu(null); handleToggleLater(r); }}>
                                                {lat ? <MI d="M5 12h14" /> : <MI d="M12 5v14M5 12h14" />}<span>{lat ? 'Retirer de la liste' : 'À faire plus tard'}</span>
                                            </button>
                                            {(r as any).perso && (
                                                <button
                                                    className={`${styles.menuAction} ${styles.menuDanger}`}
                                                    onClick={async () => {
                                                        haptic(12);
                                                        const id = String(r.id);
                                                        setMenu(null);
                                                        // L'écran répond tout de suite ; la base suit.
                                                        setMesVideos((liste) => liste.filter((x) => String(x.id) !== id));
                                                        await oublierRecette(id);
                                                    }}
                                                >
                                                    <MI d="M4 7h16M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7M6.5 7l.9 12.1A1.5 1.5 0 0 0 8.9 20.5h6.2a1.5 1.5 0 0 0 1.5-1.4L17.5 7" />
                                                    <span>Retirer de mes vidéos</span>
                                                </button>
                                            )}
                                            {resume.some((x) => String(x.id) === String(r.id)) && (
                                                <button className={`${styles.menuAction} ${styles.menuDanger}`} onClick={() => { haptic(8); setMenu(null); clearProgress(String(r.id)); }}>
                                                    <MI d="M5 12h14" /><span>Retirer de « Reprendre la cuisine »</span>
                                                </button>
                                            )}
                                        </>
                                    );
                                })()}
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Ajouter au planificateur : la semaine s'affiche, on touche le créneau. */}
            {planFor && (
                <PlanPicker recipe={planFor} open={true} onClose={() => setPlanFor(null)} />
            )}

            {/* Fiche recette : swipe horizontal d'une recette à l'autre dans la rangée. */}
            {sheet && (
                <RecipeSheet
                    recipe={sheet.recipes[sheet.index]}
                    isOpen={true}
                    allRecipes={sheet.recipes}
                    recipeIndex={sheet.index}
                    fleches={!!sheet.fleches}
                    origine={sheet.origine ?? null}
                    onClose={() => setSheet(null)}
                />
            )}

            <TVSpotlight
                open={searchOpen}
                retainOnSelect
                suspended={!!sheet}
                onClose={() => setSearchOpen(false)}
                onRecipeSelect={(r, list, index) => openSelection(list && typeof index === 'number' ? list : [r], typeof index === 'number' ? index : 0)}
                initialQuery={seed?.q}
                initialIngredients={seed?.ing}
                filter={seedFilter}
            />

            <Tip id="accueil" bureau={false} />
            <InstallInvite />
            {tutoOpen && <TutorialCinema mobile onClose={() => setTutoOpen(false)} />}
            {mesRecettesOpen && <MesRecettes onClose={() => setMesRecettesOpen(false)} />}
            <ProfilHote />
            {tasteOpen && <TasteOnboarding onClose={() => setTasteOpen(false)} />}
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
