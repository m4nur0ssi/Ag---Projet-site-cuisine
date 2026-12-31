'use client';

import { allerAEtape } from '@/lib/allerEtape';
import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import styles from './BottomNav.module.css';
import dynamic from 'next/dynamic';
import Portal from '../Portal';
import { ouvrirClavier } from '@/lib/clavier';
import { useKeyboardVisible } from '@/mobile/lib/useKeyboardVisible';
import { prechargerRecherche, prechargerRechercheAuRepos } from '@/lib/prechargeRecherche';
// Recherche « Apple TV+ » (la même que le menu), en remplacement de l'ancien
// SpotlightSearch : la loupe de la barre du bas ouvre désormais ce panneau stylé.
const TVSpotlight = dynamic(() => import('@/mobile/screens/tv/TVSpotlight'), { ssr: false });
/*
 * Le catalogue ALLÉGÉ, pas le complet.
 *
 * `mockData` pèse 1,5 Mo de JavaScript à analyser ; ce module-ci en fait 0,5 et
 * porte tout ce qu'une carte demande. Les trois quarts manquants — étapes,
 * ingrédients, HTML d'embed — ne servent qu'une fois une fiche ouverte, et
 * c'est la feuille qui va les chercher elle-même.
 *
 * Ce composant est monté à CHAQUE page : importer le catalogue entier ici
 * annulait l'allègement de l'accueil, qui téléchargeait alors les deux.
 */
import { homeRecipes as mockRecipes } from '@/mobile/data/home-recipes';
import { useTimer } from '@/mobile/components/Timer/TimerContext';
import { decodeHtml } from '@/mobile/lib/utils';
import { supabase } from '@/mobile/lib/supabase';
import { countConsolidatedLines } from '@/mobile/lib/ingredients';

const RecipeSheet = dynamic(() => import('@/mobile/components/RecipeSheet/RecipeSheet'), { ssr: false });

// Icons 
const StorefrontIcon = () => (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
);

/* Icônes propres à « Ma cave » : ajouter, l'étagère, les bouteilles bues. */
const PlusIcon = () => (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
        <path d="M12 5v14M5 12h14" />
    </svg>
);
const GlassIcon = () => (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 22h8M12 15v7M5 3h14l-1 6a6 6 0 0 1-12 0z" />
        <path d="M5.6 8h12.8" strokeWidth="3" />
    </svg>
);
const GlassCheckIcon = () => (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 22h8M12 15v7M5 3h14l-1 6a6 6 0 0 1-12 0z" />
        <path d="M9.5 11.2l1.8 1.8 3.4-3.6" />
    </svg>
);

/*
 * Le cœur suit la règle de la barre — seule l'icône de l'onglet actif s'allume —
 * et il s'allume en blanc plein, comme les autres onglets. Éteint,
 * il est gris comme ses voisins, qu'il y ait des favoris ou non.
 */
const HeartIcon = ({ isActive }: { isActive?: boolean }) => (
    <svg width="24" height="24" viewBox="0 0 24 24" fill={isActive ? "#ffffff" : "none"} stroke={isActive ? "#ffffff" : "currentColor"} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
    </svg>
);

const SearchIcon = () => (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
    </svg>
);

const BasketIcon = () => (
    <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="9" cy="21" r="1" />
        <circle cx="20" cy="21" r="1" />
        <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
    </svg>
);

const CalendarIcon = () => (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
        <line x1="16" y1="2" x2="16" y2="6" />
        <line x1="8" y1="2" x2="8" y2="6" />
        <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
);

