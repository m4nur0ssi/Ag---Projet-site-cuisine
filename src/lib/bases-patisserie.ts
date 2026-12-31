/**
 * Hashtags spéciaux sous la photo d'une fiche :
 *  - « Les bases » : recettes de base de la pâtisserie (pâtes, ganache, biscuit,
 *    crêpes, poche à douille). Restent dans la catégorie Pâtisserie.
 *  - « Boulangerie » : brioches, pains, pâtes à pizza, focaccia, naan, bagels…
 *    Peuvent être dans n'importe quelle catégorie (plats salés inclus).
 *
 * Les deux listes sont tenues ici, par identifiant, et non dans les tags
 * WordPress : la synchro réécrit mockData à chaque passage et effacerait un
 * tag ajouté à la main. Pour ajouter ou retirer une recette, modifier les Set.
 */
export const TAG_LES_BASES = 'Les bases';
export const TAG_BOULANGERIE = 'Boulangerie';
/**
 * Le type d'une pâtisserie : « Les bases », « Entremet » ou « Gâteau » —
 * exclusifs. Une recette en porte au plus un ; celles qui n'en ont pas
 * (biscuits, tartes, beignets, flans) gardent leurs tags habituels.
 * Un entremet est monté en couches (biscuit + crème/mousse + glaçage, bûche,
 * fraisier, tiramisu) ; un gâteau se cuit d'un bloc (cake, moelleux, brownie,
 * cheesecake, muffin).
 */
export const TAG_ENTREMET = 'Entremet';
export const TAG_GATEAU = 'Gâteau';
export const TAG_TARTE = 'Tarte';
export const TAG_BISCUIT = 'Biscuit';

const IDS_BASES = new Set<string>([
    '8649', // Crème anglaise
    '8651', // Coulis de fruits rouges
    '8653', // Nappage neutre
    '8655', // Sabayon
    '8657', // Glace royale
    '5866', // Pâte brisée
    '5092', // Pâte brisée maison
    '8259', // Pâte sucrée inratable
    '8356', // Ganache au chocolat à 3 ingrédients
    '3576', // Ganache montée vanille
    '8427', // Molly Cake (biscuit de base des layer cakes)
    '5120', // Crêpes bretonnes
    '6878', // Attacher une poche à douille
    '8491', // Financiers aux amandes
    '8493', // Praliné maison
    '8503', // Fonds de tartelettes croustillants en pâte sucrée
    '8505', // Pâte à choux
    '8507', // Caramel beurre salé (rangé en Sauces)
    '8509', // Biscuit Joconde à la pistache
    '8511', // Crème diplomate
    '8513', // Crème pâtissière maison
    '8515', // Fondant pâtissier
    '8517', // Curd aux framboises
    '8519', // Pain de Gênes
    '8535', // Génoise super moelleuse pour gâteaux garnis
    '8539', // Crème au beurre russe pour layer cakes
    '8495', // Mousse bavaroise au chocolat noir
    '8253', // Caramel 13.0 (rangé en Desserts)
    '8565', // Pâte feuilletée facile
    '8567', // Biscuit à la cuillère
    '8569', // Meringue italienne parfaite
    '8571', // Pâte sablée artisanale
    '8573', // Dacquoise à la noisette
    '8575', // Crème mousseline pralinée
    '8577', // Crème d'amande à la pistache
    '8579', // Pâte d'amande maison
    '8581', // Chantilly maison au mascarpone et à la vanille
    '8583', // Crème au beurre à la meringue italienne
    '8585', // Crème Chiboust
    '8587', // Gâteau de Savoie
    '8589', // Savarin aux fruits rouges
    '8591', // Meringue française classique
    '8593', // Meringue suisse
    '8610', // Feuilletine maison (pâte à cigarette)
    '8612', // Nougatine aux amandes
    '8614', // Gel de fruits rouges pour entremets
    '8616', // Glaçage miroir au chocolat sans glucose
    '8635', // Namelaka au chocolat noir
    '8637', // Gel de poires
]);

const IDS_ENTREMETS = new Set<string>([
    '8659', // Gâteau opéra au café
    '8663', // Chocolat royal
    '8665', // Charlotte aux fraises
    '8489', // Gâteau façon fraisier à la bavaroise
    '8477', // Bûche tiramisu facile et sans cuisson
    '8374', // Bûche L'Intense Vanille et Praliné
    '8348', // Bûche de Noël Forêt-Noire
    '5736', // Fraisier
    '8083', // Le Courchevel Gâteau de Crêpes
    '3539', // Gâteau spéculoos, fruits rouges et mascarpone
    '5414', // Tiramisu croustillant façon Magnum
    '8180', // Tiramisu
    '6167', // Tiramisu aux Fraises
    '6375', // Tiramisu au citron sans gluten
    '6306', // Tiramisu maison avec biscuit fait maison
    '7125', '5445', '7015', '6512',
]);

const IDS_GATEAUX = new Set<string>([
    '8661', // Gâteau Forêt-Noire
    '8481', '8358', '8340', '8342', '8344', '8301', '8224', '8234', '8236', '8228',
    '8188', '8172', '8174', '8135', '8127', '8061', '8056', '8020', '8002', '7950',
    '7767', '7400', '5421', '5870', '6845', '3555', '3489', '7203', '7191', '7135',
    '7003', '6841', '6801', '6498', '6500', '6171', '5508', '5433', '6124', '5427',
    '5858', '5359', '4049', '3486', '5341', '5430',
    '8444', '8196', '4120', '3537', '4327', '3967', '4728', '4676',
]);

