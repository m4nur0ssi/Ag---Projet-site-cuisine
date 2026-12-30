'use client';

/**
 * Liste de courses « Apple TV+ » — TEST DE DESIGN (route /tv-courses, local).
 *
 * Mêmes fonctions que la liste du site, même stockage : `magic-shopping-list`
 * (ajouts manuels), `meal-planner-week` (plan), `meal-week-checked` (lignes
 * consommées), `shop-done` (rayé). Le moteur de fusion est celui de la prod
 * (`buildConsolidatedItems`), donc les quantités s'additionnent à l'identique
 * et les deux écrans restent interchangeables.
 *
 * Deux vues :
 *   • Semaine — tout fusionné, rangé par rayon de supermarché.
 *   • Jour    — un jour par écran, les ingrédients repas par repas.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence } from 'framer-motion';
import { useRouter } from 'next/navigation';
import {
    buildConsolidatedItems, doneKeysOf, isItemDone, fmtQty, prettyQtyUnit,
    canonicalIng, carrefourTerm, nomAuPluriel, sourceLineDone, extraLineKey,
    parseIngredient, cleanIngredientText, getIngIcon, expandIngredientLines, isPreparationNeed,
    type ConsolItem,
} from '@/mobile/lib/ingredients';
// Les basiques du placard vivent dans la version partagée : une seule liste
// pour le téléphone et le bureau.
import { displayRemaining, reconcileShoppingState, planSignature, removeShoppingProduct, toggleSources } from '@/lib/shoppingState';
import { estBasiqueMaison, nombreAchat } from '@/lib/ingredients';
import { getIngredientVisual } from '@/mobile/lib/ingredient-utils';
import { RAYON_BY_ID, RAYON_ORDER, rayonOf, readRayonOverrides } from '@/lib/rayons';
import { decodeHtml } from '@/mobile/lib/utils';
import { haptic } from './TVHome';
import { readCart, removeCartRecipe, CART_EVENT, type CartRecipe } from './recipeCart';
import styles from './tv.module.css';
import Tip from '@/components/Tip/Tip';
import SwipeRow from '@/mobile/components/SwipeRow/SwipeRow';
import TVToast from './TVToast';
import { ecrireStock } from '@/lib/stockage';
import { lireVidage, poserVidage, rendreListe, oublierVidage, type Vidage } from '@/lib/videeCourses';
import { suggerer, memoriserAjout } from '@/lib/suggestionsCourses';
import StoreButton from '@/components/StoreSelector/StoreButton';
import { usePreferredStore, storeSearchWithQueue } from '@/lib/stores';
import { onStoreItemDone, obstacleAssistant } from '@/lib/storeFeedback';
import Portal from '@/mobile/components/Portal';
import { ouvrirClavier, clavierRepris } from '@/lib/clavier';
import { useBackToClose } from './retour';
import { RESSORT_STANDARD } from '@/lib/mouvement';


const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] as const;

/** Index du jour courant, semaine commençant le lundi. */
const todayIndex = () => (new Date().getDay() + 6) % 7;
const DAY_FULL: Record<string, string> = {
    Lun: 'Lundi', Mar: 'Mardi', Mer: 'Mercredi', Jeu: 'Jeudi',
    Ven: 'Vendredi', Sam: 'Samedi', Dim: 'Dimanche',
};

type ListData = Record<string, {
    title: string;
    image?: string;
    ingredients: ({ name: string; checked?: boolean } | string)[];
    source?: 'planner' | 'manuel';
}>;

/**
 * La vignette d'un ingrédient, comme au supermarché : la vraie photo du produit
 * quand on l'a (254 en dépôt local), l'emoji sinon — et le chiffre posé dessus
 * dit combien il en faut.
 *
 * Le fond est clair parce que les photos sont détourées sur blanc : sur le noir
 * de la page, elles auraient un halo.
 */
function IngredientVignette({ nom, icone, nombre }: { nom: string; icone: string; nombre: number | null }) {
    const photo = useMemo(() => getIngredientVisual(nom), [nom]);
    // Une photo peut manquer à l'appel : on repasse alors à l'emoji, sans trou.
    const [rate, setRate] = useState(false);
    useEffect(() => setRate(false), [photo]);

    return (
        <span className={styles.courseVignette}>
            {photo && !rate ? (
                <img
                    src={photo}
                    alt=""
                    className={styles.courseVignetteImg}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    onError={() => setRate(true)}
                />
            ) : (
                <span className={styles.courseVignetteEmoji}>{icone}</span>
            )}
            {nombre != null && <span className={styles.courseVignetteQty}>{nombre}</span>}
        </span>
    );
}

/**
 * Le chiffre du badge. Une quantité en pièces se compte (4 poivrons) ; une
 * quantité en grammes ou en litres, non — on affiche alors le nombre de
 * recettes qui réclament l'ingrédient, l'information utile au rayon.
 */
function nombreDeLigne(p: { qty: number | null; unit: string; range?: [number, number] }): number | null {
    return nombreAchat(p);
}

function nombreAAfficher(it: ConsolItem): number | null {
    return nombreAchat(it);
}

/**
 * Signature du contenu d'un plan (jours, créneaux, recette + nb d'ingrédients).
 * Sert à distinguer un « Vider » volontaire (plan inchangé) d'un masque périmé
 * (plan modifié depuis) pour l'auto-réparation de « La semaine ».
 */
