'use client';
/**
 * Déroulé de préparation « Apple TV+ » : diagramme de Gantt (une ligne par plat,
 * plus la ligne « Toi ») + déroulé chronologique. Le cuisinier ne fait qu'une
 * chose active à la fois ; le passif (four/frigo) tourne en fond. Utilisé par le
 * planificateur (Jour J : menu complet ; Semaine : un repas).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { buildCookingTimeline, fmtClock, type TimelineInput } from '@/lib/cooking-timeline';
import {
    useDemarrage, demarrer, arreter, ecrireDemarrage, etapesDeroule, minutesMaintenant, horloge, consigneEtape,
} from '@/lib/demarrage';
import styles from './CookingTimeline.module.css';

const COLORS = ['#30D158', '#FF6B4A', '#BF5AF2', '#0A84FF', '#FFC24B', '#FF3B6B'];

/*
 * Chaque service a sa couleur, la même que sur les cartes du menu : l'œil
 * retrouve « le dessert » dans la liste sans lire le mot.
 */
const COURSE_CLASS: Record<string, string> = {
    'Apéritif': styles.cApero, 'Apéritifs': styles.cApero,
    'Entrée': styles.cEntree, 'Entrées': styles.cEntree,
    'Plat': styles.cPlat, 'Plats': styles.cPlat,
    'Accompagnement': styles.cAccomp,
    'Dessert': styles.cDessert, 'Desserts': styles.cDessert,
    'Pâtisserie': styles.cPatisserie, 'Patisserie': styles.cPatisserie,
};
const classeService = (label: string) => COURSE_CLASS[label] || styles.cPlat;

/*
 * Les pictogrammes du déroulé : la chaleur pour le four, le flocon pour le
 * frais, le couteau pour ce qu'on fait de ses mains. Dessinés au trait, jamais
 * en émoji — un émoji change de tête d'un téléphone à l'autre.
 */
const IcoPrepa = () => (
    // La toque : ce moment-là demande TES mains.
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M7 15.5h10v3.2a1.3 1.3 0 0 1-1.3 1.3H8.3A1.3 1.3 0 0 1 7 18.7z" />
        <path d="M7.4 15.5A3.9 3.9 0 0 1 6.6 7.8a3.6 3.6 0 0 1 3.5-2.9c.8 0 1.5.25 2.1.7a3.5 3.5 0 0 1 5.3 2.3 3.9 3.9 0 0 1-.9 7.6" />
    </svg>
);
const IcoFour = () => (
    // La flamme, pleine : la chaleur se lit d'un coup d'œil à 15 px.
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden>
        <path d="M12.8 2c.3 2.4-.6 4-1.8 5.4-1.3 1.5-2.7 2.8-2.7 5.2a5.7 5.7 0 0 0 11.4 0c0-2.6-1.3-4.4-2.8-6 .2 1.4-.2 2.5-1 3.1.3-2.9-1-5.3-3.1-7.7z" />
        <path d="M9.6 14.6c-.7.8-1.1 1.7-1.1 2.8a3.5 3.5 0 0 0 7 0c0-1.5-.9-2.4-1.8-3.3.1 1.2-.4 2-1.2 2.4.2-1.6-1.2-2.6-2.9-1.9z" opacity="0.55" />
    </svg>
);
const IcoFrais = () => (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 2.8v18.4M4 7.4l16 9.2M20 7.4L4 16.6" />
        <path d="M9.4 4.6L12 7l2.6-2.4M9.4 19.4L12 17l2.6 2.4" />
    </svg>
);
const IcoRepos = () => (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.4V12l3 1.8" />
    </svg>
);
const IcoService = () => (
    // Les couverts, pas une cloche : à 15 px, une cloche se confond avec la toque.
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M7.4 3v5.4a2.3 2.3 0 0 0 2.3 2.3 2.3 2.3 0 0 0 2.3-2.3V3" />
        <path d="M9.7 10.7V21M9.7 3v5" />
        <path d="M17.4 3c-1.5 1.2-2.2 2.8-2.2 4.6 0 1.6.8 2.6 2.2 2.9V21" />
    </svg>
);

