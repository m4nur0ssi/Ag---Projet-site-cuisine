'use client';

/**
 * Recherche « façon Apple TV+ » — route /tv, TEST DE DESIGN (local uniquement).
 * Reprend À L'IDENTIQUE les fonctionnalités de SpotlightSearch (prod) :
 *   • Par recette   : texte + groupes Catégorie / Pays / Tendances (chips).
 *   • Par ingrédients : on ajoute des ingrédients, tri par nombre de correspondances.
 *   • Assistant IA  : demande en langage naturel (texte ou voix) → recettes du site.
 * Seul le HABILLAGE change : verre profond, chips pilules, typo — langage iOS 26/27.
 * Aucune modification de la prod (SpotlightSearch reste tel quel).
 */

import { useState, useEffect, useLayoutEffect, useRef, useMemo, memo } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { suggerer } from '@/lib/suggestionsCourses';

const RecipeSheet = dynamic(() => import('@/mobile/components/RecipeSheet/RecipeSheet'), { ssr: false });
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { Recipe } from '@/mobile/types';
/*
 * La recherche part des mêmes données que l'accueil, complétées par les étapes
 * et les ingrédients : ces deux modules sont déjà chargés quand l'utilisateur
 * ouvre la recherche. Importer le catalogue complet ferait télécharger une
 * deuxième copie de tout, juste pour lire des noms d'ingrédients.
 */
import { homeRecipes } from '@/mobile/data/home-recipes';
import { detailById } from '@/mobile/data/home-details';

const mockRecipes = homeRecipes.map((r) => {
    const d = detailById[String(r.id)];
    return d ? { ...r, steps: d.steps, ingredients: d.ingredients } : r;
});
import { decodeHtml } from '@/mobile/lib/utils';
import { usePersoPourRecherche } from '@/mobile/lib/recherchePerso';
import { smartLocalSearch } from '@/lib/recipeSmartSearch';
import { buildFinderCatalog } from '@/lib/recipe-search-payload';
import { lireContrainteNote, appliquerContrainteNote } from '@/lib/contrainte-note';
import { loadAllRatingStats } from '@/mobile/lib/ratings';
import { FILTER_GROUPS, type FilterGroup } from '@/lib/searchFilters';
import { rechercheStricte, filtrerParDemande } from '@/lib/rechercheStricte';
import { recetteExclue, FAMILLES } from '@/lib/exclusions';
import { ingredientCorrespond, familleDe } from '@/lib/ingredientFamilles';
import { vocabulaireDe, motLePlusProche } from '@/lib/fuzzy';
import { timingOf, totalMinutes, formatMinutes } from './timing';
import { matchesTag } from './themes';
import { estRecettePates } from '@/lib/pates';
import styles from './tv.module.css';
import SegmentGlissant from './SegmentGlissant';
import Tip from '@/components/Tip/Tip';
import { readCave, drinkWindow, type CaveWine } from '@/lib/cave';
import { intentionVin, compacterCave, accordLocal } from '@/lib/accordCave';
import { clavierRepris, ouvrirClavier, useFermerClavierSurResultats } from '@/lib/clavier';
import { useBackToClose } from './retour';

const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Le mot qu'on lit sur une étiquette, plutôt que la clé technique. */
const COULEUR_MOT: Record<string, string> = {
    rouge: 'Rouge', blanc: 'Blanc', rose: 'Rosé', liqueur: 'Liquoreux',
};

/** Retire emojis/drapeaux/symboles décoratifs des libellés (langage sobre TV). */
/** Retour haptique (ignoré si non supporté). */
const haptic = (ms = 8) => { try { navigator.vibrate?.(ms); } catch { /* noop */ } };

const stripEmoji = (s: string) =>
    s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}️‍]/gu, '').trim();

type Mode = 'recipe' | 'ingredients' | 'assistant';

type SelKind = 'categorie' | 'pays' | 'tendances' | 'ingredient';
interface SelItem { tag: string; kind: SelKind; label: string; flag?: string }
const SEL_KICKER: Record<SelKind, string> = { categorie: 'Catégorie', pays: 'Pays', tendances: 'Tendance', ingredient: 'Ingrédient' };
const SEL_ICON: Record<SelKind, string> = {
    categorie: 'M4 6h16M4 12h16M4 18h10',
    pays: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9S14.5 18.4 12 21M12 3C9.5 5.6 8.2 8.6 8.2 12S9.5 18.4 12 21',
    tendances: 'M13 3 5 14h6l-1 7 8-11h-6l1-7z',
    ingredient: 'M12 4c3 0 6 2.5 6 6.5 0 4-3 8-6 9.5-3-1.5-6-5.5-6-9.5C6 6.5 9 4 12 4zM12 2v3',
};

/** Panneau « Ta sélection » : les choix en grand, à droite de la carte de recherche. */
function SelectionStage({ items, onRemove, onClear, partage }: { items: SelItem[]; onRemove: (it: SelItem) => void; onClear: () => void; partage?: React.ReactNode }) {
    const spring = { type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.8 };
    const n = items.length;
    const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
    const span = 12 / cols;
    const reste = n % cols; // tuiles de la dernière ligne, centrées si elle est incomplète
    return (
        <aside className={styles.spStage} aria-label="Ta sélection" data-empty={items.length === 0 || undefined}>
            <div className={styles.spStageGlow} aria-hidden />
            <div className={styles.spStageHead}>
                <div className={styles.spStageCount} aria-live="polite">
                    <AnimatePresence mode="popLayout" initial={false}>
                        <motion.span
                            key={items.length}
                            className={styles.spStageNum}
                            initial={{ y: 22, opacity: 0, filter: 'blur(6px)' }}
                            animate={{ y: 0, opacity: 1, filter: 'blur(0px)' }}
                            exit={{ y: -22, opacity: 0, filter: 'blur(6px)' }}
                            transition={spring}
                        >{items.length}</motion.span>
                    </AnimatePresence>
                    <span className={styles.spStageLbl}>
                        <span className={styles.spStageKicker}>Ta sélection</span>
                        <span className={styles.spStageUnit}>{items.length > 1 ? 'filtres actifs' : items.length === 1 ? 'filtre actif' : 'aucun filtre'}</span>
                    </span>
                </div>
                {/* Actions de la sélection : Partager (bulle ronde) puis Tout effacer, même hauteur. */}
                <div className={styles.spStageActions}>
                {partage}
                <AnimatePresence>
                    {items.length > 1 && (
                        <motion.button
                            type="button"
                            className={styles.spStageClear}
                            onClick={onClear}
                            initial={{ opacity: 0, scale: 0.8 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.8 }}
                            whileHover={{ scale: 1.04 }}
                            whileTap={{ scale: 0.94 }}
                            transition={spring}
                        >Tout effacer</motion.button>
                    )}
                </AnimatePresence>
                </div>
            </div>
            <div className={styles.spStageGrid} data-n={Math.min(items.length, 13)} style={{ ['--cols' as any]: items.length <= 1 ? 1 : items.length <= 4 ? 2 : items.length <= 9 ? 3 : 4, ['--rows' as any]: Math.ceil(items.length / (items.length <= 1 ? 1 : items.length <= 4 ? 2 : items.length <= 9 ? 3 : 4)) || 1 }}>
                <AnimatePresence mode="popLayout" initial={false}>
                    {items.map((it, i) => (
                        <motion.button
                            key={it.kind + it.tag}
                            layout
                            style={{ gridColumn: reste && i === n - reste ? `${1 + Math.round(((cols - reste) * span) / 2)} / span ${span}` : `span ${span}` }}
                            type="button"
                            className={`${styles.spTile} ${styles['spTile_' + it.kind]}`}
                            onClick={() => onRemove(it)}
                            aria-label={`Retirer ${it.label}`}
                            initial={{ opacity: 0, scale: 0.6, y: 18, rotateX: -35, filter: 'blur(8px)' }}
                            animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0, filter: 'blur(0px)' }}
                            exit={{ opacity: 0, scale: 0.5, filter: 'blur(10px)', transition: { duration: 0.22 } }}
                            whileHover={{ y: -4, scale: 1.035 }}
                            whileTap={{ scale: 0.95 }}
                            transition={{ ...spring, delay: Math.min(i, 5) * 0.02 }}
                        >
                            <span className={styles.spTileShine} aria-hidden />
                            <span className={styles.spTileIcon} aria-hidden>
                                {it.flag ? <span className={styles.spTileFlag}>{it.flag}</span> : <svg viewBox="0 0 24 24" width="55%" height="55%" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={SEL_ICON[it.kind]} /></svg>}
                            </span>
                            <span className={styles.spTileText}>
                                <span className={styles.spTileKicker}>{SEL_KICKER[it.kind]}</span>
                                <span className={styles.spTileLabel}>{it.label}</span>
                            </span>
                            <span className={styles.spTileX} aria-hidden>
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                            </span>
                        </motion.button>
                    ))}
                </AnimatePresence>
                {items.length === 0 && (
                    <motion.p key="vide" className={styles.spStageEmpty} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                        Choisis une catégorie, un pays ou une tendance : ils s’afficheront ici, à retirer d’un toucher.
                    </motion.p>
                )}
            </div>
        </aside>
    );
}

interface TVSpotlightProps {
    open: boolean;
    /** Conserver la recherche pendant la consultation d’une fiche. */
    retainOnSelect?: boolean;
    suspended?: boolean;
    onClose: () => void;
    /**
     * Ouvre une recette. `list` / `index` : la sélection affichée au moment du
     * choix, pour que la fiche passe d'une recette à l'autre (flèches, balayage)
     * sans revenir aux résultats.
     */
    onRecipeSelect: (recipe: Recipe, list?: Recipe[], index?: number) => void;
    /**
     * Restreint le vivier de recettes proposées. Le planificateur s'en sert pour
     * n'offrir que des PLATS dans un créneau, ou que des ACCOMPAGNEMENTS quand on
     * complète une viande servie nue.
     */
    filter?: (recipe: Recipe) => boolean;
    /** Tags de filtre cochés à l'ouverture (ex. « 100 % de saison » depuis le planificateur). */
    tagsInitiaux?: string[];
    /** Intitulé affiché à la place de « Terminé » (ex. « Choisir un plat »). */
    hint?: string;
    /** Mode d'ouverture (défaut « recipe »). « assistant » = recherche IA. */
    initialMode?: Mode;
    /** Démarre la dictée vocale automatiquement à l'ouverture (raccourci loupe). */
    autoVoice?: boolean;
    /**
     * Recherche pré-remplie par un lien externe (« /?q=parmesan ») : on arrive
     * avec le champ déjà rempli et les résultats affichés, pas sur une page
     * vide. Lien partagé, newsletter, ou site partenaire qui envoie l'ingrédient
     * de sa fiche produit.
     */
    initialQuery?: string;
    /**
     * Ingrédients pré-cochés (« /?ingredients=parmesan,jambon cru »), séparés par
     * des virgules. Ouvre directement le mode « avec mes ingrédients », une puce
     * par ingrédient — un panier de courses devient une recherche.
     */
    initialIngredients?: string;
    /**
     * `embedded` : rendu DANS le shell desktop TV+ (panneau, menu à gauche) au
     * lieu du calque plein écran. Plus de bouton « Terminé », plus de fond
     * verre, un en-tête titre + sous-titre — le moule des autres panneaux.
     */
    embedded?: boolean;
    /**
     * `panneau` : calque plein écran, mais habillé comme la PAGE Recherche du
     * bureau — sur-titre, grand titre doré, résultats en colonnes. C'est ce que
     * le planificateur ouvre quand on ajoute une recette : on retrouve l'écran
     * de recherche habituel plutôt qu'une liste qui déroule en bas.
     */
    panneau?: boolean;
    /** Consulter la fiche avant de confirmer le créneau du planificateur. */
    previewBeforeSelect?: boolean;
    /**
     * En `embedded` : une croix en haut à droite qui appelle onClose. Pour une
     * recherche ouverte DANS une autre page (le choix d'une recette du
     * planificateur), qui doit dire comment revenir à cette page.
     */
    fermable?: boolean;
    /** Remplace le sur-titre / titre / sous-titre de l'en-tête « Recherche ». */
    entete?: { surTitre?: string; titre?: string; sousTitre?: string };
}

