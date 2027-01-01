/**
 * Données allégées pour l'accueil mobile.
 * ======================================
 *
 * L'accueil chargeait le catalogue ENTIER — 1,36 Mo de JSON, dont 78 % ne sert
 * qu'une fois une fiche ouverte. Sur un téléphone, ce n'est pas le
 * téléchargement qui coûte (264 ko gzip passent vite) mais le parse et
 * l'exécution de 1,5 Mo de JavaScript sur le thread qui doit répondre au doigt.
 *
 * Ce script découpe le catalogue en trois :
 *
 *   • `home-recipes.ts` — ce que l'accueil affiche vraiment, sans les étapes,
 *     les ingrédients ni le HTML d'embed. À la place, les RÉPONSES aux questions
 *     que l'accueil posait à ces champs : `tiktokId` (l'embed n'était lu que
 *     pour ça), `est` et `timed` (temps et difficulté, que le code recalculait
 *     en relisant les étapes des 662 recettes à chaque démarrage), et
 *     `tagsStricts` / `tagsLarges` / `sale` (l'appartenance aux rangées
 *     thématiques, que `themes.ts` décidait en cherchant « poulet » ou « sans
 *     gluten » dans un texte composé des étapes et des ingrédients) ;
 *   • `home-details.ts` — étapes et ingrédients, chargés une fois l'accueil
 *     peint et recollés à l'ouverture d'une fiche ;
 *   • `home-videos.ts` — les embeds, même traitement.
 *
 * Tous les pré-calculs appellent LES FONCTIONS DE L'APPLICATION, jamais une
 * copie de leurs règles : `timing.ts` et `themes.ts` utilisent le champ
 * pré-calculé quand il est là et retombent sur l'ancien chemin sinon, si bien
 * que le desktop, les fiches et le planning ne bougent pas d'un pixel.
 *
 * Lancé par `prebuild`, donc régénéré après chaque synchronisation WordPress —
 * le bot réécrit `mockData.ts` et ne connaît rien à ce fichier.
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const RACINE = path.join(__dirname, '..');
const SOURCE = path.join(RACINE, 'src/mobile/data/mockData.ts');
const SORTIE = path.join(RACINE, 'src/mobile/data/home-recipes.ts');
const VIDEOS = path.join(RACINE, 'src/mobile/data/home-videos.ts');
const DETAILS = path.join(RACINE, 'src/mobile/data/home-details.ts');
const THEMES_MOD = path.join(RACINE, 'src/mobile/screens/tv/themes.ts');
const FILTRES = path.join(RACINE, 'src/mobile/screens/tv/filters.ts');
const TIMING = path.join(RACINE, 'src/lib/recipe-timing.ts');
const BEBE = path.join(RACINE, 'src/lib/bebe.ts');
const SAISON = path.join(RACINE, 'src/lib/saison.ts');

/**
 * Charge un module TypeScript du projet sans dépendance de build : transpile,
 * évalue, et résout lui-même les imports — les alias `@/` comme les chemins
 * relatifs. Indispensable : les règles qu'on pré-calcule vivent dans le code de
 * l'application, et les recopier ici serait le meilleur moyen de les voir
 * diverger en silence.
 */
const cacheModules = new Map();
function chargerTS(fichier) {
    const chemin = resoudre(fichier);
    if (cacheModules.has(chemin)) return cacheModules.get(chemin);
    const js = ts.transpileModule(fs.readFileSync(chemin, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
    }).outputText;
    const module = { exports: {} };
    cacheModules.set(chemin, module.exports);
    const requerir = (spec) => {
        if (spec.startsWith('@/')) return chargerTS(path.join(RACINE, 'src', spec.slice(2)));
        if (spec.startsWith('.')) return chargerTS(path.join(path.dirname(chemin), spec));
        return require(spec);
    };
    new Function('exports', 'module', 'require', js)(module.exports, module, requerir);
    cacheModules.set(chemin, module.exports);
    return module.exports;
}

/** Ajoute l'extension manquante (.ts, .tsx, /index.ts) comme le ferait bundler. */
function resoudre(base) {
    for (const suffixe of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
        const essai = base + suffixe;
        if (fs.existsSync(essai) && fs.statSync(essai).isFile()) return essai;
    }
    throw new Error(`module introuvable : ${base}`);
}

