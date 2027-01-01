/**
 * Ingrédients mesurés en tasses (cups US), oz, livres, bols ou verres → grammes / ml.
 *
 * Appliqué par sync-recipes.js à chaque recette WordPress, pour que les tasses ne
 * reviennent jamais sur le site. Règles, dans l'ordre :
 *   1. « 1 tasse (245 g) de ricotta » → « 245 g de ricotta » : le poids donné par
 *      la recette gagne, la tasse disparaît.
 *   2. « 1 tasse de farine » → « 120 g de farine » : équivalence habituelle par
 *      famille d'ingrédient (farine, sucre, beurre, miel…), liquides en ml.
 *   3. Sinon la ligne reste telle quelle (et on le signale dans la console).
 *
 * Exclus : verres à cocktail, bords de verre, « tasse comestible », glaçons en bol.
 */

const FRACTIONS = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };

/** « 1 ½ », « ¾ », « 1/3 », « 1 1/4 », « 2 », « 1,5 » → nombre. */
function lireQuantite(txt) {
    const t = String(txt || '').trim().replace(',', '.');
    const frac = (f) => (FRACTIONS[f] !== undefined ? FRACTIONS[f] : (() => { const [a, b] = f.split('/').map(Number); return b ? a / b : 0; })());
    const m = t.match(/^(\d+(?:\.\d+)?)?\s*([¼½¾⅓⅔⅛]|\d+\/\d+)?$/);
    if (!m || (!m[1] && !m[2])) return null;
    const total = (m[1] ? parseFloat(m[1]) : 0) + (m[2] ? frac(m[2]) : 0);
    return total || null;
}

