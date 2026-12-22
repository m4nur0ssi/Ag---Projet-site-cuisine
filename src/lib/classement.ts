/**
 * Le classement « Les mieux notées » : TOUTES les recettes notées par les
 * membres qui atteignent au moins 3,5/5 (moyenne), de la mieux notée à la moins
 * bien notée. Il s'appelait « Top N » avec N = nombre de recettes notées : le
 * menu annonçait « Top 81 ». Le paramètre des intitulés reste pour ne pas
 * changer les appelants ; il n'entre plus dans l'intitulé.
 *
 * L'accueil n'en montre qu'un aperçu de `NB_MIEUX_NOTEES` cartes, chiffre en
 * tête ; la page « tout voir » montre la liste entière.
 */
export const NB_MIEUX_NOTEES = 10;
/** Moyenne minimale (sur 5) pour entrer dans « Les mieux notées ». */
export const NOTE_MIN_MIEUX_NOTEES = 3.5;
export const libelleTop = (_n?: number) => 'Les mieux notées';
export const titreTop = (_n?: number) => 'Les mieux notées';