export default function TVCourses({ embedded = false }: { embedded?: boolean }) {
    const router = useRouter();
    const [mode, setMode] = useState<'semaine' | 'jour' | 'plus'>('semaine');
    // « En + » : ingrédients choisis à la main dans les fiches, et articles ajoutés à la main.
    const [cart, setCart] = useState<CartRecipe[]>([]);
    // Arrivée depuis « Liste de courses » du planificateur : la vue d'ensemble,
    // déjà réglée sur la semaine OU le menu spécial (voir TVPlanner.validate).
    useEffect(() => {
        try {
            if (sessionStorage.getItem('courses-vue') === 'semaine') setMode('semaine');
            sessionStorage.removeItem('courses-vue');
        } catch { /* stockage refusé : on garde la vue par défaut */ }
    }, []);

    useEffect(() => {
        const load = () => setCart(readCart());
        load();
        window.addEventListener(CART_EVENT, load);
        window.addEventListener('storage', load);
        return () => { window.removeEventListener(CART_EVENT, load); window.removeEventListener('storage', load); };
    }, []);
    const [list, setList] = useState<ListData>({});
    // Copie gardée du dernier « Vider » (articles barrés effacés) : sert au bouton « Retrouver ma liste ».
    const [vidage, setVidage] = useState<Vidage | null>(null);
    const [plan, setPlan] = useState<Record<string, Record<string, any>>>({});
    const [weekChecked, setWeekChecked] = useState<Set<string>>(new Set());
    const [done, setDone] = useState<Set<string>>(new Set());
    const [overrides, setOverrides] = useState<Record<string, string>>({});
    /**
     * Quantités retouchées à la main, par clé d'article. La recette dit 200 g de
     * farine ; au magasin on prend le paquet d'un kilo. La retouche est donc
     * gardée à part et posée PAR-DESSUS le calcul, qui reste intact.
     */
    const [qtyEdits, setQtyEdits] = useState<Record<string, number>>({});
    /** Article en cours d'édition, et la valeur tapée. */
    const [editing, setEditing] = useState<string | null>(null);
    const [editValue, setEditValue] = useState('');
    const [dayIdx, setDayIdx] = useState(todayIndex);
    // « Tout acheter » = semaine + menu spécial + ajouts hors planning.
    // Jour J inclus par défaut (pref partagée avec la pastille de nav), le toggle
    // permet de l'exclure ponctuellement.
    const [withJourJ, setWithJourJ] = useState(
        typeof window === 'undefined' ? true : localStorage.getItem('jourj-in-fused') !== 'false'
    );
    // Ingrédients du planificateur SEMAINE : toggle dédié, symétrique au Jour J.
    const [withWeek, setWithWeek] = useState(
        typeof window === 'undefined' ? true : localStorage.getItem('week-in-fused') !== 'false'
    );
    // Mode « Par recette » : cases cochées, clé `day|meal|rIdx|idx`.
    const [adding, setAdding] = useState(false);
    useBackToClose(adding, () => setAdding(false));
    const [addViewport, setAddViewport] = useState<{ top: number; height: number } | null>(null);
    useEffect(() => {
        if (!adding) { setAddViewport(null); return; }
        const viewport = window.visualViewport;
        const measure = () => setAddViewport({ top: viewport?.offsetTop || 0, height: viewport?.height || window.innerHeight });
        measure();
        viewport?.addEventListener('resize', measure);
        viewport?.addEventListener('scroll', measure);
        window.addEventListener('resize', measure);
        return () => {
            viewport?.removeEventListener('resize', measure);
            viewport?.removeEventListener('scroll', measure);
            window.removeEventListener('resize', measure);
        };
    }, [adding]);
    const openAddArticle = () => { haptic(8); ouvrirClavier(); setAdding(true); };
    const focusArticle = useCallback((el: HTMLInputElement | null) => {
        if (el) { el.focus({ preventScroll: true }); clavierRepris(); }
    }, []);
    const [name, setName] = useState('');
    // Propositions à la saisie (dès 2 lettres) + ligne surlignée au clavier.
    const [saisieActive, setSaisieActive] = useState(false);
    const [surligne, setSurligne] = useState(-1);
    const propositions = useMemo(() => (saisieActive ? suggerer(name) : []), [name, saisieActive]);
    useEffect(() => { setSurligne(-1); }, [name]);
    const [qty, setQty] = useState('');

    // ── Lecture : même sources que la liste du site ────────────────────────
    useEffect(() => {
        const read = () => {
            const j = (k: string, d: any) => { try { return JSON.parse(localStorage.getItem(k) || d); } catch { return JSON.parse(d); } };
            let nextList = j('magic-shopping-list', '{}');
            const nextPlan = j('meal-planner-week', '{}');
            // Le plan a changé depuis le vidage : c'est une autre semaine, la liste revient.
            let vid = lireVidage();
            if (vid && vid.sig !== planSignature(nextPlan)) { oublierVidage(); vid = null; }
            setVidage(vid);
            const next = reconcileShoppingState(nextPlan, nextList, new Set(j('shop-done', '[]')),
                new Set(j('meal-week-checked', '[]')), j('shop-qty', '{}'), j('shop-slots-sig', '{}'), j('shop-qty-signatures', '{}'));
            setList(nextList); setPlan(nextPlan); setDone(next.done); setWeekChecked(next.mask); setQtyEdits(next.edits);
            let changed = false;
            const save = (key: string, value: unknown) => {
                const raw = JSON.stringify(value);
                if (localStorage.getItem(key) !== raw) { ecrireStock(key, raw); changed = true; }
            };
            save('shop-done', [...next.done]); save('meal-week-checked', [...next.mask]); save('shop-qty', next.edits);
            save('shop-slots-sig', next.slots); save('shop-qty-signatures', next.quantities);
            if (changed) window.dispatchEvent(new Event('shoppingListUpdated'));
            setWithWeek(localStorage.getItem('week-in-fused') !== 'false');
            setWithJourJ(localStorage.getItem('jourj-in-fused') !== 'false');
            setOverrides(readRayonOverrides());
        };
        read();
        window.addEventListener('shoppingListUpdated', read);
        window.addEventListener('storage', read);
        return () => {
            window.removeEventListener('shoppingListUpdated', read);
            window.removeEventListener('storage', read);
        };
    }, []);

    // Les besoins complets gardent les lignes barrées et leurs liens aux recettes.
    const planListe = plan;
    const sourceItems = useMemo(() => buildConsolidatedItems(planListe, weekChecked, list as any, withJourJ, withWeek),
        [planListe, weekChecked, list, withJourJ, withWeek]);
    const allSourceItems = useMemo(() => buildConsolidatedItems(plan, weekChecked, list as any, true, true), [plan, weekChecked, list]);
    const remainingItems = useMemo(() => buildConsolidatedItems(planListe, weekChecked, list as any, withJourJ, withWeek, done),
        [planListe, weekChecked, list, withJourJ, withWeek, done]);
    const items = useMemo<ConsolItem[]>(() => {
        const remaining = new Map(remainingItems.map(it => [it.key.split('|')[0], it]));
        return sourceItems.map(total => displayRemaining(total, remaining.get(total.key.split('|')[0]), qtyEdits[total.key]));
    }, [sourceItems, remainingItems, qtyEdits]);
    const extraItems = useMemo(() => buildConsolidatedItems({}, new Set(), list as any, false, false, done), [list, done]);
    const basiques = items.filter(it => estBasiqueMaison(it.name) && !isItemDone(it, done));

    // Les articles tapés à la main (hors recette) : leur propre section dans « En + ».
    const manuels = useMemo(
        () => (list.manuel?.ingredients || []).map((i) => (typeof i === 'string' ? i : i.name)).filter(Boolean) as string[],
        [list],
    );

    /** Les ajouts manuels rangés par rayon, dans l'ordre du magasin. */
    const manuelsParRayon = useMemo(() => {
        const map = new Map<string, string[]>();
        manuels.forEach((raw) => {
            const rid = rayonOf(cleanIngredientText(raw) || raw, overrides);
            if (!map.has(rid)) map.set(rid, []);
            map.get(rid)!.push(raw);
        });
        return [...map.entries()].sort((a, b) => (RAYON_ORDER[a[0]] ?? 99) - (RAYON_ORDER[b[0]] ?? 99));
    }, [manuels, overrides]);

    const hasJourJ = Object.keys(plan.JourJ || {}).length > 0;
    const hasWeek = Object.keys(plan).some((d) => d !== 'JourJ' && Object.keys(plan[d] || {}).length > 0);

    /*
     * Rayons repliés (bureau) : la liste entière tenait sur une colonne et
     * demandait dix tours de molette. Chaque rayon devient une carte qu'on
     * ouvre et referme, et les cartes se rangent sur deux colonnes.
     */
    const [replies, setReplies] = useState<Set<string>>(new Set());
    const basculerRayon = (rid: string) => {
        haptic(6);
        setReplies((prev) => {
            const n = new Set(prev);
            if (n.has(rid)) n.delete(rid); else n.add(rid);
            return n;
        });
    };

    /** Rangée par rayon de supermarché, dans l'ordre du magasin. */
    const byRayon = useMemo(() => {
        const map = new Map<string, ConsolItem[]>();
        items.forEach((it) => {
            const rid = rayonOf(it.name, overrides);
            if (!map.has(rid)) map.set(rid, []);
            map.get(rid)!.push(it);
        });
        return [...map.entries()].sort((a, b) => (RAYON_ORDER[a[0]] ?? 99) - (RAYON_ORDER[b[0]] ?? 99));
    }, [items, overrides]);

    /**
     * Une seule porte pour « barré » : on range ET on garde.
     *
     * Cette écriture vivait à l'intérieur du calculateur passé à `setDone`.
     * React s'autorise à rejouer un calculateur — il le fait systématiquement en
     * développement — et le second passage repartait de l'ensemble déjà modifié :
     * la ligne se barrait puis se débarrait dans le même geste. Un calculateur
     * doit rester un calcul ; l'écriture se fait ici, une fois.
     */
    const persistDone = (s: Set<string>) => {
        ecrireStock('shop-done', JSON.stringify([...s]));
        setDone(s);
        doneRef.current = s;
        window.dispatchEvent(new Event('shoppingListUpdated'));
    };

    /** Barrer : « je l'ai déjà à la maison » ou « c'est dans le panier ». */
    const toggleDone = (it: ConsolItem) => {
        haptic(8);
        const n = toggleSources(done, doneKeysOf(it), allSourceItems, isItemDone(it, done));
        n.delete('m:' + it.key);
        persistDone(n);
    };

    const markDone = (it: ConsolItem) => {
        const n = new Set(done);
        doneKeysOf(it).forEach((k) => n.add(k));
        persistDone(n);
    };

    /**
     * Le pas d'incrément suit l'unité : on n'ajoute pas un gramme de farine à la
     * fois, ni cinquante œufs.
     */
    const pasDe = (unit: string) => (unit === 'g' || unit === 'ml' ? 50 : 1);

    const persistQty = (next: Record<string, number>) => {
        ecrireStock('shop-qty', JSON.stringify(next));
        setQtyEdits(next);
        window.dispatchEvent(new Event('shoppingListUpdated'));
    };

    const ouvrirEdition = (it: ConsolItem) => {
        if (it.mixedUnits || it.range) {
            window.dispatchEvent(new CustomEvent('magic-toast-notify', { detail: 'Cet article combine plusieurs unités. Ajuste les besoins dans les recettes ou ajoute un complément avec son unité.' }));
            return;
        }
        haptic(8);
        setEditing(it.key);
        const total = sourceItems.find(source => source.key === it.key);
        setEditValue(fmtQty(qtyEdits[it.key] ?? total?.qty ?? it.qty ?? 1));
    };

    const validerEdition = (it: ConsolItem) => {
        const v = parseFloat((editValue || '').replace(',', '.'));
        const next = { ...qtyEdits };
        // Une valeur vide ou absurde efface la retouche : on retrouve le calcul.
        if (!Number.isFinite(v) || v <= 0) delete next[it.key];
        else {
            next[it.key] = v;
            const total = sourceItems.find(source => source.key === it.key);
            const rest = remainingItems.find(source => source.key.split('|')[0] === it.key.split('|')[0]);
            const bought = total?.qty != null && rest?.qty != null && total.unit === rest.unit ? total.qty - rest.qty : 0;
            if (v <= bought) { const marks = new Set(done); doneKeysOf(it).forEach(key => marks.add(key)); persistDone(marks); }
        }
        persistQty(next);
        setEditing(null);
        haptic(10);
    };

    /**
     * Ce qui part au magasin : tout ce qui est encore COCHÉ.
     *
     * Auparavant il fallait cocher soi-même, une ligne après l'autre, ce qu'on
     * voulait commander — et les boutons restaient cachés tant qu'on n'avait
     * rien coché. C'était l'inverse du geste réel : on part avec sa liste
     * entière, et on en retire ce qu'on a déjà dans son placard.
     */
    const aPrendre = useMemo(() => items.filter((it) => !isItemDone(it, done)), [items, done]);

    const selectedKeys = useMemo(() => {
        const s = new Set<string>();
        aPrendre.forEach((i) => i.keys.forEach((k) => s.add(k)));
        return s;
    }, [aPrendre]);

    const saveList = useCallback((next: ListData) => {
        ecrireStock('magic-shopping-list', JSON.stringify(next));
        setList(next);
        window.dispatchEvent(new Event('shoppingListUpdated'));
    }, []);

    /** Ajout libre : ce qui manque et qu'aucune recette ne prévoit. */
    const addManual = (choisi?: string) => {
        const n = (choisi ?? name).trim();
        if (!n) return;
        haptic(10);
        memoriserAjout(n);
        const raw = `${qty.trim() || '1'} ${n}`;
        const next: ListData = { ...list };
        const entry = next.manuel
            ? { ...next.manuel, ingredients: [...next.manuel.ingredients] }
            : { title: 'Ajouts manuels', source: 'manuel' as const, ingredients: [] as { name: string; checked: boolean }[] };
        entry.ingredients.push({ name: raw, checked: false });
        next.manuel = entry;
        saveList(next);
        setName(''); setQty(''); setAdding(false);
    };

    /** Retirer définitivement une ligne ajoutée à la main. */
    const removeManual = (display: string) => {
        const entry = list.manuel;
        if (!entry) return;
        haptic(10);
        const next: ListData = { ...list };
        const kept = entry.ingredients.filter((ing) => {
            const raw = typeof ing === 'string' ? ing : ing.name;
            return cleanIngredientText(raw) !== display && raw !== display;
        });
        if (kept.length) next.manuel = { ...entry, ingredients: kept };
        else delete next.manuel;
        saveList(next);
    };

    /**
     * Retirer une ligne pour de bon, d'où qu'elle vienne.
     *
     * La ligne affichée peut fusionner plusieurs ingrédients de recettes
     * différentes — c'est le principe de la liste consolidée. On retire donc
     * partout ce qui porte le même produit, avec la MÊME canonicalisation que
     * celle qui les avait regroupés : sinon on effacerait la ligne à l'écran en
     * laissant ses sources derrière, et elle reviendrait au prochain calcul.
     */
    const supprimerLigne = (it: ConsolItem) => {
        haptic(10);
        const cible = canonicalIng(it.name, it.unit).name;
        const listeAvant = list;
        const cochesAvant = new Set(weekChecked);
        const signatureAvant = localStorage.getItem('meal-week-checked-sig');
        const marquesAvant = new Set(done);

        const restant = new Set(done);
        const next = removeShoppingProduct(list, cible, restant);
        saveList(next);

        /*
         * Une ligne venue d'une recette du planificateur n'est pas dans la liste :
         * elle est RECALCULÉE à chaque affichage. L'effacer de `list` ne suffisait
         * donc pas, elle revenait aussitôt. On masque ses lignes d'origine, le
         * même mécanisme que « Vider ».
         */
        const masque = new Set(weekChecked);
        doneKeysOf(it).forEach((k) => {
            // Les lignes portent `jour|repas|index|sous-index` ; le masque, lui,
            // travaille au niveau de l'ingrédient : `jour|repas|index`.
            const p = k.split('|');
            if (p.length >= 3 && !k.startsWith('m:') && !k.startsWith('extra|')) masque.add(k);
        });
        if (masque.size !== weekChecked.size) {
            setWeekChecked(masque);
            ecrireStock('meal-week-checked', JSON.stringify([...masque]));
            ecrireStock('meal-week-checked-sig', planSignature(plan));
        }

        // Les cases cochées de cette ligne n'ont plus d'objet.
        doneKeysOf(it).forEach((k) => restant.delete(k));
        persistDone(restant);

        // Les suppressions dans « En + » restent silencieuses.
        if (mode === 'plus') return;
        window.dispatchEvent(new CustomEvent('magic-toast-notify', {
            detail: {
                text: `${it.name || it.display} supprimé`,
                undoLabel: 'Annuler',
                onUndo: () => {
                    saveList(listeAvant);
                    setWeekChecked(cochesAvant);
                    if (signatureAvant == null) localStorage.removeItem('meal-week-checked-sig');
                    else ecrireStock('meal-week-checked-sig', signatureAvant);
                    ecrireStock('meal-week-checked', JSON.stringify([...cochesAvant]));
                    persistDone(marquesAvant);
                    haptic(8);
                },
            },
        }));
    };

    /**
     * « Vider » : seuls les articles BARRÉS (déjà pris) quittent la liste
     * principale ; ceux qui ne le sont pas restent affichés. Une copie de ce qui
     * part est gardée : « Retrouver ma liste » le ramène (barré, comme avant).
     */
    const clearAll = () => {
        const barres = items.filter((it) => isItemDone(it, done));
        if (!barres.length) {
            window.dispatchEvent(new CustomEvent('magic-toast-notify', {
                detail: { text: 'Rien de barré à effacer — barre ce que tu as pris', duree: 2400 },
            }));
            return;
        }
        haptic(12);
        const listeAvant: ListData = JSON.parse(localStorage.getItem('magic-shopping-list') || '{}');
        let next: ListData = list;
        const restant = new Set(done);
        const masque = new Set(weekChecked);
        const masqueAjoute: string[] = [];
        const marquesRetirees: string[] = [];
        barres.forEach((it) => {
            next = removeShoppingProduct(next, canonicalIng(it.name, it.unit).name, restant);
            doneKeysOf(it).forEach((k) => {
                const p = k.split('|');
                if (p.length >= 3 && !k.startsWith('m:') && !k.startsWith('extra|') && !masque.has(k)) { masque.add(k); masqueAjoute.push(k); }
                if (done.has(k)) marquesRetirees.push(k);
                restant.delete(k);
            });
        });
        poserVidage(planSignature(plan), listeAvant, masqueAjoute, marquesRetirees);
        saveList(next);
        if (masqueAjoute.length) {
            setWeekChecked(masque);
            ecrireStock('meal-week-checked', JSON.stringify([...masque]));
            ecrireStock('meal-week-checked-sig', planSignature(plan));
        }
        persistDone(restant);
        setVidage(lireVidage());
        window.dispatchEvent(new CustomEvent('magic-toast-notify', {
            detail: { text: `${barres.length} article${barres.length > 1 ? 's' : ''} barré${barres.length > 1 ? 's' : ''} effacé${barres.length > 1 ? 's' : ''} — « Retrouver ma liste » les ramène`, duree: 3200 },
        }));
    };

    /*
     * Interrupteur « Vider » (téléphone). Le rond glisse d'abord, la liste se vide quand
     * il touche le bord droit, puis il revient tout seul. Rien de barré : il esquisse le
     * geste, recule, et `clearAll` explique pourquoi.
     */
    const nbBarres = items.filter((it) => isItemDone(it, done)).length;
    const [glisse, setGlisse] = useState<'repos' | 'vide' | 'rien'>('repos');
    const minuteursVider = useRef<number[]>([]);
    const viderCourant = useRef(clearAll);   // toujours la dernière version : la liste peut bouger pendant la glisse
    viderCourant.current = clearAll;
    useEffect(() => () => minuteursVider.current.forEach(clearTimeout), []);
    const glisserVider = () => {
        if (glisse !== 'repos') return;
        haptic(8);
        if (!nbBarres) {
            setGlisse('rien');
            clearAll();
            minuteursVider.current = [window.setTimeout(() => setGlisse('repos'), 420)];
            return;
        }
        setGlisse('vide');
        minuteursVider.current = [
            window.setTimeout(() => viderCourant.current(), 340),
            window.setTimeout(() => setGlisse('repos'), 950),
        ];
    };

    /** Remet la liste : les ajouts à la main reviennent, « Tout acheter » se remplit (les barrés restent barrés). */
    const retrouverListe = () => {
        haptic(10);
        const rendue = rendreListe();
        if (rendue) setList(rendue);
        setVidage(null);
        window.dispatchEvent(new Event('shoppingListUpdated'));
        window.dispatchEvent(new CustomEvent('magic-toast-notify', { detail: { text: 'Liste retrouvée', duree: 2200 } }));
    };

    // ── Vue Jour : les ingrédients repas par repas ─────────────────────────
    /** Ouvre la carte d'une recette par-dessus la liste (la liste reste là dessous). */
    const ouvrirFiche = (fiche: { id?: unknown } | undefined | null) => {
        if (!fiche?.id) return;
        window.dispatchEvent(new CustomEvent('openRecipeFromPlanner', { detail: fiche }));
    };

    const dayLines = (day: string) => Object.entries(plan[day] || {}).flatMap(([meal, recipe]: [string, any]) =>
        [recipe, recipe?.side].flatMap((r, side) => (r?.ingredients || []).flatMap((ing: any, idx: number) => {
            const parent = `${day}|${meal}|${side ? 's' + idx : idx}`;
            if (weekChecked.has(parent)) return [];
            const raw = `${ing?.quantity || ''} ${ing?.name || ''}`.trim();
            return expandIngredientLines(raw).flatMap((piece, sub) => {
                const key = `${parent}|${sub}`;
                if (weekChecked.has(key) || isPreparationNeed(piece) || !allSourceItems.some(it => it.keys.includes(key))) return [];
                const parsed = parseIngredient(piece);
                return [{ key, doneKey: key, meal, recipe: decodeHtml(r?.title || ''), image: r?.image,
                    fiche: r, icon: getIngIcon(parsed.name || piece), nom: parsed.name || piece,
                    nombre: nombreDeLigne(parsed), text: cleanIngredientText(piece) || piece }];
            });
        })));

    /*
     * Partager la liste.
     *
     * Le bouton vivait dans une barre partagée avec le magasin, en bas de
     * l'écran. Le magasin est parti (l'assistant des rayons est une extension
     * Chrome, qui n'existe pas sur iPhone) : le partage remonte donc à côté du
     * titre, là où l'on cherche une action qui concerne la liste entière.
     */
    const partagerListe = async () => {
        const cibles = activeItems;
        if (!cibles.length) return;
        haptic(8);
        const titre = 'Ma liste de courses';
        const texte = `🛒 ${titre}\n\n` + cibles.map((i) => `• ${i.display}`).join('\n');
        const nav = navigator as Navigator & { share?: (d: { title: string; text: string }) => Promise<void> };
        if (nav.share) {
            try { await nav.share({ title: titre, text: texte }); } catch { /* partage annulé */ }
            return; // annuler, c'est annuler : pas de repli WhatsApp derrière le dos
        }
        window.open(`https://wa.me/?text=${encodeURIComponent(texte)}`, '_blank');
    };

    /** Toutes les recettes planifiées, chacune avec ses lignes d'ingrédients. */
    const planRecipes = useMemo(() => {
        const out: { id: string; day: string; meal: string; title: string; image?: string;
                     lines: { key: string; icon: string; nom: string; nombre: number | null; text: string }[] }[] = [];
        const visit = (day: string) => {
            Object.entries(plan[day] || {}).forEach(([meal, recipe]: [string, any]) => {
                const withSide = recipe?.side ? [recipe, recipe.side] : [recipe];
                withSide.forEach((r: any, rIdx: number) => {
                    if (!r?.title) return;
                    out.push({
                        id: `${day}|${meal}|${rIdx}`,
                        day, meal,
                        title: decodeHtml(r.title),
                        image: r.image,
                        lines: (r.ingredients || []).map((ing: any, idx: number) => {
                            const raw = `${ing?.quantity || ''} ${ing?.name || ''}`.trim();
                            const p = parseIngredient(raw);
                            return {
                                key: `${day}|${meal}|${rIdx === 0 ? idx : 's' + idx}`,
                                icon: getIngIcon(p.name || raw),
                                nom: p.name || raw,
                                nombre: nombreDeLigne(p),
                                text: cleanIngredientText(raw) || raw,
                            };
                        }),
                    });
                });
            });
        };
        DAYS.forEach(visit);
        if (withJourJ) visit('JourJ');
        return out;
    }, [plan, withJourJ]);

    /** Partage d'UNE recette : uniquement les lignes cochées de celle-ci. */
    const shareRecipe = async (r: { title: string; lines: { key: string; text: string }[] }) => {
        // Tout ce qui n'est pas déjà chez soi part au partage.
        const picked = r.lines.filter((l) => !sourceLineDone(l.key, allSourceItems, done));
        if (!picked.length) return;
        haptic(10);
        const text = `🛒 ${r.title}\n\n` + picked.map((l) => `• ${l.text}`).join('\n');
        const nav = navigator as Navigator & { share?: (d: unknown) => Promise<void> };
        if (nav.share) {
            try { await nav.share({ title: r.title, text }); } catch { /* partage annulé */ }
            return;
        }
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    };

    const toggleDayLine = (doneKey: string) => {
        haptic(6);
        const keys = allSourceItems.flatMap(it => it.keys).filter(k => k === doneKey || k.startsWith(doneKey + '|'));
        if (!keys.length) keys.push(doneKey);
        const n = toggleSources(done, keys, allSourceItems, sourceLineDone(doneKey, allSourceItems, done));
        allSourceItems.filter(it => it.keys.some(k => keys.includes(k))).forEach(it => n.delete('m:' + it.key));
        persistDone(n);
    };

    /**
     * Cible magasin de la vue Jour : tout ce qu'il reste à prendre CE JOUR-LÀ.
     *
     * Il fallait auparavant cocher soi-même chaque ingrédient à commander. La
     * liste part maintenant entière, moins ce qu'on a décoché — on retire ce
     * qu'on a déjà, on ne désigne plus ce qu'on veut.
     *
     * Les clés consolidées portent un suffixe `|sub` (blocs éclatés) : on
     * compare donc sur le PRÉFIXE `jour|repas|idx`.
     */
    const jourItems = useMemo(() => {
        const dayKey = dayIdx === 7 ? 'JourJ' : DAYS[dayIdx];
        return buildConsolidatedItems({ [dayKey]: plan[dayKey] || {} }, weekChecked, {}, true, true, done);
    }, [done, plan, dayIdx, weekChecked]);
    const activeItems = mode === 'jour' ? jourItems : mode === 'plus' ? extraItems : aPrendre;
    const restants = activeItems.length;


    /*
     * Magasin (bureau uniquement).
     *
     * Plus rien n'est à cocher : la liste part entière, moins ce qui est barré.
     * Le bouton magasin est donc TOUJOURS là, à côté du titre et du partage —
     * [logo + nom] lance les courses, [▾] change d'enseigne. Sur téléphone il
     * reste absent : l'assistant des rayons est une extension Chrome.
     */
    const [store] = usePreferredStore();
    // Ordinateur = pas un téléphone/tablette, QUELLE QUE SOIT la largeur de la
    // fenêtre : une fenêtre Chrome étroite (< 1024 px) reçoit la mise en page
    // mobile, mais c'est bien un ordinateur, avec l'extension possible.
    const surOrdinateur = typeof navigator !== 'undefined'
        && !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    const ciblesMagasin = activeItems;
    const ciblesRef = useRef(ciblesMagasin);
    ciblesRef.current = ciblesMagasin;
    const queueRef = useRef<ConsolItem[]>([]);
    const sessionRef = useRef('');
    useEffect(() => {
        try { const saved = JSON.parse(sessionStorage.getItem('shop-store-session') || 'null');
            if (saved?.session && Array.isArray(saved.items)) { sessionRef.current = saved.session; queueRef.current = saved.items; }
        } catch {}
    }, []);
    const storeWindow = useRef<Window | null>(null);
    const doneRef = useRef(done);
    doneRef.current = done;
    const barrer = (it: ConsolItem) => {
        const n = new Set(doneRef.current);
        doneKeysOf(it).forEach((k) => n.add(k));
        persistDone(n);
    };
    const barrerRef = useRef(barrer);
    barrerRef.current = barrer;
    // L'extension signale chaque article mis au panier → rayé ici en direct.
    useEffect(() => onStoreItemDone(({ index, session, term }) => {
        const it = queueRef.current[index];
        if (!it || session !== sessionRef.current || term !== carrefourTerm(it.name)) return false;
        barrerRef.current(it);
        return true;
    }, () => storeWindow.current), []);
    const lancerMagasin = () => {
        const cibles = ciblesRef.current;
        if (!cibles.length) return;
        haptic(8);
        const obstacle = obstacleAssistant();
        if (obstacle) window.dispatchEvent(new CustomEvent('magic-toast-notify', { detail: obstacle }));
        queueRef.current = cibles.map(it => ({ ...it, keys: [...it.keys] }));
        sessionRef.current = crypto.randomUUID();
        sessionStorage.setItem('shop-store-session', JSON.stringify({ session: sessionRef.current, items: queueRef.current }));
        storeWindow.current = window.open(storeSearchWithQueue(store, cibles.map((x) => carrefourTerm(x.name)), 0, sessionRef.current, cibles.map(x => x.display)), 'storeCart');

    };

    /** Clavier dans le champ d'ajout : ↑/↓ parcourent les propositions, Entrée valide. */
    const clavierSaisie = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'ArrowDown' && propositions.length) {
            e.preventDefault(); setSurligne((i) => (i + 1) % propositions.length);
        } else if (e.key === 'ArrowUp' && propositions.length) {
            e.preventDefault(); setSurligne((i) => (i <= 0 ? propositions.length - 1 : i - 1));
        } else if (e.key === 'Escape') {
            setSaisieActive(false);
        } else if (e.key === 'Enter') {
            addManual(surligne >= 0 ? propositions[surligne] : undefined);
        }
    };

    /* Propositions sous le champ : toucher une ligne l'ajoute directement
       (avec la quantité déjà saisie, sinon 1). `onMouseDown` + preventDefault :
       le champ garde le focus, le clic n'est pas perdu dans le blur. */
    const listePropositions = propositions.length > 0 && (
        <ul className={`${styles.courseSugg} ${adding ? styles.courseModalSugg : ''}`} role="listbox">
            {propositions.map((p, i) => (
                <li key={p} role="option" aria-selected={i === surligne}>
                    <button
                        type="button"
                        className={`${styles.courseSuggItem} ${i === surligne ? styles.courseSuggOn : ''}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => addManual(p)}
                    >
                        <span className={styles.courseSuggIcon}>{getIngIcon(p)}</span>
                        <span className={styles.courseSuggNom}>{p}</span>
                        <span className={styles.courseSuggPlus}>+</span>
                    </button>
                </li>
            ))}
        </ul>
    );

    const retrouverBandeau = (
        <div className={styles.courseVidee}>
            <p>
                Les articles barrés ont été effacés. Les autres restent à acheter.
            </p>
            <button className={styles.coursePilule} onClick={retrouverListe}>Retrouver ma liste</button>
        </div>
    );

    return (
        <div className={`${styles.page} ${embedded ? styles.embedded : styles.pageCourses}`}>
            <header className={styles.planHead}>
                {!embedded && (
                    <button className={styles.planBack} onClick={() => router.push('/')} aria-label="Retour">
                        <svg viewBox="0 0 8 14" fill="none" width="13" height="13">
                            <path d="M7 1L1 7l6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </button>
                )}
                <div className={styles.courseTitreBloc}>
                    <div className={styles.planKicker}>Courses</div>
                    <div className={styles.courseTitreLigne}>
                        <h1 className={styles.planTitle}>Ma liste</h1>
                        {activeItems.length > 0 && (
                            <button
                                className={styles.coursePartage}
                                onClick={partagerListe}
                                aria-label="Partager ma liste"
                                title="Partager ma liste"
                            >
                                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M12 15V3" /><path d="m8 7 4-4 4 4" /><path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" />
                                </svg>
                            </button>
                        )}
                        {/* Au bureau, les actions de la liste rejoignent le magasin, en haut :
                            mêmes pilules, même hauteur (la rangée les étire sur lui). */}
                        {surOrdinateur && (
                            <div className={styles.courseActionsHaut}>
                                {activeItems.length > 0 && <StoreButton onLaunch={lancerMagasin} dropDown />}
                                <button className={styles.coursePilule} onClick={openAddArticle}>Ajouter</button>
                                <button className={styles.coursePilule} onClick={clearAll} disabled={!items.some((it) => isItemDone(it, done))}>Vider</button>
                                <button className={`${styles.coursePilule} ${styles.coursePiluleClaire}`} onClick={() => router.push('/tv-planner')}>
                                    Planificateur
                                </button>
                            </div>
                        )}
                    </div>
                </div>
                <div className={styles.planCount}>
                    {restants} article{restants > 1 ? 's' : ''}<br />à prendre
                </div>
            </header>

            <div className={styles.planModes}>
                {([['semaine', 'Tout acheter'], ['jour', 'Par jour'],
                   ['plus', 'En +']] as const).map(([m, lbl]) => (
                    <button
                        key={m}
                        className={`${styles.planMode} ${mode === m ? styles.planModeOn : ''}`}
                        onClick={() => { haptic(6); setMode(m); }}
                    >
                        {lbl}
                    </button>
                ))}
            </div>

            {mode === 'semaine' ? (
                <div className={styles.courseBody}>
                    {hasWeek && (
                        <button
                            className={`${styles.courseJourJ} ${withWeek ? styles.courseJourJOn : ''}`}
                            onClick={() => { haptic(8); ecrireStock('week-in-fused', withWeek ? 'false' : 'true'); setWithWeek(!withWeek); window.dispatchEvent(new Event('shoppingListUpdated')); }}
                        >
                            <span className={styles.courseJourJDot} />
                            {withWeek ? 'Semaine incluse dans la liste' : 'Afficher les ingrédients de la semaine'}
                        </button>
                    )}
                    {hasJourJ && (
                        <button
                            className={`${styles.courseJourJ} ${withJourJ ? styles.courseJourJOn : ''}`}
                            onClick={() => { haptic(8); ecrireStock('jourj-in-fused', withJourJ ? 'false' : 'true'); setWithJourJ(!withJourJ); window.dispatchEvent(new Event('shoppingListUpdated')); }}
                        >
                            <span className={styles.courseJourJDot} />
                            {withJourJ ? 'Menu spécial inclus dans la liste' : 'Afficher les ingrédients du menu spécial'}
                        </button>
                    )}

                    {basiques.length > 0 && (
                        <button className={styles.courseJourJ} onClick={() => {
                            const next = new Set(done);
                            basiques.forEach(it => doneKeysOf(it).forEach(k => next.add(k)));
                            persistDone(next);
                        }}>
                            Tu les as déjà ? {basiques.map(it => it.name).join(', ')} — Oui, je les ai tous
                        </button>
                    )}
                    <p className={styles.courseEmpty}>Quantités restant à acheter. Les articles barrés sont déjà pris.</p>

                    {vidage && retrouverBandeau}
                    {!items.length && !vidage && (
                        <p className={styles.courseEmpty}>
                            Ta liste est vide. Planifie des repas, ou ajoute un article à la main.
                        </p>
                    )}

                    {/* Tout replier d'un coup : douze rayons ouverts, c'est encore
                        long ; repliés, la liste tient sur un écran et on n'ouvre
                        que le rayon devant lequel on se trouve. */}
                    {items.length > 0 && (
                        <div className={styles.courseRayonsBarre}>
                            <button
                                className={styles.courseToutReplier}
                                onClick={() => {
                                    haptic(6);
                                    setReplies((prev) => (prev.size >= byRayon.length
                                        ? new Set()
                                        : new Set(byRayon.map(([rid]) => rid))));
                                }}
                            >
                                {replies.size >= byRayon.length ? 'Tout déplier' : 'Tout replier'}
                            </button>
                        </div>
                    )}
                    <div className={styles.courseRayons}>
                    {byRayon.map(([rid, group]) => {
                        const replie = replies.has(rid);
                        return (
                        <section className={`${styles.courseRayon} ${replie ? styles.courseRayonReplie : ''}`} key={rid}>
                            <button
                                className={styles.courseRayonTitle}
                                onClick={() => basculerRayon(rid)}
                                aria-expanded={!replie}
                            >
                                <span className={styles.courseRayonNom}>{RAYON_BY_ID[rid]?.label || 'Divers'}</span>
                                <span className={styles.courseRayonCount}>{group.length}</span>
                                <svg className={styles.courseRayonChevron} viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
                            </button>

                            {!replie && group.map((it) => {
                                const struck = isItemDone(it, done);
                                const isManual = !!it.manual;
                                return (
                                    <SwipeRow key={it.key} libelle="Supprimer complètement" onDelete={() => supprimerLigne(it)}>
                                    <div className={`${styles.courseRow} ${styles.courseRowSwipe} ${struck ? styles.courseRowDone : ''}`}>
                                        {/*
                                            Cochée = à prendre. C'est l'état de DÉPART :
                                            une liste qu'on vient de composer est une liste
                                            de courses entière, prête à partir au magasin.
                                            On décoche ce qu'on a déjà chez soi.
                                        */}
                                        <button
                                            className={`${styles.courseCheck} ${struck ? '' : styles.courseCheckOn}`}
                                            onClick={() => toggleDone(it)}
                                            aria-label={struck ? 'Je ne l’ai pas : à prendre' : 'Je l’ai déjà'}
                                        >
                                            {!struck && (
                                                <svg viewBox="0 0 24 24" fill="none" width="13" height="13">
                                                    <path d="M4.5 12.5 9.5 17.5 19.5 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                                                </svg>
                                            )}
                                        </button>

                                        {/* Le texte fait la même chose que la case : un seul
                                            geste, deux endroits où le faire. */}
                                        <button className={styles.courseText} onClick={() => toggleDone(it)}>
                                            <IngredientVignette nom={it.name} icone={it.icon} nombre={nombreAAfficher(it)} />
                                            <span className={styles.courseItemTexts}>
                                                {/* « 4 citrons », pas « 4 citron » : le nom s'accorde
                                                    sur ce qu'on achète réellement. */}
                                                <span className={styles.courseName}>{it.name ? nomAuPluriel(it.name, nombreAAfficher(it), it.unit) : it.display}</span>
                                                {editing === it.key ? (
                                                    // Le pas-à-pas prend la place de la quantité : on modifie là où
                                                    // on lit, sans fenêtre par-dessus la liste.
                                                    <span
                                                        className={styles.courseStepper}
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <button
                                                            className={styles.courseStepBtn}
                                                            // Forme fonctionnelle obligatoire : trois appuis rapides
                                                            // tombent dans le même rendu, et liraient tous la MÊME
                                                            // valeur — deux incréments sur trois seraient perdus.
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setEditValue((prev) => fmtQty(Math.max(0, (parseFloat(prev.replace(',', '.')) || 0) - pasDe(it.unit))));
                                                            }}
                                                            aria-label="Moins"
                                                        >−</button>
                                                        <input
                                                            className={styles.courseStepInput}
                                                            value={editValue}
                                                            inputMode="decimal"
                                                                                onChange={(e) => setEditValue(e.target.value)}
                                                            onClick={(e) => e.stopPropagation()}
                                                            onKeyDown={(e) => { if (e.key === 'Enter') validerEdition(it); }}
                                                        />
                                                        <span className={styles.courseStepUnit}>
                                                            {it.unit || (Number(editValue) > 1 ? 'pièces' : 'pièce')}
                                                        </span>
                                                        <button
                                                            className={styles.courseStepBtn}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setEditValue((prev) => fmtQty((parseFloat(prev.replace(',', '.')) || 0) + pasDe(it.unit)));
                                                            }}
                                                            aria-label="Plus"
                                                        >+</button>
                                                    </span>
                                                ) : it.qty != null ? (
                                                    <span className={styles.courseItemQty}>
                                                        {/* Sans unité, « 4 » répéterait le chiffre du badge : on dit
                                                            en quoi on compte, comme au rayon. */}
                                                        {it.unit
                                                            ? prettyQtyUnit(it.qty, it.unit)
                                                            : `${fmtQty(it.qty)} ${it.qty > 1 ? 'pièces' : 'pièce'}`}
                                                        {qtyEdits[it.key] != null && (
                                                            <span className={styles.courseItemEdited}> · modifié</span>
                                                        )}
                                                    </span>
                                                ) : (
                                                    <span className={styles.courseItemQty}>{it.display}</span>
                                                )}
                                                {/* Ces articles-là ne viennent pas du planificateur :
                                                    ils restent quand on change tout le menu, ce qui
                                                    surprend si rien ne le dit. Sous le nom, jamais
                                                    tronqué — et affiché même sans quantité. */}
                                                {isManual && <span className={styles.courseAjout}>ajouté</span>}
                                            </span>
                                        </button>

                                        {/* Modifier la quantité, et barrer. « Supprimer » ne fait pas
                                            disparaître : la ligne reste, barrée, pour qu'on voie ce
                                            qu'on a écarté — et qu'on puisse revenir dessus. */}
                                        {editing === it.key ? (
                                            <button
                                                className={styles.courseValider}
                                                onClick={() => validerEdition(it)}
                                                aria-label="Valider le besoin total"
                                            >
                                                <svg viewBox="0 0 24 24" fill="none" width="16" height="16">
                                                    <path d="M4.5 12.5 9.5 17.5 19.5 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                                                </svg>
                                            </button>
                                        ) : (
                                            <>
                                                <button
                                                    className={styles.courseAction}
                                                    onClick={() => ouvrirEdition(it)}
                                                    aria-label="Modifier le besoin total" title="Modifier le besoin total, avant les achats déjà validés" disabled={it.mixedUnits || !!it.range}
                                                >
                                                    <svg viewBox="0 0 24 24" fill="none" width="16" height="16" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                                                        <path d="M12 20h9" />
                                                        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
                                                    </svg>
                                                </button>
                                                {/*
                                                    Un ajout à la main s'efface pour de bon : il
                                                    n'appartient à aucune recette, personne ne le
                                                    fera revenir, et le garder barré encombrait la
                                                    liste d'un article qu'on venait d'écarter.
                                                    Une ligne venue du planificateur, elle, se barre
                                                    seulement : on ne retire pas un ingrédient d'une
                                                    recette qu'on va cuisiner.
                                                */}
                                                {/*
                                                    La corbeille SUPPRIME, quelle que soit l'origine de la
                                                    ligne. Elle se contentait de barrer les lignes venues
                                                    d'une recette — la case à gauche fait déjà ça, et on
                                                    se retrouvait avec deux gestes pour le même effet et
                                                    aucun pour retirer vraiment l'article. Le filet
                                                    « Annuler » de la capsule rattrape l'erreur.
                                                */}
                                                <button
                                                    className={styles.courseAction}
                                                    onClick={() => supprimerLigne(it)}
                                                    aria-label="Supprimer complètement"
                                                >
                                                    <svg viewBox="0 0 24 24" fill="none" width="16" height="16" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                                                        <path d="M4 7h16M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7" />
                                                        <path d="M6.5 7l.9 12.1A1.5 1.5 0 0 0 8.9 20.5h6.2a1.5 1.5 0 0 0 1.5-1.4L17.5 7" />
                                                    </svg>
                                                </button>
                                            </>
                                        )}

                                        {/* La croix rouge a disparu : on écarte la ligne du doigt, vers
                                            la gauche, et le panneau « Supprimer » se découvre — le geste
                                            vaut pour toutes les lignes, pas seulement les ajouts à la
                                            main, et il évite un troisième bouton dans la rangée. */}
                                    </div>
                                    </SwipeRow>
                                );
                            })}
                        </section>
                        );
                    })}
                    </div>
                </div>
            ) : mode === 'jour' ? (
                <div className={styles.courseBody}>
                    <div className={styles.planDays}>
                        {[...DAYS, ...(hasJourJ ? ['Menu spécial'] : [])].map((d, i) => (
                            <button
                                key={d}
                                className={`${styles.planDay} ${i === dayIdx ? styles.planDayOn : ''}`}
                                onClick={() => { haptic(6); setDayIdx(i); }}
                            >
                                {d}
                                {Object.keys(plan[i === 7 ? 'JourJ' : d] || {}).length > 0 && <i className={styles.planDot} />}
                            </button>
                        ))}
                    </div>

                    <h2 className={styles.planDayTitle}>{dayIdx === 7 ? 'Menu spécial' : DAY_FULL[DAYS[dayIdx]]}</h2>

                    {(() => {
                        const lines = dayLines(dayIdx === 7 ? 'JourJ' : DAYS[dayIdx]);
                        if (!lines.length) {
                            return <p className={styles.courseEmpty}>Rien de planifié ce jour-là.</p>;
                        }
                        let lastRecipe = '';
                        return lines.map((l) => {
                            const head = l.recipe !== lastRecipe ? (lastRecipe = l.recipe) : null;
                            const struck = sourceLineDone(l.doneKey, allSourceItems, done);
                            return (
                                <div key={l.key}>
                                    {head && (
                                        <h3 className={styles.courseRecipe}>
                                            {/* Toucher la recette ouvre sa carte, sans quitter la liste. */}
                                            <button
                                                className={styles.courseRecipeLien}
                                                onClick={() => { haptic(8); ouvrirFiche(l.fiche); }}
                                                aria-label={`Voir la recette ${head}`}
                                            >
                                                {l.image && <img src={l.image} alt="" className={styles.courseRecipeThumb} draggable={false} />}
                                                <span className={styles.courseRecipeTexts}>
                                                    <span className={styles.courseMeal}>{l.meal}</span>
                                                    <span className={styles.courseRecipeName}>{head}</span>
                                                </span>
                                                <span className={styles.courseRecipeChevron} aria-hidden>›</span>
                                            </button>
                                        </h3>
                                    )}
                                    <div
                                        className={`${styles.courseRow} ${styles.courseRowFlat} ${struck ? styles.courseRowDone : ''}`}
                                    >
                                        {/* Cochée = à prendre, comme dans « La semaine ». */}
                                        <button
                                            className={`${styles.courseCheck} ${struck ? '' : styles.courseCheckOn}`}
                                            onClick={() => toggleDayLine(l.doneKey)}
                                            aria-label={struck ? 'Je ne l’ai pas : à prendre' : 'Je l’ai déjà'}
                                        >
                                            {!struck && (
                                                <svg viewBox="0 0 24 24" fill="none" width="13" height="13">
                                                    <path d="M4.5 12.5 9.5 17.5 19.5 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                                                </svg>
                                            )}
                                        </button>
                                        {/* Le texte fait la même chose que la case. */}
                                        <button className={styles.courseText} onClick={() => toggleDayLine(l.doneKey)}>
                                            <IngredientVignette nom={l.nom} icone={l.icon} nombre={l.nombre} />
                                            <span className={styles.courseName}>{l.text}</span>
                                        </button>
                                    </div>
                                </div>
                            );
                        });
                    })()}
                </div>
            ) : null}

            {/* « En + » : tout ce qui ne vient PAS du planificateur — les articles
                ajoutés à la main, et les ingrédients cochés depuis la carte d'une
                recette (chacun sous sa recette : photo, nom, et lien vers la carte). */}
            {mode === 'plus' && (
                <div className={styles.courseBody}>
                    <p className={styles.courseEmpty}>Ces ajouts sont inclus dans « Tout acheter » et restent quand tu changes le planning.</p>
                    {vidage && retrouverBandeau}
                    {!cart.length && !manuels.length && (
                        <p className={styles.courseEmpty}>
                            Rien ici pour l’instant. Les articles ajoutés à la main, et les ingrédients que tu coches
                            depuis la carte d’une recette, s’affichent dans cet onglet.
                        </p>
                    )}
                    <div className={styles.cartList}>
                        {manuels.length > 0 && (
                            <div className={styles.cartCard}>
                                <div className={styles.cartCardHead}>
                                    <div className={styles.cartTitle}>Ajoutés à la main</div>
                                </div>
                                {manuelsParRayon.map(([rid, lignes]) => (
                                <div key={rid}>
                                <div className={styles.cartRayon}>
                                    <span aria-hidden>{RAYON_BY_ID[rid]?.emoji || '📦'}</span>
                                    <span>{RAYON_BY_ID[rid]?.label || 'Divers'}</span>
                                    <span className={styles.courseRayonCount}>{lignes.length}</span>
                                </div>
                                {lignes.map((raw, i) => {
                                    const k = extraLineKey('manuel', raw);
                                    const struck = sourceLineDone(k, allSourceItems, done);
                                    const texte = cleanIngredientText(raw) || raw;
                                    return (
                                        <div key={`${raw}-${i}`} className={`${styles.courseRow} ${styles.courseRowFlat} ${struck ? styles.courseRowDone : ''}`}>
                                            <button
                                                className={`${styles.courseCheck} ${struck ? '' : styles.courseCheckOn}`}
                                                onClick={() => toggleDayLine(k)}
                                                aria-label={struck ? 'Je ne l’ai pas : à prendre' : 'Je l’ai déjà'}
                                            >
                                                {!struck && (
                                                    <svg viewBox="0 0 24 24" fill="none" width="13" height="13">
                                                        <path d="M4.5 12.5 9.5 17.5 19.5 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                                                    </svg>
                                                )}
                                            </button>
                                            <button
                                                className={styles.courseText}
                                                onClick={() => toggleDayLine(k)}
                                            >
                                                <span className={styles.courseName}>{texte}</span>
                                            </button>
                                            <button className={styles.cartRemove} onClick={() => removeManual(texte)}>Retirer</button>
                                        </div>
                                    );
                                })}
                                </div>
                                ))}
                            </div>
                        )}
                        {cart.map((r) => (
                            <div key={r.id} className={styles.cartCard}>
                                <div className={styles.cartCardHead}>
                                    {/* La recette (photo + nom) est un lien vers sa carte. */}
                                    <button
                                        className={styles.cartLien}
                                        onClick={() => { haptic(8); ouvrirFiche({ id: r.id, title: r.title, image: r.image } as { id: string }); }}
                                        aria-label={`Voir la recette ${decodeHtml(r.title)}`}
                                    >
                                        {r.image && <img src={r.image} alt="" className={styles.cartThumb} draggable={false} />}
                                        <span className={styles.cartTitle}>{decodeHtml(r.title)}</span>
                                        <span className={styles.courseRecipeChevron} aria-hidden>›</span>
                                    </button>
                                    <button
                                        className={styles.cartRemove}
                                        onClick={() => {
                                            haptic(8);
                                            removeCartRecipe(r.id);
                                        }}
                                    >Retirer</button>
                                </div>
                                {r.ingredients.map((ing, i) => {
                                    const k = extraLineKey(r.id, ing);
                                    const struck = sourceLineDone(k, allSourceItems, done);
                                    return (
                                        <button
                                            key={i}
                                            className={`${styles.courseRow} ${styles.courseRowFlat} ${struck ? styles.courseRowDone : ''}`}
                                            onClick={() => toggleDayLine(k)}
                                        >
                                            {/* Même état d'achat dans toutes les vues. */}
                                            <span className={`${styles.courseCheck} ${struck ? '' : styles.courseCheckOn}`}>
                                                {!struck && (
                                                    <svg viewBox="0 0 24 24" fill="none" width="13" height="13">
                                                        <path d="M4.5 12.5 9.5 17.5 19.5 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                                                    </svg>
                                                )}
                                            </span>
                                            <span className={styles.courseName}>{ing.replace(/^-\s*/, '')}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/*
              * Plus de barre magasin sur téléphone. Elle ouvrait le site de
              * l'enseigne article par article, piloté par « Courses Magiques » —
              * une extension CHROME. Sur iPhone, Safari n'exécute pas les
              * extensions Chrome et Chrome iOS n'a pas d'extensions du tout :
              * le bouton ne tenait sa promesse sur aucun téléphone. Le partage,
              * lui, a rejoint le titre. Le bureau garde l'ensemble.
              */}

            {/* Téléphone : mêmes petites bulles à logo que le planificateur. « Vider » est un
                interrupteur : le rond glisse à droite, les articles barrés partent, il revient. */}
            {!surOrdinateur && <div className={`${styles.planFooter} ${styles.courseFooter}`}>
                <button className={styles.planCompose} aria-label="Ajouter un article" title="Ajouter" onClick={openAddArticle}>
                    <svg className={styles.planBtnIco} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                        <path d="M12 5v14M5 12h14" />
                    </svg>
                </button>
                <button
                    className={`${styles.viderSwitch} ${nbBarres ? '' : styles.viderSwitchVide} ${glisse === 'vide' ? styles.viderSwitchOn : ''} ${glisse === 'rien' ? styles.viderSwitchRien : ''}`}
                    role="switch"
                    aria-checked={glisse === 'vide'}
                    aria-label={nbBarres ? `Vider les articles barrés (${nbBarres})` : 'Vider : aucun article barré'}
                    title="Vider les articles barrés"
                    onClick={glisserVider}
                >
                    {nbBarres > 0 && <span className={styles.viderNb} aria-hidden>{nbBarres}</span>}
                    <span className={styles.viderRond} aria-hidden>
                        <svg className={styles.planBtnIco} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
                        </svg>
                    </span>
                </button>
                <button className={styles.planValidate} aria-label="Planificateur" title="Planificateur" onClick={() => router.push('/tv-planner')}>
                    <svg className={styles.planBtnIco} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
                        <path d="M3.5 10h17M8 3v4M16 3v4" />
                    </svg>
                </button>
            </div>}

            <Portal>
            <AnimatePresence>
                {adding && (
                    <motion.div
                        className={`${styles.menuBackdrop} ${styles.courseAddDialog}`}
                        style={addViewport ? { top: addViewport.top, height: addViewport.height, bottom: 'auto' } : undefined}
                        onClick={() => setAdding(false)}
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        transition={{ duration: 0.2 }}
                    >
                        <motion.div
                            className={`${styles.composeCard} ${styles.courseAddDialogCard}`}
                            role="dialog" aria-modal="true" aria-labelledby="add-article-title"
                            onClick={(e) => e.stopPropagation()}
                            initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
                            transition={RESSORT_STANDARD}
                        >
                            <button type="button" className={styles.courseAddClose} onClick={() => setAdding(false)} aria-label="Fermer l’ajout d’article">✕</button>
                            <div id="add-article-title" className={styles.composeTitle}>Ajouter un article</div>
                            <div className={styles.composeHint}>Ce qu&apos;aucune recette ne prévoit : éponges, café, pain…</div>
                            <div className={styles.courseForm}>
                                <input
                                    className={styles.courseQty}
                                    aria-label="Quantité"
                                    value={qty}
                                    onChange={(e) => setQty(e.target.value)}
                                    placeholder="2"
                                    inputMode="text"
                                />
                                <div className={styles.courseAddChamp}>
                                    <input
                                        className={styles.courseInput}
                                        ref={focusArticle}
                                        aria-label="Article à ajouter"
                                        role="combobox" aria-expanded={propositions.length > 0}
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        onKeyDown={clavierSaisie}
                                        onFocus={() => setSaisieActive(true)}
                                        onBlur={() => setTimeout(() => setSaisieActive(false), 150)}
                                        placeholder="Baguettes"
                                        autoComplete="off"
                                    />
                                    {adding && listePropositions}
                                </div>
                            </div>
                            <button className={styles.courseAddBtn} disabled={!name.trim()} onClick={() => addManual()}>Ajouter à la liste</button>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
            </Portal>
            <Tip id="courses" />
            <TVToast />
        </div>
    );
}