/** Grammes par tasse selon l'ingrédient (ordre : le plus précis d'abord). */
const GRAMMES_PAR_TASSE = [
    [/cornflakes|céréales|cereal/i, 30],
    [/persil|coriandre|basilic|roquette|épinard|herbes|menthe|ciboulette|aneth|parsley|cilantro|basil/i, 30],
    [/laitue|salade|iceberg|lettuce/i, 50],
    [/olive/i, 150],
    [/mayonnaise|moutarde|ketchup|tahini/i, 230],
    [/concentré|purée de tomate|pâte de tomate|tomato paste/i, 270],
    [/citron|orange|pomme|banane|lemon|apple|banana/i, 150],
    [/edamame/i, 150],
    [/sucre glace|sucre glacé|powdered sugar/i, 120],
    [/cassonade|sucre brun|brown sugar/i, 200],
    [/sucre|granulated sugar|sugar/i, 200],
    [/cacao|cocoa/i, 100],
    [/farine|flour/i, 120],
    [/fécule|cornstarch|starch/i, 130],
    [/chapelure|panko|breadcrumb/i, 110],
    [/beurre de cacahuète|peanut butter/i, 250],
    [/beurre|butter/i, 225],
    [/miel|sirop|honey|syrup|mélasse|molasses/i, 340],
    [/flocons d'avoine|oat/i, 90],
    [/noisettes|amandes|noix|pistaches|cajou|almond|nut|pistachio|cashew|fruits secs/i, 120],
    [/fromage|cheddar|parmesan|mozzarella|gouda|feta|cheese|parmigiano/i, 110],
    [/riz|rice/i, 200],
    [/pépites|chocolat|chocolate|chips/i, 170],
    [/framboise|fraise|cerise|myrtille|fruit|berries|raspberr|strawberr|cherr/i, 150],
    [/tomates? cerises|cherry tomato/i, 150],
    [/légume|carotte|brocoli|maïs|petits pois|corn|carrot|broccoli/i, 130],
    [/yaourt|yogourt|crème aigre|ricotta|mascarpone|cream cheese|philadelphia/i, 240],
];

/** Liquides : 1 tasse = 240 ml (on écrit des ml, pas des grammes). */
const LIQUIDE = /(?<![\p{L}])(lait|eau|crème|creme|huile|bouillon|jus|vin|sauce|coulis|café|cafe|vinaigre|bière|biere|porto|lait de coco|milk|water|cream|oil|broth|stock|juice|wine|vinegar)(?![\p{L}])/iu;

const EXCLUS = /verre|glaçon|comestible|bord du|cocktail|pour le bord|Lillet|prosecco/i;

/** Texte sans emoji ni puces en tête, pour tester les mots. */
const corps = (t) => t.replace(/^[^\p{L}\d½¼¾⅓⅔⅛]+/u, '');

/**
 * Le motif d'une mesure en tasses. Accepte : « 1 tasse », « 1 ½ tasse », « 1/2 tasse »,
 * « ¾ de tasse », « 1 petite tasse », « une grosse tasse », « 2 cups ».
 */
const MOTIF = /(?:(\d+(?:[.,]\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+|\d+\s*[¼½¾⅓⅔⅛]|[¼½¾⅓⅔⅛])\s*)?(?:petite |grosse |grande |bonne |rase |bombée )?(?:de |d’)?(?:tasses?|cups?)\b(?:\s+(?:US|américaines?))?/i;

/** Un poids ou un volume déjà donné entre parenthèses, juste après la tasse. */
const POIDS_DEJA = /\(\s*(\d+(?:[.,]\d+)?)\s*(g|ml|gr)\s*\)/i;

/**
 * Réécrit une ligne d'ingrédient. Retourne { texte, change, doute }.
 * `change` : la ligne a été modifiée. `doute` : une tasse est restée (à relire).
 */
function convertirLigne(texte) {
    // Espaces et retours à la ligne resserrés : une ligne ne « change » que pour de vrai.
    const original = String(texte || '').replace(/\s+/g, ' ').trim();
    if (EXCLUS.test(corps(original))) return { texte: original, change: false, doute: false };

    // Le début (emoji, puces) est gardé tel quel.
    const tete = (original.match(/^[^\p{L}\d½¼¾⅓⅔⅛(]*/u) || [''])[0];
    let corpsLigne = original.slice(tete.length);

    // Onces / livres écrites à côté du poids en grammes : on garde les grammes.
    // « 9 oz (250 g) de bœuf » → « (250 g) de bœuf » ; « 198 g (7 oz) » → « 198 g ».
    corpsLigne = corpsLigne
        .replace(/\d+(?:[.,]\d+)?\s*(?:oz|ounces?|lbs?|pounds?|livres?)\s*\((\s*\d+(?:[.,]\d+)?\s*(?:g|gr|ml)\s*)\)/gi, '($1)')
        .replace(/\s*\(\s*\d+(?:[.,]\d+)?\s*(?:oz|ounces?|lbs?|pounds?|livres?)\s*\)/gi, '')
        .replace(/\s+/g, ' ').trim();
    // « 1 tasse et demie » → « 1.5 tasses »
    corpsLigne = corpsLigne.replace(/(\d+)\s+(tasses?|cups?)\s+et\s+demie?\b/i, (_, n, u) => `${Number(n) + 0.5} ${u}`);
    const nettoyee = tete + corpsLigne;

    if (!MOTIF.test(corpsLigne)) {
        // Sans tasse, le poids entre parenthèses s'écrit sans parenthèses : « (250 g) » → « 250 g ».
        // Seulement là où le poids ouvre la phrase (« (500 g) de viande ») ou suit un tiret
        // (« bœuf - (250 g) »). Un poids en fin de nom (« beurre doux (85 g) ») reste entre parenthèses.
        const unite = (u) => (u.toLowerCase() === 'gr' ? 'g' : u.toLowerCase());
        // « 6 cuillères à soupe (85 g) de beurre » → « 85 g de beurre » : le poids remplace la mesure.
        const mesureAvantPoids = /(?:[\d\/½¼¾⅓⅔⅛.,]+\s*)?(?:cuillères?\s+à\s+(?:soupe|café|thé)|boîtes?|sachets?|paquets?|pots?|bocaux?|tranches?|gousses?)\s*\(\s*(\d+(?:[.,]\d+)?)\s*(g|gr|ml)\s*\)/gi;
        const sansParentheses = nettoyee
            .replace(mesureAvantPoids, (_, n, u) => `${n} ${unite(u)}`)
            .replace(/\(\s*(\d+(?:[.,]\d+)?)\s*(g|gr|ml)\s*\)(?=\s*(?:de\s|d[’']))/gi, (_, n, u) => `${n} ${unite(u)}`)
            .replace(/(^|-\s*)\(\s*(\d+(?:[.,]\d+)?)\s*(g|gr|ml)\s*\)\s*$/i, (_, pre, n, u) => `${pre}${n} ${unite(u)}`)
            .replace(/\s+/g, ' ').trim();
        return { texte: sansParentheses, change: sansParentheses !== original, doute: false };
    }

    // A. La tasse n'est que dans une parenthèse (« 2 cuillères (1/2 tasse US) ») : on la retire.
    const horsParentheses = corpsLigne.replace(/\([^()]*\)/g, '');
    if (!MOTIF.test(horsParentheses)) {
        const sans = corpsLigne.replace(/\s*\(([^()]*)\)/g, (p, c) => (MOTIF.test(c) ? '' : p)).replace(/\s+/g, ' ').trim();
        return { texte: tete + sans, change: tete + sans !== original, doute: false };
    }

    // B. Le poids est écrit : « 1 tasse (245 g) de ricotta » → « 245 g de ricotta ».
    const poids = corpsLigne.match(POIDS_DEJA);
    if (poids) {
        const unite = poids[2].toLowerCase() === 'gr' ? 'g' : poids[2].toLowerCase();
        const reste = corpsLigne.replace(POIDS_DEJA, ' ').replace(MOTIF, ' ').replace(/\s+/g, ' ').trim();
        const nouveau = `${tete}${poids[1]} ${unite} ${reste}`.replace(/\s+/g, ' ').trim();
        return { texte: nouveau, change: true, doute: MOTIF.test(nouveau) || /\(\s*\d/.test(nouveau) };
    }

    // Une addition (« 1/2 tasse + 1 cuillère… ») ne se convertit pas toute seule : on la laisse.
    if (/\+/.test(corpsLigne)) return { texte: original, change: false, doute: true };

    // C. Pas de poids : équivalence par famille d'ingrédient.
    const m = corpsLigne.match(MOTIF);
    const qte = m[1] ? lireQuantite(m[1]) : 1;
    if (!qte) return { texte: original, change: false, doute: true };
    const avant = corpsLigne.slice(0, m.index);
    const reste = corpsLigne.slice(m.index + m[0].length).trim();   // « de cheddar fort », « d'eau »…
    const cible = reste.replace(/^(de |d’)/i, '');

    const liquide = LIQUIDE.test(cible) && !/farine|sucre|beurre|fromage|riz|chocolat/i.test(cible);
    let valeur; let unite;
    if (liquide) {
        valeur = Math.round((qte * 240) / 5) * 5; unite = 'ml';
    } else {
        const f = GRAMMES_PAR_TASSE.find(([re]) => re.test(cible));
        if (!f) return { texte: original, change: false, doute: true };
        valeur = Math.round((qte * f[1]) / 5) * 5; unite = 'g';
    }
    const nouveau = `${tete}${avant}${valeur} ${unite}${reste ? ' ' + reste : ''}`.replace(/\s+/g, ' ').trim();
    return { texte: nouveau, change: true, doute: false };
}

module.exports = { convertirLigne, lireQuantite };
