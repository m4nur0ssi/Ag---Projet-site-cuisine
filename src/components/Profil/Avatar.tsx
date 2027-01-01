'use client';
import styles from './Profil.module.css';
import { estPhoto } from '@/mobile/lib/profil';

/**
 * Un avatar rond : photo, sinon emoji, sinon initiale. `valeur` est ce qui est
 * copié dans un envoi (adresse de photo ou emoji), `photoGoogle` le repli.
 */
export default function Avatar({ valeur, photoGoogle, initiale, taille = 40 }: {
    valeur?: string | null;
    photoGoogle?: string | null;
    initiale?: string;
    taille?: number;
}) {
    const photo = estPhoto(valeur) ? valeur : (!valeur && photoGoogle ? photoGoogle : null);
    const emoji = valeur && !estPhoto(valeur) ? valeur : null;
    return (
        <span className={styles.avatar} style={{ width: taille, height: taille, fontSize: taille * 0.55 }} aria-hidden>
            {photo ? <img src={photo} alt="" referrerPolicy="no-referrer" /> : emoji || (initiale || '?').slice(0, 1).toUpperCase()}
        </span>
    );
}