export default function BottomNav() {
    const keyboardVisible = useKeyboardVisible();
    const pathname = usePathname();
    const router = useRouter();
    const [stats, setStats] = useState({ shopping: 0, favorites: 0 });
    const [isLoggedIn, setIsLoggedIn] = useState(false);
    const [mounted, setMounted] = useState(false);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [voiceSearch, setVoiceSearch] = useState(false);
    const searchLpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const searchLpFired = useRef(false);
    /*
     * Le porte-clavier vit maintenant dans `@/lib/clavier` : le menu et le
     * planificateur ouvrent la même recherche et avaient besoin du même geste.
     * Il garde le clavier levé le temps que le panneau se monte, et le vrai
     * champ le lui reprend (`clavierRepris`) dès qu'il apparaît.
     */
    const [activeIndex, setActiveIndex] = useState(0);
    const [isDragging, setIsDragging] = useState(false);
    const pointerStartX = useRef<number | null>(null);
    const DRAG_THRESHOLD = 8;
    const [isMiniMode, setIsMiniMode] = useState(false);
    const [forceMiniMode, setForceMiniMode] = useState(false);
    const prevPathnameRef = useRef(pathname);
    const forceMiniTimerRef = useRef<NodeJS.Timeout | null>(null);
    const [lastViewed, setLastViewed] = useState<any>(null);
    const [isSheetOpen, setIsSheetOpen] = useState(false);
    // Sélection de la recherche d'où vient la fiche : on la parcourt aux flèches.
    const [sheetList, setSheetList] = useState<{ recipes: any[]; index: number } | null>(null);

    /**
     * Dans « Ma cave », la pastille du milieu ne sert à rien : elle propose la
     * dernière RECETTE vue, hors sujet quand on range ses bouteilles. Elle
     * devient « Ajouter un vin » et ouvre directement le viseur — le geste
     * qu'on vient faire ici neuf fois sur dix.
     */
    const inCave = pathname === '/ma-cave';
    /*
     * Planificateur : barre repliée, la dernière recette cède sa place aux trois actions
     * du bas de page (Composer, Effacer, Liste de courses).  Elles ne sont plus dans la page : seulement ici.
     */
    const inPlanner = pathname === '/tv-planner';
    /*
     * Liste de courses (téléphone) : même barre que le planificateur — Ajouter, Vider, Planificateur
     * au centre, accueil et loupe en bulles séparées. La page dit si elle veut cette barre (pas sur
     * ordinateur) et combien d'articles barrés peuvent partir.
     */
    const [coursesBarre, setCoursesBarre] = useState(false);
    const [coursesNb, setCoursesNb] = useState(0);
    const inCourses = pathname === '/tv-courses' && coursesBarre;
    const inActions = inPlanner || inCourses;
    const [planPlanne, setPlanPlanne] = useState(true);
    const [showTimerMode, setShowTimerMode] = useState(false);
    const [isTimerExpanded, setIsTimerExpanded] = useState(false);
    const { activeTimer, timers, stopTimer } = useTimer();
    const dockRef = useRef<HTMLDivElement>(null);
    const autoCloseTimerRef = useRef<NodeJS.Timeout | null>(null);

    /*
     * Préchargement des routes de la barre — mais PAS pendant le démarrage.
     *
     * L'intention est bonne : toucher « Favoris » doit ouvrir tout de suite.
     * Sauf que ce préchargement partait à la seconde où la barre se montait, et
     * `/favorites` tire à lui seul le catalogue complet — 267 ko compressés,
     * 1,5 Mo à analyser — en concurrence directe avec l'accueil qu'on est en
     * train d'attendre. On payait l'écran suivant avant d'avoir fini le premier.
     *
     * On attend donc que le navigateur n'ait plus rien d'urgent. La navigation
     * reste préchargée, elle l'est juste une seconde plus tard.
     */
    useEffect(() => {
        /*
         * Plus de préchargement au démarrage. Le navigateur est inactif dès
         * quelques centaines de ms : l'ancien rendez-vous tirait les pages
         * Favoris et Planificateur (et donc le catalogue complet) pendant
         * que l'accueil s'affichait. Désormais la page suivante se charge au
         * premier appui sur la barre, c'est-à-dire seulement si l'on y va.
         */
        const nav = document.getElementById('bottom-nav');
        if (!nav) return;
        let fait = false;
        const lancer = () => {
            if (fait) return;
            fait = true;
            ['/favorites', '/tv-courses', '/tv-planner'].forEach((p) => {
                try { router.prefetch(p); } catch { /* noop */ }
            });
        };
        nav.addEventListener('pointerdown', lancer, { once: true, passive: true });
        return () => nav.removeEventListener('pointerdown', lancer);
    }, [router]);

    // Favoris + Liste + Menu réservés aux connectés : déconnecté = Accueil + Recherche seulement.
    // Liste et Menu pointent vers les écrans « Apple TV+ » (/tv-courses, /tv-planner),
    // comme l'accueil : sans ça la barre du bas ramenait l'ancienne liste de courses
    // et l'ancien planificateur en calque par-dessus les nouveaux écrans.
    /**
     * Dans « Ma cave », la barre garde la FORME de l'accueil — une pilule de
     * quatre boutons, la loupe rouge à part — et ne se replie pas au
     * défilement : changer de forme en cours de route désoriente, et la
     * version repliée n'offrait plus les étagères.
     */
    const replie = (isMiniMode || forceMiniMode) && !inCave;

    const caveItems = [
        { id: 'accueil', label: 'Accueil', Icon: StorefrontIcon, path: '/' },
        { id: 'ajouter', label: 'Ajouter', Icon: PlusIcon, action: () => window.dispatchEvent(new Event('macave-scan')) },
        { id: 'cave', label: 'Ma cave', Icon: GlassIcon, action: () => window.dispatchEvent(new Event('macave-shelf-cave')) },
        { id: 'degustes', label: 'Dégustés', Icon: GlassCheckIcon, action: () => window.dispatchEvent(new Event('macave-shelf-tasted')) },
    ];

    const navItems = [
        ...(isLoggedIn ? [
            { id: 'favoris', label: 'Favoris', Icon: HeartIcon, path: '/favorites', badge: stats.favorites },
            { id: 'panier', label: 'Liste', Icon: BasketIcon, path: '/tv-courses', badge: stats.shopping },
        ] : []),
        // Connecté : l'accueil est une bulle à part (à gauche de la barre), la loupe l'autre (à droite).
        ...(isLoggedIn ? [] : [{ id: 'decouvrir', label: 'Accueil', Icon: StorefrontIcon, path: '/' }]),
        ...(isLoggedIn ? [{ id: 'planner', label: 'Menu', Icon: CalendarIcon, path: '/tv-planner' }] : []),
    ];
    // Dans la cave, la pilule montre les gestes de la cave, pas ceux du site.
    const items: any[] = inCave ? caveItems : navItems;
    const accueilAPart = isLoggedIn && !inCave;

    // Toggle between Search and Timer every 3 seconds if timer is active
    useEffect(() => {
        const hasTimer = !!activeTimer;
        if (!hasTimer) {
            setShowTimerMode(false);
            setIsTimerExpanded(false);
            return;
        }

        const interval = setInterval(() => {
            setShowTimerMode(prev => !prev);
        }, 3000);

        return () => clearInterval(interval);
    }, [!!activeTimer]);

    const expandTimer = () => {
        setIsTimerExpanded(true);
        handleVibrate(15);
        
        // Laisse le temps de lire plusieurs chronos avant de se refermer.
        if (autoCloseTimerRef.current) clearTimeout(autoCloseTimerRef.current);
        autoCloseTimerRef.current = setTimeout(() => {
            setIsTimerExpanded(false);
        }, 8000);
    };

    const handleSearchOrTimerClick = (e: React.MouseEvent) => {
        // Un appui long vient d'ouvrir la recherche vocale : on n'enchaîne pas le tap.
        if (searchLpFired.current) { searchLpFired.current = false; return; }
        handleVibrate(15);

        // Dans la cave, la loupe cherche des BOUTEILLES : ouvrir la recherche de
        // recettes ici n'aurait servi à rien.
        if (inCave) { window.dispatchEvent(new Event('macave-search')); return; }

        // La barre reste visible pendant la recherche : la loupe doit donc
        // pouvoir la refermer, comme n'importe quel autre onglet du bas.
        if (isSearchOpen) { setIsSearchOpen(false); setVoiceSearch(false); return; }
        // Une recherche ouverte par un autre écran (choisir une recette pour un
        // créneau du planificateur) : on n'en empile pas une seconde par-dessus.
        if (document.body.dataset.recherche === 'ouverte') return;

        const isCurrentlyChrono = activeTimer && (showTimerMode || isMiniMode);

        if (isCurrentlyChrono) {
            setIsTimerExpanded(!isTimerExpanded);
        } else {
            setVoiceSearch(false);
            // Le clavier d'abord (tant qu'on est dans le geste), le panneau ensuite.
            ouvrirClavier();
            setIsSearchOpen(true);
            setIsTimerExpanded(false);
        }
    };

    // Appui long sur la loupe → recherche assistant IA + dictée vocale directe.
    const startSearchLp = () => {
        // Le doigt se pose : on va chercher le panneau tout de suite, il sera
        // là quand le doigt se lève.
        prechargerRecherche();
        searchLpFired.current = false;
        if (searchLpTimer.current) clearTimeout(searchLpTimer.current);
        /*
         * 450 ms, c'est court pour un pouce : un appui un peu appuyé partait en
         * dictée et on se retrouvait sur l'assistant (« Dis-moi ton envie… »)
         * alors qu'on voulait simplement chercher. 650 ms, et le moindre
         * glissement annule — l'appui long reste volontaire.
         */
        searchLpTimer.current = setTimeout(() => {
            searchLpFired.current = true;
            handleVibrate(22);
            setVoiceSearch(true);
            setIsTimerExpanded(false);
            setIsSearchOpen(true);
        }, 650);
    };
    const endSearchLp = () => { if (searchLpTimer.current) clearTimeout(searchLpTimer.current); };

    const renderSearchOrTimer = (forceChronoOnly = false) => {
        if (activeTimer) {
            const mins = Math.floor(activeTimer.remaining / 60);
            const secs = activeTimer.remaining % 60;
            const timeStr = `${mins}:${secs.toString().padStart(2, '0')}`;

            if (forceChronoOnly) {
                return (
                    <div className={styles.timerBadge}>
                        <span className={styles.timerValue}>{timeStr}</span>
                    </div>
                );
            }

            if (showTimerMode) {
                return (
                    <div className={`${styles.timerBadge} ${activeTimer.remaining > 0 ? styles.pulse : ''}`}>
                        <span className={styles.timerValue}>{timeStr}</span>
                    </div>
                );
            }
        }
        return <SearchIcon />;
    };

    // Close search on route change + show mini mode briefly when returning from a recipe
    useEffect(() => {
        setIsSearchOpen(false);
        setIsTimerExpanded(false);

        const wasOnRecipe = prevPathnameRef.current.startsWith('/recipe/');
        const isOnRecipe = pathname.startsWith('/recipe/');

        if (wasOnRecipe && !isOnRecipe) {
            // Just left a recipe page — show the last viewed card in mini mode for 4s
            setForceMiniMode(true);
            if (forceMiniTimerRef.current) clearTimeout(forceMiniTimerRef.current);
            forceMiniTimerRef.current = setTimeout(() => {
                setForceMiniMode(false);
            }, 4000);
        }

        prevPathnameRef.current = pathname;

        return () => {
            if (forceMiniTimerRef.current) clearTimeout(forceMiniTimerRef.current);
        };
    }, [pathname]);

    // Le panneau de recherche descend dès que le fil est libre : à la première
    // loupe, il ne se fait plus attendre une seconde.
    useEffect(() => prechargerRechercheAuRepos(), []);

    // Le planificateur dit s'il y a quelque chose de planifié (Effacer / Liste s'éteignent sinon).
    useEffect(() => {
        const onEtat = (e: Event) => setPlanPlanne(!!(e as CustomEvent).detail?.planne);
        window.addEventListener('planner-etat', onEtat);
        return () => window.removeEventListener('planner-etat', onEtat);
    }, []);

    useEffect(() => {
        const onCourses = (e: Event) => {
            const d = (e as CustomEvent).detail || {};
            setCoursesBarre(!!d.barre);
            setCoursesNb(Number(d.nb) || 0);
        };
        // La page a pu parler avant que cette barre (chargée à part) soit prête : on relit son dernier état.
        const deja = (window as any).__coursesEtat;
        if (deja) onCourses(new CustomEvent('courses-etat', { detail: deja }));
        window.addEventListener('courses-etat', onCourses);
        return () => window.removeEventListener('courses-etat', onCourses);
    }, []);
    useEffect(() => { if (pathname !== '/tv-courses') setCoursesBarre(false); }, [pathname]);

    useEffect(() => {
        setMounted(true);

        // Handle scroll for Mini Mode
        /*
         * Selon le SENS du défilement, pas seulement la position :
         *  - on remonte (au-delà de 80 px du haut) → barre réduite (dernière recette) ;
         *  - on redescend, même un peu → barre complète revient ;
         *  - tout en haut de page → barre complète.
         * Un petit seuil par sens évite le clignotement sur les micro-mouvements.
         */
        let derniereY = window.scrollY;
        let coteHaut = 0;   // distance remontée depuis le dernier point de repère
        let coteBas = 0;    // distance redescendue depuis le dernier point de repère
        /*
         * Planificateur : une fois repliée (on a remonté la page), la barre RESTE repliée — ses trois
         * boutons (Composer, Effacer, Liste de courses) restent sous la main, qu'on redescende ou
         * qu'on arrive tout en bas. Elle ne redevient la barre classique qu'une fois tout en haut.
         */
        const collee = inActions;
        /*
         * Planificateur : la barre se transforme (animation) dès l'arrivée et reste ainsi tant qu'on y
         * est, quoi qu'on fasse (défilement, glissement entre jours). Ailleurs, accueil compris, elle
         * repart de la barre d'origine.
         */
        let arrivee = 0;
        setIsMiniMode(false);
        if (collee) arrivee = window.setTimeout(() => setIsMiniMode(true), 380);
        const handleScroll = () => {
            if (collee) return;
            const y = window.scrollY;
            const delta = y - derniereY;
            derniereY = y;
            if (y <= 80) { coteHaut = coteBas = 0; setIsMiniMode(false); return; }
            const maxY = document.documentElement.scrollHeight - window.innerHeight;
            // Tout en bas, la page « rebondit » (iPhone) : la position remonte sans que la main y soit
            // pour rien. Ce n'est pas un geste vers le haut.
            const rebond = y >= maxY - 1 && delta < 0;
            if (collee) {
                if (rebond) return;
                if (delta < 0) {
                    coteHaut += -delta;
                    if (coteHaut > 6) setIsMiniMode(true);
                } else if (delta > 0) {
                    coteHaut = 0;   // redescendre ne ramène PAS la barre classique
                }
                return;
            }
            if (y >= maxY - 60) { coteHaut = coteBas = 0; setIsMiniMode(false); return; }
            if (delta < 0) {
                coteBas = 0;
                coteHaut += -delta;
                if (coteHaut > 6) setIsMiniMode(true);
            } else if (delta > 0) {
                coteHaut = 0;
                coteBas += delta;
                if (coteBas > 8) setIsMiniMode(false);
            }
        };
        window.addEventListener('scroll', handleScroll);

        // Track last viewed from localStorage with full data to avoid crash
        const updateLastViewed = () => {
            const data = localStorage.getItem('magic-last-viewed');
            if (data) {
                const parsed = JSON.parse(data);
                const fullRecipe = mockRecipes.find(r => r.id.toString() === parsed.id.toString());
                if (fullRecipe) setLastViewed(fullRecipe);
                else setLastViewed(parsed);
            }
        };
        updateLastViewed();
        window.addEventListener('recipeViewed', updateLastViewed);
        
        const updateStats = () => {
            // Liste de courses : MÊME décompte que l'écran (liste fusionnée =
            // semaine + Jour J + par recette + manuel), sinon le badge diverge du
            // « N articles à prendre » affiché en haut de la liste.
            const totalItems = countConsolidatedLines();

            // Favorites
            const favoriteData = JSON.parse(localStorage.getItem('favorites') || '[]');
            const totalFavorites = favoriteData.length;

            setStats({ 
                shopping: totalItems as number,
                favorites: totalFavorites as number
            });
        };
        updateStats();
        window.addEventListener('storage', updateStats);
        window.addEventListener('shoppingListUpdated', updateStats);
        window.addEventListener('magic-favorite-change', updateStats);

        // Session : pilote l'affichage des onglets Favoris/Liste
        supabase.auth.getSession().then(({ data: { session } }) => setIsLoggedIn(!!session));
        const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => setIsLoggedIn(!!session));

        // Match active index on load
        const idx = navItems.findIndex(item => 
            item.path === '/' ? pathname === '/' : item.path && pathname.startsWith(item.path)
        );
        setActiveIndex(idx);   // -1 : aucun onglet allumé (accueil = bulle à part)

        return () => {
            subscription.unsubscribe();
            clearTimeout(arrivee);
            window.removeEventListener('scroll', handleScroll);
            window.removeEventListener('recipeViewed', updateLastViewed);
            window.removeEventListener('storage', updateStats);
            window.removeEventListener('shoppingListUpdated', updateStats);
            window.removeEventListener('magic-favorite-change', updateStats);
        };
    }, [pathname, inActions]);


    const handlePointerMove = (e: React.PointerEvent) => {
        // N'active le drag qu'après un déplacement minimum
        if (!isDragging && pointerStartX.current !== null) {
            if (Math.abs(e.clientX - pointerStartX.current) > DRAG_THRESHOLD) {
                setIsDragging(true);
            }
        }
        if (!isDragging || !dockRef.current) return;
        
        const rect = dockRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const width = rect.width;
        const count = navItems.length;
        const itemWidth = width / count;
        
        let newIdx = Math.floor(x / itemWidth);
        newIdx = Math.max(0, Math.min(newIdx, count - 1));
        
        if (newIdx !== activeIndex) {
            setActiveIndex(newIdx); // Transition colors in real-time during drag
            handleVibrate(5);
        }
    };

    const handleVibrate = (ms: number) => {
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate(ms);
        }
    };

    const handlePointerUp = (e: React.PointerEvent) => {
        const wasDragging = isDragging;
        setIsDragging(false);
        pointerStartX.current = null;

        // Si c'était un vrai drag (pas un simple tap), on navigue selon la position finale
        if (wasDragging && dockRef.current) {
            const rect = dockRef.current.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const itemWidth = rect.width / navItems.length;
            let newIdx = Math.floor(x / itemWidth);
            newIdx = Math.max(0, Math.min(newIdx, navItems.length - 1));
            handleItemClick(newIdx);
        }
        // Si c'était un tap simple, le onClick sur le navItem s'en charge
    };

    const handleItemClick = (index: number) => {
        // Retour haptique AVANT la navigation : le doigt reçoit sa réponse tout
        // de suite, même si la page met un instant à venir.
        handleVibrate(8);
        setActiveIndex(index);
        // Ferme toute fiche recette flottante ouverte (sinon elle reste par-dessus la page)
        window.dispatchEvent(new Event('magic-close-sheet'));
        setIsSheetOpen(false);
        const item: any = index === -1 ? { path: '/' } : items[index];
        // Un bouton de la cave agit sur la page (scanner, étagère) au lieu de
        // naviguer : l'action prime quand elle existe.
        if (item?.action) { item.action(); return; }
        // Le planificateur est un ÉCRAN (/tv-planner) : le calque WeekPlanner a
        // été retiré de cette barre, plus rien ne pouvait l'ouvrir.
        if (item?.path) {
            // Sinon le panneau de recherche, monté ici, resterait ouvert
            // par-dessus l'écran où l'on vient d'arriver.
            setIsSearchOpen(false);
            router.push(item.path);
        }
    };

    const handleRecipeSelect = (recipe: any, list?: any[], index?: number) => {
        setSheetList(list && list.length > 1 && typeof index === 'number' && index >= 0 ? { recipes: list, index } : null);
        setLastViewed(recipe);
        setIsSheetOpen(true);
    };

    if (!mounted) return null;

    return (
        <>
            <TVSpotlight
                open={isSearchOpen}
                retainOnSelect
                suspended={isSheetOpen}
                onClose={() => { setIsSearchOpen(false); setVoiceSearch(false); }}
                onRecipeSelect={handleRecipeSelect}
                initialMode={voiceSearch ? 'assistant' : undefined}
                autoVoice={voiceSearch}
            />

            <nav id="bottom-nav" className={styles.navWrapper} style={keyboardVisible ? { display: 'none' } : undefined}>
                <div className={`${styles.multiPillContainer} ${replie ? styles.isMini : ''}`}>

                   {/* 1. MINI MODE: SPLIT LAYOUT */}
                   <AnimatePresence>
                        {replie && (
                            <motion.div 
                                className={styles.miniDockContainer}
                                initial={{ opacity: 0, y: 30 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 30 }}
                                transition={{ type: "spring", damping: 25, stiffness: 350 }}
                            >
                                <div className={`${styles.miniLeft} ${inActions ? styles.accueilBulle : ''}`} onClick={() => router.push('/')}>
                                    <StorefrontIcon />
                                </div>

                                {inCave ? (
                                    /* Deux gestes valent mieux qu'un libellé : « + » ajoute
                                       une bouteille, la loupe en atteint une sans remonter
                                       toute l'étagère. */
                                    <div className={styles.caveActions}>
                                        <button
                                            className={styles.caveBtn}
                                            aria-label="Ajouter un vin"
                                            onClick={() => { handleVibrate(12); window.dispatchEvent(new Event('macave-scan')); }}
                                        >
                                            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                                                <path d="M12 5v14M5 12h14" />
                                            </svg>
                                        </button>
                                        {/* Les deux étagères, atteintes directement : le verre
                                            plein mène à la cave, le verre vide aux bouteilles
                                            déjà bues. Pas de recherche ici — la loupe générale
                                            occupe déjà la droite de la barre. */}
                                        <button
                                            className={styles.caveBtn}
                                            aria-label="Voir ma cave"
                                            onClick={() => { handleVibrate(12); window.dispatchEvent(new Event('macave-shelf-cave')); }}
                                        >
                                            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M8 22h8M12 15v7M5 3h14l-1 6a6 6 0 0 1-12 0z" />
                                                <path d="M5.6 8h12.8" strokeWidth="3" />
                                            </svg>
                                        </button>
                                        <button
                                            className={styles.caveBtn}
                                            aria-label="Voir les bouteilles déjà dégustées"
                                            onClick={() => { handleVibrate(12); window.dispatchEvent(new Event('macave-shelf-tasted')); }}
                                        >
                                            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M8 22h8M12 15v7M5 3h14l-1 6a6 6 0 0 1-12 0z" />
                                                <path d="M9.5 11.2l1.8 1.8 3.4-3.6" />
                                            </svg>
                                        </button>
                                    </div>
                                ) : inActions ? (
                                    <div className={styles.planZone} data-barre-planner><div className={styles.planPilule} role="group" aria-label={inPlanner ? 'Actions du planificateur' : 'Actions de la liste de courses'}>
                                        {inCourses ? (<>
                                        <button
                                            className={styles.planBtn}
                                            aria-label="Ajouter un article"
                                            onClick={() => { handleVibrate(12); window.dispatchEvent(new Event('courses-ajouter')); }}
                                        >
                                            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M12 5v14M5 12h14" />
                                            </svg>
                                        </button>
                                        <button
                                            className={`${styles.planBtn} ${!coursesNb ? styles.planBtnEteint : ''}`}
                                            aria-label={coursesNb ? `Vider les articles barrés (${coursesNb})` : 'Vider : aucun article barré'}
                                            onClick={() => { handleVibrate(12); window.dispatchEvent(new Event('courses-vider')); }}
                                        >
                                            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
                                            </svg>
                                        </button>
                                        <button
                                            className={`${styles.planBtn} ${styles.planBtnClair}`}
                                            aria-label="Planificateur"
                                            onClick={() => { handleVibrate(12); router.push('/tv-planner'); }}
                                        >
                                            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" />
                                            </svg>
                                        </button>
                                        </>) : (<>
                                        <button
                                            className={styles.planBtn}
                                            aria-label="Composer"
                                            onClick={() => { handleVibrate(12); window.dispatchEvent(new Event('planner-composer')); }}
                                        >
                                            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M16 3h5v5" />
                                                <path d="M4 20L21 3" />
                                                <path d="M21 16v5h-5" />
                                                <path d="M15 15l6 6" />
                                                <path d="M4 4l5 5" />
                                            </svg>
                                        </button>
                                        <button
                                            className={`${styles.planBtn} ${!planPlanne ? styles.planBtnEteint : ''}`}
                                            aria-label="Effacer la semaine"
                                            onClick={() => { handleVibrate(12); window.dispatchEvent(new Event('planner-vider')); }}
                                        >
                                            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
                                            </svg>
                                        </button>
                                        <button
                                            className={`${styles.planBtn} ${styles.planBtnClair} ${!planPlanne ? styles.planBtnEteint : ''}`}
                                            aria-label="Remplir ma liste de courses"
                                            onClick={() => { handleVibrate(12); window.dispatchEvent(new Event('planner-courses')); }}
                                        >
                                            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M3 4h2.2l2.1 10.2a1.5 1.5 0 0 0 1.5 1.2h8.2a1.5 1.5 0 0 0 1.5-1.1L20 8H6.2" />
                                                <circle cx="9.5" cy="19.5" r="1.3" /><circle cx="17" cy="19.5" r="1.3" />
                                            </svg>
                                        </button>
                                        </>)}
                                    </div></div>
                                ) : (
                                <div 
                                    className={styles.miniCenter}
                                    onClick={() => {
                                        if (lastViewed) {
                                            // La mini-barre rouvre LA dernière fiche, seule.
                                            setSheetList(null);
                                            setIsSheetOpen(true);
                                            handleVibrate(15);
                                        }
                                    }}
                                >
                                    {lastViewed ? (
                                        <>
                                            <img src={lastViewed.image} alt={lastViewed.title} className={styles.miniThumb} />
                                            <span className={styles.miniTitle}>{decodeHtml(lastViewed.title)}</span>
                                        </>
                                    ) : (
                                        <span className={styles.miniTitle}>Les Recettes Magiques</span>
                                    )}
                                </div>
                                )}

                                <motion.div
                                    data-tour="search"
                                    className={`${styles.miniRight} ${inActions ? styles.miniRightRouge : ''}`}
                                    onClick={handleSearchOrTimerClick}
                                    onPointerDown={startSearchLp}
                                    onPointerUp={endSearchLp}
                                    onPointerMove={endSearchLp}
                                    onPointerCancel={endSearchLp}
                                    onPointerLeave={endSearchLp}
                                >
                                    {renderSearchOrTimer(true)}
                                </motion.div>
                            </motion.div>
                        )}

                        {/* 2. FULL MODE: STITCH DOCK */}
                        {!replie && (
                            <motion.div 
                                className={styles.fullDockContainer}
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 20 }}
                            >
                                {accueilAPart && (
                                    <motion.div
                                        className={`${styles.miniLeft} ${styles.accueilBulle} ${pathname === '/' ? styles.accueilBulleActive : ''}`}
                                        whileTap={{ scale: 0.88 }}
                                        role="button"
                                        aria-label="Accueil"
                                        aria-current={pathname === '/' ? 'page' : undefined}
                                        data-tour="home"
                                        onClick={() => { handleVibrate(8); handleItemClick(-1); }}
                                    >
                                        <StorefrontIcon />
                                    </motion.div>
                                )}
                                <div 
                                    className={styles.stitchDock}
                                    ref={dockRef}
                                    onPointerDown={(e) => { pointerStartX.current = e.clientX; }}
                                    onPointerMove={handlePointerMove}
                                    onPointerUp={handlePointerUp}
                                    onPointerCancel={() => { setIsDragging(false); pointerStartX.current = null; }}
                                >
                                    {/* Plus de pastille qui suit l'onglet actif, ni de libellé
                                        sous les icônes : seule l'icône de l'onglet actif
                                        s'allume. */}
                                    {items.map((item: any, index: number) => {
                                        // Allumé d'après la page où l'on est (pas d'un état figé avant la connexion) ;
                                        // pendant un glissement sur la barre, d'après le doigt.
                                        const isActive = (isDragging || inCave || !item.path)
                                            ? activeIndex === index
                                            : (item.path === '/' ? pathname === '/' : pathname.startsWith(item.path));

                                        return (
                                            <div
                                                key={item.id}
                                                data-tour={item.id === 'favoris' ? 'favorites' : item.id === 'panier' ? 'shopping' : item.id === 'planner' ? 'planner' : undefined}
                                                className={`${styles.navItem} ${isActive ? styles.active : ''}`}
                                                onClick={() => handleItemClick(index)}
                                                role="button"
                                                aria-label={item.label}
                                                aria-current={isActive ? 'page' : undefined}
                                            >
                                                <div className={styles.iconContainer}>
                                                    <div className={`${styles.icon} ${isActive ? styles.iconActive : ''}`}>
                                                        {item.id === 'favoris' ? (
                                                            <HeartIcon isActive={isActive} />
                                                        ) : (
                                                            item.Icon && <item.Icon />
                                                        )}
                                                    </div>
                                                    
                                                    {(item.badge ?? 0) > 0 && (
                                                        <span className={styles.badge}>
                                                            {(item.badge ?? 0) > 99 ? '99+' : item.badge}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                <motion.div
                                    data-tour="search"
                                    className={styles.isolatedSearchBtn}
                                    whileTap={{ scale: 0.85 }}
                                    onClick={handleSearchOrTimerClick}
                                    onPointerDown={startSearchLp}
                                    onPointerUp={endSearchLp}
                                    onPointerMove={endSearchLp}
                                    onPointerCancel={endSearchLp}
                                    onPointerLeave={endSearchLp}
                                >
                                    {renderSearchOrTimer()}
                                </motion.div>

                                <AnimatePresence>
                                    {isTimerExpanded && timers.length > 0 && (
                                        <motion.div
                                            className={styles.expandedTimerBubble}
                                            initial={{ opacity: 0, y: 20, scale: 0.8 }}
                                            animate={{ opacity: 1, y: 0, scale: 1 }}
                                            exit={{ opacity: 0, y: 20, scale: 0.8 }}
                                            onPointerDown={() => {
                                                // On lit la liste : elle ne se referme pas sous le doigt.
                                                if (autoCloseTimerRef.current) clearTimeout(autoCloseTimerRef.current);
                                            }}
                                        >
                                            {/* Un chrono par ligne : la recette (photo + nom) à gauche
                                                du temps, une croix pour l'arrêter. Le plus proche de
                                                la fin en premier. */}
                                            {timers.map((t) => (
                                                <div
                                                    key={t.id}
                                                    className={styles.timerRow}
                                                    role={t.recipeId ? 'button' : undefined}
                                                    onClick={t.recipeId ? (e) => {
                                                        // La recette, ouverte sur l'étape qui a lancé ce chrono.
                                                        e.stopPropagation();
                                                        handleVibrate(10);
                                                        setIsTimerExpanded(false);
                                                        allerAEtape({ id: t.recipeId!, title: t.recette?.titre, image: t.recette?.image }, t.recette?.etape ?? 0);
                                                    } : undefined}
                                                >
                                                    {t.recette?.image
                                                        ? <img src={t.recette.image} alt="" className={styles.timerPhoto} draggable={false} />
                                                        : <span className={styles.timerPhoto} aria-hidden />}
                                                    <div className={styles.timerTexte}>
                                                        <div className={styles.timerNom}>{t.recette?.titre || t.label}</div>
                                                        {t.recette && <div className={styles.timerEtape}>{t.label}</div>}
                                                    </div>
                                                    <div className={styles.expandedTime}>
                                                        {Math.floor(t.remaining / 60)}:{(t.remaining % 60).toString().padStart(2, '0')}
                                                    </div>
                                                    <div
                                                        className={styles.closeTimerBtn}
                                                        role="button"
                                                        aria-label={`Arrêter le chrono ${t.recette?.titre || t.label}`}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            stopTimer(t.id);
                                                            if (timers.length <= 1) setIsTimerExpanded(false);
                                                        }}
                                                    >
                                                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                                                            <path d="M18 6L6 18M6 6l12 12" />
                                                        </svg>
                                                    </div>
                                                </div>
                                            ))}
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </nav>
            {lastViewed && (
                <RecipeSheet 
                    recipe={sheetList ? sheetList.recipes[sheetList.index] : lastViewed}
                    allRecipes={sheetList?.recipes}
                    recipeIndex={sheetList?.index ?? 0}
                    fleches={!!sheetList}
                    isOpen={isSheetOpen} 
                    onClose={() => setIsSheetOpen(false)} 
                />
            )}
        </>
    );
}
