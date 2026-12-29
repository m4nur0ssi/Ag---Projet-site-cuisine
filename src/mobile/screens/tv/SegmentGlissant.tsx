'use client';

/**
 * SegmentGlissant — un contrôle segmenté qu'on choisit du doigt, en glissant.
 *
 * Le toucher simple marche comme avant (un bouton après l'autre). En plus, on peut poser le
 * doigt sur la rangée et le faire glisser : l'onglet sous le doigt est choisi au passage, et
 * une pastille — blanche au repos, DORÉE pendant le geste, avec sa lueur — le suit en glissant
 * d'un onglet à l'autre. Un léger retour haptique marque chaque changement.
 */

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import styles from './tv.module.css';

export interface SegmentItem {
    key: string;
    label: ReactNode;
    active: boolean;
    /** `viaGlisse` : choisi en glissant (ne doit ni basculer ni ouvrir le clavier). */
    onSelect: (viaGlisse: boolean) => void;
}

const haptic = (ms = 6) => { try { navigator.vibrate?.(ms); } catch { /* noop */ } };
const SEUIL = 8; // px de glissement horizontal avant que ce soit un geste et non un toucher

export default function SegmentGlissant({ items }: { items: SegmentItem[] }) {
    const racine = useRef<HTMLDivElement>(null);
    const [pastille, setPastille] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
    const [pret, setPret] = useState(false);       // pas de glissement au tout premier affichage
    const [glisse, setGlisse] = useState(false);
    const [survol, setSurvol] = useState<number | null>(null);
    const etat = useRef({ appuye: false, x0: 0, bouge: false, dernier: -1, avale: false });

    const actif = items.findIndex((i) => i.active);
    const cible = survol ?? actif;

    const mesurer = useCallback(() => {
        const bouton = racine.current?.querySelectorAll<HTMLElement>('[data-seg]')[cible];
        if (!bouton) { setPastille(null); return; }
        setPastille({ x: bouton.offsetLeft, y: bouton.offsetTop, w: bouton.offsetWidth, h: bouton.offsetHeight });
    }, [cible]);

    useLayoutEffect(() => {
        mesurer();
        window.addEventListener('resize', mesurer);
        return () => window.removeEventListener('resize', mesurer);
    }, [mesurer, items.length]);

    useLayoutEffect(() => {
        const t = requestAnimationFrame(() => setPret(true));
        return () => cancelAnimationFrame(t);
    }, []);

    // Onglet le plus proche du doigt, sur l'axe horizontal : le doigt peut sortir de la rangée
    // par le haut ou le bas sans « perdre » le geste.
    const indexSous = (x: number): number => {
        const boutons = Array.from(racine.current?.querySelectorAll<HTMLElement>('[data-seg]') ?? []);
        let meilleur = 0, ecart = Infinity;
        boutons.forEach((b, i) => {
            const r = b.getBoundingClientRect();
            const d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
            if (d < ecart) { ecart = d; meilleur = i; }
        });
        return meilleur;
    };

    const fin = () => {
        const e = etat.current;
        if (e.bouge) { e.avale = true; window.setTimeout(() => { e.avale = false; }, 400); }
        e.appuye = false; e.bouge = false; e.dernier = -1;
        setGlisse(false); setSurvol(null);
    };

    return (
        <div
            ref={racine}
            className={`${styles.spSegment} ${styles.spGlisse}`}
            data-glisse={glisse ? 'oui' : undefined}
            // Empêche la rangée d'entraîner la fermeture de la carte (glisser l'en-tête vers le bas).
            onPointerDown={(e) => {
                e.stopPropagation();
                const s = etat.current;
                s.appuye = true; s.x0 = e.clientX; s.bouge = false; s.dernier = actif;
            }}
            onPointerMove={(e) => {
                const s = etat.current;
                if (!s.appuye) return;
                if (!s.bouge) {
                    if (Math.abs(e.clientX - s.x0) < SEUIL) return;
                    s.bouge = true; setGlisse(true);
                }
                const i = indexSous(e.clientX);
                setSurvol(i);
                if (i !== s.dernier) {
                    s.dernier = i;
                    haptic();
                    items[i]?.onSelect(true);
                }
            }}
            onPointerUp={fin}
            onPointerCancel={fin}
            // Le « clic » qui suit la fin d'un glissement ne doit pas rebasculer l'onglet.
            onClickCapture={(e) => {
                if (etat.current.avale) { e.preventDefault(); e.stopPropagation(); etat.current.avale = false; }
            }}
        >
            {pastille && (
                <span
                    aria-hidden
                    className={`${styles.spGlissePastille} ${pret ? styles.spGlissePret : ''}`}
                    style={{ transform: `translate(${pastille.x}px, ${pastille.y}px)`, width: pastille.w, height: pastille.h }}
                />
            )}
            {items.map((it, i) => (
                <button
                    key={it.key}
                    type="button"
                    data-seg
                    data-on={cible === i ? 'oui' : undefined}
                    className={`${styles.spSeg} ${it.active ? styles.spSegOn : ''}`}
                    onClick={() => it.onSelect(false)}
                >{it.label}</button>
            ))}
        </div>
    );
}
