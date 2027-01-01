'use client';

/**
 * La petite bulle « N recettes reçues », posée à côté de « Mes recettes ».
 * Invisible quand il n'y a rien de nouveau, ou quand on n'est pas connecté.
 */

import { useRecettesRecues } from '@/mobile/lib/envois';
import styles from './BulleEnvois.module.css';

export default function BulleEnvois({ className = '' }: { className?: string }) {
    const n = useRecettesRecues();
    if (n <= 0) return null;
    return (
        <span
            className={`${styles.bulle} ${className}`}
            aria-label={n === 1 ? '1 recette reçue' : `${n} recettes reçues`}
        >
            {n > 99 ? '99+' : n}
        </span>
    );
}
