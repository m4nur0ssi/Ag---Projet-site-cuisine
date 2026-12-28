/**
 * Choix des plats d'une semaine composée : varié, équilibré, sans doublon.
 *
 * Avant, le composeur tirait au hasard dans le vivier et se contentait d'éviter
 * la MÊME protéine deux repas de suite : on pouvait servir trois fois du poulet,
 * deux fois des frites, quatre plats italiens dans la semaine.
 *
 * Ici, chaque candidat reçoit une PÉNALITÉ selon ce que la semaine contient déjà
 * (protéine et famille, pays, féculent, type de plat, mots du titre) et selon ses
 * voisins (repas d'avant, autre repas du même jour). On pioche parmi les moins
 * pénalisés, avec un peu de hasard pour que chaque composition soit différente.
 *
 * Fichier SANS dépendance à React : il est testé seul, sur le vrai catalogue.
 */
import { proteinOf, assietteOf, aDeLaViande } from './mealClassify';

type Reco = { id?: string | number; title?: string; tags?: string[]; ingredients?: { name?: string }[] };

/** Ce qui décrit un plat pour le choix : tout se compare entre empreintes. */
export interface Empreinte {
    id: string;
    prot: string;       // boeuf, agneau, porc, poulet, poisson, vege, autre
    famille: string;    // rouge, blanche, poisson, vege (autre → vege)
    pays: string;       // '' si le plat n'en nomme aucun
    fec: string;        // pdt, pates, riz, semoule, pain, leg, '' si aucun
    type: string;       // burger, pizza, gratin, soupe… '' si aucun
    legumes: boolean;
    mots: string[];     // mots significatifs du titre
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const PAYS = new Set(['france', 'italie', 'espagne', 'portugal', 'grece', 'liban', 'maroc', 'afrique', 'orient', 'asie', 'japon', 'inde', 'mexique', 'usa']);

const FECULENTS: [string, RegExp][] = [
    // « frites de courgettes » n'est pas une frite de pomme de terre.
    ['pdt', /pommes? de terre|\bpatates?\b(?! douces?)|\bpuree\b|rosti|dauphinois|potatoes|wedges|hasselback|\bfrites?\b(?! de (courgettes?|carottes?|poireaux?|butternut|patates? douces?|panais|celeri|aubergines?|poivrons?|choux?|bananes?|haricots?|pois|tofu|poissons?|saumons?|poulets?|boeuf|oignons?|navets?|betteraves?|pommes? de terre))/],
    ['pates', /\bpates\b|spaghetti|tagliatelle|penne|fusilli|linguine|macaroni|lasagne|ravioli|gnocchi|nouilles?|ramen|udon|vermicelle|carbonara|bolognaise|cannelloni/],
    ['riz', /\briz\b|risotto|paella|sushi|poke\b|biryani|pilaf/],
    ['semoule', /semoule|couscous|boulgour|quinoa|polenta/],
    ['pain', /\bpain\b|burger|\bbuns?\b|sandwich|wraps?\b|tortilla|pita|naan|tacos|fajita|burrito|croque|baguette|pizza|focaccia|bagel|kebab|bruschetta/],
    ['leg', /lentilles?|pois chiches?|haricots (blancs|rouges|noirs)|flageolets?|dahl|dal\b/],
];

const TYPES: [string, RegExp][] = [
    ['burger', /burger/], ['pizza', /pizza|calzone|focaccia/], ['gratin', /gratin|parmentier|lasagne|cannelloni/],
    ['soupe', /soupe|veloute|potage|bouillon|ramen|pho\b/], ['salade', /salade|bowl|poke/],
    ['curry', /curry|dahl|tikka|massala|korma/], ['tarte', /tarte|quiche|tourte|feuillete|friand/],
    ['sandwich', /sandwich|wrap|tacos|burrito|fajita|croque|kebab|bagel|panini|nachos|quesadilla/],
    ['risotto', /risotto|paella/], ['pates', /\bpates\b|spaghetti|tagliatelle|penne|fusilli|linguine|macaroni|carbonara|bolognaise|nouilles?|gnocchi|ravioli/],
    ['couscous', /couscous|tajine|tagine/], ['wok', /\bwok\b|saute|poelee|stir/], ['brochette', /brochette|kebab|satay|yakitori/],
    ['rotis', /\brot[ia]|roti\b|gigot|cote de|souris|osso|bourguignon|blanquette|mijote|daube|pot[- ]au[- ]feu/],
    ['frit', /nuggets|cordon bleu|pane|croustillant|tempura|friture|beignet|croquette|falafel/],
    ['oeufs', /omelette|oeufs?\b|frittata|shakshuka|tortilla espagnole|quiche/],
];

const MOTS_VIDES = new Set(['recette', 'maison', 'facon', 'facile', 'rapide', 'avec', 'pour', 'sans', 'sauce', 'style', 'express', 'comme', 'petits', 'petites', 'grand', 'grande', 'fondant', 'fondante', 'croustillant', 'croustillante', 'gourmand', 'gourmande', 'ultra', 'super', 'tout']);

const motsDe = (titre: string): string[] =>
    Array.from(new Set(norm(titre).split(/[^a-z]+/).filter((m) => m.length >= 5 && !MOTS_VIDES.has(m))));

const premier = (liste: [string, RegExp][], titre: string, ingredients: string): string => {
    for (const [cle, rx] of liste) if (rx.test(titre)) return cle;
    // Repli sur les ingrédients, SAUF pour la pomme de terre : « frites » ne se dit que
    // quand le titre le dit — un bourguignon aux pommes de terre n'est pas un plat de frites.
    for (const [cle, rx] of liste) if (cle !== 'pdt' && rx.test(ingredients)) return cle;
    return '';
};

export function empreinteDe(r: Reco): Empreinte {
    const titre = norm(r.title || '');
    const prot = proteinOf(r);
    const famille = prot === 'boeuf' || prot === 'agneau' ? 'rouge'
        : prot === 'poulet' || prot === 'porc' ? 'blanche'
        : prot === 'poisson' ? 'poisson'
        : aDeLaViande(r) ? 'blanche' : 'vege';   // veau, canard, lapin… : viande blanche
    const pays = (r.tags || []).map((t) => norm(String(t))).find((t) => PAYS.has(t)) || '';
    const ingredients = norm((r.ingredients || []).map((i) => i?.name || '').join(' '));
    // Le TYPE se lit dans le titre seul : les ingrédients citent tout et n'importe quoi.
    const type = TYPES.find(([, rx]) => rx.test(titre))?.[0] || '';
    return {
        id: String(r.id),
        prot, famille, pays,
        fec: premier(FECULENTS, titre, ingredients),
        type,
        legumes: assietteOf(r).legumes,
        mots: motsDe(r.title || ''),
    };
}

/** Ce que le choix sait des voisins du créneau. */
export interface Contexte {
    precedent?: Empreinte;       // le repas d'avant
    memeJour?: Empreinte[];      // l'autre repas du même jour
    paysImposes?: string[];      // pays demandés par l'utilisateur : pas de pénalité pour eux
    garnitures?: Empreinte[];    // accompagnements déjà posés : un féculent servi en garniture compte aussi
}

const compte = (liste: Empreinte[], f: (e: Empreinte) => boolean) => liste.filter(f).length;

/**
 * Pénalité d'un candidat : plus elle est basse, mieux il va avec la semaine.
 * Les poids sont l'ordre de grandeur voulu : un doublon de protéine côte à côte
 * (40) pèse plus qu'un pays déjà vu (4 par occurrence, au carré).
 */
export function penalite(c: Empreinte, deja: Empreinte[], ctx: Contexte = {}): number {
    let p = 0;
    const nProt = compte(deja, (e) => e.prot === c.prot && c.prot !== 'vege');
    const nFam = compte(deja, (e) => e.famille === c.famille && c.famille !== 'vege');
    p += 7 * nProt * nProt + (c.famille === 'rouge' ? 16 : c.famille === 'poisson' ? 6 : 3) * nFam * nFam;
    // Repas sans viande ni poisson : un ou deux dans la semaine allègent le menu, mais le
    // plat du midi et du soir est d'abord un plat de viande ou de poisson avec sa garniture.
    // (Sans ce frein, la variété seule remplissait la semaine de plats de légumes.)
    if (c.famille === 'vege') { const nv = compte(deja, (e) => e.famille === 'vege'); p += 12 * nv * nv; }

    // Pays demandé par l'utilisateur : il est là pour toute la semaine, on ne le pénalise pas.
    if (c.pays && !(ctx.paysImposes || []).includes(c.pays)) {
        const nPays = compte(deja, (e) => e.pays === c.pays);
        p += 4 * nPays * nPays;
        if (nPays === 0) p -= 3;   // un pays nouveau est un plus
    }
    if (c.fec) {
        const nFec = compte([...deja, ...(ctx.garnitures || [])], (e) => e.fec === c.fec);
        p += c.fec === 'pdt' ? 10000 * nFec : 5 * nFec * nFec;   // « frites » deux fois : jamais
    }
    if (c.type) p += 25 * compte(deja, (e) => e.type === c.type);
    for (const m of c.mots) p += 6 * Math.min(3, compte(deja, (e) => e.mots.includes(m)));
    if (c.legumes) p -= 3;

    const av = ctx.precedent;
    if (av) {
        if (av.prot === c.prot && c.prot !== 'vege') p += 40;
        else if (av.famille === c.famille && c.famille !== 'vege') p += 15;
        if (c.pays && av.pays === c.pays && !(ctx.paysImposes || []).includes(c.pays)) p += 12;
        if (c.fec && av.fec === c.fec) p += 12;
    }
    for (const j of ctx.memeJour || []) {
        if (j.prot === c.prot && c.prot !== 'vege') p += 40;
        if (j.famille === c.famille && c.famille === 'rouge') p += 15;
        if (j.famille === 'vege' && c.famille === 'vege') p += 40;   // jamais midi ET soir sans viande
        if (c.pays && j.pays === c.pays && !(ctx.paysImposes || []).includes(c.pays)) p += 20;
        if (c.fec && j.fec === c.fec) p += 15;
        if (c.type && j.type === c.type) p += 25;
    }
    return p;
}

/**
 * Un des `parmi` candidats les MOINS pénalisés, tiré au hasard.
 *
 * Prendre strictement le meilleur (même avec un petit aléa) servait chaque semaine les mêmes
 * recettes « à profil unique » — un Osso Buco 94 % des semaines. On garde donc un garde-fou
 * (seuls les meilleurs passent : jamais deux fois la même viande) mais le tirage parmi eux
 * est libre. `hasard` ajoute encore un léger aléa au classement.
 */
export function choisir<T>(
    candidats: T[], empreinte: (c: T) => Empreinte, deja: Empreinte[], ctx: Contexte, hasard = 4,
    rand: () => number = Math.random, parmi = 40,
): T | null {
    const notes = candidats.map((c) => ({ c, s: penalite(empreinte(c), deja, ctx) + rand() * hasard }));
    if (!notes.length) return null;
    notes.sort((a, b) => a.s - b.s);
    // Seuls restent ceux qui ne sont pas franchement pires que le meilleur (un doublon de
    // protéine coûte des dizaines de points : il ne passe jamais).
    const limite = notes[0].s + 16;
    const finalistes = notes.slice(0, parmi).filter((n) => n.s <= limite);
    return finalistes[Math.floor(rand() * finalistes.length)].c;
}

/**
 * Accompagnement qui COMPLÈTE le plat : légumes si le plat n'en a pas, féculent
 * s'il n'a rien d'étoffé — et jamais deux fois le même féculent (ni de frites en double).
 */
export function penaliteAccompagnement(side: Reco, main: Reco, deja: Empreinte[], dejaMains: Empreinte[]): number {
    const a = assietteOf(side);
    const m = assietteOf(main);
    const es = empreinteDe(side);
    let p = 0;
    if (!m.legumes && !a.legumes) p += 15;          // plat sans légume + garniture sans légume
    if (m.feculents && a.feculents && !a.legumes) p += 20;   // féculent sur féculent
    if (!m.feculents && !a.feculents) p += 8;       // rien d'étoffé dans l'assiette
    if (es.fec) {
        const n = compte([...deja, ...dejaMains], (e) => e.fec === es.fec);
        p += es.fec === 'pdt' ? 10000 * n : 6 * n * n;
    }
    p += 6 * compte(deja, (e) => e.mots.some((x) => es.mots.includes(x)));
    return p;
}
