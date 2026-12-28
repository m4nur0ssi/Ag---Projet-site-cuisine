/*
 * Temps imposés à la main, par id de recette (lus par src/lib/recipe-timing.ts).
 * Pour une recette dont les étapes ne disent pas la vérité sur les temps :
 * la correction l'emporte sur l'estimation. Ce fichier n'est pas touché par la
 * synchro WordPress, qui réécrit les étapes mais pas les temps.
 *
 * 7414 — Lasagnes : 2 h de mijotage + 30 min au four, préparation 30 min.
 */
export const TEMPS_FORCES: Record<string, { prepTime: number; cookTime: number }> = {
    '7414': { prepTime: 30, cookTime: 150 },
};