/** Le tableau de recettes, extrait du fichier généré par la synchro WordPress. */
function lireRecettes() {
    const src = fs.readFileSync(SOURCE, 'utf8');
    const debut = src.indexOf('= [', src.indexOf('mockRecipes')) + 2;
    const fin = src.lastIndexOf('];') + 1;
    const toutes = JSON.parse(src.slice(debut, fin));
    // Une recette n'existe qu'UNE fois : un doublon d'identifiant fait réafficher des
    // lignes fantômes dans les listes (clés React identiques).
    const vues = new Set();
    return toutes.filter((r) => { const id = String(r.id); if (vues.has(id)) return false; vues.add(id); return true; });
}

const { estimateRecipeTiming, sumStepMinutes } = chargerTS(TIMING);
const { THEMES, matchesTag, isSavoryMiscat, COLLECTION_TAGS_VALEURS } = chargerTS(THEMES_MOD);
const { COUNTRY_OPTIONS } = chargerTS(FILTRES);
const { estRecetteBebe } = chargerTS(BEBE);
const { legumesDeIngredients, TAG_SAISON } = chargerTS(SAISON);

/**
 * TOUS les tags qu'une vue peut demander : les rangées thématiques, les pays du
 * menu, et les libellés de collection (« Comme au resto », « Desserts »…) que
 * `collectionTagOf` traduit. Le pré-calcul doit couvrir cet univers en entier —
 * un tag oublié rendrait une rangée vide sans rien signaler.
 */
const universe = [...new Set([
    ...THEMES.map((t) => t.tag),
    ...COUNTRY_OPTIONS.map((o) => o.token.slice(2)),
    ...COLLECTION_TAGS_VALEURS,
])].filter((tag) => tag !== TAG_SAISON); // « 100 % de saison » dépend du mois : jamais figé au build.

const recettes = lireRecettes();

/*
 * TAGS LIBRES : les hashtags posés sur les recettes (« chocolat », « healthy »…)
 * et qui ne sont ni une rangée, ni un pays, ni une collection. Ils n'étaient
 * pré-calculés nulle part : sur l'accueil, qui n'a plus ni étapes ni
 * ingrédients, `matchesTag` répondait « non » pour TOUTES les recettes, la grille
 * s'ouvrait vide et le site se rechargeait sur /?tag=chocolat, vide lui aussi.
 * Pour chacun, on garde ici la liste des recettes dont le tag, le titre, la
 * description, les ingrédients ou les étapes parlent vraiment du mot.
 */
const universeSet = new Set(universe.map((t) => t.toLowerCase()));
const tagsLibres = [...new Set(recettes.flatMap((r) => (r.tags || []).map((t) => String(t).toLowerCase().trim())))]
    .filter((t) => t.length >= 3 && !universeSet.has(t));

// Seuls les mots trouvés dans le TEXTE sont stockés : un tag que la recette porte
// elle-même se lit directement sur la recette (voir `matchesTag`).
// « À base de » : on cherche dans les INGRÉDIENTS, le titre et la description,
// pas dans les étapes — « décorer de chocolat » ne fait pas une recette au chocolat.
const sansAccent = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const motEntier = (tag) => new RegExp('(^|[^a-z])' + sansAccent(tag).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 's?([^a-z]|$)');
const motsDe = new Map(tagsLibres.map((t) => [t, motEntier(t)]));
const libres = (r) => {
    if (estRecetteBebe(r) || String(r.category || '').toLowerCase() === 'restaurant') return [];
    const siens = new Set((r.tags || []).map((t) => String(t).toLowerCase().trim()));
    const texte = sansAccent(`${r.title || ''} ${r.description || ''} ${(r.ingredients || []).map((i) => i?.name || '').join(' ')}`);
    return tagsLibres.filter((tag) => !siens.has(tag) && motsDe.get(tag).test(texte));
};

const allegees = recettes.map((r) => {
    const { videoHtml, steps, ingredients, ...reste } = r;
    const id = String(videoHtml || '').match(/data-video-id="(\d+)"/)?.[1] || null;
    /*
     * Appartenance aux rangées, calculée ici par les fonctions de l'application
     * elles-mêmes. C'est ce qui permet de laisser étapes et ingrédients au
     * vestiaire : `themes.ts` s'en servait pour composer le texte où il cherche
     * « poulet » ou « sans gluten », soit 776 ko que le téléphone décodait pour
     * répondre par oui ou par non.
     *
     * Deux listes, parce que `matchesTag` répond différemment selon que
     * l'utilisateur a coché une catégorie lui-même (les garde-fous de catégorie
     * des thèmes sautent alors).
     */
    const strict = universe.filter((tag) => matchesTag(r, tag));
    const large = universe.filter((tag) => matchesTag(r, tag, { ignoreCategoryGuards: true }));
    const motsCles = libres(r);
    return {
        ...reste,
        ...(id ? { tiktokId: id } : {}),
        est: estimateRecipeTiming(r.steps),
        timed: (r.steps || []).reduce((n, step) => n + sumStepMinutes(step), 0),
        tagsStricts: strict,
        ...(motsCles.length ? { motsCles } : {}),
        tagsLarges: large,
        sale: isSavoryMiscat(r),
        // Recette de bébé : décidé ici, étapes en main. L'accueil ne les a
        // plus, et c'est ce drapeau qui la tient hors des rangées adultes.
        bebe: estRecetteBebe(r),
        // Légumes principaux (ids canoniques) : la rangée « 100 % de saison »
        // se calcule au mois courant sur l'accueil, qui n'a pas les ingrédients.
        legumes: legumesDeIngredients((r.ingredients || []).map((i) => i?.name || '')),
    };
});

