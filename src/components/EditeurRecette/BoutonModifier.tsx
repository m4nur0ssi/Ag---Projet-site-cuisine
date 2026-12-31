'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import styles from './EditeurRecette.module.css';

const EditeurRecette = dynamic(() => import('./EditeurRecette'), { ssr: false });

/**
 * « Modifier » sur une recette à soi.
 *
 * Posé par les deux hôtes de fiche (mobile et bureau) plutôt que dans la fiche :
 * une recette perso s'ouvre depuis l'accueil, les favoris, le planificateur…, et
 * la fiche elle-même n'a pas à savoir d'où elle vient. Ne rend rien pour une
 * recette du catalogue.
 *
 * À la fermeture de l'éditeur on referme aussi la fiche : « Enregistrer » la
 * rouvre aussitôt, à jour ; « Fermer » laisse la personne là où elle était.
 */
export default function BoutonModifier({ recipe, onTermine }: { recipe: any; onTermine: () => void }) {
    const [ouvert, setOuvert] = useState(false);
    if (!recipe?.perso) return null;
    return (
        <>
            {!ouvert && (
                <button className={styles.modifier} onClick={() => setOuvert(true)} aria-label="Modifier cette recette">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                        <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    Modifier
                </button>
            )}
            {ouvert && <EditeurRecette id={String(recipe.id)} onFermer={() => { setOuvert(false); onTermine(); }} />}
        </>
    );
}