/** Tartes sucrées : tarte aux fruits, au chocolat, Bourdaloue, tartelettes. */
const IDS_TARTES = new Set<string>([
    '8350',
    '8267',
    '8091',
    '8089',
    '8093',
    '7757',
    '7717',
    '3552',
    '6803',
    '6839',
    '5277',
    '5274',
    '5439',
    '7962', '3562', '3657', '3655', '3701', '4324', '6876', '8442',
]);

/** Biscuits : sablés, cookies, tuiles, biscotti, cannelés, madeleines, brookie. */
const IDS_BISCUITS = new Set<string>([
    '8667', // Macarons à la meringue française
    '8521',
    '8280',
    '8059',
    '8143',
    '7978',
    '7910',
    '7874',
    '7760',
    '7432',
    '5123',
    '6843',
    '6506',
    '6510',
    '6502',
    '5271',
    '5222',
    '3499',
    '7266',
    '6799',
    '3957',
]);

const IDS_BOULANGERIE = new Set<string>([
    // Brioches et pains sucrés
    '5791', // Brioche
    '6741', // Brioche effilochée aux myrtilles
    '8240', // Brioche Perdue Tiramisu
    '8242', // Brioche façon pain perdu inspirée de Cédric Grolet
    '8047', // Petits pains au double chocolat
    '8311', // Pains au chocolat revisités
    '7900', // Pain aux bananes double chocolat
    '7902', // Pain aux bananes au caramel
    '7906', // Roulés à la Cannelle au Pain de Banane Faciles
    // Pains, pâtes à pizza et focaccia salés
    '3789', // Pain spécial pita
    '3826', // Focaccia inratable
    '3839', // Fougasse traditionnelle aux herbes
    '3869', // Mini Pizza Extra Moelleuse
    '5630', // Focaccia charcuterie
    '6313', // Pâte à pizza Napolitaine
    '6482', // Naan sans gluten
    '6620', // Brioche perdue salée à l'italienne
    '6961', // Bagel au saumon
    '7161', // Petits pains aux olives, ail et fromage frais
    '7429', // Pain burger pliable
    '7843', // Baguettes aux Olives et au Fromage
    '7972', // Petits pains Sloppy Joe
    '8074', // Petits pains de pomme de terre fourrés au fromage
    '8483', // Panettones maison (pâte levée briochée)
]);

export function estUneBase(recette: { id?: string | number | null; category?: string | null }): boolean {
    // Par identifiant seulement : une base peut être rangée ailleurs qu'en
    // Pâtisserie (le caramel beurre salé est en Sauces).
    return IDS_BASES.has(String(recette.id));
}

/**
 * Titre de pain, brioche ou pâte levée. Appliqué aux recettes rangées en
 * Pâtisserie : une nouvelle focaccia classée là reçoit « Boulangerie » sans
 * qu'on touche à la liste d'identifiants. « Pain d'épices » et « pain de
 * Gênes » sont des pâtisseries : exclus.
 */
const TITRE_BOULANGERIE = /\b(brioches?|focaccias?|fougasses?|pitas?|pizzas?|naans?|bagels?|panettones?|baguettes?|croissants?|pains?(?! d['’]épices| de g[êe]nes))\b/i;

export function estBoulangerie(recette: { id?: string | number | null; category?: string | null; title?: string | null }): boolean {
    if (IDS_BOULANGERIE.has(String(recette.id))) return true;
    return (recette.category || '').toLowerCase() === 'patisserie' && TITRE_BOULANGERIE.test(recette.title || '');
}

export function estUnEntremet(recette: { id?: string | number | null }): boolean {
    return IDS_ENTREMETS.has(String(recette.id));
}

export function estUneTarte(recette: { id?: string | number | null }): boolean {
    const id = String(recette.id);
    return IDS_TARTES.has(id) && !IDS_BASES.has(id) && !IDS_ENTREMETS.has(id) && !IDS_GATEAUX.has(id);
}

export function estUnBiscuit(recette: { id?: string | number | null }): boolean {
    const id = String(recette.id);
    return IDS_BISCUITS.has(id) && !IDS_BASES.has(id) && !IDS_ENTREMETS.has(id) && !IDS_GATEAUX.has(id) && !IDS_TARTES.has(id);
}

export function estUnGateau(recette: { id?: string | number | null }): boolean {
    // Exclusifs : un entremet n'est jamais compté comme gâteau.
    return IDS_GATEAUX.has(String(recette.id)) && !IDS_ENTREMETS.has(String(recette.id));
}

/** Hashtags spéciaux en tête de la liste : « Les bases », « Boulangerie ». */
export function tagsSpeciaux<T extends { id?: string | number | null; category?: string | null }>(
    recette: T,
    tags: string[],
): string[] {
    const speciaux: string[] = [];
    if (estUneBase(recette)) speciaux.push(TAG_LES_BASES);
    else if (estUnEntremet(recette)) speciaux.push(TAG_ENTREMET);
    else if (estUnGateau(recette)) speciaux.push(TAG_GATEAU);
    else if (estUneTarte(recette)) speciaux.push(TAG_TARTE);
    else if (estUnBiscuit(recette)) speciaux.push(TAG_BISCUIT);
    const aUnType = speciaux.length > 0;
    if (estBoulangerie(recette)) speciaux.push(TAG_BOULANGERIE);
    // Une pâtisserie typée n'affiche que son type : « #Pâtisserie » est déjà
    // dans la pastille de catégorie, les tags WordPress ne servent qu'à noyer.
    if (aUnType && (recette.category || '').toLowerCase() === 'patisserie') return speciaux;
    const reste = tags.filter((t) => !speciaux.some((s) => s.toLowerCase() === t.toLowerCase()));
    return [...speciaux, ...reste];
}
