'use client';
import { debloquerVoix, direNaturel, precharger, taireVoix, pourLaVoix } from '@/lib/voixCuisine';
import { ingredientsDeLEtape } from '@/lib/ingredients-etape';
import { recipeIngredients, shoppingNames } from '@/lib/recipe-ingredients';
import { ouvrirTag } from '@/lib/ouvrirTag';
import { tagsSpeciaux } from '@/lib/bases-patisserie';
import { etapeVisee, ALLER_ETAPE } from '@/lib/allerEtape';
import { useState, useMemo, useEffect, useRef, useCallback, useLayoutEffect } from 'react';
import { grandePhoto } from '@/lib/recipe-photo';
import { getCookEntries } from '@/lib/cookingLog';
import CookPhotoSwitcher from '@/components/CookPhotoSwitcher/CookPhotoSwitcher';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import Image from 'next/image';
import Header from '@/mobile/components/Header/Header';
import MagicFilterBar from '@/mobile/components/MagicFilterBar/MagicFilterBar';
import FavoriteButton from '@/mobile/components/FavoriteButton/FavoriteButton';
import VoteButton from '@/mobile/components/VoteButton/VoteButtonSheet';
import VideoSection from '@/mobile/components/VideoSection/VideoSection';
import CreatorCard from '@/components/CreatorCard/CreatorCard';
import { Recipe } from '@/mobile/types';
import { scaleQuantity } from '@/mobile/lib/utils';
import { useLocalStorage } from '@/mobile/hooks/useLocalStorage';
import { useVerrouEcran } from '@/lib/verrouEcran';
import MiseEnPlace, { libelleIngredient, type ItemMiseEnPlace } from '@/components/MiseEnPlace/MiseEnPlace';
import { useTimer } from '@/mobile/components/Timer/TimerContext';
import { parseDuration, stripHtml } from '@/mobile/lib/timer-utils';
import { nomPourAnnonce, libelleMinuteur } from '@/lib/ingredients-etape';
import { analyserCommande } from '@/lib/commandesVoix';
import QuestionCuisine from '@/components/QuestionCuisine/QuestionCuisine';
import TailleTexte from '@/components/TailleTexte/TailleTexte';
import { useEchelle } from '@/lib/echelle-preparation';
import { scaleStepText } from '@/lib/scale-step';
import MinuteurEtape, { MiniMinuteur } from '@/components/Timer/MinuteurEtape';
import minuteurStyles from '@/components/Timer/MinuteurEtape.module.css';
import { decodeHtml } from '@/mobile/lib/utils';
import SmartText from '@/mobile/components/SmartText/SmartText';
import MagicConverter from '@/mobile/components/MagicConverter/MagicConverter';
import PortionsControl from '@/components/PortionsControl/PortionsControl';
import DifficultyMeter from '@/components/DifficultyMeter/DifficultyMeter';
import Portal from '../Portal';
import { estimateRecipeTiming, corrigerTemps } from '@/lib/recipe-timing';
import WinePairing from '@/components/WinePairing/WinePairing';
import CaveMatch from '@/components/CaveMatch/CaveMatch';
import SplitTitle from '@/mobile/components/SplitTitle/SplitTitle';
import { getIngredientVisual, translateIngredientName } from '@/mobile/lib/ingredient-utils';
import { markCooking } from '@/mobile/screens/tv/progress';
import dynamic from 'next/dynamic';
import { origine } from '@/lib/mouvement';
const RecipeShareCard = dynamic(() => import('@/mobile/components/RecipeShareCard/RecipeShareCard'), { ssr: false });
import StarRating, { type NoteStats } from '@/mobile/components/StarRating/StarRating';
import RestaurantGallery from '@/components/RestaurantGallery/RestaurantGallery';
import { prixRecette, formatFourchette } from '@/lib/recipe-price';
import NutriScore from '@/components/NutriScore/NutriScore';
import { nutriscoreRecette } from '@/lib/nutriscore';
import CommentSection from '@/mobile/components/CommentSection/CommentSection';
import CookingJournal from '@/components/CookingJournal/CookingJournal';
import FicheResto from '@/components/FicheResto/FicheResto';
import { useAmbianceImage } from '@/lib/useAmbianceImage';
import { estimateRecipeCalories } from '@/mobile/lib/calories';
import { mockRecipes } from '@/mobile/data/mockData';
import { motion, AnimatePresence } from 'framer-motion';
import styles from './RecipeDetails.module.css';
import Tip from '@/components/Tip/Tip';
import PlanPicker from '@/mobile/components/PlanPicker/PlanPicker';
import { placesPour } from '@/mobile/screens/tv/plan';
import { useBackToClose } from '@/mobile/screens/tv/retour';
import { ecrireStock } from '@/lib/stockage';
import { estRecetteBebe } from '@/lib/bebe';

interface RecipeDetailsProps {
    recipe: Recipe;
    prevId?: string | null;
    nextId?: string | null;
    isModal?: boolean;
    hidePlanButton?: boolean;
}

type TabId = 'ingredients' | 'steps' | 'video';

