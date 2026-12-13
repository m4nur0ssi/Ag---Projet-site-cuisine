/**
 * Le classement : les DIX recettes les mieux notées, rien de plus. Il s'appelait
 * « Top N » avec N = nombre de recettes notées (jusqu'à 100) : le menu annonçait
 * « Top 81 » et ouvrait une liste de 81 recettes, alors qu'on attend un palmarès
 * court. Le paramètre reste pour ne pas changer les appelants ; il n'entre plus
 * dans l'intitulé.
 */
export const NB_MIEUX_NOTEES = 10;
export const libelleTop = (_n?: number) => 'Les mieux notées';
export const titreTop = (_n?: number) => 'Les mieux notées';
