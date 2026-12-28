/**
 * Met à l'échelle les quantités ÉCRITES dans le texte d'une étape.
 *
 * « Mélangez 100 g de beurre » devient « Mélangez 400 g de beurre » quand on passe de
 * 2 à 8 personnes — comme la colonne d'ingrédients à côté. Sans ça, l'étape gardait les
 * quantités d'origine pendant que la fiche d'ingrédients affichait les nouvelles : deux
 * chiffres différents pour le même beurre.
 *
 * On ne touche qu'aux nombres suivis d'une UNITÉ de quantité (g, ml, cuillère, tasse,
 * gousse, œuf…). Les durées (« 10 minutes »), températures (« 180 °C »), tailles (« 2 cm »)
 * et numéros d'étape restent tels quels.
 */
const NOMBRE = String.raw`(?:\d+\s*\/\s*\d+|\d+(?:[.,]\d+)?|[½¼¾⅓⅔])`;
const UNITES = String.raw`kg|grammes?|g|mg|cl|ml|dl|litres?|l|cuill[èe]res?|c\.\s?à\s?[sc]\.?|càs|càc|tasses?|verres?|pinc[ée]es?|gousses?|[œo]e?ufs?|sachets?|tranches?|bo[iî]tes?`;
const RE = new RegExp(
    `(${NOMBRE})((?:\\s*(?:-|à|ou)\\s*${NOMBRE})?)(\\s*(?:de\\s+)?)(${UNITES})(?![\\p{L}'’])`,
    'giu',
);

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };

function valeur(n: string): number {
    if (n in FRACTIONS) return FRACTIONS[n];
    if (n.includes('/')) { const [a, b] = n.split('/').map((x) => parseFloat(x)); return a / b; }
    return parseFloat(n.replace(',', '.'));
}

function formater(v: number): string {
    const r = Math.round(v * 100) / 100;
    // Français : virgule, jamais de zéros inutiles (0,5 — 2 — 1,25).
    return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
}

const SINGULIER = /^(cuill[èe]re|tasse|verre|pinc[ée]e|gousse|[œo]e?uf|sachet|tranche|bo[iî]te)s?$/i;

export function scaleStepText(text: string, ratio: number): string {
    if (!text || !ratio || Math.abs(ratio - 1) < 0.001) return text;
    return text.replace(RE, (_m, n1: string, plage: string, lien: string, unite: string) => {
        const v1 = valeur(n1) * ratio;
        let sortie = formater(v1);
        let dernier = v1;
        if (plage) {
            const m = plage.match(/^(\s*(?:-|à|ou)\s*)(.+)$/i);
            if (m) { dernier = valeur(m[2].trim()) * ratio; sortie += `${m[1]}${formater(dernier)}`; }
        }
        // Accord : « 1 œuf », « 2 œufs » ; « gousse » et « œuf » gardent leur forme de base.
        const u = SINGULIER.test(unite) ? unite.replace(/s$/i, '') + (dernier > 1 ? 's' : '') : unite;
        return `${sortie}${lien}${u}`;
    });
}
