/**
 * Familles d'ingrédients : un terme GÉNÉRIQUE couvre toutes ses variantes.
 *
 * « poulet » doit trouver « blanc de poulet », « ailes », « pilons », « cuisses »…
 * « crème » doit trouver « crème liquide », « crème fraîche », « crème épaisse »…
 *
 * Seuls les termes génériques listés ici s'élargissent. Un terme précis
 * (« crème fraîche », « blanc de poulet ») reste une simple recherche de sous-chaîne.
 * La sélection affichée à l'écran ne change pas : elle garde le mot tapé.
 *
 * Pour élargir une famille, ajouter une variante dans son motif (sans accents,
 * en minuscules : le texte est normalisé avant le test).
 */

/** Ramène un texte à la forme comparée : minuscules, sans accents, œ → oe, apostrophes → espaces. */
export const normaliserIngredient = (s: string) =>
    (s || '')
        .toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/œ/g, 'oe').replace(/æ/g, 'ae')
        .replace(/['’]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

/** Motif de chaque famille générique. Les exclusions évitent les faux amis (crème pâtissière, lait de coco…). */
const MOTIFS: Record<string, RegExp> = {
    poulet: /\b(poulets?|volailles?|poules?|poussins?|coquelets?|blancs? de (poulet|volaille)|ailes?|pilons?|cuisses?|hauts? de cuisses?|sot l y laisse|filets? de (poulet|volaille)|escalopes? de (poulet|volaille)|suprêmes? de volaille|supremes? de volaille)\b/,
    creme: /\bcremes?\b(?! (patissieres?|de marrons?|anglaises?|brulees?|de coco|de cacahuetes?|de sesame|de noisettes?|de pistaches?|au beurre|de amande|d amande))/,
    lait: /\blaits?\b(?! (de coco|d amande|de soja|d avoine|de riz|de chevre|d anacarde|de noix|de coco))/,
    beurre: /\bbeurres?\b(?! (de cacahuetes?|de cacao|de karite|d amande|de sesame|de noix|de coco))/,
    oeuf: /\boeufs?\b|\bjaunes? d oeufs?\b|\bblancs? d oeufs?\b/,
    fromage: /\bfromages?\b|\b(parmesan|parmigiano|gruyere|emmental|comte|mozzarella|mozza|mascarpone|ricotta|feta|chevre|cheddar|reblochon|raclette|beaufort|roquefort|bleu|burrata|pecorino|edam|gouda|mimolette|cantal|morbier|brie|camembert|boursin|cancoillotte|tomme|provolone|scamorza|gorgonzola|manchego)s?\b/,
    boeuf: /\bboeufs?\b|\bsteaks?\b|\bbavettes?\b|\bentrecotes?\b|\brumsteaks?\b|\brumsteck\b|\bfaux[ -]filets?\b|\bpaleron\b|\bonglets?\b|\bhampes?\b|\bjarrets?\b|\bviandes? hachees?\b|\bhache de boeuf\b|\btournedos\b|\brosbif\b|\broast beef\b|\bmacreuses?\b|\bbasses? cotes?\b|\bqueues? de boeuf\b|\bcarne (molida|picada)\b|\bbrisket\b|\bjoues? de boeuf\b/,
    porc: /\bporcs?\b|\blardons?\b|\bjambons?\b|\bsaucisses?\b|\bchorizos?\b|\bpoitrines? fumees?\b|\bechines?\b|\bfilets? mignons?\b|\btravers\b|\brosettes?\b|\bsaucissons?\b|\blards?\b|\bbacons?\b|\bpalettes?\b|\bmerguez\b/,
    poisson: /\bpoissons?\b|\bsaumons?\b|\bthons?\b|\bcabillauds?\b|\bcolins?\b|\blieu noir\b|\bmerlus?\b|\bdorades?\b|\bsoles?\b|\btruites?\b|\bsardines?\b|\bmaquereaux?\b|\banchois\b|\blottes?\b|\bhaddocks?\b|\bmorues?\b|\bsaint jacques\b/,
};

// « viande » : toutes les viandes et volailles, pas seulement le bœuf.
MOTIFS.viande = new RegExp(
    [MOTIFS.poulet.source, MOTIFS.boeuf.source, MOTIFS.porc.source,
        '\\bviandes?\\b|\\bagneaux?\\b|\\bveaux?\\b|\\bcanards?\\b|\\bdindes?\\b|\\blapins?\\b|\\bgigots?\\b|\\bmagrets?\\b|\\bescalopes?\\b|\\bcotelettes?\\b|\\bjarrets?\\b|\\bkeftas?\\b|\\bcharcuterie\\b'].join('|'));

// « viande rouge » : bœuf, agneau, gibier (pas le porc, la volaille ni le veau, que la cuisine range en blanc).
MOTIFS.viande_rouge = new RegExp(
    [MOTIFS.boeuf.source,
        '\\bagneaux?\\b|\\bmoutons?\\b|\\bgigots?\\b|\\bkeftas?\\b|\\bmerguez\\b|\\bgibiers?\\b|\\bcerfs?\\b|\\bsangliers?\\b|\\bbiches?\\b|\\bchevaux\\b|\\bcotes? de boeuf\\b'].join('|'));
// « viande blanche » : volaille, porc, veau, lapin.
MOTIFS.viande_blanche = new RegExp(
    [MOTIFS.poulet.source, MOTIFS.porc.source,
        '\\bveaux?\\b|\\blapins?\\b|\\bdindes?\\b|\\bpintades?\\b'].join('|'));

// « légumes » : les légumes courants (les herbes et l'ail ne comptent pas).
MOTIFS.legume = /\b(legumes?|carottes?|courgettes?|aubergines?|poivrons?|tomates?|oignons?|echalotes?|poireaux?|chous?|choux|chou fleur|brocolis?|epinards?|laitues?|roquette|mache|endives?|haricots verts?|petits pois|pommes? de terre|patates?|celeri|fenouils?|betteraves?|navets?|radis|concombres?|courges?|potirons?|potimarrons?|butternut|asperges?|artichauts?|mais|panais|topinambours?|blettes?|champignons?)\b/;

/** Mot tapé → famille. Le pluriel et les synonymes courants y sont ramenés. */
const ALIAS: Record<string, string> = {
    poulet: 'poulet', poulets: 'poulet', volaille: 'poulet', volailles: 'poulet',
    creme: 'creme', cremes: 'creme',
    lait: 'lait', laits: 'lait',
    beurre: 'beurre', beurres: 'beurre',
    oeuf: 'oeuf', oeufs: 'oeuf',
    fromage: 'fromage', fromages: 'fromage',
    boeuf: 'boeuf', boeufs: 'boeuf',
    viande: 'viande', viandes: 'viande',
    'viande rouge': 'viande_rouge', 'viandes rouges': 'viande_rouge',
    'viande blanche': 'viande_blanche', 'viandes blanches': 'viande_blanche',
    legume: 'legume', legumes: 'legume',
    porc: 'porc', porcs: 'porc',
    poisson: 'poisson', poissons: 'poisson',
};

/** La famille d'un terme tapé, ou null si c'est un terme précis. */
export function familleDe(terme: string): string | null {
    const cle = normaliserIngredient(terme);
    return ALIAS[cle] ?? null;
}

/**
 * Un ingrédient de recette correspond-il au terme tapé ?
 * `nomIngredient` : le nom tel qu'il figure dans la recette (« Blancs de poulet »…).
 */
export function ingredientCorrespond(nomIngredient: string, terme: string): boolean {
    const n = normaliserIngredient(nomIngredient);
    const famille = familleDe(terme);
    if (famille) {
        // Un bouillon, un fond ou une épice « à volaille » n'est pas de la volaille.
        let texte = n
            .replace(/\b(bouillons?|fonds?|fumets?|jus|gelees?)( [a-z]+)? (de|d) (poulet|volaille|boeuf|veau|porc|poisson|legumes?)\b/g, ' ')
            .replace(/\b(epices?|assaisonnements?|aromates?) (a|pour) (la )?(volaille|poulet|viande|poisson)\b/g, ' ');
        // Un « steak de thon / de chou-fleur / de soja » n'est pas un steak de bœuf.
        texte = texte.replace(/\bsteaks? (de|d) (thon|saumon|poisson|cabillaud|chou|chou fleur|legumes?|soja|tofu|aubergines?|celeri|courge|betterave|champignons?|pommes? de terre|lentilles?|pois chiches?)\b/g, ' ');
        if (famille === 'viande_rouge' || famille === 'boeuf') {
            // La tomate « cœur de bœuf » n'est pas de la viande.
            texte = texte.replace(/\bcoeurs? de boeuf\b/g, ' ');
            // Un kefta de poulet ou de dinde est de la volaille.
            texte = texte.replace(/\bkeftas? (de|d) (poulet|dinde|volaille)\b/g, ' ');
            // « viande hachée (porc ou poulet) » : seule la mention de bœuf ou d'agneau compte.
            // Sans précision entre parenthèses (« pour la pâte »), c'est du bœuf : la viande hachée
            // des lasagnes, du kebbé ou du chili. On l'écarte seulement si on nomme une autre viande.
            texte = texte.replace(/\bviandes? hachees?\s*\([^)]*\)/g, (m) => (/(porc|poulet|dinde|veau|volaille)/.test(m) && !/boeuf|agneau/.test(m) ? ' ' : ' boeuf '));
        }
        if (famille === 'legume') texte = texte.replace(/\bpates? a choux\b/g, ' ');
        return MOTIFS[famille].test(texte);
    }
    const t = normaliserIngredient(terme);
    return t.length > 0 && n.includes(t);
}