/**
 * Ce qu'il faut vraiment chercher quand on écarte un aliment.
 *
 * Les recettes ne nomment pas leurs ingrédients comme on les demande : le
 * poulet s'y appelle « volaille entière », le gluten n'apparaît jamais sous ce
 * mot — c'est de la farine, du blé, des pâtes. Une exclusion qui ne lit que le
 * mot tapé laisse passer la moitié des plats, et sur une allergie, laisser
 * passer est pire que refuser trop.
 *
 * Cette table couvre les régimes courants ; tout autre mot est cherché tel quel.
 */
/* La table des familles et la comparaison vivent dans src/lib/exclusions.ts (source unique). */

/** Ce qu'on propose d'exclure dès les premières lettres (régimes, allergènes, aliments courants). */
const PROPOSITIONS_SANS = [
    'gluten', 'lactose', 'œufs', 'lait', 'arachides', 'fruits à coque', 'noix', 'soja', 'sésame',
    'poisson', 'fruits de mer', 'crevettes', 'viande', 'légumes', 'bacon', 'lardons', 'jambon', 'porc', 'bœuf', 'poulet', 'agneau', 'canard', 'dinde', 'veau',
    'alcool', 'vin', 'champignons', 'oignon', 'ail', 'tomate', 'chocolat', 'sucre', 'miel', 'céleri', 'moutarde',
    'fromage', 'beurre', 'crème', 'yaourt',
];
const platSans = (t: string) => normalize(t).replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/['’]/g, ' ').trim();

/*
 * Une ligne de résultat. Définie ICI, hors du composant : déclarée dedans, elle changeait
 * de type à chaque rendu et React démontait puis remontait TOUTES les lignes (sur iPhone,
 * des lignes de l'ancienne liste restaient affichées au-dessus de la nouvelle).
 */
const ResultItem = memo(function ResultItem({ recipe, meta, note, onPick }: { recipe: Recipe; meta: string; note?: string; onPick: (r: Recipe) => void }) {
    return (
        <button className={styles.spItem} onClick={() => onPick(recipe)}>
            <div className={styles.spThumbWrap}>
                <img src={recipe.image} alt="" className={styles.spThumb} loading="lazy" decoding="async" draggable={false} />
            </div>
            <div className={styles.spInfo}>
                <div className={styles.spTitle}>{decodeHtml(recipe.title)}</div>
                <div className={styles.spMeta}>{meta}</div>
                {note && <div className={styles.spMissing}>{note}</div>}
            </div>
        </button>
    );
});

export default function TVSpotlight({ open, onClose, onRecipeSelect, filter, tagsInitiaux, hint, initialMode, autoVoice, initialQuery, initialIngredients, embedded = false, panneau = false, previewBeforeSelect = false, retainOnSelect = false, suspended = false, fermable = false, entete }: TVSpotlightProps) {
    const [query, setQuery] = useState('');
    const [mode, setMode] = useState<Mode>('recipe');
    // Recherche de recettes sur téléphone : repliée en une pastille « loupe » (avec « Partager »
    // à côté, le tout centré) ; elle s'allonge en champ quand on la touche et se replie à la validation.
    const [champOuvert, setChampOuvert] = useState(false);
    const [ingTags, setIngTags] = useState<string[]>([]);
    const [ingInput, setIngInput] = useState('');
    const [preview, setPreview] = useState<Recipe | null>(null);
    useBackToClose(!!preview && (open || embedded), () => setPreview(null));
    const [suggestionIndex, setSuggestionIndex] = useState(-1);
    const [suggestionsOpen, setSuggestionsOpen] = useState(true);
    const suggestions = useMemo(() => mode === 'ingredients' && suggestionsOpen
        ? suggerer(ingInput).filter((name) => !ingTags.some((tag) => normalize(tag) === normalize(name)))
        : [], [mode, ingInput, ingTags, suggestionsOpen]);
    useEffect(() => { setSuggestionIndex(-1); }, [ingInput]);
    // Le fragment en cours participe lui aussi à la recherche, sans attendre Entrée.
    const searchedIngredients = useMemo(() => [...ingTags, ...(ingInput.trim().length >= 2 ? [ingInput.trim()] : [])], [ingTags, ingInput]);
    /**
     * « Sans… » : les ingrédients dont on ne VEUT PAS, pour CETTE recherche.
     *
     * Ils s'appliquent à tous les modes (nom, ingrédients, assistant) tant que la
     * recherche reste ouverte, puis repartent à zéro à sa fermeture : une exclusion
     * oubliée d'une fois sur l'autre cachait des recettes sans qu'on sache pourquoi.
     * Rien n'est retenu d'une visite à l'autre.
     */
    const [exclus, setExclus] = useState<string[]>([]);
    const [exclusInput, setExclusInput] = useState('');
    const [exclusOuvert, setExclusOuvert] = useState(false);
    // Fermer en glissant vers le bas : le geste part de l'en-tête (champ, onglets), pas de la liste,
    // qui garde son défilement. Le panneau suit le doigt ; assez bas (ou assez vite), il se ferme.
    const fermerEnGlissant = !embedded;
    const [glisse, setGlisse] = useState(0);
    const [glisseActif, setGlisseActif] = useState(false);
    const debutGlisse = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!fermerEnGlissant || e.button > 0 || (e.target as HTMLElement).closest('input, textarea')) return;
        const y0 = e.clientY, t0 = performance.now(), id = e.pointerId;
        let dy = 0;
        const bouge = (ev: PointerEvent) => {
            if (ev.pointerId !== id) return;
            dy = Math.max(0, ev.clientY - y0);
            if (dy > 6) { setGlisseActif(true); setGlisse(dy * 0.92); }
        };
        const fin = (ev: PointerEvent) => {
            if (ev.pointerId !== id) return;
            window.removeEventListener('pointermove', bouge);
            window.removeEventListener('pointerup', fin);
            window.removeEventListener('pointercancel', fin);
            setGlisseActif(false);
            const vite = dy / Math.max(1, performance.now() - t0) > 0.6; // px/ms
            if (ev.type === 'pointerup' && (dy > 120 || (dy > 40 && vite))) onClose();
            setGlisse(0);
        };
        window.addEventListener('pointermove', bouge);
        window.addEventListener('pointerup', fin);
        window.addEventListener('pointercancel', fin);
    };
    useEffect(() => {
        // Ancienne version : la liste était gardée sur l'appareil. On la purge.
        try { localStorage.removeItem('regime-sans'); } catch { /* mode privé */ }
    }, []);
    const enregistrerExclus = (next: string[]) => setExclus(next);
    const ajouterExclu = (choisi?: string) => {
        const val = (choisi ?? exclusEnCours ?? exclusInput).trim().toLowerCase();
        if (val && !exclus.includes(val)) enregistrerExclus([...exclus, val]);
        setExclusInput('');
    };
    // Choix validé (Entrée ou toucher d'une proposition) : le clavier se retire et le champ se
    // referme, pour que les recettes filtrées apparaissent tout de suite.
    const validerExclu = (choisi?: string) => {
        ajouterExclu(choisi);
        setExclusOuvert(false);
        (document.activeElement as HTMLElement | null)?.blur?.();
    };
    // Dès la 1re lettre : les aliments courants qui COMMENCENT par la saisie, puis le catalogue (2 lettres).
    const propositionsSans = useMemo(() => {
        const q = platSans(exclusInput);
        if (!exclusOuvert || !q) return [] as string[];
        const deja = new Set(exclus.map(platSans));
        const vus = new Set<string>();
        const sortie: string[] = [];
        const ajouter = (nom: string) => {
            const p = platSans(nom);
            if (deja.has(p) || vus.has(p) || p === q) return;
            vus.add(p); sortie.push(nom);
        };
        const mots = (nom: string) => platSans(nom).split(/[\s\-]+/);
        PROPOSITIONS_SANS.filter((n) => platSans(n).startsWith(q)).forEach(ajouter);
        PROPOSITIONS_SANS.filter((n) => mots(n).some((m) => m.startsWith(q))).forEach(ajouter);
        if (q.length >= 2) suggerer(exclusInput, 8).forEach(ajouter);
        return sortie.slice(0, 8);
    }, [exclusInput, exclusOuvert, exclus]);

    /*
     * « Sans » EN DIRECT : dès 3 lettres, la liste se met à jour sans attendre
     * Entrée. La saisie est complétée par l'aliment proposé qui commence pareil
     * (« baco » → bacon, « legu » → légumes) ; un mot déjà complet et connu
     * (« lait ») reste tel quel, pour ne pas devenir « laitue ».
     */
    const exclusEnCours = useMemo<string | null>(() => {
        const q = platSans(exclusInput);
        if (!exclusOuvert || q.length < 3) return null;
        const sing = (t: string) => (t.length > 3 && /[sx]$/.test(t) ? t.slice(0, -1) : t);
        // Le libellé gardé est celui de la liste (« crème », avec son accent).
        const exact = PROPOSITIONS_SANS.find((n) => platSans(n) === q);
        if (exact) return exact.toLowerCase();
        if (Object.keys(FAMILLES).some((k) => sing(platSans(k)) === sing(q))) return exclusInput.trim().toLowerCase();
        const complete = propositionsSans.find((n) => { const p = platSans(n); return p.startsWith(q) && !p.includes(' '); });
        return complete ? complete.toLowerCase() : exclusInput.trim().toLowerCase();
    }, [exclusInput, exclusOuvert, propositionsSans]);
    const exclusEffectifs = useMemo(
        () => (exclusEnCours && !exclus.includes(exclusEnCours) ? [...exclus, exclusEnCours] : exclus),
        [exclus, exclusEnCours],
    );

    const [activeGroup, setActiveGroup] = useState<FilterGroup | null>(null);
    // Multi-filtres cumulatifs (catégorie + pays + tendance combinés en ET).
    const [activeFilters, setActiveFilters] = useState<string[]>([]);
    const toggleFilter = (tag: string) =>
        setActiveFilters((prev) => prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]);
    const selectionItems = useMemo<SelItem[]>(() => {
        if (mode === 'recipe') {
            const ORDRE: Record<string, number> = { categorie: 0, pays: 1, tendances: 2 };
            const liste = activeFilters.map((tag) => {
                const g = (['categorie', 'pays', 'tendances'] as FilterGroup[]).find((k) => FILTER_GROUPS[k].some((f: any) => f.tag === tag));
                const f: any = g ? FILTER_GROUPS[g].find((x: any) => x.tag === tag) : null;
                const flag = g === 'pays' ? (String(f?.label || '').match(/[\u{1F1E6}-\u{1F1FF}]{2}/u)?.[0]) : undefined;
                return { tag, kind: g || 'tendances', label: stripEmoji(f?.label || tag), flag } as SelItem;
            });
            // Toujours : catégorie, puis pays, puis tendances (ordre de choix conservé dans chaque groupe).
            return liste.map((it, i) => ({ it, i })).sort((x, y) => (ORDRE[x.it.kind] - ORDRE[y.it.kind]) || (x.i - y.i)).map((x) => x.it);
        }
        if (mode === 'ingredients') return ingTags.map((tag) => ({ tag, kind: 'ingredient', label: tag }) as SelItem);
        return [];
    }, [mode, activeFilters, ingTags]);
    // Filtres imposés par l'appelant à l'ouverture : chaque ouverture repart de ceux-là.
    const cleInitiaux = tagsInitiaux ? tagsInitiaux.join('|') : null;
    useEffect(() => {
        if (open && cleInitiaux !== null) {
            const init = cleInitiaux ? cleInitiaux.split('|') : [];
            setActiveFilters(init);
            // Une catégorie imposée (« Accompagnements ») s'affiche ALLUMÉE dans la liste des catégories :
            // on voit pourquoi la liste est triée, et un appui la retire pour tout rechercher.
            if (init.some((t) => FILTER_GROUPS.categorie.some((c) => c.tag === t))) setActiveGroup('categorie');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, cleInitiaux]);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const router = useRouter();

    // Assistant IA
    const [aiQuery, setAiQuery] = useState('');
    const [aiResults, setAiResults] = useState<Recipe[]>([]);
    /*
     * L'assistant répond aussi en BOUTEILLES.
     *
     * « Un vin de ma cave pour du poulet » n'est pas une demande de recette :
     * il proposait cinq plats au poulet. Quand la question porte sur le vin, on
     * cherche dans la cave de l'utilisateur — celle de l'appareil — au lieu du
     * catalogue.
     */
    const [aiWines, setAiWines] = useState<CaveWine[]>([]);
    const [aiMessage, setAiMessage] = useState('');
    const [aiBusy, setAiBusy] = useState(false);
    const [aiError, setAiError] = useState('');
    const [isListening, setIsListening] = useState(false);
    const recognitionRef = useRef<any>(null);

    /**
     * Vivier de base : tout le catalogue, ou le sous-ensemble imposé par
     * l'appelant — moins ce que le régime interdit. En retranchant ICI, aucun
     * mode n'a besoin d'y penser : ni la recherche, ni les filtres, ni
     * l'assistant ne peuvent proposer une recette écartée.
     */
    // Mes recettes et les reçues : trouvables ici, sans ouvrir leur page (sauf pour un créneau du planificateur).
    const perso = usePersoPourRecherche(open && !filter);
    const pool = useMemo(() => {
        const base = filter ? mockRecipes.filter(filter) : (perso.length ? [...(perso as unknown as typeof mockRecipes), ...mockRecipes] : mockRecipes);
        // Le régime « sans… » s'applique partout, y compris au choix d'une recette
        // du planificateur (réaffiché à la demande de l'utilisateur).
        if (!exclusEffectifs.length) return base;
        return base.filter((r) => !recetteExclue(r as any, exclusEffectifs));
    }, [filter, exclusEffectifs, perso]);
    const idsPool = useMemo(() => new Set(pool.map((r) => String(r.id))), [pool]);
    /*
     * Réponse de l'assistant TELLE QU'AFFICHÉE : elle suit le « Sans » en direct.
     * Ajouter « sans bacon » après coup retire les recettes au bacon, sans
     * reposer la question ; retirer l'exclusion les fait revenir.
     */
    const aiVisibles = useMemo(() => aiResults.filter((r) => idsPool.has(String(r.id))), [aiResults, idsPool]);
    const localSearch = (q: string) => smartLocalSearch(pool as any, q, 60) as Recipe[];

    const abortRef = useRef<AbortController | null>(null);
    const searchSeqRef = useRef<number>(0);
    const lastExecutedQueryRef = useRef<string>('');
    const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const askAssistant = async (raw?: string) => {
        const q = (raw ?? aiQuery).trim();
        if (!q) return;

        lastExecutedQueryRef.current = q;

        // Si une recherche précédente était en cours, on l'annule pour donner priorité immédiate à la nouvelle
        if (abortRef.current) {
            abortRef.current.abort();
            abortRef.current = null;
        }
        const ac = new AbortController();
        abortRef.current = ac;
        const seq = ++searchSeqRef.current;

        setAiBusy(true);
        setAiError('');
        setAiResults([]);
        setAiWines([]);
        setAiMessage('');

        // La cave vit sur l'appareil : elle part avec la question, sinon le
        // serveur n'aurait aucun moyen de savoir ce qu'on possède.
        const cave = readCave();
        const surLeVin = intentionVin(q);
        /*
         * « Une recette de gâteau notée au moins 4/5 » : la note ne voyage pas
         * avec le catalogue (elle vit dans Supabase), le modèle ne peut donc pas
         * la vérifier. On retranche ICI ce qui n'atteint pas la note demandée,
         * et il ne reçoit plus que des candidates légitimes.
         */
        const contrainte = lireContrainteNote(q);
        let vivier: Recipe[] = pool as Recipe[];
        if (contrainte && !surLeVin) {
            const notes = await loadAllRatingStats();
            if (seq !== searchSeqRef.current) return;
            // Aucune note lisible (base injoignable, lecture refusée) : on
            // n'écarte RIEN. Répondre « aucune recette notée 4/5 » alors qu'on
            // n'a simplement pas pu regarder serait un mensonge.
            if (notes.size) vivier = appliquerContrainteNote(vivier as any, notes, contrainte) as Recipe[];
            if (!vivier.length) {
                setAiError(contrainte.meilleures
                    ? 'Aucune recette du site n\'a encore été notée.'
                    : `Aucune recette du site n'est notée ${contrainte.min.toString().replace('.', ',')}/5 ou plus pour l'instant.`);
                setAiBusy(false);
                return;
            }
        }
        /*
         * Demande CONCRÈTE (un type de plat, un ingrédient) : réponse stricte et
         * immédiate, sans modèle. « gâteau aux pommes » rend des gâteaux aux pommes,
         * pas tous les desserts ni les pommes de terre. Les demandes d'ambiance
         * (« un plat réconfortant ») et les restaurants passent toujours par le modèle.
         */
        if (!surLeVin && !/\b(restaurants?|resto|terrasse)\b/.test(normalize(q))) {
            const stricte = rechercheStricte(vivier as any, contrainte?.reste || q);
            if (stricte) {
                let rep = stricte.recettes as Recipe[];
                if (filter) rep = rep.filter(filter);
                if (rep.length) {
                    setAiResults(rep);
                    setAiMessage(contrainte ? `Parmi les recettes ${contrainte.libelle}` : stricte.message);
                } else {
                    setAiError(stricte.message || 'Aucune recette du site ne correspond. Reformule ta demande.');
                }
                setAiBusy(false);
                return;
            }
        }
        try {
            const compact = buildFinderCatalog(vivier as any);
            const res = await fetch('/api/recipe-finder', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                // La clause de note est retirée de la demande : elle est déjà
                // appliquée, et elle ne décrirait qu'un plat imaginaire.
                body: JSON.stringify({ query: (contrainte?.reste || q), recipes: compact, cave: compacterCave(cave) }),
                signal: ac.signal,
            });
            if (seq !== searchSeqRef.current) return;
            if (!res.ok) throw new Error('api');
            const data = await res.json();
            if (seq !== searchSeqRef.current) return;

            if (data.kind === 'wines') {
                const parId = new Map(cave.map((w) => [String(w.id), w]));
                const bouteilles = (data.ids || []).map((id: string) => parId.get(String(id))).filter(Boolean) as CaveWine[];
                if (bouteilles.length) { setAiWines(bouteilles); setAiMessage(data.message || ''); }
                // Cave vide : le message du serveur l'explique, inutile de
                // basculer sur des recettes que personne n'a demandées.
                else if (!cave.length) setAiError(data.message || 'Ta cave est vide.');
                else throw new Error('empty');
                return;
            }

            const byId = new Map(vivier.map((r) => [String(r.id), r]));
            let found = (data.ids || []).map((id: string) => byId.get(String(id))).filter(Boolean) as Recipe[];
            // Le modèle déborde parfois : on retire tout ce qui n'a pas l'ingrédient ou le type demandé.
            const avantGarde = found.length;
            found = filtrerParDemande(found as any, contrainte?.reste || q, vivier as any) as Recipe[];
            if (avantGarde && !found.length) {
                setAiError('Aucune recette du site ne correspond vraiment à ta demande. Essaie avec un autre ingrédient.');
                return;
            }
            if (filter) found = found.filter(filter);
            if (found.length) {
                setAiResults(found);
                // On rappelle la contrainte : sans elle, rien ne dit que la
                // sélection a bien été filtrée sur la note.
                setAiMessage(contrainte ? `Parmi les recettes ${contrainte.libelle}` : (data.message || ''));
            }
            else throw new Error('empty');
        } catch (err: any) {
            if (err?.name === 'AbortError' || seq !== searchSeqRef.current) return;
            // Assistant injoignable : on répond quand même, avec les accords de
            // base pour le vin, et la recherche texte pour le reste.
            if (surLeVin) {
                const bouteilles = accordLocal(q, cave);
                if (bouteilles.length) { setAiWines(bouteilles); setAiMessage('Dans ta cave, ce qui s\'en rapproche le plus'); }
                else setAiError(cave.length
                    ? 'Aucune bouteille de ta cave ne convient vraiment. Reformule ta demande.'
                    : 'Ta cave est vide — ajoute des bouteilles pour que je puisse te conseiller.');
                return;
            }
            // Le repli cherche dans le VIVIER déjà filtré : une recherche de
            // secours ne doit pas rendre ce que la contrainte vient d'écarter.
            const local = filtrerParDemande(smartLocalSearch(vivier as any, contrainte?.reste || q, 60) as any, contrainte?.reste || q, vivier as any) as Recipe[];
            if (local.length) {
                setAiResults(local);
                setAiMessage(contrainte ? `Parmi les recettes ${contrainte.libelle}` : 'Voici ce que j\'ai trouvé sur le site');
            }
            else setAiError('Aucune recette du site ne correspond. Reformule ta demande.');
        } finally {
            if (seq === searchSeqRef.current) {
                setAiBusy(false);
            }
        }
    };

    // Arrêt propre et complet de l'écoute vocale (sans callbacks résiduels)
    const stopVoice = () => {
        if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
        if (retryTimerRef.current) { clearTimeout(retryTimerRef.current); retryTimerRef.current = null; }
        if (recognitionRef.current) {
            try {
                const old = recognitionRef.current;
                recognitionRef.current = null;
                old.onstart = null;
                old.onresult = null;
                old.onerror = null;
                old.onend = null;
                old.stop?.();
                old.abort?.();
            } catch {}
        }
        setIsListening(false);
    };

    // Référence toujours à jour vers la dernière version de `toggleVoice` :
    // l'effet d'ouverture peut l'appeler sans avoir à la lister en dépendance,
    // et sans risquer d'appeler la version figée au premier rendu.
    const toggleVoiceRef = useRef<() => void>(() => {});

    const toggleVoice = () => {
        if (typeof window === 'undefined') return;
        haptic(10);
        const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SR) {
            setMode('assistant');
            setAiError('La dictée vocale n\'est pas supportée ici (utilise Safari sur iPhone ou Chrome sur Android).');
            return;
        }

        // Si l'écoute est déjà en cours, un tap l'arrête immédiatement
        if (isListening || recognitionRef.current) {
            stopVoice();
            return;
        }

        // Nettoyage complet préalable pour éviter toute collision
        stopVoice();

        // Mode assistant IA + bascule
        setMode('assistant');
        setAiError('');
        if ('speechSynthesis' in window) { try { window.speechSynthesis.cancel(); } catch {} }

        const rec = new SR();
        rec.lang = 'fr-FR';
        rec.interimResults = true;
        rec.continuous = false;
        rec.maxAlternatives = 1;

        let capturedTranscript = '';
        let searchExecuted = false;

        const executeSearch = (rawText: string) => {
            const clean = rawText.trim();
            if (!clean || searchExecuted) return;
            searchExecuted = true;
            try { rec.stop(); } catch {}
            setAiQuery(clean);
            askAssistant(clean);
        };

        rec.onstart = () => {
            setIsListening(true);
            setAiError('');
            if (watchdogRef.current) clearTimeout(watchdogRef.current);
            // Rien capté après 8,5 s → on coupe et on explique.
            watchdogRef.current = setTimeout(() => {
                if (!capturedTranscript.trim()) {
                    stopVoice();
                    setAiError('Je n\'ai rien entendu. Réappuie sur le micro et parle près du téléphone.');
                }
            }, 8500);
        };

        rec.onresult = (e: any) => {
            let interim = '';
            let final = '';
            for (let i = 0; i < e.results.length; i++) {
                const item = e.results[i];
                if (item.isFinal) {
                    final += item[0].transcript;
                } else {
                    interim += item[0].transcript;
                }
            }
            const current = (final || interim).trim();
            if (current) {
                capturedTranscript = current;
                setAiQuery(current);
                if (final.trim()) {
                    executeSearch(final.trim());
                }
            }
        };

        rec.onerror = (ev: any) => {
            if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
            setIsListening(false);
            recognitionRef.current = null;
            const err = ev?.error;
            if (err === 'not-allowed' || err === 'service-not-allowed') {
                setAiError('Micro refusé. Autorise le micro pour ce site dans les réglages du navigateur, puis réessaie.');
            } else if (err === 'no-speech') {
                if (!capturedTranscript.trim()) {
                    setAiError('Je n\'ai rien entendu. Réappuie sur le micro et parle.');
                }
            } else if (err === 'audio-capture') {
                setAiError('Microphone introuvable ou occupé par une autre application.');
            } else if (err === 'network') {
                if (capturedTranscript.trim()) {
                    executeSearch(capturedTranscript.trim());
                } else {
                    setAiError('Erreur réseau lors de la reconnaissance vocale. Réessaie.');
                }
            }
        };

        rec.onend = () => {
            if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
            setIsListening(false);
            recognitionRef.current = null;
            // Si le navigateur n'a pas émis isFinal mais qu'on a du texte capté :
            if (!searchExecuted && capturedTranscript.trim()) {
                executeSearch(capturedTranscript.trim());
            }
        };

        recognitionRef.current = rec;
        try {
            rec.start();
        } catch (startErr) {
            // Si le moteur WebKit ferme encore l'ancienne session, retenter dans 200ms
            retryTimerRef.current = setTimeout(() => {
                try {
                    if (recognitionRef.current === rec) {
                        rec.start();
                    }
                } catch {
                    setIsListening(false);
                    recognitionRef.current = null;
                }
            }, 200);
        }
    };
    toggleVoiceRef.current = toggleVoice;

    // Lancement auto : 0,7 s d'inactivité après frappe clavier → recherche IA.
    // Ne relance pas si la requête vient déjà d'être exécutée par la voix.
    useEffect(() => {
        if (mode !== 'assistant') return;
        const q = aiQuery.trim();
        if (q.length < 3) return;
        if (q === lastExecutedQueryRef.current) return;
        const t = setTimeout(() => askAssistant(q), 700);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [aiQuery, mode]);

    /*
     * Faute de frappe dans la barre : « pulet » → « poulet ». Repli seulement :
     * si le texte tapé existe tel quel dans le catalogue, on ne touche à rien.
     */
    const vocabulaire = useMemo(() => vocabulaireDe(pool.map((r: any) => normalize([
        r.title || '',
        ...(r.tags || []),
        ...(r.ingredients || []).map((i: any) => (typeof i === 'string' ? i : String(i?.name || ''))),
    ].join(' ')))), [pool]);
    const contientTexte = (r: any, q: string) =>
        normalize(r.title || '').includes(q) || (r.tags || []).some((t: string) => normalize(t).includes(q));
    const correctionTexte = useMemo<string | null>(() => {
        const q = normalize(query.trim());
        if (!q || pool.some((r: any) => contientTexte(r, q))) return null;
        let changed = false;
        const mots = q.split(/\s+/).map((w) => {
            if (w.length < 5 || vocabulaire.has(w)) return w;
            const c = motLePlusProche(w, vocabulaire);
            if (c) { changed = true; return c; }
            return w;
        });
        return changed ? mots.join(' ') : null;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [query, pool, vocabulaire]);

    // Mode recette
    const filteredRecipes = useMemo(() => {
        if (mode !== 'recipe') return [];
        let pool2 = pool.filter((r) => r.category !== 'restaurant');
        // Chaque filtre coché doit matcher (ET) : « un dessert espagnol express ».
        for (const f of activeFilters) {
            const af = normalize(f);
            // Une tendance a ses propres règles (« Pâtes » veut une pâte dans le
            // titre, « Express » un temps réel…) : le tag WordPress seul laissait
            // passer un gratin de pommes de terre. Catégories et pays, eux, se
            // lisent bien sur la catégorie et les tags.
            // « 100 % de saison » passe par matchesTag (calcul au mois courant).
            if (FILTER_GROUPS.tendances.some((t) => t.tag === f)) {
                pool2 = pool2.filter((r) => matchesTag(r, f, { ignoreCategoryGuards: activeFilters.some((x) => FILTER_GROUPS.categorie.some((c) => c.tag === x)) }));
                continue;
            }
            pool2 = pool2.filter((r) =>
                normalize(r.category || '') === af ||
                (r.tags || []).some((t: string) => normalize(t).includes(af)));
        }
        if (query.trim().length > 0) {
            const q = correctionTexte ?? normalize(query.trim());
            // « pâte(s) », « pasta » : on cherche des PÂTES. La sous-chaîne rendait
            // aussi la pâte brisée, la pâte à pizza et tout plat tagué « pates ».
            const veutDesPates = /^(pates?|pasta)s?$/.test(q);
            // Terme générique (« poulet », « crème »…) : on regarde aussi les ingrédients,
            // pour retrouver blanc, ailes, pilons… même si le titre n'en dit rien.
            const generique = !!familleDe(q);
            pool2 = pool2.filter((r) => veutDesPates
                ? estRecettePates(r)
                : normalize(r.title).includes(q) ||
                  (r.tags || []).some((t: string) => normalize(t).includes(q)) ||
                  (generique && (r.ingredients || []).some((i: any) =>
                      ingredientCorrespond(typeof i === 'string' ? i : String(i?.name || ''), q))));
        }
        if (activeFilters.length === 0 && query.trim().length === 0) {
            const sorted = [...pool2].sort((a, b) => (parseInt(b.id) || 0) - (parseInt(a.id) || 0));
            // Créneau du planificateur (filter imposé) → on montre TOUT le type
            // demandé (toutes les entrées, tous les plats…), pas seulement 10.
            return sorted;
        }
        return pool2;
    }, [query, mode, activeFilters, pool, filter, correctionTexte]);

    /*
     * Puces proposées : seulement celles qui, AJOUTÉES aux filtres déjà cochés
     * (et au texte tapé), donnent au moins une recette. Plat + Italie + une
     * tendance → les tendances sans recette disparaissent ; on retire Italie,
     * elles reviennent. Les puces cochées restent toujours (pour les décocher).
     * Même règle de correspondance que `filteredRecipes` ci-dessus.
     */
    const filtresDispo = useMemo(() => {
        if (mode !== 'recipe') return null;
        const q = normalize(query.trim());
        const veutDesPates = /^(pates?|pasta)s?$/.test(q);
        const base = pool.filter((r: any) => {
            if (r.category === 'restaurant') return false;
            if (!q) return true;
            return veutDesPates
                ? estRecettePates(r)
                : normalize(r.title).includes(q) || (r.tags || []).some((t: string) => normalize(t).includes(q));
        });
        const estTendance = (f: string) => FILTER_GROUPS.tendances.some((t) => t.tag === f);
        const estCategorie = (f: string) => FILTER_GROUPS.categorie.some((c) => c.tag === f);
        const passe = (r: any, f: string, ignorer: boolean) => {
            if (estTendance(f)) return matchesTag(r, f, { ignoreCategoryGuards: ignorer });
            const af = normalize(f);
            return normalize(r.category || '') === af || (r.tags || []).some((t: string) => normalize(t).includes(af));
        };
        // Une catégorie cochée désactive les garde-fous des tendances : le verdict
        // d'une recette dépend donc de la LISTE entière, pas de chaque filtre seul.
        const tous = (r: any, liste: string[]) => {
            const ignorer = liste.some(estCategorie);
            return liste.every((f) => passe(r, f, ignorer));
        };
        const dispo = new Set<string>(activeFilters);
        const reste = base.filter((r: any) => tous(r, activeFilters));
        const ignorerActifs = activeFilters.some(estCategorie);
        for (const f of [...FILTER_GROUPS.categorie, ...FILTER_GROUPS.pays, ...FILTER_GROUPS.tendances]) {
            if (dispo.has(f.tag)) continue;
            const ok = estCategorie(f.tag)
                ? base.some((r: any) => tous(r, [...activeFilters, f.tag]))
                : reste.some((r: any) => passe(r, f.tag, ignorerActifs));
            if (ok) dispo.add(f.tag);
        }
        return dispo;
    }, [mode, pool, query, activeFilters]);

    // Mode ingrédients
    /*
     * Les résultats se rangent PAR CE QUI MANQUE : d'abord les recettes où tout
     * est là, puis une colonne par ingrédient (ou groupe d'ingrédients) à
     * acheter — « il manque le chorizo » avec ses recettes dessous, etc. Les
     * colonnes les plus proches (le moins de manques) viennent en premier.
     */
    const [groupesOuverts, setGroupesOuverts] = useState<string[]>([]);
    const PAR_COLONNE = 5;
    const ingredientGroups = useMemo(() => {
        if (mode !== 'ingredients' || searchedIngredients.length === 0) return [];
        const tags = searchedIngredients.map((t) => t.toLowerCase());
        const parCle = new Map<string, { cle: string; missing: string[]; items: { recipe: Recipe; matched: number; missing: string[] }[] }>();
        pool
            .filter((r) => r.category !== 'restaurant')
            .forEach((r) => {
                const ingNames = r.ingredients.map((i) => i.name.toLowerCase());
                // Terme générique (poulet, crème, viande…) : toute la famille compte.
                const has = (tag: string) => ingNames.some((n) => ingredientCorrespond(n, tag));
                const missing = tags.filter((t) => !has(t));
                const matched = tags.length - missing.length;
                if (matched === 0) return;
                const cle = missing.join('|');
                const g = parCle.get(cle) || { cle, missing, items: [] };
                g.items.push({ recipe: r, matched, missing });
                parCle.set(cle, g);
            });
        return [...parCle.values()].sort((a, b) => a.missing.length - b.missing.length || b.items.length - a.items.length);
    }, [searchedIngredients, mode, pool]);
    /** Ce qui est réellement affiché : colonnes tronquées tant qu'on ne les a pas dépliées. */
    const ingredientGroupsVisibles = useMemo(
        () => ingredientGroups.map((g) => ({
            ...g,
            visibles: g.missing.length === 0 || groupesOuverts.includes(g.cle) ? g.items : g.items.slice(0, PAR_COLONNE),
        })),
        [ingredientGroups, groupesOuverts],
    );
    const ingredientResults = useMemo(
        () => ingredientGroupsVisibles.flatMap((g) => g.visibles),
        [ingredientGroupsVisibles],
    );

    /*
     * Le clavier se retire quand les résultats sont là (≥ 3 lettres + au moins
     * un résultat cohérent) : sans ça il couvre la liste qu'on vient d'obtenir.
     * Les trois modes ont leur propre texte et leurs propres résultats.
     */
    useFermerClavierSurResultats(query, mode === 'recipe' ? filteredRecipes.length : 0, inputRef, { actif: mode === 'recipe' });
    // Ingrédients : on laisse un peu plus de temps, on en tape souvent plusieurs.
    useFermerClavierSurResultats(ingInput, mode === 'ingredients' ? ingredientResults.length : 0, inputRef, { actif: mode === 'ingredients', delai: 1000 });
    // Assistant : la réponse arrive après coup ; on ne ferme que lorsqu'elle
    // correspond bien au texte tapé (sinon on couperait la frappe suivante).
    useFermerClavierSurResultats(
        aiQuery, mode === 'assistant' ? aiVisibles.length + aiWines.length : 0, inputRef,
        { actif: mode === 'assistant' && !aiBusy && aiQuery.trim() === lastExecutedQueryRef.current, delai: 250 },
    );

    /**
     * La sélection telle qu'elle est AFFICHÉE, dans l'ordre de l'écran.
     * C'est elle que la fiche fait défiler et elle que l'on partage.
     */
    const selection = useMemo<Recipe[]>(() => {
        if (mode === 'assistant') return aiVisibles;
        if (mode === 'ingredients') return ingredientResults.map((x) => x.recipe);
        return query.trim() || activeFilters.length || filter ? filteredRecipes : filteredRecipes.slice(0, 10);
    }, [mode, aiVisibles, ingredientResults, filteredRecipes, query, activeFilters, filter]);

    /** Intitulé de la sélection partagée : « « tarte » · Desserts · Italie ». */
    const titreSelection = () => {
        if (mode === 'assistant') return aiQuery.trim() || 'Sélection de l’assistant';
        if (mode === 'ingredients') return `Avec ${searchedIngredients.join(', ')}`;
        const tous = [...FILTER_GROUPS.categorie, ...FILTER_GROUPS.pays, ...FILTER_GROUPS.tendances];
        const parts = activeFilters.map((t) => stripEmoji(tous.find((f) => f.tag === t)?.label || t));
        if (query.trim()) parts.unshift(`« ${query.trim()} »`);
        return parts.join(' · ') || 'Dernières recettes';
    };

    /*
     * Partager la sélection : un lien qui rouvre EXACTEMENT ces recettes, dans
     * cet ordre, chez celui qui le reçoit. Les identifiants voyagent dans
     * l'adresse — une réponse de l'assistant ne se rejoue pas à l'identique,
     * une liste d'identifiants si. Plafond à 150 pour garder un lien raisonnable.
     */
    const [partageMsg, setPartageMsg] = useState('');
    const partagerSelection = async () => {
        if (!selection.length) return;
        haptic(10);
        const titre = titreSelection();
        const ids = selection.slice(0, 150).map((r) => String(r.id)).join(',');
        const url = `${window.location.origin}/?selection=${ids}&titre=${encodeURIComponent(titre.slice(0, 80))}`;
        const n = selection.length;
        const texte = `${n} recette${n > 1 ? 's' : ''} — ${titre}`;
        try {
            if (navigator.share) { await navigator.share({ title: titre, text: texte, url }); return; }
            await navigator.clipboard.writeText(url);
            setPartageMsg('Lien copié');
        } catch (e: any) {
            if (e?.name === 'AbortError') return; // partage annulé
            try { await navigator.clipboard.writeText(url); setPartageMsg('Lien copié'); } catch { setPartageMsg('Partage impossible'); }
        }
        setTimeout(() => setPartageMsg(''), 1800);
    };

    const addIngTag = (name = ingInput) => {
        const val = name.trim().toLowerCase();
        if (val && !ingTags.includes(val)) setIngTags((prev) => [...prev, val]);
        setIngInput('');
    };

    // Croix « tout effacer » : ce qu'elle vide dépend du mode affiché.
    const hasSomethingToClear =
        mode === 'assistant' ? aiQuery.trim().length > 0
            : mode === 'recipe' ? query.length > 0
                : ingInput.length > 0 || ingTags.length > 0;

    const clearField = () => {
        stopVoice();
        if (abortRef.current) abortRef.current.abort();
        if (mode === 'assistant') { setAiQuery(''); setAiResults([]); setAiMessage(''); setAiError(''); }
        else if (mode === 'recipe') setQuery('');
        else { setIngInput(''); setIngTags([]); }
        inputRef.current?.focus();
    };

    /*
     * La liste que la fiche parcourt depuis une recette cliquée. En mode
     * ingrédients, c'est SA colonne (« il manque le chorizo », « tout y est »…) :
     * pas de flèche quand la colonne n'a qu'une recette, et jamais de passage
     * d'une colonne à l'autre.
     */
    const listeDe = (recipe: Recipe): Recipe[] => {
        if (mode === 'ingredients') {
            const g = ingredientGroups.find((x) => x.items.some((i) => String(i.recipe.id) === String(recipe.id)));
            if (g) return g.items.map((i) => i.recipe);
        }
        return selection;
    };

    const pick = (recipe: Recipe) => {
        haptic(8);
        if (previewBeforeSelect) {
            inputRef.current?.blur();
            stopVoice();
            setPreview(recipe);
            return;
        }
        inputRef.current?.blur();
        stopVoice();
        const liste = listeDe(recipe);
        const index = liste.findIndex((r) => String(r.id) === String(recipe.id));
        if (index >= 0) onRecipeSelect(recipe, liste, index);
        else onRecipeSelect(recipe);
        if (!embedded && !retainOnSelect) onClose();
    };
    const confirmPreview = (recipe: Recipe) => {
        setPreview(null);
        onRecipeSelect(recipe);
        if (!embedded) onClose();
    };

    /** Le champ prend le focus À SON MONTAGE quand l'écran vient de s'ouvrir. */
    const wantFocusRef = useRef(false);
    /*
     * Curseur dans le champ dès l'ouverture. Le panneau arrive en animation :
     * un seul essai tombe parfois avant que l'input existe, donc on retente
     * quelques fois et on s'arrête dès qu'il a le focus.
     */
    const focusSoon = () => {
        // Le champ n'existe pas encore au premier passage : le panneau arrive en
        // chargement différé (`dynamic`), ce qui prend parfois plus d'une
        // seconde. On arme donc aussi le montage du champ lui-même (`attachInput`),
        // sinon tous les essais tombent dans le vide et le curseur n'y va jamais.
        wantFocusRef.current = true;
        const delays = [0, 60, 160, 320, 500];
        const timers = delays.map((d) => setTimeout(() => {
            const el = inputRef.current;
            if (el && document.activeElement !== el) el.focus({ preventScroll: true });
            if (el) { wantFocusRef.current = false; clavierRepris(); }
        }, d));
        return () => { timers.forEach(clearTimeout); wantFocusRef.current = false; };
    };

    const attachInput = (el: HTMLInputElement | null) => {
        inputRef.current = el;
        if (el && wantFocusRef.current) {
            wantFocusRef.current = false;
            el.focus({ preventScroll: true });
            // Le porte-clavier peut lâcher : le clavier est à nous maintenant.
            clavierRepris();
        }
    };

    /*
     * Le focus, DANS LA MÊME TÂCHE que le clic.
     *
     * Un effet de mise en page s'exécute avant que le navigateur rende la main :
     * pour iOS, le focus fait donc toujours partie du geste du doigt, et le
     * clavier monte pour de bon. Posé dans un `useEffect` ordinaire — ou pire,
     * dans un `setTimeout` — il arrive après, et iOS refuse de lever le clavier.
     */
    useLayoutEffect(() => {
        if (!open && !embedded) return;
        wantFocusRef.current = true;
        const el = inputRef.current;
        if (el) {
            el.focus({ preventScroll: true });
            wantFocusRef.current = false;
            clavierRepris();
        }
    }, [open, embedded]);

    /*
     * Dire au reste de l'application qu'une recherche est ouverte.
     *
     * Depuis qu'elle passe SOUS la barre du bas, la loupe reste sous le doigt
     * pendant qu'on choisit une recette pour le planificateur : sans ce
     * drapeau, elle ouvrirait une seconde recherche par-dessus la première.
     */
    useEffect(() => {
        if (embedded || !open) return;
        document.body.dataset.recherche = 'ouverte';
        return () => { delete document.body.dataset.recherche; };
    }, [open, embedded]);

    // Ouverture : focus + page figée. Fermeture : on réinitialise tout.
    useEffect(() => {
        // En panneau, l'écran est toujours « ouvert » : on focalise le champ une
        // fois et on ne touche NI au scroll de la page NI à l'état saisi.
        if (embedded) {
            const stop = focusSoon();
            return () => stop();
        }
        if (open) {
            // Raccourci loupe : ouvre direct en mode assistant IA et lance la dictée.
            if (initialMode) setMode(initialMode);
            const stop = focusSoon();
            let tv: ReturnType<typeof setTimeout> | undefined;
            if (autoVoice) tv = setTimeout(() => toggleVoiceRef.current(), 420);
            const prev = document.body.style.overflow;
            document.body.style.overflow = 'hidden';
            return () => { document.body.style.overflow = prev; stop(); if (tv) clearTimeout(tv); };
        }
        setPreview(null);
        setQuery(''); setIngTags([]); setIngInput(''); setMode('recipe');
        setExclus([]); setExclusInput(''); setExclusOuvert(false);
        setActiveGroup(null); setActiveFilters([]);
        setAiQuery(''); setAiResults([]); setAiMessage(''); setAiError('');
        stopVoice();
        if (abortRef.current) abortRef.current.abort();
    }, [open, embedded, initialMode, autoVoice]);

    /*
     * Amorce venue de l'URL (lien externe). Elle s'applique UNE fois par
     * valeur reçue : ensuite l'écran appartient au visiteur, une frappe ne doit
     * jamais être écrasée par un effet qui repasse. Plusieurs ingrédients →
     * mode « ingrédients » (une puce chacun) ; un seul mot → recherche par nom.
     */
    const seedRef = useRef<string | null>(null);
    useEffect(() => {
        if (!open && !embedded) return;
        const ings = (initialIngredients || '')
            .split(/\s*[,;]\s*/)
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean);
        const q = (initialQuery || '').trim();
        if (!q && !ings.length) return;
        const seed = `${q}|${ings.join(',')}`;
        if (seedRef.current === seed) return;
        seedRef.current = seed;
        if (ings.length) {
            setMode('ingredients');
            setIngTags(ings);
            setIngInput('');
        } else {
            setMode('recipe');
            setQuery(q);
        }
    }, [open, embedded, initialQuery, initialIngredients]);

    // Une ligne de résultat (image + drapeau + titre + méta).
    /**
     * Une bouteille de la cave, en résultat d'assistant.
     *
     * Même gabarit qu'une recette — vignette, titre, ligne de contexte — pour
     * qu'on n'ait pas à réapprendre à lire la liste. La photo de la bouteille
     * est celle du marchand quand elle a été retrouvée ; sans photo, la pastille
     * porte la couleur du vin.
     */
    const WineItem = ({ wine }: { wine: CaveWine }) => {
        const fenetre = drinkWindow(wine);
        const meta = [
            COULEUR_MOT[wine.color] || wine.color,
            wine.year,
            wine.region,
        ].filter(Boolean).join(' • ');
        const reste = (wine.qty || 1) > 1 ? `${wine.qty} bouteilles en cave` : null;
        return (
            <button className={styles.spItem} onClick={() => { haptic(8); onClose(); router.push('/ma-cave'); }}>
                <div className={styles.spThumbWrap}>
                    {wine.photo
                        ? <img src={wine.photo} alt="" className={styles.spThumb} loading="lazy" decoding="async" draggable={false} />
                        : <span className={`${styles.spWinePuce} ${styles['spWine_' + wine.color]}`} aria-hidden />}
                </div>
                <div className={styles.spInfo}>
                    <div className={styles.spTitle}>{wine.name}</div>
                    <div className={styles.spMeta}>{meta}</div>
                    {(fenetre || reste) && (
                        <div className={styles.spMissing}>
                            {[fenetre?.label, reste].filter(Boolean).join(' · ')}
                        </div>
                    )}
                </div>
            </button>
        );
    };

    // Durée et difficulté viennent de l'estimateur, comme partout ailleurs : le
    // champ WordPress vaut 15 + 30 min et « moyen » sur les 617 recettes.
    const recipeMeta = (r: Recipe) => {
        if (r.category === 'restaurant') {
            return r.restaurant?.subType ? `restaurant • ${r.restaurant.subType}` : 'restaurant';
        }
        const d = timingOf(r).difficulty;
        const time = formatMinutes(totalMinutes(r));
        return [r.category, time, d].filter(Boolean).join(' • ');
    };

    // Safari décale le viewport visible lorsque le clavier ouvre : la carte
    // suit ce rectangle pour garder son en-tête sous la barre d'état.
    const [searchViewport, setSearchViewport] = useState<{ top: number; height: number } | null>(null);
    useEffect(() => {
        if (!open || embedded) return;
        const viewport = window.visualViewport;
        const measure = () => setSearchViewport({ top: viewport?.offsetTop || 0, height: viewport?.height || window.innerHeight });
        measure();
        viewport?.addEventListener('resize', measure);
        viewport?.addEventListener('scroll', measure);
        window.addEventListener('resize', measure);
        return () => {
            viewport?.removeEventListener('resize', measure);
            viewport?.removeEventListener('scroll', measure);
            window.removeEventListener('resize', measure);
        };
    }, [open, embedded]);
    const keyboardOpen = !!searchViewport && window.innerHeight - searchViewport.height > 120;
    // iOS pose sa barre ^ v ✓ AU-DESSUS du clavier, hors du visualViewport : la carte s'arrêtait
    // juste au-dessus et l'accueil défilait dans l'interstice. On la prolonge sous cette barre
    // (le clavier la recouvre) et on garde le contenu au-dessus avec le même retrait en bas.
    const BARRE_CLAVIER = 76;
    const searchStyle = {
        ...(keyboardOpen ? { paddingBottom: 12 + BARRE_CLAVIER } : {}),
        ...(searchViewport ? {
            top: `calc(${searchViewport.top}px + env(safe-area-inset-top, 0px) + 8px)`,
            height: `calc(${searchViewport.height}px - env(safe-area-inset-top, 0px) - 8px + ${keyboardOpen ? BARRE_CLAVIER : 0}px)`,
            bottom: 'auto',
        } : {}),
        ...((preview || suspended) ? { visibility: 'hidden' as const, pointerEvents: 'none' as const } : {}),
        ...(glisse > 0 || glisseActif ? { transform: `translateY(${glisse}px)`, transition: glisseActif ? 'none' : 'transform .22s ease' } : {}),
    };

    // Bouton « Partager » : lien qui rouvre la sélection affichée, telle quelle.
    const partageNode = (cls: string) => (selection.length > 0 && !previewBeforeSelect ? (
        <button
            type="button"
            className={cls}
            onMouseDown={(e) => e.preventDefault()}
            onClick={partagerSelection}
            aria-label="Partager cette sélection"
            title="Partager cette sélection"
        >
            {partageMsg
                ? <span className={styles.spShareMsg}>{partageMsg}</span>
                : (
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden>
                        <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M7 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                    </svg>
                )}
        </button>
    ) : null);

    const compact = mode === 'recipe' && !embedded;
    const replie = compact && !champOuvert;
    const nbResultats = mode === 'recipe' ? filteredRecipes.length : mode === 'ingredients' ? ingredientResults.length : aiVisibles.length;
    const compteur = (
        <div className={styles.spResultCount} role="status" aria-live="polite">
            <strong>{nbResultats}</strong>
            <span>recette{nbResultats !== 1 ? 's' : ''}</span>
        </div>
    );

    const body = (
        <>
                    <Tip id="recherche" delay={1400} />
                    {/* En panneau : gros titre + sous-titre, comme Favoris. */}
                    {(embedded || panneau) && (
                        <div className={styles.spPanelHead}>
                            <div className={styles.spPanelKicker}>{entete?.surTitre ?? 'Trouver une recette'}</div>
                            <h1 className={styles.spPanelTitle}>{entete?.titre ?? 'Recherche'}</h1>
                            <p className={styles.spPanelSub}>{entete?.sousTitre ?? 'Par mot, par ingrédients, ou en décrivant ton envie.'}</p>
                            {/* Ouverte depuis une autre page (le planificateur) : la croix
                                se met là où on la cherche, en haut à droite de la page. */}
                            {((panneau && !embedded) || (embedded && fermable)) && (
                                <button
                                    type="button"
                                    className={`${styles.spCloseX} ${embedded ? styles.spCloseCoin : styles.spCloseHaut}`}
                                    onClick={() => { haptic(8); onClose(); }}
                                    aria-label={hint || 'Fermer la recherche'}
                                >
                                    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
                                        <path d="M6 6l12 12M18 6L6 18" />
                                    </svg>
                                </button>
                            )}
                        </div>
                    )}

                    <div className={styles.spTopRow}>
                    <div
                        className={styles.spSearchControls} role="group" aria-label="Recherche et filtres"
                        // Glisser l'en-tête vers le bas ferme la recherche (la croix marche toujours).
                        onPointerDown={debutGlisse}
                        style={fermerEnGlissant ? { touchAction: 'none' } : undefined}
                    >
                    <div className={styles.spModeRow}>
                    {/* Segmented control : mode */}
                    <SegmentGlissant
                        items={([['recipe', 'Recette'], ['ingredients', 'Ingrédients'], ['assistant', 'Assistant']] as [Mode, string][]).map(([m, lbl]) => ({
                            key: m,
                            label: lbl,
                            active: mode === m,
                            onSelect: (viaGlisse: boolean) => {
                                haptic(8);
                                setMode(m); setActiveGroup(null); setActiveFilters([]);
                                // Pas de clavier qui surgit pendant qu'on glisse. Au toucher, le clavier se lève
                                // DANS le geste (iOS refuse un focus posé plus tard dans un setTimeout) ; le champ
                                // du nouveau mode reprend ensuite le curseur.
                                if (!viaGlisse) { ouvrirClavier(); focusSoon(); }
                            },
                        }))}
                    />
                    {/* La croix : la carte de recherche s'ouvre par-dessus un écran
                        (le planificateur, l'accueil) et doit dire comment y revenir.
                        Le geste retour suffisait au bureau, pas au téléphone. */}
                    {!embedded && !panneau && (
                        <button
                            type="button"
                            className={styles.spCloseX}
                            onClick={() => { haptic(8); onClose(); }}
                            aria-label={hint || 'Fermer la recherche'}
                        >
                            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
                                <path d="M6 6l12 12M18 6L6 18" />
                            </svg>
                        </button>
                    )}
                    </div>

                    {/* Catégorie / Pays / Tendances : même contrôle segmenté que
                        Recette / Ingrédients / Assistant — mêmes onglets, même
                        largeur, mêmes bords (une cale remplace la croix de la
                        rangée du dessus pour que les deux restent alignés). */}
                    {mode === 'recipe' && (
                        <div className={styles.spModeRow}>
                            <SegmentGlissant
                                items={(['categorie', 'pays', 'tendances'] as FilterGroup[]).map((g) => ({
                                    key: g,
                                    active: activeGroup === g,
                                    label: (
                                        <>
                                            {g === 'categorie' ? 'Catégorie' : g === 'pays' ? 'Pays' : 'Tendances'}
                                            {(() => {
                                                const n = FILTER_GROUPS[g].filter((f: any) => activeFilters.includes(f.tag)).length;
                                                return n > 0 ? <span className={styles.spGroupBadge}>{n}</span> : null;
                                            })()}
                                        </>
                                    ),
                                    onSelect: (viaGlisse: boolean) => {
                                        haptic(8);
                                        // On ne vide PAS les filtres : ils sont cumulatifs entre groupes.
                                        // Au toucher, le même onglet se referme ; en glissant, il reste choisi.
                                        if (activeGroup === g && !viaGlisse) setActiveGroup(null);
                                        else if (activeGroup !== g) { setActiveGroup(g); setQuery(''); }
                                    },
                                }))}
                            />
                            {/* Téléphone : « Partager » prend la place de la cale, à droite de Tendances,
                                dans la colonne de la croix. Sans sélection, la cale garde l'alignement. */}
                            {!embedded && (
                                (compact && partageNode(`${styles.spShare} ${styles.spShareCale}`))
                                || <span className={styles.spSegCale} aria-hidden />
                            )}
                        </div>
                    )}

                    {/* Téléphone : « Sans… » et « Rechercher » côte à côte, chacun avec son mot, au
                        gabarit des onglets du dessus. On touche l'un : il s'allonge en champ et laisse
                        toute la largeur ; à la validation, il se replie. Les propositions de « Sans »
                        s'ouvrent juste dessous. */}
                    <div className={compact ? `${styles.spDuo} ${champOuvert ? styles.spDuoLoupe : ''} ${exclusOuvert ? styles.spDuoSans : ''}` : styles.spDuoNeutre}>
                    {compact && (
                        <div className={`${styles.spHead} ${styles.spHeadCompact} ${styles.spHeadSans}`}>
                            <div
                                className={`${styles.spField} ${!exclusOuvert ? styles.spFieldReplie : ''}`}
                                style={exclusOuvert ? { width: '100%' } : undefined}
                                {...(!exclusOuvert ? {
                                    role: 'button', tabIndex: 0, 'aria-label': 'Exclure des aliments (sans…)', 'aria-expanded': false,
                                    onClick: () => { haptic(8); setExclusOuvert(true); },
                                    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExclusOuvert(true); } },
                                } : {})}
                            >
                                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" className={styles.spFieldIcon} aria-hidden>
                                    <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.9" />
                                    <path d="M6 6l12 12" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                                </svg>
                                {!exclusOuvert && <span className={styles.spFieldLib}>Sans…</span>}
                                {!exclusOuvert && exclus.length > 0 && <span className={styles.spFieldPoint} aria-hidden />}
                                {exclusOuvert && (
                                    <input
                                        className={styles.spInput}
                                        placeholder="Sans… arachide, gluten"
                                        value={exclusInput}
                                        autoFocus
                                        onChange={(e) => setExclusInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); validerExclu(); }
                                            if (e.key === 'Escape') { setExclusOuvert(false); setExclusInput(''); }
                                        }}
                                        onBlur={() => { ajouterExclu(); setExclusOuvert(false); }}
                                        enterKeyHint="done" autoComplete="off" autoCorrect="off" spellCheck={false}
                                    />
                                )}
                            </div>
                        </div>
                    )}

                    {/* Recherche et nombre de résultats */}
                    <div className={`${styles.spHead} ${compact ? styles.spHeadCompact : ''}`}>
                        <div
                            className={`${styles.spField} ${replie ? styles.spFieldReplie : ''}`}
                            style={compact && !replie ? { width: '100%' } : undefined}
                            {...(replie ? {
                                role: 'button', tabIndex: 0, 'aria-label': 'Rechercher une recette', 'aria-expanded': false,
                                onClick: () => { haptic(8); setChampOuvert(true); inputRef.current?.focus(); },
                                onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChampOuvert(true); inputRef.current?.focus(); } },
                            } : {})}
                        >
                            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" className={styles.spFieldIcon} aria-hidden>
                                <path d="M21 21l-4.3-4.3M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                            {replie && <span className={styles.spFieldLib}>Rechercher</span>}
                            {replie && query.trim() && <span className={styles.spFieldPoint} aria-hidden />}
                            {mode === 'assistant' ? (
                                <input
                                    ref={attachInput} type="text" className={styles.spInput}
                                    placeholder={isListening ? "🎙️ À l'écoute… parle maintenant" : "Dis-moi ton envie… ex : un plat rapide au poulet"}
                                    value={aiQuery} onChange={(e) => setAiQuery(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); askAssistant(); } }}
                                    enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false}
                                />
                            ) : mode === 'recipe' ? (
                                <input
                                    ref={attachInput} type="text" className={styles.spInput}
                                    placeholder="Rechercher une recette"
                                    value={query} onChange={(e) => setQuery(e.target.value)}
                                    onFocus={() => { if (compact) setChampOuvert(true); }}
                                    onBlur={() => { if (compact && !isListening) setChampOuvert(false); }}
                                    // Valider : le clavier se ferme et la pastille se replie.
                                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
                                    enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false}
                                />
                            ) : (
                                <input
                                    ref={attachInput} type="text" className={styles.spInput}
                                    placeholder="Riz, fenouil…"
                                    value={ingInput} onChange={(e) => { setIngInput(e.target.value); setSuggestionsOpen(true); }}
                                    onFocus={() => setSuggestionsOpen(true)}
                                    role="combobox" aria-autocomplete="list" aria-expanded={suggestions.length > 0}
                                    aria-controls={suggestions.length ? 'planner-ingredient-suggestions' : undefined}
                                    aria-activedescendant={suggestionIndex >= 0 ? `planner-ingredient-${suggestionIndex}` : undefined}
                                    onKeyDown={(e) => {
                                        if (e.key === 'ArrowDown' && suggestions.length) {
                                            e.preventDefault(); setSuggestionIndex((i) => (i + 1) % suggestions.length);
                                        } else if (e.key === 'ArrowUp' && suggestions.length) {
                                            e.preventDefault(); setSuggestionIndex((i) => i <= 0 ? suggestions.length - 1 : i - 1);
                                        } else if (e.key === 'Escape') {
                                            setSuggestionsOpen(false); setSuggestionIndex(-1);
                                        } else if (e.key === 'Enter' || e.key === ',') {
                                            e.preventDefault(); addIngTag(suggestionIndex >= 0 ? suggestions[suggestionIndex] : ingInput);
                                        }
                                    }}
                                    enterKeyHint="done" autoComplete="off" autoCorrect="off" spellCheck={false}
                                />
                            )}
                            {/* Croix : vide le champ (et les puces) d'un geste, curseur rendu au champ. */}
                            {hasSomethingToClear && (
                                <button
                                    className={styles.spClear}
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => { haptic(8); clearField(); }}
                                    aria-label="Effacer la recherche"
                                >
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
                                        <circle cx="12" cy="12" r="9" fill="currentColor" opacity="0.35" />
                                        <path d="M9 9l6 6M15 9l-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                                    </svg>
                                </button>
                            )}
                            {/* Valider sans clavier : les résultats se recalculent aussitôt. */}
                            {mode === 'ingredients' && ingInput.trim() && (
                                <button className={styles.spAdd} onClick={() => { haptic(8); addIngTag(); }} aria-label="Ajouter l'ingrédient">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                                        <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                                    </svg>
                                </button>
                            )}
                            {(mode === 'assistant' || mode === 'recipe') && (
                                <button
                                    className={`${styles.spMic} ${isListening ? styles.spMicOn : ''}`}
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={toggleVoice}
                                    aria-label={isListening ? "Couper le micro" : "Dicter ma recherche"}
                                    title={isListening ? "Couper le micro" : "Dicter ma recherche"}
                                >
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                                        <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                                        <path d="M19 11a7 7 0 0 1-14 0M12 18v3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                                    </svg>
                                </button>
                            )}
                        </div>
                        {/* Partager la sélection affichée : à côté du compteur, sauf en mode Recette sur téléphone (il est à droite de la 2e rangée). */}
                        {!compact && partageNode(`${styles.spShare} ${styles.spShareGauche}`)}
                    </div>

                    </div>
                    {compact && exclusOuvert && propositionsSans.length > 0 && (
                        // Même tuile et mêmes lignes que les suggestions d'ingrédients.
                        <ul className={`${styles.spSuggestions} ${styles.spSansListe}`} role="listbox" aria-label="Aliments à exclure">
                            {propositionsSans.map((nom) => (
                                <li key={nom} role="option" aria-selected={false}>
                                    <button
                                        type="button"
                                        className={styles.courseSuggItem}
                                        // Garde le focus sur le champ : sans ça, le toucher le fermerait avant d'ajouter.
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={() => { haptic(8); validerExclu(nom); }}
                                    >
                                        <span className={styles.courseSuggNom}>{nom}</span><span className={styles.courseSuggPlus}>+</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}

                    {suggestions.length > 0 && (
                        <ul id="planner-ingredient-suggestions" className={styles.spSuggestions} role="listbox" aria-label="Suggestions d’ingrédients">
                            {suggestions.map((name, i) => (
                                <li key={name} id={`planner-ingredient-${i}`} role="option" aria-selected={i === suggestionIndex}>
                                    <button type="button" className={`${styles.courseSuggItem} ${i === suggestionIndex ? styles.courseSuggOn : ''}`}
                                        onMouseDown={(e) => e.preventDefault()} onClick={() => addIngTag(name)}>
                                        <span className={styles.courseSuggNom}>{name}</span><span className={styles.courseSuggPlus}>+</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}

                    <div className={`${styles.spFilterRow} ${styles.spFilterRowSans}`}>
                    {/* Régime : ce qu'on ne veut PAS voir, quel que soit le mode.
                        Le compteur se tient à droite du bouton « + Sans… ». */}
                    {(
                        <div className={styles.spSans}>
                            {exclus.map((x) => (
                                <button
                                    key={x}
                                    className={styles.spSansTag}
                                    onClick={() => { haptic(6); enregistrerExclus(exclus.filter((e) => e !== x)); }}
                                    aria-label={`Ne plus exclure ${x}`}
                                >
                                    sans {x}
                                    <span className={styles.spSansX}>✕</span>
                                </button>
                            ))}

                            {exclusOuvert ? (
                                <>
                                {!compact && (
                                <span className={styles.spSansField}>
                                    <input
                                        className={styles.spSansInput}
                                        placeholder="Arachide, gluten…"
                                        value={exclusInput}
                                        autoFocus
                                        onChange={(e) => setExclusInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); validerExclu(); }
                                            if (e.key === 'Escape') { setExclusOuvert(false); setExclusInput(''); }
                                        }}
                                        onBlur={() => { ajouterExclu(); setExclusOuvert(false); }}
                                        enterKeyHint="done" autoComplete="off" autoCorrect="off" spellCheck={false}
                                    />
                                </span>
                                )}
                                {compteur}
                                    {!compact && propositionsSans.length > 0 && (
                                        // Même tuile et mêmes lignes que les suggestions d'ingrédients.
                                        <ul className={`${styles.spSuggestions} ${styles.spSansListe}`} role="listbox" aria-label="Aliments à exclure">
                                            {propositionsSans.map((nom) => (
                                                <li key={nom} role="option" aria-selected={false}>
                                                    <button
                                                        type="button"
                                                        className={styles.courseSuggItem}
                                                        // Garde le focus sur le champ : sans ça, le toucher le fermerait avant d'ajouter.
                                                        onMouseDown={(e) => e.preventDefault()}
                                                        onClick={() => { haptic(8); validerExclu(nom); }}
                                                    >
                                                        <span className={styles.courseSuggNom}>{nom}</span><span className={styles.courseSuggPlus}>+</span>
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </>
                            ) : compact ? null : (
                                <button
                                    className={styles.spSansAdd}
                                    onClick={() => { haptic(8); setExclusOuvert(true); }}
                                >
                                    + Sans…
                                </button>
                            )}
                            {!exclusOuvert && compteur}
                        </div>
                    )}

                    {/* Groupes + chips (mode recette) */}

                    </div>

                    {mode === 'recipe' && activeGroup && (
                        <div className={styles.spChips}>
                            {(activeGroup === 'tendances'
                                ? [...FILTER_GROUPS[activeGroup]].sort((a, b) =>
                                    a.label.replace(/^[^\p{L}]+/u, '').localeCompare(b.label.replace(/^[^\p{L}]+/u, ''), 'fr'))
                                : FILTER_GROUPS[activeGroup]
                            ).filter((f) => !filtresDispo || filtresDispo.has(f.tag))
                             // Un pays choisi : seul ce pays reste proposé. Un pays est un choix
                             // exclusif ; « Orient » à côté de « Grèce » (parce que des recettes
                             // grecques portent aussi ce tag) n'était qu'un doublon trompeur.
                             .filter((f) => {
                                 if (activeGroup !== 'pays') return true;
                                 const paysActifs = FILTER_GROUPS.pays.filter((p) => activeFilters.includes(p.tag));
                                 return paysActifs.length === 0 || activeFilters.includes(f.tag);
                             })
                             .map((f) => (
                                <button
                                    key={f.tag}
                                    className={`${styles.spChip} ${activeFilters.includes(f.tag) ? styles.spChipOn : ''}`}
                                    onClick={() => {
                                        haptic(8);
                                        toggleFilter(f.tag);
                                        // Catégorie et pays se replient une fois le choix fait ;
                                        // les tendances restent ouvertes (on en cumule plusieurs)
                                        // jusqu'à un nouvel appui sur « Tendances ».
                                        if (activeGroup !== 'tendances') setActiveGroup(null);
                                    }}
                                >{stripEmoji(f.label)}</button>
                            ))}
                        </div>
                    )}

                    {mode === 'ingredients' && ingTags.length > 0 && (
                        <div className={styles.spChips}>
                            {ingTags.map((tag) => (
                                <span key={tag} className={`${styles.spChip} ${styles.spChipOn}`}>
                                    {tag}
                                    <button className={styles.spTagX} onClick={() => setIngTags((p) => p.filter((t) => t !== tag))} aria-label="Retirer">✕</button>
                                </span>
                            ))}
                        </div>
                    )}

                    {/* Résultats */}
                    </div>
                    <SelectionStage
                        items={selectionItems}
                        onRemove={(it) => { haptic(10); if (it.kind === 'ingredient') setIngTags((p) => p.filter((t) => t !== it.tag)); else toggleFilter(it.tag); }}
                        onClear={() => { haptic(12); if (mode === 'ingredients') setIngTags([]); else setActiveFilters([]); }}
                        partage={partageNode(`${styles.spShare} ${styles.spStageShare}`)}
                    />
                    </div>
                    <div className={styles.spResults}>
                        {mode === 'assistant' && (
                            <>
                                {aiBusy && <div className={styles.spHint}>L&apos;assistant cherche…</div>}
                                {!aiBusy && isListening && !aiQuery && (
                                    <div className={styles.spHint}>🎙️ À l&apos;écoute… dis ce que tu aimerais cuisiner</div>
                                )}
                                {!aiBusy && aiMessage && (
                                    <div className={styles.spAiMsg}>
                                        {aiVisibles.length === aiResults.length ? aiMessage
                                            : aiVisibles.length ? `${aiVisibles.length} recette${aiVisibles.length > 1 ? 's' : ''} sans ${exclusEffectifs.join(', ')}`
                                            : `Les recettes trouvées contiennent toutes : ${exclusEffectifs.join(', ')}.`}
                                    </div>
                                )}
                                {!aiBusy && aiError && <div className={styles.spEmpty}>{aiError}</div>}
                                {!aiBusy && !isListening && !aiVisibles.length && !aiWines.length && !aiError && (
                                    <div className={styles.spEmpty}>Décris ton envie (ou dicte) : « un dessert au chocolat sans gluten », « plat italien rapide », « un vin de ma cave pour du poulet »…</div>
                                )}
                                {aiWines.map((w) => <WineItem key={w.id} wine={w} />)}
                                {aiVisibles.map((r) => <ResultItem key={r.id} recipe={r} meta={recipeMeta(r)} onPick={pick} />)}
                            </>
                        )}

                        {mode === 'recipe' && (
                            <>
                                {correctionTexte && (
                                    <div className={styles.spHint}>Résultats pour « {correctionTexte} »</div>
                                )}
                                {query.trim().length === 0 && activeFilters.length === 0 && (
                                    <div className={styles.spHint}>Toutes les recettes · les plus récentes d’abord</div>
                                )}
                                {filteredRecipes.length > 0
                                    ? filteredRecipes.map((r) => <ResultItem key={r.id} recipe={r} meta={recipeMeta(r)} onPick={pick} />)
                                    : <div className={styles.spEmpty}>Aucune recette ne correspond…</div>}
                            </>
                        )}

                        {mode === 'ingredients' && (
                            <>
                                {searchedIngredients.length === 0 ? (
                                    <div className={styles.spEmpty}>Tape un ingrédient pour voir les suggestions et les recettes</div>
                                ) : ingredientResults.length > 0
                                    ? (
                                        <div className={styles.spGroupes}>
                                            {ingredientGroupsVisibles.map((g) => {
                                                const total = searchedIngredients.length;
                                                const complet = g.missing.length === 0;
                                                const reste = g.items.length - g.visibles.length;
                                                return (
                                                    <section key={g.cle || 'complet'} className={`${styles.spColonne} ${complet ? styles.spColonneComplete : ''}`}>
                                                        <header className={styles.spColonneTete}>
                                                            <span className={styles.spColonneTitre}>
                                                                {complet ? 'Tout y est ✓' : `Il manque ${g.missing.join(' + ')}`}
                                                            </span>
                                                            <span className={styles.spColonneNb}>{g.items.length}</span>
                                                        </header>
                                                        <div className={complet ? styles.spColonneGrille : styles.spColonneListe}>
                                                            {g.visibles.map(({ recipe, matched }) => (
                                                                <ResultItem
                                                                    key={recipe.id}
                                                                    onPick={pick}
                                                                    recipe={recipe}
                                                                    meta={`${recipe.category} • ${matched}/${total} ingrédient${total > 1 ? 's' : ''}`}
                                                                />
                                                            ))}
                                                        </div>
                                                        {reste > 0 && (
                                                            <button
                                                                type="button"
                                                                className={styles.spColonnePlus}
                                                                onClick={() => { haptic(8); setGroupesOuverts((p) => [...p, g.cle]); }}
                                                            >Voir les {reste} autres</button>
                                                        )}
                                                    </section>
                                                );
                                            })}
                                        </div>
                                    )
                                    : <div className={styles.spEmpty}>Aucune recette avec ces ingrédients</div>}
                            </>
                        )}
                    </div>
                    {preview && (open || embedded) && (
                        <RecipeSheet
                            recipe={preview}
                            isOpen={true}
                            onClose={() => setPreview(null)}
                            onAddToPlanner={confirmPreview}
                            // Toute la liste affichée se parcourt avec ‹ › depuis la fiche.
                            allRecipes={listeDe(preview).some((r) => String(r.id) === String(preview.id)) ? listeDe(preview) : undefined}
                            recipeIndex={Math.max(0, listeDe(preview).findIndex((r) => String(r.id) === String(preview.id)))}
                            fleches
                        />
                    )}
        </>
    );

    if (embedded) return <div className={styles.spEmbedded}>{body}</div>;

    /*
     * En mode panneau, le calque part dans <body>. Sans ça il restait DANS le
     * planificateur : un ancêtre y crée un contexte (transformations,
     * verre dépoli), `position: fixed` n'y couvre plus l'écran et la recherche
     * s'empilait tout en bas de la page — le défaut signalé.
     */
    const calque = (
        <AnimatePresence>
            {open && (
                <motion.div
                    className={`${styles.spRoot} ${styles.spEmbedded} ${styles.spEnPanneau}`}
                    style={searchStyle}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
                >
                    {body}
                </motion.div>
            )}
        </AnimatePresence>
    );
    if (panneau) {
        return typeof document === 'undefined' ? calque : createPortal(calque, document.body);
    }

    const overlay = (
        <AnimatePresence>
            {open && (
                <motion.div
                    className={styles.spRoot}
                    style={searchStyle}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
                >
                    {body}
                </motion.div>
            )}
        </AnimatePresence>
    );
    return typeof document === 'undefined' ? overlay : createPortal(overlay, document.body);
}
