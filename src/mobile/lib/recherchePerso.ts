/**
 * Mes recettes (importées) et celles qu'on m'a envoyées, au format des recettes du catalogue,
 * pour que la recherche les retrouve sans avoir à ouvrir l'onglet « Mes recettes » puis « Reçues ».
 */
import { useEffect, useState } from 'react';
import { listerMesRecettes, versFiche } from '@/mobile/lib/mesRecettes';
import { recettesRecues } from '@/mobile/lib/envois';

export function usePersoPourRecherche(actif: boolean): any[] {
    const [liste, setListe] = useState<any[]>([]);
    useEffect(() => {
        if (!actif) return;
        let vivant = true;
        (async () => {
            try {
                const [miennes, recues] = await Promise.all([listerMesRecettes().catch(() => []), recettesRecues().catch(() => [])]);
                const a = miennes.map(versFiche).filter(Boolean) as any[];
                const b = recues
                    .map((r) => {
                        const f = versFiche({ id: r.id, statut: 'prete', source_url: r.recipe.sourceUrl || '', created_at: r.created_at, recipe: r.recipe });
                        return f ? { ...f, perso: false, recuDe: r.de_nom } : null;
                    })
                    .filter(Boolean) as any[];
                if (vivant) setListe([...a, ...b]);
            } catch { /* hors session : rien à ajouter */ }
        })();
        return () => { vivant = false; };
    }, [actif]);
    return liste;
}