/** Étapes et ingrédients : tout ce qui ne sert qu'une fois la fiche ouverte. */
const details = {};
for (const r of recettes) details[r.id] = { steps: r.steps || [], ingredients: r.ingredients || [] };

/*
 * Le HTML d'embed part dans son propre module, chargé seulement quand une fiche
 * s'ouvre. On le RECOPIE tel quel : les 662 recettes portent 27 gabarits
 * différents (certains citent la page du créateur, d'autres l'URL courte), donc
 * le reconstruire depuis le seul identifiant changerait le balisage.
 */
const videos = {};
for (const r of recettes) if (r.videoHtml) videos[r.id] = r.videoHtml;

/*
 * Les données partent en JSON.parse plutôt qu'en littéral d'objet : le moteur
 * lit du JSON nettement plus vite qu'il n'évalue le même objet écrit en
 * JavaScript, et c'est ce coût-là qui bloquait le thread au démarrage.
 *
 * Mesuré sur ce catalogue : la forme JSON.parse pèse 4 ko gzip de plus que le
 * même objet écrit en JavaScript — le prix de l'échappement des guillemets, et
 * une misère face au temps de parse gagné. Un essai avec String.raw pour éviter
 * cet échappement a fait DOUBLER le fichier : webpack ré-échappe la chaîne.
 */
const litteral = (donnees) => 'JSON.parse(' + JSON.stringify(JSON.stringify(donnees)) + ')';

/*
 * Écran d'attente HTML : le nombre de recettes, écrit dans un petit JSON que le
 * layout serveur peut lire. Même total que l'accueil (`homeRecipes.length`).
 * On n'importe pas home-recipes.ts dans le layout : c'est un module client, il
 * ne livrerait pas ses données.
 */
fs.writeFileSync(path.join(RACINE, 'src/lib/boot-info.json'),
    JSON.stringify({ count: recettes.filter((r) => r.category !== 'restaurant').length }, null, 2) + '\n');

const octets = (o) => JSON.stringify(o).length;
const avant = octets(recettes);
const apres = octets(allegees);

fs.writeFileSync(SORTIE, `import { Recipe } from '@/mobile/types';
import type { RecipeTiming } from '@/lib/recipe-timing';

/**
 * FICHIER GÉNÉRÉ — ne pas modifier à la main.
 * Produit par \`scripts/build-home-data.js\` (lancé par \`npm run prebuild\`)
 * à partir de \`src/mobile/data/mockData.ts\`.
 *
 * Voir l'en-tête du script pour ce qui est retiré et pourquoi.
 */
export type HomeRecipe = Recipe & {
    /** Identifiant de la vidéo TikTok, extrait de \`videoHtml\` au build. */
    tiktokId?: string;
    /** Temps et difficulté déjà calculés depuis les étapes. */
    est?: RecipeTiming;
    /** Minutes écrites noir sur blanc dans les étapes. */
    timed?: number;
    /** Recette de bébé : ne vit que dans « Pour les bébés ». */
    bebe?: boolean;
    /** Légumes principaux identifiés (ids de src/lib/saison.ts). */
    /** Hashtags libres (« chocolat ») dont cette recette parle vraiment. */
    motsCles?: string[];
    legumes?: string[];
};

export const homeRecipes: HomeRecipe[] = ${litteral(allegees)};
`);

fs.writeFileSync(VIDEOS, `/**
 * FICHIER GÉNÉRÉ — ne pas modifier à la main.
 * Produit par \`scripts/build-home-data.js\` (lancé par \`npm run prebuild\`).
 *
 * Le HTML d'embed TikTok, sorti du catalogue de l'accueil : il pèse un cinquième
 * du poids des données et ne sert que dans une fiche ouverte. L'accueil le
 * charge en tâche de fond une fois affiché.
 */
export const videoHtmlById: Record<string, string> = ${litteral(videos)};
`);