/** Le pictogramme d'une attente, deviné sur son intitulé (« Au four », « Au frais »…). */
function IcoPassif({ label }: { label: string }) {
    const l = label.toLowerCase();
    if (/frais|frigo|froid/.test(l)) return <IcoFrais />;
    if (/repos|lever|pousser|marin/.test(l)) return <IcoRepos />;
    return <IcoFour />;
}

export default function CookingTimeline({ items, defaultServe = 20 * 60, onOpenRecipe }: {
    items: TimelineInput[];
    defaultServe?: number;
    /** Toucher une étape ouvre la fiche de sa recette ; la fermer ramène ici. */
    onOpenRecipe?: (key: string) => void;
}) {
    const demarre = useDemarrage();
    const [serveLibre, setServe] = useState(defaultServe);
    // Déroulé lancé : l'heure de service est celle qu'on a démarrée, et elle ne se règle plus.
    const serve = demarre ? demarre.serve : serveLibre;
    const decalage = demarre?.decalage || 0;
    const res = useMemo(() => buildCookingTimeline(items, serve), [items, serve]);

    // Déroulé lancé : l'horloge bat pour savoir si la prochaine étape est arrivée.
    const [now, setNow] = useState(() => minutesMaintenant());
    useEffect(() => {
        if (!demarre) return;
        const tick = () => setNow(minutesMaintenant());
        tick();
        const id = setInterval(tick, 10_000);
        document.addEventListener('visibilitychange', tick);
        return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
    }, [!!demarre]); // eslint-disable-line react-hooks/exhaustive-deps
    const etapes = useMemo(() => (demarre ? etapesDeroule(items, demarre.serve) : []), [items, demarre?.serve]); // eslint-disable-line react-hooks/exhaustive-deps
    const prochaine = demarre ? etapes.find((e) => !demarre.faits.includes(e.id)) : undefined;
    const prevue = prochaine && demarre ? prochaine.t + demarre.decalage : 0;
    const arrive = !!prochaine && now >= prevue;

    // « OK, c'est fait » : l'étape se barre d'abord (gauche → droite, vite), PUIS on
    // l'enregistre — elle monte alors et disparaît, la suivante prend sa place.
    const [barree, setBarree] = useState<string | null>(null);
    const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (minuteur.current) clearTimeout(minuteur.current); }, []);
    const cocher = () => {
        if (!demarre || !prochaine || barree) return;
        setBarree(prochaine.id);
        const retard = Math.max(0, now - prevue);
        const etat = demarre; const etape = prochaine;
        minuteur.current = setTimeout(() => {
            ecrireDemarrage({ ...etat, decalage: retard >= 1 ? etat.decalage + retard : etat.decalage, faits: [...etat.faits, etape.id] });
            setBarree(null);
            if (etape.kind === 'serve') window.dispatchEvent(new CustomEvent('magic-toast-notify', { detail: 'Bon appétit ! 🍽️' }));
        }, 1050);
    };

    if (!items.length) {
        return <p className={styles.empty}>Ajoute au moins un plat au menu pour voir le déroulé.</p>;
    }

    const { tasks, start, span, activeTotal, naiveTotal } = res;
    const pct = (t: number) => ((t - start) / Math.max(1, span)) * 100;
    const color = (k: string) => COLORS[items.findIndex((i) => i.key === k) % COLORS.length];

    // Ticks toutes les 15 min.
    const ticks: number[] = [];
    for (let t = Math.ceil(start / 15) * 15; t <= serve; t += 15) ticks.push(t);

    // Déroulé chronologique : chaque geste actif + chaque mise en passif + service.
    type Ev = { t: number; kind: 'act' | 'pass' | 'serve'; x: typeof tasks[number] | null };
    const events: Ev[] = [];
    tasks.forEach((x) => {
        events.push({ t: x.activeStart, kind: 'act', x });
        if (x.passive > 0) events.push({ t: x.passiveStart, kind: 'pass', x });
    });
    events.push({ t: serve, kind: 'serve', x: null });
    events.sort((a, b) => a.t - b.t);

    return (
        <div className={styles.wrap}>
            {demarre && prochaine ? (
                /* Déroulé lancé : la prochaine étape prend la place du réglage de l'heure. */
                <div className={`${styles.controls} ${styles.suivi} ${arrive ? styles.suiviArrive : ''}`} role="status" aria-live="polite">
                    <div className={styles.suiviTete}>
                        <span className={styles.serveVal}>{horloge(prevue)}</span>
                        <span className={styles.suiviStatut}>
                            {arrive ? 'C’est l’heure' : `Prochaine étape · dans ${Math.max(0, Math.ceil(prevue - now))} min`}
                        </span>
                    </div>
                    {/* La consigne change avec l'étape : l'ancienne part vers le haut, la nouvelle monte d'en bas. */}
                    <AnimatePresence mode="wait" initial={false}>
                        <motion.div
                            key={prochaine.id}
                            className={`${styles.suiviTexte} ${barree === prochaine.id ? styles.barree : ''}`}
                            initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -14 }}
                            transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
                        >
                            <span className={styles.barreTexte}>{consigneEtape(prochaine)}</span>
                        </motion.div>
                    </AnimatePresence>
                    <div className={styles.suiviInfos}>
                        Service {horloge(demarre.serve + decalage)} · {etapes.filter((e) => !demarre.faits.includes(e.id)).length} étape{etapes.filter((e) => !demarre.faits.includes(e.id)).length > 1 ? 's' : ''} restantes
                    </div>
                    <div className={styles.suiviActions}>
                        <button className={styles.btnPlein} onClick={cocher} disabled={!!barree}>OK, c’est fait</button>
                        {[5, 10].map((m) => (
                            <button key={m} className={styles.btnTeinte}
                                disabled={!!barree}
                                onClick={() => ecrireDemarrage({ ...demarre, decalage: Math.max(demarre.decalage, now + m - prochaine.t) })}>
                                Dans {m} min
                            </button>
                        ))}
                    </div>
                    <button className={`${styles.btnTeinte} ${styles.suiviArreter}`} onClick={arreter}>
                        Arrêter{decalage >= 1 ? ` · +${Math.round(decalage)} min` : ''}
                    </button>
                </div>
            ) : (
            <div className={styles.controls}>
                <div className={styles.serveBlock}>
                    <span className={styles.serveLbl}>Service</span>
                    <span className={styles.serveVal}>{fmtClock(serve)}</span>
                </div>
                <input
                    className={styles.range}
                    type="range" min={11 * 60} max={23 * 60} step={5}
                    value={serve} onChange={(e) => setServe(+e.target.value)}
                    aria-label="Heure de service"
                />
                <div className={styles.startPill}>
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none"><path d="M12 3c1.4 2.8.6 4.6-.9 6.1C9.4 10.8 8.5 12 8.5 14a3.5 3.5 0 0 0 7 0c0-1.2-.5-2.1-1-2.9 1.6.4 2.3 2 2.3 3.5A4.8 4.8 0 0 1 12 19.5 4.8 4.8 0 0 1 7 14.6c0-2.9 2-4.4 3.4-6.1C11.5 7 12 5.6 12 3z" fill="currentColor" /></svg>
                    Départ {fmtClock(start)}
                </div>
                <button className={styles.btnPlein} onClick={() => demarrer(items, serve)}>
                    Démarrer
                </button>
                <p className={styles.demarrerAide}>
                    Démarre : à chaque étape, une notification te dit quoi faire. Tu réponds « OK » ou « dans 10 min »
                    si tu as du retard — tous les horaires se mettent à jour.
                </p>
            </div>
            )}

            <div className={styles.legend}>
                <span><i className={styles.swActive} /> Toi, actif</span>
                <span><i className={styles.swPassive} /> Four · frigo · repos</span>
            </div>

            <div className={styles.chart}>
                <div className={styles.axis}>
                    {ticks.map((t) => (
                        <span key={t} className={styles.tick} style={{ left: `${pct(t)}%` }}>{fmtClock(t)}</span>
                    ))}
                </div>

                {/* Ligne « Toi » : les phases actives, jamais superposées. */}
                <div className={styles.lane}>
                    <div className={styles.name}>Toi</div>
                    <div className={styles.track}>
                        {tasks.map((x) => (
                            <div key={x.key} className={styles.youBlk}
                                style={{ left: `${pct(x.activeStart)}%`, width: `${(x.active / span) * 100}%` }}>
                                {x.label}
                            </div>
                        ))}
                    </div>
                </div>

                {/* Une ligne par plat : actif plein + passif hachuré. */}
                {tasks.map((x) => {
                    const c = color(x.key);
                    return (
                        <div className={styles.lane} key={x.key}>
                            <div className={styles.name}><i className={styles.dot} style={{ background: c }} />{x.label}</div>
                            <div className={styles.track}>
                                <div className={styles.blk}
                                    style={{ left: `${pct(x.activeStart)}%`, width: `${(x.active / span) * 100}%`, background: c, color: '#0d0b10' }}>
                                    {x.activeLabel || 'Prépa'} <small>{x.active}′</small>
                                </div>
                                {x.passive > 0 && (
                                    <div className={styles.blkPassive}
                                        style={{ left: `${pct(x.passiveStart)}%`, width: `${(x.passive / span) * 100}%`, background: `repeating-linear-gradient(45deg, ${c}88 0 6px, ${c}22 6px 12px)` }}>
                                        {x.passiveLabel || 'Cuisson'} <small>{x.passive}′</small>
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>

            <div className={styles.gain}>
                <b>{span} min</b> de la 1re prépa au service — dont <b>{activeTotal} min</b> de travail réel.
                Le reste ({naiveTotal - activeTotal} min de four/frigo) sert à préparer les autres plats.
            </div>

            <ol className={styles.steps}>
                <AnimatePresence initial={false}>
                {events.map((e, i) => {
                    const id = e.kind === 'serve' ? 'serve' : `${e.x!.key}:${e.kind}`;
                    const fait = !!demarre?.faits.includes(id);
                    // Étape non faite : l'heure suit le retard accumulé.
                    const t = demarre && !fait ? e.t + decalage : e.t;
                    const ouvre = !!(onOpenRecipe && e.x);
                    // Déroulé lancé : une étape faite a quitté la liste (elle s'est barrée, puis elle est montée).
                    if (fait) return null;
                    return (
                        <motion.li
                            key={id}
                            /* Pas de `layout` : les étapes du dessous remontent d'elles-mêmes
                               pendant que celle-ci se replie. Les deux ensemble se
                               contrariaient — c'était le tremblement. */
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0, height: 'auto', marginBottom: 10 }}
                            exit={{ opacity: 0, y: -18, height: 0, paddingTop: 0, paddingBottom: 0, marginBottom: 0 }}
                            transition={{ duration: 0.8, ease: [0.32, 0.72, 0, 1] }}
                            style={{ overflow: 'hidden' }}
                            className={`${styles.step} ${barree === id ? styles.barree : ''} ${ouvre ? styles.stepLien : ''}`}
                            {...(ouvre ? {
                                role: 'button' as const,
                                tabIndex: 0,
                                onClick: () => onOpenRecipe!(e.x!.key),
                                onKeyDown: (ev: React.KeyboardEvent) => {
                                    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onOpenRecipe!(e.x!.key); }
                                },
                                'aria-label': `Voir la recette ${e.x!.title}`,
                            } : {})}
                        >
                            <span className={styles.stepT}>{fmtClock(t)}</span>
                            {/* Entre l'heure et la consigne : ce que la minute demande —
                                les mains, le four, le frais, ou le service. */}
                            <span className={`${styles.stepIco} ${e.kind === 'act' ? styles.icoAct : e.kind === 'serve' ? styles.icoServe : styles.icoPass}`}>
                                {e.kind === 'act' && <IcoPrepa />}
                                {e.kind === 'pass' && e.x && <IcoPassif label={e.x.passiveLabel || 'Cuisson'} />}
                                {e.kind === 'serve' && <IcoService />}
                            </span>
                            <span className={`${styles.stepD}`}>
                              <span className={styles.barreTexte}>
                                {e.kind === 'act' && e.x && <>Prépare <b>{e.x.label.toLowerCase()}</b> — <span className={`${styles.stepPlat} ${classeService(e.x.label)}`}>{e.x.title}</span></>}
                                {e.kind === 'pass' && e.x && <>Lance <b>{(e.x.passiveLabel || 'la cuisson').toLowerCase()}</b> de <span className={`${styles.stepPlat} ${classeService(e.x.label)}`}>{e.x.title}</span> — {e.x.passive} min sans toi</>}
                                {e.kind === 'serve' && <b>Service — tout est prêt</b>}
                              </span>
                            </span>
                            {ouvre ? <span className={styles.stepChevron} aria-hidden>›</span> : null}
                        </motion.li>
                    );
                })}
                </AnimatePresence>
            </ol>
        </div>
    );
}