export default function RecipeDetails({ recipe: rawRecipe, prevId, nextId, isModal = false, hidePlanButton = false }: RecipeDetailsProps) {
    /*
     * Photo qui grandit depuis la vignette touchée : seulement pour la recette
     * ouverte (pas les voisines de la fiche), et une seule fois.
     */
    const photoRef = useRef<HTMLDivElement>(null);
    /*
     * Première vue de la fiche (téléphone) : la photo se règle pour que le TITRE se pose avec,
     * au-dessous de lui, le même espace que celui qui sépare le haut de la fiche de la photo.
     * Titre court → photo haute ; titre sur trois lignes → photo plus basse. Rien n'est coupé.
     */
    useLayoutEffect(() => {
        const photo = photoRef.current;
        if (!isModal || !photo) return;
        const hero = photo.closest('[class*="heroNewLayout"]') as HTMLElement | null;
        const zone = hero?.closest('[class*="scrollArea"]') as HTMLElement | null;
        const titre = hero?.querySelector('h1') as HTMLElement | null;
        if (!hero || !zone || !titre) return;
        const regler = () => {
            if (window.innerWidth >= 1024) { photo.style.height = ''; photo.style.aspectRatio = ''; return; }
            // Titre : jamais plus de trois lignes (on réduit le corps), pour que la photo garde la même taille.
            titre.style.fontSize = '';
            for (let k = 0; k < 8; k++) {
                const lh = parseFloat(getComputedStyle(titre).lineHeight);
                if (titre.scrollHeight <= lh * 3.3) break;
                titre.style.fontSize = `${parseFloat(getComputedStyle(titre).fontSize) - 2}px`;
            }
            for (let passe = 0; passe < 2; passe++) {
                // Mesures insensibles aux transformations : l'animation « la photo grandit depuis la
                // vignette » met la photo à l'échelle pendant 300 ms, ce qui faussait son rectangle.
                const zr = zone.getBoundingClientRect();
                const hr = hero.getBoundingClientRect();
                // La fiche s'ouvre avec un léger zoom (échelle 1,07 → 1) : on ramène les rectangles
                // à l'échelle réelle, sinon la photo se règle sur une fiche agrandie.
                const k = zone.offsetHeight > 0 ? zr.height / zone.offsetHeight : 1;
                const haut = (hr.top - zr.top) / k + zone.scrollTop + parseFloat(getComputedStyle(hero).paddingTop);
                const basTitre = (titre.getBoundingClientRect().bottom - zr.top) / k + zone.scrollTop;
                // Blanc sous la zone du titre : 44 px (84 avant) → photo plus haute, titre plus près du bas.
                const voulu = zone.clientHeight - 44;
                const hauteur = photo.offsetHeight - (basTitre - voulu);
                const borne = Math.max(190, Math.min(520, hauteur));
                photo.style.aspectRatio = 'auto';
                photo.style.height = `${Math.round(borne)}px`;
            }
        };
        regler();
        const t1 = window.setTimeout(regler, 150);
        const t2 = window.setTimeout(regler, 700);
        window.addEventListener('resize', regler);
        if (document.fonts?.ready) document.fonts.ready.then(regler).catch(() => {});
        return () => { window.clearTimeout(t1); window.clearTimeout(t2); window.removeEventListener('resize', regler); };
    }, [isModal, rawRecipe.id]);
    useLayoutEffect(() => {
        const el = photoRef.current;
        if (!el || origine.id !== String(rawRecipe.id) || !origine.rect) return;
        const depart = origine.rect;
        origine.id = undefined;
        origine.rect = undefined;
        const cible = el.getBoundingClientRect();
        if (!cible.width || !cible.height) return;
        const dx = depart.left + depart.width / 2 - (cible.left + cible.width / 2);
        const dy = depart.top + depart.height / 2 - (cible.top + cible.height / 2);
        const sx = depart.width / cible.width;
        const sy = depart.height / cible.height;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        el.animate(
            [
                { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, borderRadius: '12px' },
                { transform: 'translate(0, 0) scale(1, 1)', borderRadius: '40px' },
            ],
            { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' },
        );
    }, [rawRecipe.id]);

    const recipe = useMemo(() => ({ ...rawRecipe, ingredients: recipeIngredients(rawRecipe.ingredients) }), [rawRecipe]);
    // Volet « Ajouter au planificateur » ouvert depuis la fiche.
    const [planOpen, setPlanOpen] = useState(false);
    /*
     * Le balayage « retour » referme le volet au lieu de quitter la fiche.
     *
     * Sans cela, ouvrir le planificateur depuis une recette puis balayer depuis
     * le bord de l'écran faisait sortir de la page — et, dans l'application
     * installée, cela revient à la relancer. C'est la même pile d'historique
     * que celle des calques de l'accueil : une seule mécanique, pour que
     * personne ne rende une entrée qu'il n'a pas posée.
     */
    useBackToClose(planOpen, () => setPlanOpen(false));
    const { startTimer, demarrerSiAbsent, togglePause, timers, stopTimer } = useTimer();
    const [servings, setServings] = useState(recipe.servings || 4);
    const [focusMode, setFocusMode] = useState(false);
    // Mise en place : écran des ingrédients à sortir, avant de lancer la recette.
    const [miseEnPlace, setMiseEnPlace] = useState(false);
    const echelleTexte = useEchelle();
    const [activeStepIndex, setActiveStepIndex] = useState(0);
    const [mounted, setMounted] = useState(false);
    const [isListening, setIsListening] = useState(false);
    // Micro DEMANDÉ par l'utilisateur (il reste demandé pendant que l'appli parle,
    // même si l'écoute est suspendue le temps de la phrase).
    const [micDemande, setMicDemande] = useState(false);
    const [micRefus, setMicRefus] = useState(false);
    const [micIndispo, setMicIndispo] = useState(false);
    // Ce que le micro vient d'entendre : on montre à l'utilisateur qu'il est écouté.
    const [entendu, setEntendu] = useState('');
    const derniereCommandeRef = useRef(0);

    // Swipe navigation state
    const router = useRouter();
    const { user: authUser } = useAuth();
    const touchStart = useRef<{ x: number, y: number } | null>(null);
    const touchEnd = useRef<{ x: number, y: number } | null>(null);
    const [isNavigating, setIsNavigating] = useState(false);
    const [slideDirection, setSlideDirection] = useState<'left'|'right'|null>(null);
    const pageRef = useRef<HTMLDivElement>(null);

    // Tabs
    const availableTabs: { id: TabId; label: string; count?: number }[] = [
        { id: 'ingredients', label: 'Ingrédients', count: recipe?.ingredients?.length ?? 0 },
        { id: 'steps', label: 'Étapes', count: recipe?.steps?.length ?? 0 },
        ...(recipe?.videoHtml ? [{ id: 'video' as TabId, label: 'Vidéo' }] : []),
    ];

    // Default to 'steps' if no ingredients (restaurant), else 'ingredients'
    const defaultTab: TabId = recipe.category === 'restaurant' ? 'steps' : 'ingredients';

    // Estimation du prix des ingrédients (Lidl → Carrefour). Recalculée seulement
    // quand la recette change : elle relit et chiffre toutes ses lignes.
    const prix = useMemo(() => prixRecette(recipe), [recipe]);
    /**
     * La dernière étape est passée.
     *
     * On restait sur une `alert()` du système — un rectangle gris, une police
     * qui n'est pas la nôtre, un point d'exclamation et une coupe de champagne.
     * On termine dans le même écran que les étapes, et on laisse partir.
     */
    const [termine, setTermine] = useState(false);
    // Les chiffres de la note viennent de StarRating (il interroge Supabase) ;
    // la ligne du cadre, elle, se compose ici pour s'aligner sur les autres.
    const [note, setNote] = useState<NoteStats>({ moyenne: 0, votants: 0, mienne: 0, connecte: false });

    const [activeTab, setActiveTab] = useState<TabId>(defaultTab);
    /*
     * Arrivée depuis un chrono : la fiche s'ouvre sur l'onglet « Étapes » et
     * descend jusqu'à l'étape qui l'a lancé, allumée un instant.
     */
    const [etapeAllumee, setEtapeAllumee] = useState<number | null>(null);
    useEffect(() => {
        let t1: ReturnType<typeof setTimeout> | undefined;
        let t2: ReturnType<typeof setTimeout> | undefined;
        const viser = () => {
            const n = etapeVisee(String(recipe.id));
            if (n == null) return;
            setActiveTab('steps');
            setEtapeAllumee(n);
            clearTimeout(t1); clearTimeout(t2);
            // Le temps que la fiche monte et que l'onglet se dessine.
            t1 = setTimeout(() => {
                const el = document.querySelector<HTMLElement>(`[data-fiche="${recipe.id}"] [data-etape="${n}"]`);
                el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            }, 450);
            t2 = setTimeout(() => setEtapeAllumee(null), 3200);
        };
        viser();
        window.addEventListener(ALLER_ETAPE, viser);
        return () => { window.removeEventListener(ALLER_ETAPE, viser); clearTimeout(t1); clearTimeout(t2); };
    }, [recipe.id]);
    const [prevTab, setPrevTab] = useState<TabId | null>(null);
    const tabContentRef = useRef<HTMLDivElement>(null);

    // La couleur d'ambiance vient de la PHOTO, plus de la catégorie : deux plats
    // rangés au même rayon n'ont pas la même lumière à l'œil, et c'est l'image
    // que l'on regarde. Les couleurs de catégorie ne servent plus que de repli,
    // le temps que la photo soit lue — sans quoi la fiche s'ouvrirait en gris.
    const ambiance = useAmbianceImage(recipe.image);
    // Photos « J'ai cuisiné » du compte connecté (vide sinon) : tuiles sur l'image.
    const [cookPhotos, setCookPhotos] = useState<string[]>([]);
    useEffect(() => {
        let vivant = true;
        const charger = () => getCookEntries(String(recipe.id)).then(es => {
            if (vivant) setCookPhotos(es.filter(e => e.photo_url).map(e => e.photo_url as string));
        });
        charger();
        window.addEventListener('magic-cook-changed', charger);
        return () => { vivant = false; window.removeEventListener('magic-cook-changed', charger); };
    }, [recipe.id]);
    const theme = useMemo(() => {
        const categories: Record<string, { accent: string; glow: string; bg: string; rgb: string }> = {
            aperitifs: { accent: '#10b981', glow: '0 0 20px rgba(16, 185, 129, 0.4)', bg: 'rgba(16, 185, 129, 0.1)', rgb: '16, 185, 129' },
            plats: { accent: '#f43f5e', glow: '0 0 20px rgba(244, 63, 94, 0.4)', bg: 'rgba(244, 63, 94, 0.1)', rgb: '244, 63, 94' },
            desserts: { accent: '#d946ef', glow: '0 0 20px rgba(217, 70, 239, 0.4)', bg: 'rgba(217, 70, 239, 0.1)', rgb: '217, 70, 239' },
            patisserie: { accent: '#f59e0b', glow: '0 0 20px rgba(245, 158, 11, 0.4)', bg: 'rgba(245, 158, 11, 0.1)', rgb: '245, 158, 11' },
            vegetarien: { accent: '#22c55e', glow: '0 0 20px rgba(34, 197, 94, 0.4)', bg: 'rgba(34, 197, 94, 0.1)', rgb: '34, 197, 94' },
            restaurant: { accent: '#3b82f6', glow: '0 0 20px rgba(59, 130, 246, 0.4)', bg: 'rgba(59, 130, 246, 0.1)', rgb: '59, 130, 246' },
        };
        return ambiance || categories[recipe.category] || categories.plats;
    }, [recipe.category, ambiance]);

    // Persistence
    const [checkedSteps, setCheckedSteps] = useLocalStorage<boolean[]>(`recipe-steps-${recipe.id}`, new Array(recipe?.steps?.length || 0).fill(false));
    // Par défaut, rien n'est coché pour la liste de courses (Selection unique demandée par le client)
    const [checkedIngredients, setCheckedIngredients] = useLocalStorage<boolean[]>(`recipe-ing-v2-${recipe.id}`, new Array(recipe?.ingredients?.length || 0).fill(false));

    // Logic d'auto-reset après 5h d'absence (Mémoire Courte Design 2026)
    useEffect(() => {
        if (typeof window !== 'undefined') {
            const exitKey = `recipe-exit-${recipe.id}`;
            const lastExit = localStorage.getItem(exitKey);
            const RESET_DELAY = 5 * 60 * 60 * 1000; // 5 heures

            if (lastExit) {
                const timeSinceExit = Date.now() - parseInt(lastExit);
                if (timeSinceExit > RESET_DELAY) {
                    // On force le reset des données
                    setCheckedSteps(new Array(recipe?.steps?.length || 0).fill(false));
                    setCheckedIngredients(new Array(recipe?.ingredients?.length || 0).fill(false));
                }
            }

            // Enregistre l'heure de sortie
            return () => {
                ecrireStock(exitKey, Date.now().toString());
            };
        }
    }, [recipe.id]);

    // Listener pour le reset du chrono (X cliqué ou fin du temps)
    useEffect(() => {
        const handleReset = (e: any) => {
            if (String(e.detail?.recipeId) === String(recipe.id)) {
                setCheckedSteps(new Array(recipe?.steps?.length || 0).fill(false));
                setCheckedIngredients(new Array(recipe?.ingredients?.length || 0).fill(false));
                if (typeof window !== 'undefined' && 'vibrate' in navigator) navigator.vibrate([10, 30, 10]);
            }
        };
        window.addEventListener('timerReset', handleReset);
        return () => window.removeEventListener('timerReset', handleReset);
    }, [recipe.id, recipe.steps?.length, recipe.ingredients?.length, setCheckedSteps, setCheckedIngredients]);


    const ratio = useMemo(() => servings / (recipe.servings || 4), [servings, recipe.servings]);
    const itemsMiseEnPlace = useMemo<ItemMiseEnPlace[]>(
        () => recipe.ingredients.map((ing, i) => ({
            key: String(i),
            ...libelleIngredient(ing.name, ing.quantity, (q) => scaleQuantity(q, ratio), translateIngredientName),
            image: ing.image || getIngredientVisual(ing.name),
        })),
        [recipe.ingredients, ratio],
    );
    // Temps prépa/cuisson + difficulté recalculés depuis les étapes (valeurs WP incohérentes).
    const timing = useMemo(() => corrigerTemps(recipe.id, estimateRecipeTiming(recipe.steps)), [recipe.id, recipe.steps]);

    const calorieEstimate = useMemo(() =>
        recipe.category !== 'restaurant' && recipe.ingredients?.length > 0
            ? estimateRecipeCalories(rawRecipe.ingredients, servings)
            : null,
    [recipe, servings]);
    /*
     * Le Nutri-Score se lit pour cent grammes : il ne dépend pas du nombre de
     * portions choisi, seulement de la recette. Voir la note côté bureau.
     */
    const nutriscore = useMemo(() =>
        recipe.category !== 'restaurant' ? nutriscoreRecette(recipe) : null,
    [recipe]);

    const [showShareCard, setShowShareCard] = useState(false);

    const similarRecipes = useMemo(() => {
        // Fiche restaurant → « Autres restaurants ».
        if (recipe.category === 'restaurant') {
            return mockRecipes
                .filter(r => String(r.id) !== String(recipe.id) && r.category === 'restaurant')
                .map(r => {
                    let score = 1;
                    if (r.restaurant?.subType && r.restaurant.subType === recipe.restaurant?.subType) score += 3;
                    const rTags = (r.tags || []).map(t => t.toLowerCase());
                    const myTags = (recipe.tags || []).map(t => t.toLowerCase());
                    score += rTags.filter(t => myTags.includes(t)).length * 2;
                    return { recipe: r, score };
                })
                .sort((a, b) => b.score - a.score)
                .slice(0, 12)
                .map(({ recipe: r }) => r);
        }
        return mockRecipes
            // Bébé avec bébé, grands avec grands : une fiche de dîner ne
            // propose pas une purée « dès 6 mois », et inversement.
            .filter(r => String(r.id) !== String(recipe.id) && r.category !== 'restaurant'
                && estRecetteBebe(r) === estRecetteBebe(recipe))
            .map(r => {
                let score = 0;
                if (r.category === recipe.category) score += 3;
                const rTags = (r.tags || []).map(t => t.toLowerCase());
                const myTags = (recipe.tags || []).map(t => t.toLowerCase());
                score += rTags.filter(t => myTags.includes(t)).length * 2;
                const myIngNames = (recipe.ingredients || []).map(i => i.name.toLowerCase());
                const rIngNames = (r.ingredients || []).map(i => i.name.toLowerCase());
                score += myIngNames.filter(n => rIngNames.some(rn => rn.includes(n) || n.includes(rn))).length;
                return { recipe: r, score };
            })
            .filter(({ score }) => score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 12)
            .map(({ recipe: r }) => r);
    }, [recipe]);

    // Navigation resto suivant/précédent (swipe hors photo).
    const restoNav = useMemo(() => {
        if (recipe.category !== 'restaurant') return null;
        const list = mockRecipes.filter(r => r.category === 'restaurant');
        const idx = list.findIndex(r => String(r.id) === String(recipe.id));
        if (idx < 0 || list.length < 2) return null;
        return { next: list[(idx + 1) % list.length], prev: list[(idx - 1 + list.length) % list.length] };
    }, [recipe]);
    const openResto = (r: any) => window.dispatchEvent(new CustomEvent('openRecipe', { detail: r }));

    // Sauvegarder dans l'historique
    useEffect(() => {
        try {
            const prev: string[] = JSON.parse(localStorage.getItem('recently-viewed') || '[]').map((r: any) => r.id || r);
            const updated = [String(recipe.id), ...prev.filter(id => id !== String(recipe.id))].slice(0, 20);
            localStorage.setItem('recently-viewed', JSON.stringify(updated));
            window.dispatchEvent(new CustomEvent('recentlyViewedUpdated'));
        } catch {}
    }, [recipe.id]);

    // Mount animation & Reset check
    useEffect(() => {
        const t = setTimeout(() => setMounted(true), 50);
        // Réinitialisation des portions quand on change de recette (swipe)
        setServings(recipe.servings || 4); 
        return () => clearTimeout(t);
    }, [recipe.id, recipe.servings]);

    const formatDuration = (totalMinutes: number) => {
        if (!totalMinutes) return '';
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        
        if (hours > 0) {
            return minutes > 0 ? `${hours}h ${minutes}min` : `${hours}h`;
        }
        return `${totalMinutes} min`;
    };

    // Synchronisation de la couleur du dock au montage
    useEffect(() => {
        if (recipe.category) {
            const event = new CustomEvent('magic-category-change', { detail: recipe.category });
            window.dispatchEvent(event);
        }
    }, [recipe.category]);

    useVerrouEcran();

    // Suivi de la recette ouverte
    useEffect(() => {
        if (typeof window !== 'undefined') {
            ecrireStock('active-recipe-id', recipe.id);
            
            const lastViewedData = {
                id: recipe.id,
                title: recipe.title,
                image: recipe.image,
                category: recipe.category
            };
            ecrireStock('magic-last-viewed', JSON.stringify(lastViewedData));
            window.dispatchEvent(new CustomEvent('recipeViewed', { detail: lastViewedData }));
            
            // Sync initial state with shopping list
            const syncWithShoppingList = () => {
                const listData = JSON.parse(window.localStorage.getItem('magic-shopping-list') || '{}');
                if (!listData[recipe.id]) {
                    // Si la recette n'est plus dans la liste, on décoche tout (demande client)
                    setCheckedIngredients(new Array(recipe.ingredients.length).fill(false));
                }
            };
            
            syncWithShoppingList();
            window.addEventListener('shoppingListUpdated', syncWithShoppingList);
            return () => {
                window.removeEventListener('shoppingListUpdated', syncWithShoppingList);
            };
        }

    }, [recipe.id]);

    // Lance la préparation (voix, micro, premier chrono) : appelé depuis le geste « Commencer ».
    const demarrerPreparation = () => {
        // Dans le geste : débloque l'audio et la voix de l'appareil.
        debloquerVoix();
        setFocusMode(true);
        setActiveStepIndex(0);
        markCooking(recipe.id);
        window.dispatchEvent(new Event('tv-progress-change'));
        triggerHaptic();
        // Scroll auto vers le focus card (HUD)
        window.scrollTo({ top: 0, behavior: 'smooth' });

        // Tout ce qui suit DOIT rester dans la pile du geste :
        // iOS n'autorise ni la synthèse ni le micro en dehors.
        // `focusModeRef` est posé à la main car l'état ne sera à
        // jour qu'au prochain rendu, trop tard pour ces closures.
        focusModeRef.current = true;
        voiceOnRef.current = true;
        setMicDemande(true);
        setMicRefus(false);
        spokenRef.current = 0; // l'étape 1 est lue ici, pas deux fois
        // La VOIX D'ABORD, le micro ensuite (il s'ouvre tout seul
        // quand la lecture s'achève). Ouvrir le micro avant fait
        // basculer la sortie audio de l'iPhone en mode
        // enregistrement : la synthèse partait, mais muette.
        speak('C’est parti. Dites « suivant », « précédent » ou « répète ». ' + texteEtape(0));
    };

    const triggerHaptic = () => {
        if (typeof window !== 'undefined' && 'vibrate' in navigator) {
            navigator.vibrate(10);
        }
    };

    const minSwipeDistance = 60;
    const maxVerticalDiff = 35;

    const onTouchStart = (e: React.TouchEvent) => {
        touchEnd.current = null;
        touchStart.current = {
            x: e.targetTouches[0].clientX,
            y: e.targetTouches[0].clientY
        };
    };

    // onTouchMove est géré via un listener natif passif (useEffect ci-dessous)
    // pour ne jamais bloquer le scroll natif du navigateur

    const onTouchEnd = () => {
        if (!touchStart.current || !touchEnd.current) return;

        const distanceX = touchStart.current.x - touchEnd.current.x;
        const distanceY = Math.abs(touchStart.current.y - touchEnd.current.y);

        if (distanceY > maxVerticalDiff || Math.abs(distanceX) < minSwipeDistance) return;

        const isLeftSwipe = distanceX > minSwipeDistance;
        const isRightSwipe = distanceX < -minSwipeDistance;

        if (isLeftSwipe && nextId) {
            triggerHaptic();
            setSlideDirection('left');
            setIsNavigating(true);
            setTimeout(() => router.push(`/recipe/${nextId}`), 250);
        } else if (isRightSwipe && prevId) {
            triggerHaptic();
            setSlideDirection('right');
            setIsNavigating(true);
            setTimeout(() => router.push(`/recipe/${prevId}`), 250);
        }
    };

    // Listener passif pour onTouchMove — ne bloque jamais le scroll natif
    useEffect(() => {
        const el = pageRef.current;
        if (!el) return;
        const handleMove = (e: TouchEvent) => {
            touchEnd.current = {
                x: e.targetTouches[0].clientX,
                y: e.targetTouches[0].clientY
            };
        };
        el.addEventListener('touchmove', handleMove, { passive: true });
        return () => el.removeEventListener('touchmove', handleMove);
    }, []);

    const switchTab = (tab: TabId) => {
        setPrevTab(activeTab);
        // À partir d'ici la pastille a le droit de glisser : c'est un choix humain.
        setOngletChoisi(true);
        setActiveTab(tab);
        // Scroll to top of tab content
        if (tabContentRef.current) {
            tabContentRef.current.scrollTop = 0;
        }
    };

    const toggleStep = (index: number) => {
        // Sécurité mobile : si on a bougé de plus de 10px, on considère que c'est un scroll, pas un clic
        if (touchStart.current && touchEnd.current) {
            const dx = Math.abs(touchStart.current.x - touchEnd.current.x);
            const dy = Math.abs(touchStart.current.y - touchEnd.current.y);
            if (dx > 10 || dy > 10) return;
        }

        const newChecked = [...checkedSteps];
        newChecked[index] = !newChecked[index];
        setCheckedSteps(newChecked);
        triggerHaptic();

        if (typeof window !== 'undefined') {
            ecrireStock('active-recipe-id', recipe.id);
            markCooking(recipe.id); // cuisson réellement démarrée → « Reprendre la cuisine »
            // Prévient la home « Reprendre la cuisine » que la progression a changé.
            window.dispatchEvent(new Event('tv-progress-change'));
        }

        if (newChecked[index]) {
            const stepText = recipe.steps[index];
            const minutes = parseDuration(stepText);
            if (minutes) {
                const cleanLabel = stripHtml(stepText);
                const shortLabel = cleanLabel.length > 50
                    ? cleanLabel.substring(0, 47) + '...'
                    : cleanLabel;
                demarrerSiAbsent(minutes, shortLabel, recipe.id, { titre: recipe.title, image: recipe.image, etape: index }, nomPourAnnonce(stepText, recipe.ingredients));
            }
        }
    };

    const toggleIngredient = (index: number) => {
        // Sécurité mobile : si on a bougé de plus de 10px → scroll, pas un clic
        if (touchStart.current && touchEnd.current) {
            const dx = Math.abs(touchStart.current.x - touchEnd.current.x);
            const dy = Math.abs(touchStart.current.y - touchEnd.current.y);
            if (dx > 10 || dy > 10) return;
        }

        // Liste de courses réservée aux connectés → propose la connexion, n'ajoute rien.
        if (!authUser) { window.dispatchEvent(new Event('magic-open-auth')); return; }

        const ing = recipe.ingredients[index];
        const newChecked = [...checkedIngredients];
        const isNowChecked = !newChecked[index];
        newChecked[index] = isNowChecked;
        setCheckedIngredients(newChecked);
        triggerHaptic();

        // Ajout / retrait direct du panier localStorage
        const entries = [`- ${shoppingNames(ing, ratio).join(' + ')}`];

        if (typeof window !== 'undefined') {
            const cart = JSON.parse(window.localStorage.getItem('magic-shopping-list') || '{}');
            const recipeCart = cart[recipe.id] || { title: recipe.title, image: recipe.image, ingredients: [] };

            if (isNowChecked) {
                for (const entry of entries) {
                    if (!recipeCart.ingredients.some((i: any) => i.name === entry)) recipeCart.ingredients.push({ name: entry, checked: false });
                }
            } else {
                recipeCart.ingredients = recipeCart.ingredients.filter((i: any) => !entries.includes(i.name));
            }

            if (recipeCart.ingredients.length > 0) {
                cart[recipe.id] = recipeCart;
            } else {
                delete cart[recipe.id];
            }

            ecrireStock('magic-shopping-list', JSON.stringify(cart));
            window.dispatchEvent(new Event('shoppingListUpdated'));
        }
    };

    const copyIngredients = async () => {
        // Liste de courses réservée aux connectés.
        if (!authUser) { window.dispatchEvent(new Event('magic-open-auth')); return; }
        try {
            const selectedIngredients = recipe.ingredients
                .filter((_, idx) => checkedIngredients[idx])
                .map(ing => `- ${shoppingNames(ing, ratio).join(' + ')}`);

            if (selectedIngredients.length === 0) {
                alert('Veuillez cocher au moins un ingrédient à mettre dans votre panier ! 🛒');
                return;
            }

            const text = selectedIngredients.join('\n');
            const fullText = `🛒 Liste de courses : ${recipe.title}\n\n${text}`;

            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(fullText);
            } else {
                const textArea = document.createElement("textarea");
                textArea.value = fullText;
                document.body.appendChild(textArea);
                textArea.select();
                document.execCommand('copy');
                document.body.removeChild(textArea);
            }

            if (typeof window !== 'undefined') {
                const existingData = JSON.parse(window.localStorage.getItem('magic-shopping-list') || '{}');
                
                // On transforme les strings en objets pour gérer le "coché"
                const ingredientObjects = selectedIngredients.map(name => ({
                    name,
                    checked: false
                }));

                existingData[recipe.id] = {
                    title: recipe.title,
                    image: recipe.image,
                    ingredients: ingredientObjects
                };
                ecrireStock('magic-shopping-list', JSON.stringify(existingData));
                
                // Notifier le Header immédiatement
                window.dispatchEvent(new Event('shoppingListUpdated'));
                triggerHaptic();
            }
        } catch (err) {
            console.error('Erreur lors de la copie/ajout à la liste:', err);
            alert('Impossible de copier la liste automatiquement.');
        }
    };

    const difficultyColors = {
        facile: '#10b981',
        moyen: '#f59e0b',
        difficile: '#ef4444'
    };

    // Animation for progression
    const progress = useMemo(() => {
        const checkedCount = checkedSteps.filter(Boolean).length;
        return recipe.steps.length > 0 ? (checkedCount / recipe.steps.length) * 100 : 0;
    }, [checkedSteps, recipe.steps.length]);

    // Pilule blanche des onglets : sa position suit la vraie largeur du bouton actif.
    const tabsBarRef = useRef<HTMLDivElement | null>(null);
    const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const [tabInd, setTabInd] = useState({ left: 4, width: 0 });
    /** Vrai dès que l'utilisateur a lui-même changé d'onglet : la pastille peut glisser. */
    const [ongletChoisi, setOngletChoisi] = useState(false);
    /*
     * Mesure AVANT le premier rendu, et non après.
     *
     * L'indicateur naissait à `width: 0` puis recevait sa vraie largeur une fois
     * la carte peinte. Or sa transition est en cubic-bezier(0.34, 1.56, …) : ce
     * 1,56 dépasse la cible avant d'y revenir. Chaque carte affichée faisait donc
     * rebondir la pastille blanche sous les onglets — mesuré sur l'appareil,
     * quatre fois en quelques balayages. Posée en useLayoutEffect, la largeur est
     * déjà la bonne à la première image : plus rien à animer. Le rebond reste,
     * lui, quand on change d'onglet — c'est là qu'il a du sens.
     */
    useLayoutEffect(() => {
        const measureTab = () => {
            const btn = tabRefs.current[activeTab];
            const bar = tabsBarRef.current;
            if (!btn || !bar) return;
            setTabInd({ left: btn.offsetLeft, width: btn.offsetWidth });
        };
        measureTab();
        // La fiche s'ouvre en animation et les polices arrivent après le premier
        // rendu : au montage la barre mesure encore 0. On observe sa taille au lieu
        // de deviner un délai.
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureTab) : null;
        if (ro && tabsBarRef.current) ro.observe(tabsBarRef.current);
        window.addEventListener('resize', measureTab);
        return () => { ro?.disconnect(); window.removeEventListener('resize', measureTab); };
    }, [activeTab, recipe.id]);

    const isSpeakingRef = useRef(false);
    // `focusMode` capturé dans une closure vaut encore `false` juste après le clic
    // qui l'active (le re-render n'a pas eu lieu). Les callbacks de la synthèse et
    // de la reconnaissance lisent donc ce ref, jamais l'état.
    const focusModeRef = useRef(false);
    const spokenRef = useRef<number | null>(null); // dernière étape lue à voix haute
    useEffect(() => { focusModeRef.current = focusMode; }, [focusMode]);

    // iOS/Chrome : précharge la liste des voix (getVoices() est vide au 1er accès
    // tant que 'voiceschanged' n'a pas été émis) → 1er speak() a une voix FR dispo.
    useEffect(() => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
        try {
            window.speechSynthesis.getVoices();
            window.speechSynthesis.onvoiceschanged = () => { window.speechSynthesis.getVoices(); };
        } catch (e) { /* noop */ }
    }, []);

    /**
     * La meilleure voix française de l'appareil (même règle que Pilvoice, où la
     * voix fonctionne) : fr-FR d'abord, voix « améliorée/premium » et locale
     * avant les voix réseau. Sans voix choisie, iOS reste parfois muet.
     */
    const voixFr = () => {
        try {
            const vs = window.speechSynthesis.getVoices().filter((v) => /^fr/i.test(v.lang || ''));
            const note = (v: SpeechSynthesisVoice) =>
                (/fr[-_]FR/i.test(v.lang) ? 10 : 0) + (/premium|enhanced|améliorée|siri/i.test(v.name) ? 6 : 0) + (v.localService ? 3 : 0);
            return vs.sort((x, y) => note(y) - note(x))[0] || null;
        } catch { return null; }
    };

    /** Le texte annoncé pour une étape : où l'on en est, puis quoi faire. */
    const texteEtape = (i: number) => {
        const n = recipe.steps.length;
        const rang = n <= 1 ? '' : i === n - 1 ? `Dernière étape. ` : `Étape ${i + 1} sur ${n}. `;
        return rang + scaleStepText(stripHtml(recipe.steps[i] || ''), ratio);
    };

    /**
     * Parler, dans l'ordre que l'iPhone impose.
     *
     * Tant que le micro est ouvert, iOS garde l'audio en mode ENREGISTREMENT et
     * la synthèse ne sort pas (ou ne démarre jamais). L'ancien code ne coupait le
     * micro qu'au début de la lecture (`onstart`)… qui n'arrivait donc jamais :
     * après le premier « suivant », plus rien n'était lu. Désormais :
     *   1. on marque « je parle » tout de suite (le micro ne se rouvre plus) ;
     *   2. on COUPE le micro, on laisse 350 ms à iOS pour rendre l'audio ;
     *   3. on parle ; à la fin de la phrase, le micro se rouvre.
     * Le tout premier énoncé (bouton « Lancer la préparation ») part sans délai :
     * il doit rester dans le geste du doigt, et le micro n'est pas encore ouvert.
     */
    const genVoixRef = useRef(0);
    const speak = (text: string) => {
        if (typeof window === 'undefined') return;
        isSpeakingRef.current = true;
        const enCours = !!recognitionRef.current;
        if (recognitionRef.current) {
            try { recognitionRef.current.abort ? recognitionRef.current.abort() : recognitionRef.current.stop(); } catch (e) { /* noop */ }
            recognitionRef.current = null;
        }
        setIsListening(false);

        const gen = ++genVoixRef.current;
        taireVoix();
        const lancer = () => {
            const propre = stripHtml(text);
            let fini = false;
            const finir = () => {
                if (fini || gen !== genVoixRef.current) return; fini = true;
                isSpeakingRef.current = false;
                if (focusModeRef.current && voiceOnRef.current) setTimeout(() => startRecognitionRef.current(), 400);
            };

            // La voix naturelle (service), jouée dans la balise <audio> débloquée au
            // geste. Comme Pilvoice : jamais de voix robot. Si le service ne répond
            // pas, même après un second essai, on se tait ; l'étape reste à l'écran.
            void direNaturel(propre).then((ok) => {
                if (gen !== genVoixRef.current) return;
                if (!ok) console.warn('[voix] voix naturelle indisponible pour cette étape');
                finir();
            });
        };
        if (enCours) setTimeout(lancer, 350); else lancer();
    };

    /*
     * Ingrédients de l'étape + vidéo TikTok, même logique que sur ordinateur :
     * une pilule sous la carte d'étape liste ce qu'il faut POUR CETTE ÉTAPE ; « Voir
     * la vidéo » la retourne sur elle-même et la vidéo se joue sur sa face arrière.
     * Le téléphone n'a pas la place d'une tuile à côté : la pilule s'agrandit vers
     * le haut, par-dessus la carte d'étape, qui ne bouge pas et reste en attente.
     * La croix la ramène à sa taille, côté ingrédients.
     */
    const focusContentRef = useRef<HTMLDivElement>(null);
    const ingredientsEtape = useMemo(
        () => ingredientsDeLEtape(stripHtml(recipe.steps[activeStepIndex] || ''), recipe.ingredients),
        [recipe.steps, recipe.ingredients, activeStepIndex],
    );
    // Hauteur de la pilule : juste ce qu'il faut pour que TOUTES les pastilles tiennent
    // (on simule le retour à la ligne : ~311 px utiles, ~6,1 px par caractère ; 5 lignes au plus).
    const pileH = useMemo(() => {
        if (!ingredientsEtape.length) return 96;
        const LARGEUR = 311;
        let lignes = 1, x = 0;
        for (const ing of ingredientsEtape) {
            const nom = String(ing.name || '').replace(/\s*\([^)]*\)/g, '').trim();
            const w = Math.min(LARGEUR, (nom.length + String(ing.quantity ?? '').length + 1) * 6.1 + 26);
            if (x > 0 && x + w > LARGEUR) { lignes++; x = 0; }
            x += w + 5;
        }
        return 42 + Math.min(lignes, 5) * 29 + 18;
    }, [ingredientsEtape]);
    // Minuteurs de CETTE recette : celui de l'étape remplace la liste (tuile qui se retourne),
    // les autres s'empilent dessous en pilules.
    const etapeMinuteur = recipe.steps[activeStepIndex] || '';
    const dureeEtape = parseDuration(etapeMinuteur);
    const libelleEtape = libelleMinuteur(etapeMinuteur);
    const chronoEtape = dureeEtape ? timers.find((t) => t.recipeId === recipe.id && t.label === libelleEtape) : undefined;
    const autresChronos = timers.filter((t) => t.recipeId === recipe.id && t.id !== chronoEtape?.id);
    const hauteurPile = (chronoEtape ? Math.max(pileH, 184) : pileH)
        + (dureeEtape && !chronoEtape ? 44 : 0)
        + (autresChronos.length ? 10 + Math.min(autresChronos.length, 3) * 50 : 0);
    const lancerChronoEtape = () => {
        if (!dureeEtape) return;
        startTimer(dureeEtape, libelleEtape, recipe.id, { titre: recipe.title, image: recipe.image, etape: activeStepIndex }, nomPourAnnonce(etapeMinuteur, recipe.ingredients));
        triggerHaptic();
    };
    const tiktokId = recipe.videoHtml?.match(/data-video-id="(\d+)"/)?.[1] || null;
    const [videoPlein, setVideoPlein] = useState(false);   // pilule retournée et agrandie
    const [videoMonte, setVideoMonte] = useState(false);   // lecteur présent (démonté après le retour)
    const [pilulePx, setPilulePx] = useState(0);    // hauteur agrandie
    const ouvrirVideo = () => {
        if (!tiktokId) return;
        genVoixRef.current++;          // annule la lecture en cours (et ses suites)
        taireVoix();
        isSpeakingRef.current = false;
        // La carte d'étape garde la hauteur de son texte et le bloc est centré : la
        // pilule ne s'agrandit que jusqu'au haut de la zone libre (carte + marge au-dessus).
        const zone = focusContentRef.current;
        const carte = zone?.firstElementChild as HTMLElement | null;
        if (zone && carte) {
            const bloc = carte.offsetHeight + 10 + pileH;
            const marge = Math.max(0, (zone.clientHeight - bloc) / 2);
            setPilulePx(Math.max(pileH, Math.min(zone.clientHeight - 16, bloc + marge)));
        } else {
            setPilulePx(pileH);
        }
        setVideoMonte(true);
        setVideoPlein(true);
    };
    const fermerVideo = () => {
        setVideoPlein(false);
        setTimeout(() => setVideoMonte(false), 800);   // le lecteur s'arrête après le demi-tour
    };
    useEffect(() => { if (!focusMode) { setVideoPlein(false); setVideoMonte(false); } }, [focusMode]);

    const recognitionRef = useRef<any>(null);

    const handleNextStep = () => {
        if (!checkedSteps[activeStepIndex]) toggleStep(activeStepIndex);
        if (activeStepIndex < recipe.steps.length - 1) {
            const nextIdx = activeStepIndex + 1;
            setActiveStepIndex(nextIdx);
            
            // Lancer le timer de l'étape suivante si elle contient un temps
            const nextStep = recipe.steps[nextIdx];
            const minutes = parseDuration(nextStep);
            if (minutes) {
                const cleanLabel = stripHtml(nextStep);
                const shortLabel = cleanLabel.length > 50
                    ? cleanLabel.substring(0, 47) + '...'
                    : cleanLabel;
                demarrerSiAbsent(minutes, shortLabel, recipe.id, { titre: recipe.title, image: recipe.image, etape: nextIdx }, nomPourAnnonce(nextStep, recipe.ingredients));
            }
        } else {
            // Recette finie : on arrête ses minuteurs.
            timers.filter((t) => t.recipeId === recipe.id).forEach((t) => stopTimer(t.id));
            setTermine(true);
            speak('C’est terminé. Bon appétit ! Dites « quitter » pour fermer.');
        }
    };

    const handlePrevStep = () => {
        if (activeStepIndex > 0) {
            setActiveStepIndex(prev => prev - 1);
        } else {
            speak('Vous êtes à la première étape. ' + texteEtape(0));
        }
    };

    const handleRepeatStep = () => {
        speak(texteEtape(activeStepIndex));
    };

    // « Ingrédients » : on lit ce qu'il faut sortir pour CETTE étape, quantités ajustées aux portions.
    const lireIngredientsEtape = () => {
        if (!ingredientsEtape.length) { speak("Aucun ingrédient à sortir pour cette étape."); return; }
        const liste = ingredientsEtape
            .map((i) => `${i.quantity ? scaleQuantity(i.quantity, ratio) + ' ' : ''}${(i.name || '').replace(/\s*\([^)]*\)/g, '').trim()}`.trim())
            .join(', ');
        speak(`Pour cette étape : ${liste}.`);
    };
    // « Lance le minuteur » / « arrête le minuteur », sans toucher l'écran.
    const piloterMinuteur = (action: 'lancer' | 'arreter') => {
        if (action === 'lancer') {
            if (!dureeEtape) { speak("Cette étape n'a pas de durée."); return; }
            if (chronoEtape) { speak("Le minuteur tourne déjà."); return; }
            lancerChronoEtape();
            speak(`Minuteur lancé : ${dureeEtape} minutes.`);
        } else {
            const cible = chronoEtape || autresChronos[0];
            if (!cible) { speak("Aucun minuteur en cours."); return; }
            stopTimer(cible.id);
            speak("Minuteur arrêté.");
        }
    };

    // Refs pour accéder aux handlers frais dans les closures de l'écoute vocale
    const handlersRef = useRef({ handleNextStep, handlePrevStep, handleRepeatStep, lireIngredientsEtape, piloterMinuteur });
    handlersRef.current = { handleNextStep, handlePrevStep, handleRepeatStep, lireIngredientsEtape, piloterMinuteur };

    // Micro activé par l'utilisateur (tap-to-talk). Un ref pour que les closures
    // de reconnaissance (onend/speak) voient toujours l'état à jour.
    const voiceOnRef = useRef(false);

    // Voice recognition logic moved to stable scope
    const startRecognition = useCallback(() => {
        if (typeof window !== 'undefined') {
            const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
            if (!SpeechRecognition && voiceOnRef.current) { setMicIndispo(true); return; }
            if (SpeechRecognition && !recognitionRef.current && focusModeRef.current && voiceOnRef.current && !isSpeakingRef.current) {
                const recognition = new SpeechRecognition();
                recognition.lang = 'fr-FR';
                recognition.continuous = true;
                // Résultats PROVISOIRES : sur iPhone, en mode continu, le résultat
                // définitif n'arrive parfois qu'après un long silence — « suivant »
                // ne répondait alors jamais. On réagit dès qu'on l'entend.
                recognition.interimResults = true;
                
                recognition.onstart = () => {
                    setIsListening(true);
                    console.log('🎤 Micro activé');
                };
                recognition.onend = () => {
                    // Une écoute coupée pour laisser parler l'appli se termine en
                    // retard : elle ne doit pas effacer celle qui a pris sa place.
                    if (recognitionRef.current && recognitionRef.current !== recognition) return;
                    setIsListening(false);
                    recognitionRef.current = null;
                    if (focusModeRef.current && voiceOnRef.current && !isSpeakingRef.current) {
                        setTimeout(() => startRecognitionRef.current(), 250);
                    }
                };
                
                recognition.onresult = (event: any) => {
                    if (isSpeakingRef.current) return;

                    const transcript = (event.results[event.results.length - 1][0].transcript || '').toLowerCase().trim();
                    setEntendu(transcript.slice(-36));
                    // Un ordre à la fois : l'écoute provisoire répète la même phrase
                    // à chaque mise à jour.
                    if (Date.now() - derniereCommandeRef.current < 1800) return;
                    const commande = analyserCommande(transcript) || '';
                    if (commande) {
                        derniereCommandeRef.current = Date.now();
                        // On coupe l'écoute : la phrase suivante sera lue, puis le micro
                        // reprendra à zéro (sinon l'ancienne transcription se rejoue).
                        try { recognition.abort(); } catch (e) { /* noop */ }
                        recognitionRef.current = null;
                        setIsListening(false);
                        if (commande === 'suivant') handlersRef.current.handleNextStep();
                        else if (commande === 'precedent') handlersRef.current.handlePrevStep();
                        else if (commande === 'repete') handlersRef.current.handleRepeatStep();
                        else if (commande === 'ingredients') handlersRef.current.lireIngredientsEtape();
                        else if (commande === 'minuteur') handlersRef.current.piloterMinuteur('lancer');
                        else if (commande === 'stop-minuteur') handlersRef.current.piloterMinuteur('arreter');
                        else setFocusMode(false);
                        return;
                    }
                };

                recognition.onerror = (err: any) => {
                    // Micro refusé : inutile de relancer en boucle, on le dit.
                    if (err.error === 'not-allowed' || err.error === 'service-not-allowed') {
                        voiceOnRef.current = false; setMicDemande(false);
                        setMicRefus(true);
                        return;
                    }
                    if (err.error !== 'no-speech' && err.error !== 'aborted') {
                        console.error('❌ Erreur Micro:', err.error);
                    }
                };
                
                try {
                    recognition.start();
                    recognitionRef.current = recognition;
                } catch (e) {
                    recognitionRef.current = null;
                }
            }
        }
    }, []);

    // Les callbacks de la reconnaissance se rappellent eux-mêmes : passer par un ref
    // évite la dépendance circulaire (startRecognition qui se cite dans ses deps).
    const startRecognitionRef = useRef(startRecognition);
    useEffect(() => { startRecognitionRef.current = startRecognition; }, [startRecognition]);

    // Chien de garde : sur mobile la reconnaissance s'arrête toute seule (silence,
    // passage en arrière-plan, fin de la lecture). Tant que le micro est demandé,
    // on le relance — sinon l'icône reste allumée et plus rien n'est entendu.
    useEffect(() => {
        if (!focusMode) return;
        const id = setInterval(() => {
            if (voiceOnRef.current && !recognitionRef.current && !isSpeakingRef.current) startRecognitionRef.current();
        }, 1500);
        return () => clearInterval(id);
    }, [focusMode]);

    // Tap-to-talk : le tap fournit le geste utilisateur exigé par iOS Safari.
    const toggleMic = useCallback(() => {
        setMicRefus(false);
        if (voiceOnRef.current) {
            voiceOnRef.current = false;
            setMicDemande(false);
            setIsListening(false);
            if (recognitionRef.current) { try { recognitionRef.current.stop(); } catch (e) {} recognitionRef.current = null; }
            return;
        }
        // Coupe une éventuelle synthèse en cours pour ne pas s'auto-écouter.
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
        isSpeakingRef.current = false;
        voiceOnRef.current = true;
        setMicDemande(true);
        startRecognition();
    }, [startRecognition]);

    // Voice recognition & TTS effect
    useEffect(() => {
        if (!focusMode) {
            voiceOnRef.current = false;
            setMicDemande(false);
            taireVoix();
            if (recognitionRef.current) {
                try {
                    recognitionRef.current.stop();
                } catch (e) {}
                recognitionRef.current = null;
            }
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
            }
        }
        return () => {
            if (recognitionRef.current) {
                try {
                    recognitionRef.current.stop();
                } catch (e) {}
                recognitionRef.current = null;
            }
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
            }
        };
    }, [focusMode, startRecognition]);

    // Lecture à voix haute de l'étape courante.
    // `focusMode` DOIT être dans les deps : à l'entrée en mode préparation,
    // activeStepIndex vaut déjà 0 et ne change pas → sans lui, l'effet ne se rejoue
    // jamais et la 1re étape n'est jamais lue (ça ne parlait qu'à partir de « Suivant »).
    useEffect(() => {
        if (!focusMode) { spokenRef.current = null; return; }
        if (spokenRef.current === activeStepIndex) return; // déjà lue dans le geste
        spokenRef.current = activeStepIndex;
        speak(texteEtape(activeStepIndex));
        // L'étape d'après se prépare pendant qu'on écoute celle-ci : pas d'attente.
        if (activeStepIndex + 1 < recipe.steps.length) precharger(texteEtape(activeStepIndex + 1));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeStepIndex, focusMode]);

    const checkedCount = checkedIngredients.filter(Boolean).length;

    const countryFlags: Record<string, string> = {
        france: '🇫🇷', italie: '🇮🇹', espagne: '🇪🇸', grece: '🇬🇷', portugal: '🇵🇹', 
        liban: '🇱🇧', usa: '🇺🇸', mexique: '🇲🇽', orient: '🕌',
        autre: '🗺️'
    };

    const countryColors: Record<string, string> = {
        france: '#0055A4', italie: '#008C45', espagne: '#F1BF00', grece: '#005BAE',
        liban: '#EE161F', usa: '#3C3B6E', mexique: '#006847', orient: '#C1272D',
        autre: '#666666'
    };
    
    const categoryLink = recipe.category === 'vegetarien' || (recipe.tags || []).some((tag) => /végé|vege|vegetarien/i.test(tag))
        ? 'vegetarien' : recipe.category;

    const recipeCountryTag = recipe.tags?.find(t => countryFlags[t.toLowerCase()]);
    const flag = recipeCountryTag ? countryFlags[recipeCountryTag.toLowerCase()] : null;
    const countryColor = recipeCountryTag ? countryColors[recipeCountryTag.toLowerCase()] : theme.accent;

    return (
        <>
            {!focusMode && !isModal && (
                <div className={styles.stickyHeaderMenu}>
                    <Header 
                        title={decodeHtml(recipe.title)} 
                        showBack={false} 
                        backUrl={`/category/${recipe.category}`}
                        large={true}
                        recipeId={recipe.id}
                    />
                    <MagicFilterBar 
                        activeTags={recipe.tags || []} 
                        onSelect={(tag: string) => {
                            if (tag === '') router.push('/');
                            else router.push(`/?tag=${tag}`);
                        }} 
                    />
                </div>
            )}
            {/* Ajouter au planificateur : la semaine s'affiche par-dessus la fiche. */}
            {planOpen && (
                <PlanPicker recipe={rawRecipe} open={true} onClose={() => setPlanOpen(false)} />
            )}

            <div
                ref={pageRef}
                className={`${styles.page} ${mounted ? styles.pageVisible : ''} ${isNavigating ? (slideDirection === 'left' ? styles.slideOutLeft : styles.slideOutRight) : ''} ${isModal ? styles.modalMode : ''}`}
                style={{
                    // @ts-ignore
                    '--dynamic-accent': theme.accent,
                    '--dynamic-accent-glow': theme.glow,
                    '--dynamic-accent-bg': theme.bg,
                    '--dynamic-accent-rgb': theme.rgb,
                    '--country-color': countryColor || theme.accent
                } as React.CSSProperties}
                onTouchStart={onTouchStart}
                onTouchEnd={onTouchEnd}
            >

            {/* Nouveau Hero Split-Screen UX Premium */}
            <div className={styles.heroNewLayout}>
                <div className={styles.heroGrid} style={{ alignItems: 'center', zIndex: 2, gap: '20px' }}>
                    {/* Colonne GAUCHE : Blabla (Infos) */}
                    <motion.div
                        className={styles.heroTextColumn}
                        // En sheet (swipe entre recettes) : pas d'anim d'entrée → sinon "rebond" à chaque remontage.
                        initial={isModal ? false : { opacity: 0, x: -70 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={isModal ? { duration: 0 } : { duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
                    >
                        {/* Barre d'action Catégorie Apple Style */}
                        <div className={styles.categoryCommandCenter}>
                            <div className={styles.commandSlot}>
                                <FavoriteButton
                                    recipeId={recipe.id}
                                    initialFavorite={recipe.isFavorite}
                                    imageUrl={recipe.image}
                                    className={styles['favorite-btn-action']}
                                    alwaysShow
                                    grosCoeur
                                />
                            </div>

                            <motion.a
                                className={styles.categoryTag}
                                href={`/?tag=${encodeURIComponent(categoryLink)}`}
                                aria-label={`Voir toutes les recettes de la catégorie ${categoryLink}`}
                                onClick={(e) => { e.preventDefault(); ouvrirTag(categoryLink); }}
                                style={{ 
                                    background: theme.bg, 
                                    color: theme.accent,
                                    '--country-color': countryColor 
                                } as React.CSSProperties}
                            >
                                <span>
                                    {(() => {
                                        const tags = recipe.tags?.map(t => t.toLowerCase()) || [];
                                        if (recipe.category === 'vegetarien' || tags.some(t => t.includes('végé') || t.includes('vege') || t.includes('vegetarien'))) {
                                            return 'VÉGÉTARIEN';
                                        }
                                        return recipe.category === 'aperitifs' ? 'APÉRITIFS' : recipe.category.toUpperCase();
                                    })()}
                                </span>
                                {flag && <span className={styles.categoryFlag}>{flag}</span>}
                            </motion.a>

                            {/* Même partage que partout ailleurs : la carte image, qui
                                porte le lien et le QR code. L'état existait déjà ici,
                                mais rien ne l'ouvrait — la carte y était inaccessible. */}
                            <button
                                className={styles['share-btn-action']}
                                onClick={() => setShowShareCard(true)}
                                aria-label="Partager la recette"
                            >
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M12 15V3" /><path d="m8 7 4-4 4 4" /><path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" />
                                </svg>
                            </button>
                        </div>

                        <div className={styles.heroMainContent}>
                            <h1 className={styles.heroTitleElegant}>
                                <Link href={`/recipe/${recipe.id}`} className={styles.heroTitleLink}>
                                    <SplitTitle text={decodeHtml(recipe.title)} noAnimation={true} plain />
                                </Link>
                            </h1>
                            
                            {recipe.description && (
                                <div 
                                    className={styles.heroDescription}
                                    dangerouslySetInnerHTML={{ __html: decodeHtml(recipe.description) }}
                                />
                            )}
                        </div>

                        {/* Le bouton d'action et le prix vont de pair : ce que le plat
                            demande de gestes, et ce qu'il coûte. */}
                        <div className={styles.heroActionsRow}>
                        {recipe.category !== 'restaurant' && recipe.steps.length > 0 && !focusMode && (
                            <button className={styles.heroFocusBtn} onClick={() => {
                                // Mise en place d'abord (si la recette a des ingrédients) ; la recette
                                // ne démarre qu'au bouton « Commencer », dans son propre geste.
                                if (recipe.ingredients.length > 0) {
                                    debloquerVoix();
                                    setMiseEnPlace(true);
                                    return;
                                }
                                demarrerPreparation();
                            }}>
                                <span className={styles.focusBtnIcon}>
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                        <polygon points="5 3 19 12 5 21 5 3" fill="currentColor" />
                                    </svg>
                                </span>
                                <span className={styles.focusBtnText}>Lancer la préparation</span>
                            </button>
                        )}
                        {/* Caser le plat dans la semaine sans quitter sa fiche.
                            Une recette qui n'entre dans aucun créneau (restaurant,
                            sauce…) ne montre pas le bouton. */}
                        {!hidePlanButton && !focusMode && (placesPour(recipe).semaine || placesPour(recipe).courses.length > 0) && (
                            <button
                                type="button"
                                className={styles.heroPlanBtn}
                                onClick={() => { triggerHaptic(); setPlanOpen(true); }}
                            >
                                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden>
                                    <path d="M8 3v3M16 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM12 12v5M9.5 14.5h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                                <span>Planifier</span>
                            </button>
                        )}
                        </div>
                    </motion.div>

                    {/* Colonne DROITE : Photo avec Actions interactives */}
                    <div className={styles.heroImageColumn}>
                        {(recipe.category === 'restaurant' && recipe.restaurant?.photos?.length) ? (
                            /* Restaurant : galerie swipeable = photo principale + miniatures */
                            <RestaurantGallery
                                photos={recipe.restaurant.photos}
                                alt={recipe.title}
                                initialIndex={(recipe.restaurant.cover || 1) - 1}
                                onNextRestaurant={restoNav ? () => openResto(restoNav.next) : undefined}
                                onPrevRestaurant={restoNav ? () => openResto(restoNav.prev) : undefined}
                            />
                        ) : (
                        /* 1. Carte Image avec bouton Flamme superposé */
                        <div className={styles.imageCardContainer} ref={photoRef}>
                            {recipe.image ? (
                                // La fiche montre UNE photo en grand : l'exemplaire 1200 px.
                                <CookPhotoSwitcher
                                    key={cookPhotos.join('|')}
                                    original={grandePhoto(recipe.image)}
                                    alt={recipe.title}
                                    photos={cookPhotos}
                                />
                            ) : (
                                <div className={styles.imagePlaceholderLarge}>
                                    {recipe.category === 'aperitifs' ? '🍹' :
                                        recipe.category === 'desserts' ? '🍰' :
                                            recipe.category === 'plats' ? '🍲' : '🥗'}
                                </div>
                                )}
                            <div className={styles.imageGlassOverlay} />

                            {/* Superposition du bouton flamme (Vote) en haut à droite */}
                            <div className={styles.flameOverlay}>
                                <VoteButton
                                    recipeId={recipe.id}
                                    initialVotes={recipe.votes || 0}
                                />
                            </div>
                        </div>
                        )}

                        {/* 2. Hashtags centrés sous la photo */}
                        <div className={styles.detailsHashtags}>
                            {(() => {
                                const liste = tagsSpeciaux(recipe, (recipe.tags || []).filter(t => !countryFlags[t.toLowerCase()])).slice(0, 3);
                                // Toujours 2 pastilles sur la première rangée, la troisième dessous : même gabarit partout.
                                const rangees = [liste.slice(0, 2), liste.slice(2)].filter(r => r.length > 0);
                                return rangees.map((rangee, n) => (
                                    <div key={n} className={styles.detailsHashtagsRow}>
                                        {rangee.map(tag => (
                                            <button
                                                key={tag}
                                                type="button"
                                                className={`${styles.detailTag} ${styles.detailTagLink}`}
                                                onClick={() => ouvrirTag(tag)}
                                                aria-label={`Voir toutes les recettes ${tag}`}
                                            >
                                                #{tag.toUpperCase()}
                                            </button>
                                        ))}
                                    </div>
                                ));
                            })()}
                        </div>
                    </div>
                </div>
            </div>

            {/* Meta Strip - Hidden for restaurants as they are not recipes */}
            {recipe.category !== 'restaurant' && (
                <div className={styles.metaStrip}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%' }}>
                        {/* Ligne 1 */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
                            <div className={styles.metaItem} style={{ flex: 1 }}>
                                <div className={styles.metaLabel}>PRÉPARATION</div>
                                <div className={styles.metaValue}>{(timing.steps > 0 ? timing.prepTime : (recipe.prepTime || 15))} min</div>
                            </div>
                            <div className={styles.metaSeparator} />
                            <div className={styles.metaItem} style={{ flex: 1 }}>
                                <div className={styles.metaLabel}>CUISSON</div>
                                <div className={styles.metaValue}>{timing.cookTime > 0 ? `${timing.cookTime} min` : '—'}</div>
                            </div>
                            <div className={styles.metaSeparator} />
                            <div className={styles.metaItem} style={{ flex: 1 }}>
                                <div className={styles.metaLabel}>DIFFICULTÉ</div>
                                <div className={styles.metaValue}>
                                    <DifficultyMeter
                                        prepTime={timing.prepTime}
                                        cookTime={timing.cookTime}
                                        steps={timing.steps}
                                        difficulty={timing.difficulty}
                                        showCaption={false}
                                        // Dans la fiche qui défile, l'entrée à ressort
                                        // rejouait à chaque carte.
                                        anime={!isModal}
                                    />
                                </div>
                            </div>
                        </div>
                        {/*
                          * Le cadre d'informations.
                          *
                          * Une ligne = une étiquette à gauche, sa valeur à droite, toutes
                          * sur la même colonne. L'ancienne version empilait deux blocs
                          * centrés surmontés chacun de son titre en petites capitales —
                          * « MA NOTE », « CALORIES » — et rien ne s'alignait avec rien.
                          * Le titre du cadre a disparu avec eux : les étiquettes se
                          * suffisent.
                          */}
                        <div className={styles.infoCard}>
                            <div className={styles.infoRow}>
                                <span className={styles.infoLabel}>Prix moyen</span>
                                <span className={styles.infoValue}>{formatFourchette(prix) || '—'}</span>
                            </div>

                            <div className={styles.infoRow}>
                                <span className={styles.infoLabel}>
                                    {note.connecte ? 'Votre note' : 'Note'}
                                    <span className={styles.infoDeuxPoints}> : </span>
                                    <span className={styles.infoValue}>
                                        {(note.connecte ? note.mienne : note.moyenne) > 0
                                            ? (note.connecte ? note.mienne : note.moyenne).toFixed(1).replace('.', ',')
                                            : '—'}
                                        <span className={styles.infoSurCinq}>/5</span>
                                    </span>
                                    {note.votants > 0 && <span className={styles.infoVotants}> ({note.votants})</span>}
                                </span>
                                <StarRating recipeId={recipe.id} size="small" layout="ligne" onStats={setNote} />
                            </div>

                            {calorieEstimate && calorieEstimate.confidence !== 'low' && (
                                <div className={styles.infoRow}>
                                    <span className={styles.infoLabel}>Calories</span>
                                    <span className={styles.infoValue}>
                                        {calorieEstimate.perServing} kcal<span className={styles.infoUnite}>/pers.</span>
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Le Nutri-Score prend son propre cadre, sous celui des
                            informations : l'échelle A–E se déplie, et une ligne du
                            cadre voisin ne peut pas grandir sans pousser les autres. */}
                        {nutriscore && <NutriScore resultat={nutriscore} />}

                    </div>
                </div>
            )}

            {/* Fiche « Comme au resto ». Tout le contenu rédigé de ces fiches
                (plat préféré, ce qu'on a aimé, la table, l'adresse, les transports)
                dormait dans `steps` : le bloc d'onglets qui les affiche est coupé
                pour cette catégorie, et rien d'autre ne les rendait. */}
            {recipe.category === 'restaurant' && (
                <div className={styles.restaurantContent}>
                    <FicheResto
                        recipe={rawRecipe}
                        note={<StarRating recipeId={recipe.id} size="small" />}
                    />
                </div>
            )}

            {/* TABS */}
            {recipe.category !== 'restaurant' && (
                <div className={styles.tabsWrapper}>
                    <div className={styles.tabsBar} ref={tabsBarRef}>
                        {availableTabs.map((tab) => (
                            <button
                                key={tab.id}
                                ref={(el) => { tabRefs.current[tab.id] = el; }}
                                className={`${styles.tabBtn} ${activeTab === tab.id ? styles.tabBtnActive : ''}`}
                                onClick={() => switchTab(tab.id)}
                            >
                                <span>{tab.label}</span>
                                {tab.count !== undefined && (
                                    <span className={`${styles.tabCount} ${activeTab === tab.id ? styles.tabCountActive : ''}`}>
                                        {tab.count}
                                    </span>
                                )}
                            </button>
                        ))}
                        {/* Indicateur glissant : mesuré sur l'onglet actif, plus calculé
                            en fractions égales — les onglets n'ont pas la même largeur. */}
                        <div
                            className={styles.tabIndicator}
                            data-anime={ongletChoisi ? 'oui' : undefined}
                            style={{ left: tabInd.left, width: tabInd.width }}
                        />
                    </div>

                    {activeTab === 'ingredients' && (
                        <div className={styles.stickyPanelHeader}>
                            <div className={`${styles.converterCentered} ${styles.tuileOutils}`}>
                                {/* Panier : apparaît dès qu'un ingrédient est coché, à gauche des portions. */}
                                {checkedIngredients.filter(Boolean).length > 0 && (
                                    <button className={styles.cartPill} onClick={() => router.push('/tv-courses')} aria-label="Voir ma liste de courses">
                                        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                                            <circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" />
                                            <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                                        </svg>
                                        <span className={styles.cartPillCount}>{checkedIngredients.filter(Boolean).length}</span>
                                    </button>
                                )}
                                <PortionsControl value={servings} base={recipe.servings || 4} onChange={setServings} compact />
                                <MagicConverter />
                                <WinePairing recipeId={recipe.id} title={recipe.title} category={recipe.category} ingredients={rawRecipe.ingredients} compact  image={recipe.image} />
                                <CaveMatch recipe={rawRecipe} />
                            </div>
                        </div>
                    )}

                    {/* Contenu des tabs - scrollable individuellement */}
                    <div
                        className={styles.tabContent}
                        data-anime={ongletChoisi ? 'oui' : undefined}
                        ref={tabContentRef}
                        key={activeTab}
                    >

                        {/* TAB: Ingrédients */}
                        {activeTab === 'ingredients' && (
                            <div className={styles.tabPanel}>

                                <div className={`${styles.ingredientsGrid} ${styles.tuileIngredients}`}>
                                    {recipe.ingredients.map((ing, idx) => (
                                        <div
                                            key={idx}
                                            className={`${styles.ingredientCard} ${checkedIngredients[idx] ? styles.ingredientDone : ''}`}
                                            style={{ animationDelay: `${idx * 40}ms` }}
                                            onClick={() => toggleIngredient(idx)}
                                        >
                                            {/* Case ronde à cocher, à gauche (mode liste). */}
                                            <span className={`${styles.ingCheck} ${checkedIngredients[idx] ? styles.ingCheckOn : ''}`}>
                                                {checkedIngredients[idx] && (
                                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M4.5 12.5 9.5 17.5 19.5 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                                )}
                                            </span>

                                            {/* Photo ingrédient */}
                                            <div className={styles.ingIconWrap}>
                                                <IngredientImage name={ing.name} imageSrc={ing.image || getIngredientVisual(ing.name)} imgClassName={styles.ingImg} emojiClassName={styles.ingEmoji} />
                                            </div>

                                            <div className={styles.ingInfo}>
                                                {(() => {
                                                    let displayQty = ing.quantity;
                                                    // Nettoyage STRICT du nom pour l'affichage (Plus d'émojis, plus de Bowl)
                                                    // Nettoyage du nom pour l'affichage sans détruire les lignes
                                                    let displayName = ing.name
                                                        // .replace(/\n/g, ' ') // On garde les retours à la ligne
                                                        // .replace(/\s+/g, ' ')
                                                        // Supprime TOUS les caractères spéciaux / émojis du début
                                                        .replace(/^[\uD83C-\uDBFF\uDC00-\uDFFF\u2600-\u27BF\s]+/, '')
                                                        .trim();
                                                    
                                                    if (!displayQty) {
                                                        const qtyRegex = /^(\d+(?:[.,]\d+)?\s*(?:g|kg|ml|cl|l|cas|cac|c\.à\.s|c\.à\.c|c\.\s*à\s*(?:soupe|café)|verre|pincée|grammes?|millilitres?|centilitres?|boîtes?|boite|sachets?|pots?|bottes?|tasses?|filets?|tranches?|gousses?|morceaux?|cuillères?|pincées?)?)(?:\s+(.*))?$/i;
                                                        const match = displayName.match(qtyRegex);
                                                        if (match) {
                                                            displayQty = match[1].trim();
                                                            displayName = (match[2] || '').trim();
                                                        }
                                                    }

                                                    if (!displayQty && displayName) {
                                                         const wordQtyRegex = /^(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s+(.*)/i;
                                                         const match = displayName.match(wordQtyRegex);
                                                         if (match) {
                                                             displayQty = match[1];
                                                             displayName = match[2];
                                                         }
                                                    }

                                                    // Protection finale : si le nom commence encore par "De ", "D'"
                                                    displayName = displayName.replace(/^(?:de\s+|d'|du\s+|des\s+)/i, '').trim();
                                                    displayName = translateIngredientName(displayName);

                                                    return (
                                                        <>
                                                            <span className={styles.ingQty} style={{ color: 'var(--country-color, var(--dynamic-accent))' }}>{translateIngredientName(scaleQuantity(displayQty, ratio))}</span>
                                                            <span className={styles.ingName}>
                                                                {displayName.charAt(0).toUpperCase() + displayName.slice(1)}
                                                            </span>
                                                        </>
                                                    );
                                                })()}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* TAB: Étapes */}
                        {activeTab === 'steps' && (
                            <div className={styles.tabPanel}>
                                <div className={styles.stepsProgressBar}>
                                    <div className={styles.stepsProgressHeader}>
                                        <span className={styles.stepsProgressLabel}>Progression</span>
                                        <span className={styles.progressBadge}>{Math.round(progress)}%</span>
                                    </div>
                                    <div className={styles.progressTrack}>
                                        <div className={styles.progressFill} style={{ width: `${progress}%` }} />
                                    </div>
                                </div>

                                <div className={styles.stepsList} data-fiche={recipe.id}>
                                    {recipe.steps.map((step, index) => (
                                        <div
                                            key={index}
                                            data-etape={index}
                                            className={`${styles.stepCard} ${checkedSteps[index] ? styles.stepDone : ''} ${etapeAllumee === index ? styles.stepVisee : ''}`}
                                            onClick={() => toggleStep(index)}
                                            style={{ animationDelay: `${index * 50}ms` }}
                                        >
                                            <div className={styles.stepBubble}>
                                                {checkedSteps[index] ? (
                                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                        <polyline points="20 6 9 17 4 12" />
                                                    </svg>
                                                ) : (
                                                    <span>{index + 1}</span>
                                                )}
                                            </div>
                                            <div className={styles.stepBody}>
                                                <SmartText text={scaleStepText(step, ratio)} />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* TAB: Vidéo */}
                        {activeTab === 'video' && (
                            <div className={styles.tabPanel}>
                                <VideoSection videoHtml={recipe.videoHtml || ''} />
                                <CreatorCard
                                    videoHtml={recipe.videoHtml}
                                    tiktokHandle={recipe.tiktokHandle}
                                    tiktokAuthorUrl={recipe.tiktokAuthorUrl}
                                />
                            </div>
                        )}
                    </div>
                </div>
            )}
            {/* Recettes similaires */}
            {!focusMode && similarRecipes.length > 0 && (
                <div className={styles.similarSection}>
                    <div className={styles.similarKicker}>
                        {recipe.category === 'restaurant' ? 'Autres restaurants' : 'Recettes similaires'}
                    </div>
                    <div className={styles.similarGrid}>
                        {similarRecipes.map(r => (
                            <button
                                key={r.id}
                                className={styles.similarCard}
                                onClick={() => window.dispatchEvent(new CustomEvent('openRecipe', { detail: r }))}
                            >
                                <img src={r.image} alt={r.title} className={styles.similarImg} />
                                <div className={styles.similarName}>{r.title}</div>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {miseEnPlace && !focusMode && (
                <Portal>
                    <MiseEnPlace
                        titre={decodeHtml(recipe.title)}
                        image={recipe.image}
                        items={itemsMiseEnPlace}
                        servings={servings}
                        onServings={setServings}
                        onCommencer={() => { setMiseEnPlace(false); demarrerPreparation(); }}
                        onFermer={() => setMiseEnPlace(false)}
                    />
                </Portal>
            )}
            {focusMode && (
                /* Portail vers <body> : le sheet parent a un `transform`, ce qui en fait
                   le conteneur de référence des position:fixed → l'overlay « plein écran »
                   héritait du décalage du sheet et tombait sous l'écran (boutons injoignables). */
                <Portal>
                <div
                    className={styles.focusOverlay}
                    style={{
                        // @ts-ignore
                        '--dynamic-accent': theme.accent,
                        '--dynamic-accent-glow': theme.glow,
                        '--dynamic-accent-bg': theme.bg,
                        // @ts-ignore
                        '--echelle': echelleTexte.echelle
                    }}
                >
                    <div className={styles.focusHeader}>
                        {/* Miniature + titre : en pleine cuisine, on doit savoir d'un
                            coup d'œil quelle recette tourne. */}
                        {recipe.image && (
                            <img src={recipe.image} alt="" className={styles.focusThumb} draggable={false} onClick={() => { setFocusMode(false); triggerHaptic(); }} />
                        )}
                        {/* Toucher le titre (ou la miniature) revient à la recette. */}
                        <div className={styles.focusTitle} role="button" tabIndex={0} onClick={() => { setFocusMode(false); triggerHaptic(); }} style={{ cursor: 'pointer' }}>{decodeHtml(recipe.title)}</div>
                        <div className={styles.focusHeaderActions}>
                            <TailleTexte echelle={echelleTexte.echelle} plus={echelleTexte.plus} moins={echelleTexte.moins} />
                            <QuestionCuisine
                            grand
                            titre={decodeHtml(recipe.title)}
                            etape={stripHtml(recipe.steps[activeStepIndex] || '')}
                            ingredients={recipe.ingredients.map((i) => `${i.quantity || ''} ${i.name}`.trim())}
                        />
                            {/* Micro « tap-to-talk » : le tap fournit le geste utilisateur
                                exigé par iOS pour démarrer la reconnaissance vocale. */}
                            <button
                                className={`${styles.focusMic} ${micDemande ? styles.focusMicOn : ''}`}
                                aria-label={micDemande ? 'Couper le micro' : 'Activer le micro'}
                                onClick={() => { debloquerVoix(); triggerHaptic(); toggleMic(); }}
                            >
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="9" y="2" width="6" height="12" rx="3" />
                                    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                                </svg>
                            </button>
                            <button
                                className={styles.focusClose}
                                aria-label="Quitter le mode préparation"
                                onClick={() => { setFocusMode(false); triggerHaptic(); }}
                            >
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M6 6l12 12M18 6L6 18" />
                                </svg>
                            </button>
                        </div>
                    </div>

                    {/* Progress dans focus mode : on utilise le même calcul de progression que la vue habituelle */}
                    <div className={styles.focusProgress}>
                        <div className={styles.focusProgressFill} style={{ width: `${progress}%` }} />
                    </div>

                    <div className={styles.focusContent} ref={focusContentRef}>
                        {termine ? (
                            <motion.div
                                className={`${styles.focusStepCard} ${styles.focusFinCard}`}
                                initial={{ opacity: 0, scale: 0.94 }}
                                animate={{ opacity: 1, scale: 1 }}
                                transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                            >
                                <div className={styles.focusFinKicker}>Recette terminée</div>
                                <h2 className={styles.focusFinTitre}>{decodeHtml(recipe.title)}</h2>
                                <p className={styles.focusFinTexte}>
                                    {recipe.steps.length} étape{recipe.steps.length > 1 ? 's passées' : ' passée'}. Bon appétit.
                                </p>
                                <button
                                    className={styles.focusFinBtn}
                                    onClick={() => { setTermine(false); setFocusMode(false); }}
                                >
                                    Fermer
                                </button>
                            </motion.div>
                        ) : (
                        <AnimatePresence mode="wait">
                            <motion.div
                                key={activeStepIndex}
                                className={styles.focusStepCard}
                                initial={{ opacity: 0, scale: 0.9 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 1.1 }}
                                transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                                onClick={() => {
                                    handleNextStep();
                                    triggerHaptic();
                                }}
                                style={{ cursor: 'pointer' }}
                            >
                                <div className={styles.focusStepHeader}>
                                    <div className={styles.focusStepNumber}>Étape {activeStepIndex + 1} / {recipe.steps.length}</div>
                                    {isListening && (
                                        <div className={styles.listeningHud}>
                                            <div className={styles.listeningDot} />
                                            <span>Assistant Actif</span>
                                        </div>
                                    )}
                                </div>
                                <h2 className={styles.focusStepText}>
                                    <SmartText text={scaleStepText(recipe.steps[activeStepIndex], ratio)} />
                                </h2>
                            </motion.div>
                        </AnimatePresence>
                        )}

                        {!termine && (
                            <aside
                                className={styles.focusIngTile}
                                aria-label="Ingrédients de cette étape"
                                style={{ height: videoPlein ? pilulePx : hauteurPile, marginTop: videoPlein ? -(pilulePx - hauteurPile) : 0 }}
                            >
                                <div className={`${styles.focusIngFlip} ${videoPlein ? styles.focusIngRetourne : ''}`}>
                                    {/* Face avant : les ingrédients de l'étape */}
                                    <div className={`${styles.focusIngFace} ${styles.focusIngFront}`} aria-hidden={videoPlein}>
                                        <motion.div
                                            key={`ing-${activeStepIndex}`}
                                            className={styles.focusIngFrontInner}
                                            initial={{ opacity: 0, y: 8 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                                        >
                                            <div className={styles.focusIngHead}>
                                                <div className={styles.focusIngKicker}>Pour cette étape</div>
                                                {tiktokId && (
                                                    <button type="button" className={styles.focusIngVideo} tabIndex={videoPlein ? -1 : 0} onClick={() => { ouvrirVideo(); triggerHaptic(); }}>
                                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                                                            <polygon points="6 3 20 12 6 21 6 3" />
                                                        </svg>
                                                        <span>Voir la vidéo</span>
                                                    </button>
                                                )}
                                            </div>
                                            {chronoEtape ? (
                                                <MinuteurEtape
                                                    compact
                                                    duration={chronoEtape.duration}
                                                    remaining={chronoEtape.remaining}
                                                    libelle={libelleEtape}
                                                    enPause={chronoEtape.enPause}
                                                    onBasculer={() => { togglePause(chronoEtape.id); triggerHaptic(); }}
                                                    onArreter={() => { stopTimer(chronoEtape.id); triggerHaptic(); }}
                                                />
                                            ) : ingredientsEtape.length > 0 ? (
                                                <ul className={`${styles.focusIngList} ${ingredientsEtape.length > 3 ? styles.focusIngDeuxCol : ''}`}>
                                                    {ingredientsEtape.map((ing, i) => {
                                                        const l = libelleIngredient(ing.name, ing.quantity, (q) => scaleQuantity(q, ratio)); const nom = l.nom;
                                                        return (
                                                            <li key={`${nom}-${i}`} className={styles.focusIngItem}>
                                                                <span className={styles.focusIngName}>{nom}</span>
                                                                {l.quantite && (
                                                                    <span className={styles.focusIngQty}>{l.quantite}</span>
                                                                )}
                                                            </li>
                                                        );
                                                    })}
                                                </ul>
                                            ) : (
                                                <div className={styles.focusIngNone}>Aucun ingrédient à sortir pour cette étape.</div>
                                            )}
                                            {dureeEtape && !chronoEtape && (
                                                <button type="button" className={styles.focusIngVideo} onClick={lancerChronoEtape}>
                                                    <span>Lancer le minuteur · {dureeEtape} min</span>
                                                </button>
                                            )}
                                            {autresChronos.length > 0 && (
                                                <ul className={minuteurStyles.liste} aria-label="Autres minuteurs">
                                                    <AnimatePresence initial={false}>
                                                        {autresChronos.slice(0, 3).map((t) => (
                                                            <MiniMinuteur
                                                                key={t.id}
                                                                duration={t.duration}
                                                                remaining={t.remaining}
                                                                libelle={t.label}
                                                                enPause={t.enPause}
                                                                onBasculer={() => { togglePause(t.id); triggerHaptic(); }}
                                                                onArreter={() => { stopTimer(t.id); triggerHaptic(); }}
                                                            />
                                                        ))}
                                                    </AnimatePresence>
                                                </ul>
                                            )}
                                        </motion.div>
                                    </div>
                                    {/* Face arrière : la vidéo TikTok, dans la pilule */}
                                    {tiktokId && (
                                        <div className={`${styles.focusIngFace} ${styles.focusIngBack}`} aria-hidden={!videoPlein}>
                                            {videoMonte && (
                                                <iframe
                                                    className={styles.focusIngVideoFrame}
                                                    src={`https://www.tiktok.com/player/v1/${tiktokId}?autoplay=1&loop=1&controls=1&progress_bar=1&play_button=1&volume_control=1&fullscreen_button=1&music_info=0&description=0&rel=0`}
                                                    allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                                                    allowFullScreen
                                                    title={`Vidéo : ${decodeHtml(recipe.title)}`}
                                                />
                                            )}
                                            <button type="button" className={styles.focusIngClose} tabIndex={videoPlein ? 0 : -1} onClick={() => { fermerVideo(); triggerHaptic(); }} aria-label="Fermer la vidéo" title="Fermer la vidéo">✕</button>
                                        </div>
                                    )}
                                </div>
                            </aside>
                        )}
                    </div>

                    {/* CONTRÔLES TACTILES ET VOCAUX (HUD FLOTTANT) */}
                    <div className={styles.focusHudWrapper}>
                        <motion.div 
                            className={styles.focusHud}
                            initial={{ y: 50, opacity: 0 }}
                            animate={{ y: 0, opacity: 1 }}
                            transition={{ delay: 0.5, duration: 0.8 }}
                        >
                            <button
                                className={`${styles.hudBtn} ${styles.hudBtnPrev}`}
                                disabled={activeStepIndex === 0}
                                onClick={() => {
                                    handlePrevStep();
                                    triggerHaptic();
                                }}
                            >
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M15 18l-6-6 6-6" />
                                </svg>
                                <span>Précédent</span>
                            </button>

                            <button
                                className={`${styles.hudBtn} ${styles.hudBtnRepeat}`}
                                onClick={() => {
                                    handleRepeatStep();
                                    triggerHaptic();
                                }}
                            >
                                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M1 4v6h6" />
                                    <path d="M3.51 15a9 9 0 102.13-9.36L1 10" />
                                </svg>
                            </button>

                            <button
                                className={`${styles.hudBtn} ${styles.hudBtnNext}`}
                                onClick={() => {
                                    handleNextStep();
                                    triggerHaptic();
                                }}
                            >
                                {activeStepIndex === recipe.steps.length - 1 ? (
                                    <>
                                        <span>Terminer</span>
                                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                            <polyline points="20 6 9 17 4 12" />
                                        </svg>
                                    </>
                                ) : (
                                    <>
                                        <span>Suivant</span>
                                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M9 18l6-6-6-6" />
                                        </svg>
                                    </>
                                )}
                            </button>
                        </motion.div>
                        
                        {/* Indicateur vocal basique */}
                        <div className={styles.voiceCommandsHint} role="status">
                            {micIndispo
                                ? 'Commande vocale indisponible ici'
                                : micRefus
                                ? 'Micro refusé — autorise le micro dans Réglages › Safari, puis touche 🎙'
                                : !micDemande
                                    ? 'Micro coupé — touche 🎙 pour piloter à la voix'
                                    : isListening
                                        ? <>🎙 À l’écoute{entendu ? <><br />J’ai entendu : « {entendu} »</> : null}</>
                                        : 'Lecture de l’étape…'}
                        </div>
                    </div>
                </div>
                </Portal>
            )}

            {/* Carnet "J'ai cuisiné" + note perso : connectés uniquement (composant auto-gaté). */}
            {/* Une adresse et une recette n'appellent pas le même conseil. */}
            <Tip id={recipe.category === 'restaurant' ? 'resto' : 'fiche'} delay={1600} />
            {!focusMode && recipe.category !== 'restaurant' && <div className={styles.blocBas}><CookingJournal recipeId={recipe.id} image={recipe.image} recipe={recipe} onPartager={() => setShowShareCard(true)} /></div>}

            {/* Commentaires : lisibles par tous. Publier reste réservé aux connectés (géré dans le composant). */}
            {!focusMode && <div className={styles.blocBas}><CommentSection recipeId={String(recipe.id)} /></div>}
        </div>

        {showShareCard && <RecipeShareCard recipe={rawRecipe} onClose={() => setShowShareCard(false)} />}
        </>
    );
}

function IngredientImage({ name, imageSrc, imgClassName, emojiClassName }: {
    name: string; imageSrc: string | null; imgClassName: string; emojiClassName: string;
}) {
    const [errored, setErrored] = useState(false);
    const n = (name || '').toLowerCase();
    const emoji = n.includes('miel') || n.includes('honey') ? '🍯'
        : n.includes('poivron') ? '🫑'
        : n.includes('herbe') || n.includes('aneth') || n.includes('basilic') || n.includes('persil') ? '🌿'
        : n.includes('fromage') || n.includes('cheese') || n.includes('mascarpone') || n.includes('feta') || n.includes('comté') ? '🧀'
        : n.includes('viande') || n.includes('boeuf') || n.includes('beef') || n.includes('bavette') || n.includes('rumsteck') ? '🥩'
        : n.includes('poulet') || n.includes('chicken') ? '🍗'
        : n.includes('poisson') || n.includes('saumon') || n.includes('thon') ? '🐟'
        : n.includes('fraise') || n.includes('strawberry') ? '🍓'
        : n.includes('myrtille') || n.includes('blueberry') ? '🫐'
        : n.includes('citron') || n.includes('lemon') ? '🍋'
        : n.includes('chocolat') || n.includes('chocolate') ? '🍫'
        : n.includes('cake') || n.includes('gâteau') ? '🍰'
        : n.includes('oeuf') || n.includes('œuf') || n.includes('egg') || n.includes('jaune') ? '🥚'
        : n.includes('lait') || n.includes('milk') ? '🥛'
        : n.includes('sucre') || n.includes('sugar') || n.includes('cassonade') ? '🍬'
        : n.includes('beurre') || n.includes('butter') ? '🧈'
        : n.includes('huile') || n.includes('oil') ? '🫒'
        : n.includes('vanille') || n.includes('vanilla') ? '🌼'
        : n.includes('farine') || n.includes('flour') ? '🌾'
        : n.includes('crème') || n.includes('cream') ? '🍦'
        : n.includes('colorant') || n.includes('coloring') ? '🎨'
        : n.includes('pistache') || n.includes('pistachio') || n.includes('noix') || n.includes('amande') ? '🥜'
        : n.includes('tomate') || n.includes('tomato') ? '🍅'
        : n.includes('carotte') || n.includes('carrot') ? '🥕'
        : n.includes('ail') || n.includes('garlic') ? '🧄'
        : n.includes('oignon') || n.includes('onion') ? '🧅'
        : n.includes('piment') || n.includes('chili') ? '🌶️'
        : n.includes('riz') || n.includes('rice') ? '🍚'
        : n.includes('pâte') || n.includes('pasta') ? '🍝'
        : n.includes('pain') || n.includes('bread') ? '🍞'
        : n.includes('fruit') || n.includes('pomme') || n.includes('apple') ? '🍎'
        : '🥗';

    if (!imageSrc || errored) {
        return <span className={emojiClassName} style={{ fontSize: '2rem', display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%' }}>{emoji}</span>;
    }
    return <img src={imageSrc} alt="" className={imgClassName} onError={() => setErrored(true)} />;
}
