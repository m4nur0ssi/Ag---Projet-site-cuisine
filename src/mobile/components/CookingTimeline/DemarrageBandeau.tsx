'use client';
/**
 * La veille du déroulé démarré — SANS rien afficher. Le bandeau flottant a
 * disparu : les étapes (prochaine étape, OK, « dans 5 / 10 min ») vivent dans la
 * tuile du déroulé, à la place du réglage de l'heure (voir CookingTimeline).
 * Ici ne reste que ce qui doit marcher même tuile fermée : prévenir à l'heure de
 * chaque étape, garder l'écran allumé, ranger quand tout est fait.
 *
 * Monté par le planificateur (l'état, lui, survit dans le stockage de l'appareil).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TimelineInput } from '@/lib/cooking-timeline';
import {
    useDemarrage, etapesDeroule, minutesMaintenant, horloge, arreter, notifier, consigneEtape,
} from '@/lib/demarrage';

export default function DemarrageBandeau({ items }: { items: TimelineInput[] }) {
    const etat = useDemarrage();
    const [now, setNow] = useState(() => minutesMaintenant());
    const dejaAnnonce = useRef<string | null>(null);

    // L'horloge bat toutes les 10 s tant que le déroulé est lancé, et se recale
    // au retour dans l'app (un téléphone en veille fige les minuteurs).
    useEffect(() => {
        if (!etat) return;
        const tick = () => setNow(minutesMaintenant());
        tick();
        const id = setInterval(tick, 10_000);
        document.addEventListener('visibilitychange', tick);
        return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
    }, [!!etat]); // eslint-disable-line react-hooks/exhaustive-deps

    // L'écran reste allumé : on cuisine les mains pleines, pas question de le déverrouiller.
    useEffect(() => {
        if (!etat) return;
        let verrou: { release: () => Promise<void> } | null = null;
        const prendre = async () => {
            try { verrou = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') || null; } catch { /* refusé */ }
        };
        void prendre();
        const retour = () => { if (document.visibilityState === 'visible') void prendre(); };
        document.addEventListener('visibilitychange', retour);
        return () => { document.removeEventListener('visibilitychange', retour); void verrou?.release(); };
    }, [!!etat]); // eslint-disable-line react-hooks/exhaustive-deps

    const etapes = useMemo(() => (etat ? etapesDeroule(items, etat.serve) : []), [items, etat?.serve]); // eslint-disable-line react-hooks/exhaustive-deps
    const prochaine = etat ? etapes.find((e) => !etat.faits.includes(e.id)) : undefined;
    const prevue = prochaine && etat ? prochaine.t + etat.decalage : 0;
    const arrive = !!prochaine && now >= prevue;

    // Une seule annonce par étape, au moment où son heure arrive.
    useEffect(() => {
        const cle = prochaine ? `${prochaine.id}:${Math.round(etat?.decalage || 0)}` : '';
        if (!prochaine || !arrive || dejaAnnonce.current === cle) return;
        dejaAnnonce.current = cle;
        void notifier(`Jour J · ${horloge(prevue)}`, consigneEtape(prochaine));
    }, [prochaine?.id, arrive, etat?.decalage]); // eslint-disable-line react-hooks/exhaustive-deps

    // Plus d'étape : tout est fait, on range.
    useEffect(() => { if (etat && etapes.length && !prochaine) arreter(); }, [etat, etapes.length, prochaine]);

    return null;
}
