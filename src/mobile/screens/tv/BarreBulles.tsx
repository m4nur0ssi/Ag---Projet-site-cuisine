'use client';
/*
 * Les trois bulles du bas, au téléphone : UNE SEULE barre pour le planificateur et la
 * liste de courses. Même gabarit, mêmes écarts, même place, même animation : on ne
 * change que les logos et ce que font les boutons.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { haptic } from './TVHome';
import styles from './BarreBulles.module.css';

type Action = { libelle: string; icone: ReactNode; onClick: () => void; disabled?: boolean };

type Props = {
    gauche: Action;
    droite: Action;
    /** Interrupteur corbeille, au milieu. */
    vider: {
        libelle: string;
        /** Combien d'éléments vont partir (0 : le rond esquisse le geste et recule). */
        nb: number;
        onVider: () => void;
        onRien?: () => void;
    };
};

const TRAIT = {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2,
    strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
} as const;

export const ICONE_PLUS = <svg {...TRAIT}><path d="M12 5v14M5 12h14" /></svg>;
export const ICONE_CALENDRIER = (
    <svg {...TRAIT}><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
);
export const ICONE_ETOILES = (
    <svg {...TRAIT}>
        <path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z" />
        <path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z" />
    </svg>
);
export const ICONE_PANIER = (
    <svg {...TRAIT}>
        <path d="M3 4h2.2l2.1 10.2a1.5 1.5 0 0 0 1.5 1.2h8.2a1.5 1.5 0 0 0 1.5-1.1L20 8H6.2" />
        <circle cx="9.5" cy="19.5" r="1.3" /><circle cx="17" cy="19.5" r="1.3" />
    </svg>
);

/** Éclats à l'arrivée du rond : angle, distance, couleur, taille. */
const ECLATS: [number, number, string, number][] = [
    [-100, 40, '#ffd08e', 6], [-62, 46, '#ff6b57', 5], [-28, 38, '#b8d66d', 6], [8, 42, '#fff2dc', 4],
    [44, 36, '#ffb66e', 6], [96, 34, '#ff6b57', 4], [150, 38, '#b8d66d', 5], [-140, 44, '#fff2dc', 5],
];

/* Tempo (ms) : le rond arrive et la liste part à ARRIVEE ; il repart à RETOUR. */
const ARRIVEE = 460;
const RETOUR = 1300;
const FIN = 1700;

export default function BarreBulles({ gauche, droite, vider }: Props) {
    const [phase, setPhase] = useState<'repos' | 'vide' | 'retour' | 'rien'>('repos');
    const [parti, setParti] = useState(0);              // le nombre avalé, figé pendant l'animation
    const minuteurs = useRef<number[]>([]);
    const viderCourant = useRef(vider.onVider);         // toujours la dernière version
    viderCourant.current = vider.onVider;
    useEffect(() => () => minuteurs.current.forEach(clearTimeout), []);

    const glisser = () => {
        if (phase !== 'repos') return;
        haptic(8);
        if (!vider.nb) {
            setPhase('rien');
            vider.onRien?.();
            minuteurs.current = [window.setTimeout(() => setPhase('repos'), 450)];
            return;
        }
        setParti(vider.nb);
        setPhase('vide');
        minuteurs.current = [
            window.setTimeout(() => viderCourant.current(), ARRIVEE),
            window.setTimeout(() => setPhase('retour'), RETOUR),
            window.setTimeout(() => setPhase('repos'), FIN),
        ];
    };

    const nombre = phase === 'vide' ? parti : phase === 'retour' ? 0 : vider.nb;
    return (
        <div className={styles.barre} data-barre-bulles>
            <button className={styles.bulle} aria-label={gauche.libelle} title={gauche.libelle} onClick={gauche.onClick} disabled={gauche.disabled}>
                {gauche.icone}
            </button>
            <button
                className={`${styles.inter} ${!vider.nb && phase === 'repos' ? styles.eteint : ''} ${phase === 'vide' ? styles.vide : ''} ${phase === 'rien' ? styles.rien : ''}`}
                role="switch"
                aria-checked={phase === 'vide'}
                aria-label={vider.libelle}
                title={vider.libelle}
                onClick={glisser}
            >
                <span className={styles.piste} aria-hidden><span className={styles.trainee} /></span>
                {nombre > 0 && <span className={styles.nombre} aria-hidden>{nombre}</span>}
                <span className={styles.onde} aria-hidden />
                {phase === 'vide' && ECLATS.map(([a, d, c, t], i) => (
                    <i key={i} aria-hidden className={styles.eclat}
                        style={{ '--a': `${a}deg`, '--d': `${d}px`, background: c, width: t, height: t } as CSSProperties} />
                ))}
                <span className={styles.rond} aria-hidden>
                    <svg {...TRAIT} className={styles.corbeille}>
                        <path d="M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
                        <path className={styles.couvercle} d="M4 7h16M9 7V4h6v3" />
                    </svg>
                    <svg {...TRAIT} strokeWidth={2.8} className={styles.coche}><path pathLength={1} d="M5.5 12.5 10 17l8.5-9.5" /></svg>
                </span>
            </button>
            <button className={`${styles.bulle} ${styles.claire}`} aria-label={droite.libelle} title={droite.libelle} onClick={droite.onClick} disabled={droite.disabled}>
                {droite.icone}
            </button>
        </div>
    );
}