console.log(`home-recipes.ts — ${recettes.length} recettes, `
    + `${(avant / 1048576).toFixed(2)} Mo → ${(apres / 1048576).toFixed(2)} Mo `
    + `(${Math.round((1 - apres / avant) * 100)} % en moins)`);
fs.writeFileSync(DETAILS, `/**
 * FICHIER GÉNÉRÉ — ne pas modifier à la main.
 * Produit par \`scripts/build-home-data.js\` (lancé par \`npm run prebuild\`).
 *
 * Étapes et ingrédients des 662 recettes : les trois quarts du poids des
 * données, et rien de tout cela ne s'affiche sur l'accueil. Chargé en tâche de
 * fond une fois les rangées peintes, puis recollé sur la recette à l'ouverture
 * d'une fiche.
 */
import type { Ingredient } from '@/mobile/types';

export const detailById: Record<string, { steps: string[]; ingredients: Ingredient[] }> =
    ${litteral(details)};
`);

console.log(`home-details.ts — ${(octets(details) / 1024).toFixed(0)} ko d'étapes et d'ingrédients sortis du chargement initial`);
console.log(`home-videos.ts  — ${Object.keys(videos).length} embeds, `
    + `${(octets(videos) / 1024).toFixed(0)} ko sortis du chargement initial`);

/*
 * Suggestions d'ingrédients pour la liste de courses.
 * ===================================================
 *
 * Quand on tape « cr » dans « Ajouter un ingrédient », la liste propose
 * « crème fraîche », « crème liquide »… Ce vocabulaire sort du catalogue
 * lui-même : chaque ingrédient de chaque recette, ramené à sa forme canonique
 * (mêmes règles que la liste fusionnée, pour que « crème fraîche » ajoutée à la
 * main se range avec celle des recettes), trié par fréquence. On garde, pour
 * l'affichage, la graphie la plus courante — avec ses accents.
 *
 * Quelques centaines de mots : quelques ko, là où charger le catalogue pour les
 * retrouver coûterait 1,5 Mo.
 */
{
    const SUGG = path.join(RACINE, 'src/lib/ingredient-suggestions.ts');
    const I = chargerTS(path.join(RACINE, 'src/lib/ingredients.ts'));
    const compte = new Map();   // canonique → occurrences
    const graphies = new Map(); // canonique → (graphie → occurrences)
    for (const r of lireRecettes()) {
        for (const ing of r.ingredients || []) {
            const raw = `${ing.quantity || ''} ${ing.name || ''}`.trim();
            for (const piece of I.expandIngredientLines(raw)) {
                const p = I.parseIngredient(piece);
                const canon = (I.canonicalIng(p.name, p.unit, piece).name || '').trim();
                const aff = (p.name || '')
                    .replace(/\([^)]*\)/g, '')
                    .replace(/[^\p{L}\p{N}'’\- %]/gu, ' ')
                    .replace(/\s+/g, ' ').trim().toLowerCase()
                    .replace(/^(de |d'|d’|du |des )/, '');
                if (!canon || !aff || aff.length < 3 || aff.length > 36) continue;
                compte.set(canon, (compte.get(canon) || 0) + 1);
                const g = graphies.get(canon) || new Map();
                g.set(aff, (g.get(aff) || 0) + 1);
                graphies.set(canon, g);
            }
        }
    }
    const mots = [...compte]
        .filter(([c, n]) => n >= 2 && c.split(' ').length <= 4
            && !/\d|detaill|video|pour |ingredient|facultatif|au gout|filet d|^eau$|^viande$/.test(c))
        .sort((a, b) => b[1] - a[1])
        .map(([c]) => [...graphies.get(c)].sort((a, b) => b[1] - a[1])[0][0]);
    const uniques = [...new Set(mots)];
    fs.writeFileSync(SUGG, `/**
 * FICHIER GÉNÉRÉ — ne pas modifier à la main.
 * Produit par \`scripts/build-home-data.js\` : les ingrédients du catalogue,
 * du plus fréquent au plus rare. Lu par \`src/lib/suggestionsCourses.ts\`.
 */
export const INGREDIENTS_CATALOGUE: string[] = ${JSON.stringify(uniques)};
`);
    console.log(`ingredient-suggestions.ts — ${uniques.length} ingrédients proposables à la saisie`);
}
