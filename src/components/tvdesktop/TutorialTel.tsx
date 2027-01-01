'use client';
/**
 * Les scènes « téléphone » de la visite guidée.
 * =============================================
 *
 * Chaque étape rejoue, dans un écran de 390 × 540 (l'unité `--u` = 1 px de
 * téléphone, voir le CSS), un vrai écran de l'application : mêmes boutons
 * ronds, même barre du bas, mêmes cartes — avec les vraies photos du site.
 *
 * Même principe que les scènes du bureau : du CSS pur, des animations à un
 * coup décalées par `--d`, aucun état. Rejouer = remonter la scène.
 */

import type { CSSProperties, ReactNode } from 'react';
import type { Art } from '@/lib/tutoriel';
import styles from './TutorialTel.module.css';

export type Photo = { id: string; title: string; image: string; category: string; minutes: number };
/** `cat` : une vraie recette de telle catégorie (de préférence dont le titre colle à `re`), pour que « Entrée » montre une entrée. */
export type Ctx = { photos: Photo[]; cat: (categorie: string, re?: RegExp) => Photo | undefined };

const CATEGORIES: Record<string, string> = {
    aperitifs: 'Apéritifs', entrees: 'Entrées', plats: 'Plats', accompagnements: 'Accompagnements',
    desserts: 'Desserts', patisserie: 'Pâtisserie', rafraichissements: 'Cocktails',
};
/** Un plat de viande ou de poisson SERVI NU : sans féculent ni légume dans le titre. */
const VIANDE = /^(?!.*(pomme de terre|purée|gratin|riz|pâtes|légume|couscous|lasagne)).*(poulet|steak|entrec|b(?:œ|oe)uf|porc|agneau|canard|escalope|brochette|filet|magret|saumon)/i;
const FECULENT = /purée|pomme de terre|riz|frites|gratin|semoule|pâtes|polenta|légumes/i;
const duree = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}` : `${m || 30} min`);

const v = (o: Record<string, string | number>) => o as CSSProperties;
const d = (s: number, extra: Record<string, string | number> = {}) => v({ '--d': `${s}s`, ...extra });
const cls = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ');

/* ── Icônes : les mêmes traits que l'application ──────────────────────────── */

const ICONES: Record<string, string> = {
    home: 'M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z',
    heart: 'M12 20s-7-4.3-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.7-7 9-7 9z',
    cart: 'M3 4h2.2l2 11h10.2l2-8H6.4M9.5 20a1 1 0 1 0 0 .01M16.5 20a1 1 0 1 0 0 .01',
    cal: 'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.5 16.5L21 21',
    shuffle: 'M4 17h3.5c3 0 4-10 8-10H20m0 0l-3-3m3 3l-3 3M4 7h3.5c1.4 0 2.4 1.7 3.2 3.6M20 17h-4.5c-1.6 0-2.6-1.2-3.4-2.7M20 17l-3 3m3-3l-3-3',
    trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6',
    plus: 'M12 5v14M5 12h14',
    plane: 'M21 3L3 10.5l6.5 2.5L12 20l2.6-6.4zM9.5 13L21 3',
    camera: 'M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 10.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
    mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4',
    copy: 'M9 9h10v11H9zM5 15V4h10',
    swap: 'M4 8h13m0 0l-3-3m3 3l-3 3M20 16H7m0 0l3-3m-3 3l3 3',
    bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
    share: 'M12 4v11M8 8l4-4 4 4M5 13v6h14v-6',
    close: 'M6 6l12 12M18 6L6 18',
    back: 'M15 5l-7 7 7 7',
    sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6',
    play: 'M7 4.5v15l13-7.5z',
    flame: 'M12 3c1 3.5 5 5 5 10a5 5 0 0 1-10 0c0-2.3 1.3-3.8 2.3-5.2.5 1.4 1.4 2 2.4 2C11.3 7.8 11.3 5.5 12 3z',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0',
    trophy: 'M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3m10-4h3v1a3 3 0 0 1-3 3',
    wine: 'M8 22h8M12 15v7M5 3h14l-1 6a6 6 0 0 1-12 0z',
    video: 'M4 6.5A1.5 1.5 0 0 1 5.5 5h8A1.5 1.5 0 0 1 15 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 4 17.5zM15 10l4.2-2.6a.6.6 0 0 1 .9.5v8.2a.6.6 0 0 1-.9.5L15 14z',
    list: 'M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5zM9.5 8h5M9.5 12h5M9.5 16h3',
    pencil: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
    dots: 'M5 12h.01M12 12h.01M19 12h.01',
    chevron: 'M6 9l6 6 6-6',
};

function Ic({ n, s = 20, w = 2 }: { n: keyof typeof ICONES | string; s?: number; w?: number }) {
    return (
        <svg className={styles.ic} viewBox="0 0 24 24" width={s} height={s} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d={ICONES[n] || n} />
        </svg>
    );
}

/* ── Briques : l'écran, ses boutons, sa barre du bas ─────────────────────── */

function Img({ p, c = '', style }: { p?: Photo; c?: string; style?: CSSProperties }) {
    // eslint-disable-next-line @next/next/no-img-element
    return p ? <img className={cls(styles.img, c)} style={style} src={p.image} alt="" draggable={false} /> : <div className={cls(styles.img, c)} style={style} />;
}

type Barre = 'accueil' | 'plan' | 'liste' | 'recherche' | 'aucune';

/** La barre du bas, telle que l'application la dessine. `doree` = le bouton doré (l'action du moment). */
function BarreBas({ mode = 'accueil', badge, presse, pulse, at = 0 }: { mode?: Barre; badge?: number; presse?: 'mix' | 'caddie' | 'cal' | 'loupe'; pulse?: 'mix' | 'caddie' | 'cal' | 'loupe' | 'liste'; at?: number }) {
    if (mode === 'aucune') return null;
    const p = (k: string) => cls(presse === k && styles.presse, pulse === k && styles.pulse);
    const centre = mode === 'plan'
        ? (<>
            <span className={cls(styles.bIc, p('mix'))} style={d(at)}><Ic n="shuffle" s={21} /></span>
            <span className={styles.bIc}><Ic n="trash" s={21} /></span>
            <span className={cls(styles.bDore, p('caddie'))} style={d(at)}><Ic n="cart" s={21} /></span>
        </>)
        : mode === 'recherche'
            ? (<>
                <span className={styles.bIc}><Ic n="plus" s={22} /></span>
                <span className={styles.bIc}><Ic n="trash" s={21} /></span>
                <span className={styles.bDore}><Ic n="cal" s={21} /></span>
            </>)
            : (<>
                <span className={cls(styles.bIc, pulse === 'liste' && styles.pulse)} style={d(at)}><Ic n="heart" s={21} /></span>
                <span className={cls(styles.bIc, styles.bCaddie, mode === 'liste' && styles.bDore, p('caddie'))} style={d(at)}>
                    <Ic n="cart" s={21} />{badge ? <i className={styles.bPastille}>{badge}</i> : null}
                </span>
                <span className={cls(styles.bIc, p('cal'))} style={d(at)}><Ic n="cal" s={21} /></span>
            </>);
    return (
        <div className={styles.barre}>
            <span className={styles.bRond}><Ic n="home" s={23} /></span>
            <span className={styles.bCentre}>{centre}</span>
            <span className={cls(styles.bLoupe, p('loupe'))} style={d(at)}><Ic n="search" s={23} /></span>
        </div>
    );
}

/** Le bouton rond du menu, en haut à gauche ; `pastille` = la bulle des recettes reçues. */
function Burger({ pastille, pulse }: { pastille?: number; pulse?: boolean }) {
    return (
        <span className={cls(styles.burger, pulse && styles.pulse)}>
            <i /><i /><i />
            {pastille ? <b className={styles.burgerBulle}>{pastille}</b> : null}
        </span>
    );
}

/** L'écran : fond brun du site, bouton de menu, barre du bas. Les enfants se posent librement. */
function Ecran({ children, barre = 'accueil', burger = true, badge = 76, presse, pulse, pastille, barreAt, fond }: {
    children?: ReactNode; barre?: Barre; burger?: boolean; badge?: number; presse?: 'mix' | 'caddie' | 'cal' | 'loupe';
    pulse?: 'mix' | 'caddie' | 'cal' | 'loupe' | 'liste'; pastille?: number; barreAt?: number; fond?: string;
}) {
    return (
        <div className={styles.tel} style={fond ? { background: fond } : undefined}>
            {children}
            {burger && <Burger pastille={pastille} />}
            <BarreBas mode={barre} badge={badge} presse={presse} pulse={pulse} at={barreAt} />
        </div>
    );
}

/** Le doigt : un disque translucide qui voyage (a → b → c) puis appuie. */
function Doigt({ a, b, c, at = 0.4, appui }: { a: [number, number]; b: [number, number]; c?: [number, number]; at?: number; appui?: number }) {
    const cc = c || b;
    return (
        <>
            <i className={styles.doigt} style={v({
                '--xa': `calc(${a[0]} * var(--u))`, '--ya': `calc(${a[1]} * var(--u))`,
                '--xb': `calc(${b[0]} * var(--u))`, '--yb': `calc(${b[1]} * var(--u))`,
                '--xc': `calc(${cc[0]} * var(--u))`, '--yc': `calc(${cc[1]} * var(--u))`, '--d': `${at}s`,
            })} />
            {appui !== undefined && <i className={styles.onde} style={v({ left: `calc(${b[0]} * var(--u))`, top: `calc(${b[1]} * var(--u))`, '--d': `${appui}s` })} />}
        </>
    );
}

const Titre = ({ t, sous }: { t: string; sous?: ReactNode }) => (
    <div className={styles.entete}>
        <span className={styles.retour}><Ic n="back" s={20} /></span>
        <h3 className={styles.pageTitre}>{t}</h3>
        {sous}
    </div>
);

const Pastille = ({ t, on, at, c }: { t: string; on?: boolean; at?: number; c?: string }) => (
    <span className={cls(styles.pill, on && styles.pillOn, c)} style={at !== undefined ? d(at) : undefined}>{t}</span>
);

/** Vignette carrée d'une liste (recettes, reçues…). */
const Vignette = ({ p }: { p?: Photo }) => <span className={styles.vignette}><Img p={p} /></span>;

const ALIMENTS = ['Tomates', 'Basilic', 'Mozzarella', 'Farine', 'Citron', 'Crème'];
const TEINTES = ['#d6433b', '#4f9a3a', '#ece7dc', '#e9d8a8', '#e3c930', '#efe6d2'];

/* ── Les scènes ──────────────────────────────────────────────────────────── */

export const SCENES_TEL: Partial<Record<Art, (c: Ctx) => ReactNode>> = {

    /** L'accueil : carrousel, titre, #hashtags, cœur — on balaye, la photo suivante arrive. */
    hero: ({ photos }) => (
        <Ecran>
            <div className={styles.marque}><small>LES RECETTES</small><strong>MAGIQUES</strong></div>
            <div className={styles.carrousel}>
                <div className={cls(styles.vois, styles.voisG)}><Img p={photos[4]} /></div>
                <div className={cls(styles.vois, styles.voisD)}><Img p={photos[2]} /></div>
                <div className={styles.piste}>
                    {[0, 1].map((k) => (
                        <div key={k} className={cls(styles.heroCarte, k === 0 ? styles.heroSort : styles.heroEntre)} style={d(3.2)}><Img p={photos[k]} /></div>
                    ))}
                </div>
            </div>
            <div className={styles.heroInfo}>
                <div className={cls(styles.heroTitre, styles.heroSort)} style={d(3.2)}>{photos[0]?.title}</div>
                <div className={cls(styles.heroTitre, styles.heroEntre, styles.abs)} style={d(3.2)}>{photos[1]?.title}</div>
                {[0, 1].map((k) => (
                    <div key={k} className={cls(styles.heroMeta, k === 0 ? styles.heroSort : styles.heroEntre, k === 1 && styles.abs2)} style={d(3.2)}>
                        {CATEGORIES[photos[k]?.category] || 'Recette'} · {duree(photos[k]?.minutes || 0)}
                    </div>
                ))}
                <div className={styles.heroTags}>
                    <span className={cls(styles.tag, styles.tagTap)} style={d(5.6)}>#ITALIE</span>
                    <span className={styles.tag}>#EXPRESS</span>
                    <span className={styles.coeurRond}><Ic n="heart" s={19} /></span>
                </div>
            </div>
            <Doigt a={[300, 170]} b={[120, 170]} at={1.6} />
            <Doigt a={[120, 480]} b={[104, 388]} at={5} appui={5.6} />
        </Ecran>
    ),

    /** Les rangées : titre cliquable, cartes qui se balaient, classement. */
    rows: ({ photos }) => (
        <Ecran>
            <div className={styles.rangees}>
                {[['Les mieux notées', 0, true], ['Nouveautés', 5, false], ['Desserts', 2, false]].map(([t, s, top], r) => (
                    <div key={String(t)} className={cls(styles.rangee, styles.in)} style={d(0.1 + r * 0.25)}>
                        <div className={cls(styles.rangeeT, r === 1 && styles.rangeeTap)} style={d(4.4)}>{t} <span>›</span></div>
                        <div className={styles.rangeeFrise}>
                            <div className={cls(styles.rangeeCartes, r === 0 && styles.defile)} style={d(1.6)}>
                                {Array.from({ length: 6 }).map((_, k) => (
                                    <div key={k} className={cls(styles.carteV, top === true && styles.carteTop)}>
                                        <Img p={photos[(Number(s) + k) % photos.length]} />
                                        {top && <b>{k + 1}</b>}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                ))}
            </div>
            <Doigt a={[300, 150]} b={[90, 150]} c={[40, 150]} at={1} />
            <Doigt a={[70, 250]} b={[64, 250]} at={4} appui={4.5} />
        </Ecran>
    ),

    /** L'appui long : la carte se soulève, le menu contextuel s'ouvre. */
    press: ({ photos }) => (
        <Ecran>
            <div className={styles.rangees}>
                <div className={styles.rangee}>
                    <div className={styles.rangeeT}>Les mieux notées <span>›</span></div>
                    <div className={styles.rangeeFrise}>
                        <div className={styles.rangeeCartes}>
                            {Array.from({ length: 4 }).map((_, k) => (
                                <div key={k} className={cls(styles.carteV, styles.carteTop, k === 1 && styles.souleve)} style={k === 1 ? d(1.6) : undefined}>
                                    <Img p={photos[k]} /><b>{k + 1}</b>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
                <div className={cls(styles.rangee, styles.estompe)} style={d(1.6)}>
                    <div className={styles.rangeeT}>Nouveautés <span>›</span></div>
                    <div className={styles.rangeeFrise}><div className={styles.rangeeCartes}>{[5, 6, 7, 8].map((k) => <div key={k} className={styles.carteV}><Img p={photos[k % photos.length]} /></div>)}</div></div>
                </div>
            </div>
            <div className={cls(styles.menuCtx, styles.monte)} style={d(2.4)}>
                <div className={styles.menuTitre}>{photos[1]?.title}</div>
                {['Voir la recette', 'Ajouter aux favoris', 'À faire plus tard', 'Accéder à la catégorie', 'Partager la recette'].map((m, k) => (
                    <div key={m} className={cls(styles.menuLigne, k === 1 && styles.menuHl)} style={k === 1 ? d(5.2) : undefined}>{m}</div>
                ))}
            </div>
            <Doigt a={[250, 120]} b={[150, 168]} at={0.3} />
            <i className={styles.jauge} style={v({ left: 'calc(150 * var(--u))', top: 'calc(168 * var(--u))', '--d': '0.9s' })} />
            <Doigt a={[150, 168]} b={[150, 290]} at={4.4} appui={5.2} />
        </Ecran>
    ),

    /** La fiche : la feuille de la recette, qui défile jusqu'au bouton et au bloc prix / note. */
    card: ({ photos }) => (
        <Ecran burger={false} barre="accueil">
            <div className={styles.feuille}>
                <div className={styles.feuilleDefile} style={d(2.4)}>
                    <div className={styles.fichePhoto}><Img p={photos[2]} /><span className={styles.flammeBadge}><Ic n="flame" s={15} /></span></div>
                    <div className={styles.ficheTags}><Pastille t="#PLATS" /><Pastille t="#C'EST L'HIVER" /></div>
                    <div className={styles.ficheLigne}>
                        <span className={styles.coeurRond}><Ic n="heart" s={18} /></span>
                        <span className={styles.vegPill}>VÉGÉTARIEN</span>
                        <span className={styles.coeurRond}><Ic n="share" s={17} /></span>
                    </div>
                    <div className={styles.ficheTitre}>{photos[2]?.title}</div>
                    <p className={styles.ficheDesc}>Une recette gourmande, prête en quelques étapes, à servir bien chaude.</p>
                    <div className={styles.lancer}><Ic n="play" s={15} /> Lancer la préparation</div>
                    <div className={styles.planifier}><Ic n="cal" s={15} /> Planifier</div>
                    <div className={styles.trio}>{[['PRÉPARATION', '8 min'], ['CUISSON', '—'], ['DIFFICULTÉ', '●○○']].map(([a, b]) => <div key={a}><small>{a}</small><b>{b}</b></div>)}</div>
                    <div className={styles.blocNote}>
                        <div><span>Prix moyen</span><b>23 – 43 €</b></div>
                        <div><span>Votre note : —/5</span><b className={styles.etoilesMini}>★★★★★</b></div>
                    </div>
                </div>
            </div>
            <span className={styles.croix}><Ic n="close" s={19} /></span>
            <Doigt a={[200, 400]} b={[200, 250]} c={[200, 200]} at={1.4} />
        </Ecran>
    ),

    /** La flamme : trois recettes, trois scores ; celle du milieu est allumée au toucher. */
    flame: ({ photos }) => (
        <Ecran burger={false}>
            <div className={styles.flammes}>
                {[[9, 'Correcte'], [41, 'Très bonne'], [248, 'Exceptionnelle']].map(([n, t], k) => (
                    <div key={String(t)} className={cls(styles.flCarte, styles.in)} style={d(0.2 + k * 0.3)}>
                        <div className={styles.flPhoto}>
                            <Img p={photos[k + 1]} />
                            <span className={cls(styles.flBadge, k === 1 && styles.flAlume)} style={k === 1 ? d(3) : undefined}>
                                <Ic n="flame" s={13} />
                                {k === 1 ? <em className={styles.nF}><i>41</i><i>42</i></em> : <em className={styles.nF}><i style={{ opacity: 1, animation: 'none' }}>{n}</i></em>}
                            </span>
                        </div>
                        <div className={cls(styles.verdict, k === 2 && styles.verdictTop)} style={d(3.8)}>{k === 2 ? '★ ' : ''}{t}</div>
                    </div>
                ))}
            </div>
            <div className={cls(styles.legende, styles.in)} style={d(4.6)}>plus le chiffre est haut, plus la recette est exceptionnelle</div>
            <Doigt a={[300, 330]} b={[200, 186]} at={1.2} appui={3} />
        </Ecran>
    ),

    /** La note : on glisse le doigt sur les étoiles, la moyenne s'affiche. */
    stars: () => (
        <Ecran burger={false}>
            <div className={cls(styles.blocLarge, styles.in)} style={d(0.2)}>
                <div className={styles.ligne}><span>Prix moyen</span><b>23 – 43 €</b></div>
                <div className={styles.ligne}>
                    <span>Votre note : <span className={styles.pileTxt}><em className={styles.note0}>—</em><em className={styles.note1}>4,3</em></span>/5</span>
                    <span className={styles.etoilesRang}>
                        <i className={styles.moins}>−</i>
                        <span className={styles.etoilesG}>
                            <span className={styles.etoilesFond}>★★★★★</span>
                            <span className={styles.etoilesPlein} style={d(1.6)}>★★★★★</span>
                        </span>
                        <i className={styles.moins}>+</i>
                    </span>
                </div>
                <div className={styles.ligne}><span>Calories</span><b>776 kcal<small>/pers.</small></b></div>
            </div>
            <div className={cls(styles.legende, styles.in)} style={d(4.4)}>la fiche affiche la moyenne et le nombre de votants (12)</div>
            <Doigt a={[150, 250]} b={[175, 222]} c={[262, 222]} at={1} appui={1.3} />
        </Ecran>
    ),

    /** Le vin de la cave : la pastille « Ma cave », la feuille, la confirmation. */
    winepick: ({ photos }) => (
        <Ecran burger={false}>
            <div className={styles.winFond}>
                <div className={styles.winPhoto}><Img p={photos[2]} /></div>
                <div className={styles.winTitre}>{photos[2]?.title}</div>
                <span className={cls(styles.pilCave, styles.presseIci)} style={d(1.6)}><Ic n="wine" s={15} /> Ma cave</span>
            </div>
            <div className={cls(styles.winFeuille, styles.monte)} style={d(2.2)}>
                <strong>Dans ta cave, avec ce plat</strong>
                {[['Chianti Classico', 'Rouge · 2019', '#7b1e2b', 3], ['Sancerre', 'Blanc · 2022', '#e6d27a', 2], ['Rosé de Provence', 'Rosé · 2023', '#e08a97', 1]].map(([n, m, col, q], k) => (
                    <div key={String(n)} className={cls(styles.winLigne, k === 0 && styles.winChoix, styles.in)} style={d(2.8 + k * 0.25)}>
                        <i style={{ background: String(col) }} /><span><b>{n}</b><small>{m}</small></span><em>× {q}</em>
                    </div>
                ))}
            </div>
            <div className={cls(styles.confirme, styles.pop)} style={d(5.4)}>
                <b>Retirer de ma cave ?</b>
                <div><span>Non</span><span className={styles.oui}>Oui</span></div>
            </div>
            <div className={cls(styles.toast, styles.in)} style={d(7.4)}>Bouteille ouverte · il en reste 2</div>
            <Doigt a={[300, 330]} b={[180, 178]} c={[200, 180]} at={0.6} appui={1.6} />
            <Doigt a={[200, 400]} b={[235, 338]} at={4.4} appui={4.9} />
            <Doigt a={[235, 338]} b={[268, 296]} at={5.7} appui={6.6} />
        </Ecran>
    ),

    /** Le mode cuisine : une étape en grand, le minuteur qui tourne. */
    cook: ({ photos }) => (
        <Ecran burger={false} barre="aucune">
            <div className={styles.cuisine}>
                <div className={styles.cuisineTete}>
                    <span className={styles.croixPetite}><Ic n="close" s={15} /></span>
                    <Vignette p={photos[3]} />
                    <span className={styles.cuisineNom}>{photos[3]?.title}</span>
                    <b>Étape <span className={styles.pileTxt}><em className={styles.cycle1}>1</em><em className={styles.cycle2}>2</em><em className={styles.cycle3}>3</em></span> / 7</b>
                </div>
                <div className={styles.cuisineEtape}>
                    <p className={cls(styles.etape, styles.etape1)}>Tamiser la farine et former un puits au centre.</p>
                    <p className={cls(styles.etape, styles.etape2)}>Verser le lait tiède en fouettant, sans s’arrêter.</p>
                    <p className={cls(styles.etape, styles.etape3)}>Laisser lever 20 minutes, à couvert.</p>
                </div>
                <div className={styles.minuteur}>
                    <svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" /><circle className={styles.anneau} cx="20" cy="20" r="16" /></svg>
                    <span>20:00</span>
                </div>
                <div className={styles.cuisineBas}><span className={styles.btnClair}>Étape suivante</span></div>
            </div>
            <Doigt a={[300, 470]} b={[195, 482]} at={3.6} appui={4.4} />
        </Ecran>
    ),

    /** Les chronos : la loupe affiche le premier, un toucher les liste tous. */
    timers: ({ photos }) => (
        <Ecran>
            <div className={cls(styles.rangees, styles.estompeFixe)}>
                <div className={styles.rangee}>
                    <div className={styles.rangeeT}>Reprendre la cuisine <span>›</span></div>
                    <div className={styles.rangeeFrise}><div className={styles.rangeeCartes}>{[0, 1, 2, 3].map((k) => <div key={k} className={styles.carteV}><Img p={photos[k]} /></div>)}</div></div>
                </div>
            </div>
            <div className={cls(styles.bLoupeChrono, styles.pulse)} style={d(0.4)}>3:12</div>
            <div className={cls(styles.chronos, styles.monte)} style={d(2.2)}>
                {[['3:12', 1], ['14:05', 2]].map(([t, k]) => (
                    <div key={String(t)} className={cls(styles.chrono, styles.in)} style={d(2.6 + Number(k) * 0.3)}>
                        <Vignette p={photos[Number(k)]} /><span>{photos[Number(k)]?.title}</span><b>{t}</b>
                        <i className={styles.chronoX}><Ic n="close" s={12} /></i>
                    </div>
                ))}
            </div>
            <Doigt a={[250, 320]} b={[330, 480]} at={1} appui={1.9} />
        </Ecran>
    ),

    /** Le tiroir des filtres : cases cochables, compteur « Voir N recettes ». */
    filter: () => (
        <div className={styles.tel}>
            <div className={styles.tiroir}>
                <div className={styles.tiroirLogo}><small>LES RECETTES</small><strong>MAGIQUES</strong></div>
                <div className={styles.tiroirTitre}>FILTRER LES RECETTES</div>
                <div className={styles.tiroirGroupe}>
                    {[['Catégories', ['Plats', 'Desserts', 'Entrées'], [0.6, 3.2]], ['Tendances', ['Express', 'Healthy'], [-1, -1]], ['Pays', ['Espagne', 'Italie'], [4.4, -1]]].map(([g, l, ats]) => (
                        <div key={String(g)} className={styles.groupe}>
                            <div className={styles.groupeEnt}>{g as string}<Ic n="chevron" s={14} /></div>
                            {(l as string[]).map((t, k) => {
                                const at = (ats as number[])[k];
                                return (
                                    <div key={t} className={styles.filtreLigne}>
                                        <span className={at !== undefined && at > 0 ? styles.caseOn : styles.caseVide} style={at !== undefined && at > 0 ? d(at) : undefined}><Ic n="check" s={11} w={3} /></span>{t}
                                    </div>
                                );
                            })}
                        </div>
                    ))}
                </div>
                <div className={styles.tiroirPied}>
                    <span className={styles.pasFiltre}>1005 recettes</span>
                    <span className={cls(styles.voirN, styles.monte)} style={d(3.6)}>Voir 12 recettes</span>
                </div>
            </div>
            <Burger />
            <BarreBas mode="accueil" badge={76} />
            <Doigt a={[250, 300]} b={[60, 188]} at={0.2} appui={0.6} />
            <Doigt a={[60, 188]} b={[60, 332]} at={3} appui={3.2} />
            <Doigt a={[60, 332]} b={[130, 416]} at={4.2} appui={4.4} />
        </div>
    ),

    /** La recherche : trois onglets, saisie, résultats, puis l'Assistant. */
    search: ({ photos }) => (
        <div className={styles.tel}>
            <div className={styles.recherche}>
                <div className={styles.rechOnglets}>
                    <span className={cls(styles.rOn, styles.rOnSort)} style={d(4.4)}>Recette</span>
                    <span>Ingrédients</span>
                    <span className={cls(styles.rOnA)} style={d(4.4)}>Assistant</span>
                    <span className={styles.rFerme}><Ic n="close" s={14} /></span>
                </div>
                <div className={styles.rechFiltres}><span>Catégorie</span><span>Pays</span><span>Tendances</span><span className={styles.rShare}><Ic n="share" s={13} /></span></div>
                <div className={styles.rechChamp}>
                    <Ic n="search" s={14} />
                    <em className={styles.tape} style={v({ '--d': '0.8s', '--n': 6 })}>poulet</em>
                    <span className={styles.rMic}><Ic n="mic" s={13} /></span>
                </div>
                <div className={cls(styles.rechCompte, styles.rechCompteSort)} style={d(2.2)}><b>1005</b> recettes</div>
                <div className={styles.rechListe}>
                    {[0, 1, 2, 3].map((k) => (
                        <div key={k} className={cls(styles.rechLigne, styles.in)} style={d(2.4 + k * 0.18)}>
                            <Vignette p={photos[k + 3]} /><span><b>{photos[k + 3]?.title}</b><small>Plats • 35 min • Facile</small></span>
                        </div>
                    ))}
                </div>
                <div className={cls(styles.bulleIA, styles.pop)} style={d(5.4)}>« une sauce pour une viande rouge »</div>
            </div>
            <BarreBas mode="recherche" />
            <Doigt a={[250, 260]} b={[95, 130]} at={0.2} appui={0.6} />
            <Doigt a={[100, 200]} b={[300, 40]} at={4} appui={4.5} />
        </div>
    ),

    /** Le planificateur : onglets, jours, Midi / Soir, les quatre boutons sur la photo. */
    planner: ({ photos, cat }) => {
        const midi = cat('plats') || photos[1]; const soir = cat('plats', VIANDE) || photos[2]; const sam = cat('plats', /pâtes|pasta|risotto|gratin/i) || photos[4];
        return (
        <div className={styles.tel}>
            <div className={styles.planOnglets}><span className={styles.pOn}>Semaine</span><span>Menu spécial</span></div>
            <div className={styles.jours}>
                {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((j, k) => (
                    <span key={j} className={cls(styles.jour, k === 4 && styles.jourVen, k === 5 && styles.jourSam)} style={k === 4 || k === 5 ? d(3.2) : undefined}>{j}{k !== 4 && k !== 0 && k !== 6 && <i />}</span>
                ))}
            </div>
            <div className={styles.planGlisse} style={d(3.2)}>
                <div className={styles.planJour}>
                    <div className={styles.planEnt}><h3>VENDREDI</h3><span className={styles.ceJour}><small>CE JOUR</small>27 – 47 €</span></div>
                    <div className={styles.repasEtiq}>MIDI</div>
                    <div className={styles.repasCarte}>
                        <Img p={midi} />
                        <span className={styles.repasBtns}>{['copy', 'swap', 'bolt', 'trash'].map((n, k) => <i key={n} className={k === 3 ? styles.btnRouge : undefined}><Ic n={n} s={14} /></i>)}</span>
                        <div className={styles.repasTxt}><b>{midi?.title}</b><small>{duree(midi?.minutes || 0)} · Voir la recette ›</small></div>
                    </div>
                    <div className={styles.repasEtiq}>SOIR</div>
                    <div className={styles.repasCarte}><Img p={soir} /><div className={styles.repasTxt}><b>{soir?.title}</b><small>{duree(soir?.minutes || 0)} · Voir la recette ›</small></div></div>
                </div>
                <div className={cls(styles.planJour, styles.planJourSam)}>
                    <div className={styles.planEnt}><h3>SAMEDI</h3><span className={styles.ceJour}><small>CE JOUR</small>18 – 31 €</span></div>
                    <div className={styles.repasEtiq}>MIDI</div>
                    <div className={styles.repasCarte}><Img p={sam} /><div className={styles.repasTxt}><b>{sam?.title}</b><small>{duree(sam?.minutes || 0)} · Voir la recette ›</small></div></div>
                </div>
            </div>
            <BarreBas mode="plan" />
            <Doigt a={[300, 260]} b={[120, 260]} at={1.8} />
        </div>
        );
    },

    /** L'accompagnement : un plat servi nu appelle une ligne en plus. */
    side: ({ photos, cat }) => {
        const plat = cat('plats', VIANDE) || photos[1]; const acc = cat('accompagnements', FECULENT) || photos[2];
        return (
        <div className={styles.tel}>
            <div className={styles.planOnglets}><span className={styles.pOn}>Semaine</span><span>Menu spécial</span></div>
            <div className={styles.accompZone}>
                <div className={styles.repasEtiq}>SOIR</div>
                <div className={styles.repasCarte}><Img p={plat} /><div className={styles.repasTxt}><b>{plat?.title}</b><small>{duree(plat?.minutes || 0)} · Voir la recette ›</small></div></div>
                <div className={cls(styles.nu, styles.nuSort)} style={d(1.8)}>
                    <span>Ce plat du soir se suffit à lui-même.</span>
                    <span className={styles.nuBtns}><em>+ En ajouter un quand même</em><i>Surprends-moi</i></span>
                </div>
                <div className={cls(styles.accomp, styles.descend)} style={d(2.6)}>
                    <div className={styles.repasEtiq}>ACCOMPAGNEMENT</div>
                    <div className={cls(styles.repasCarte, styles.repasPetit)}><Img p={acc} /><div className={styles.repasTxt}><b>{acc?.title}</b><small>{duree(acc?.minutes || 0)} · Voir la recette ›</small></div></div>
                </div>
            </div>
            <BarreBas mode="plan" />
            <Doigt a={[300, 380]} b={[160, 352]} at={0.8} appui={1.6} />
        </div>
        );
    },

    /** Composer : la semaine se remplit sur une tendance. */
    compose: ({ photos }) => (
        <div className={styles.tel}>
            <div className={styles.planOnglets}><span className={styles.pOn}>Semaine</span><span>Menu spécial</span></div>
            <div className={styles.semaineGrille}>
                {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((j, c) => (
                    <div key={j} className={styles.semCol}>
                        <b>{j}</b>
                        {[0, 1].map((r) => (
                            <div key={r} className={styles.semCase}><small>{r ? 'Soir' : 'Midi'}</small>
                                <div className={cls(styles.semPleine, styles.pop)} style={d(3.4 + (c * 2 + r) * 0.16)}><Img p={photos[(c * 2 + r) % photos.length]} /></div>
                            </div>
                        ))}
                    </div>
                ))}
            </div>
            <div className={cls(styles.feuilleTend, styles.monte)} style={d(1.2)}>
                <strong>Composer sur…</strong>
                <div>{['Italie', 'Healthy', 'Barbecue', 'Express'].map((t, k) => <span key={t} className={cls(styles.tend, k === 0 && styles.tendOn)} style={k === 0 ? d(2.6) : undefined}>{t}</span>)}</div>
            </div>
            <BarreBas mode="plan" presse="mix" at={0.4} />
            <Doigt a={[300, 300]} b={[122, 497]} at={0.1} appui={0.9} />
            <Doigt a={[122, 497]} b={[96, 408]} at={2.2} appui={2.6} />
        </div>
    ),

    /** Le Menu spécial : un repas complet, cours par cours. */
    jourj: ({ photos, cat }) => (
        <div className={styles.tel}>
            <div className={styles.planOnglets}><span>Semaine</span><span className={cls(styles.pOn, styles.pOnGlisse)} style={d(0.9)}>Menu spécial</span></div>
            <div className={styles.cours}>
                {[['Apéritif', 'aperitifs'], ['Entrée', 'entrees'], ['Plat', 'plats'], ['Accompagnement', 'accompagnements'], ['Dessert', 'desserts'], ['Pâtisserie', 'patisserie']].map(([c, k2], k) => {
                    const p = cat(k2) || photos[k + 1];
                    return (
                    <div key={c} className={cls(styles.cour, styles.pop)} style={d(1.6 + k * 0.4)}>
                        <Vignette p={p} /><span><small>{c.toUpperCase()}</small><b>{p?.title}</b></span>
                    </div>
                    );
                })}
            </div>
            <div className={cls(styles.deroule, styles.in)} style={d(4.6)}>Déroulé de la soirée ›</div>
            <BarreBas mode="plan" />
            <Doigt a={[280, 200]} b={[290, 60]} at={0.1} appui={0.8} />
        </div>
    ),

    /** Le déroulé de la soirée : une étape, une alerte « C'est l'heure ». */
    demarrer: () => (
        <div className={styles.tel}>
            <Titre t="DÉROULÉ" />
            <div className={styles.deroulLignes}>
                {[['19:05', 'Apéritif'], ['19:20', 'Entrée'], ['19:40', 'Plat'], ['20:00', 'Dessert']].map(([t, n], k) => (
                    <div key={t} className={cls(styles.deroulLigne, styles.in)} style={d(0.2 + k * 0.15)}><b>{t}</b><span>{n}</span></div>
                ))}
                <span className={cls(styles.demarrerBtn, styles.pulse)} style={d(1)}>Démarrer</span>
            </div>
            <div className={cls(styles.alerte, styles.descend)} style={d(2.4)}>
                <small>19:05 · C’EST L’HEURE</small>
                <b>Apéritif</b>
                <div><span className={styles.okA}>OK, c’est fait</span><span>Dans 10 min</span></div>
            </div>
            <BarreBas mode="plan" />
            <Doigt a={[300, 300]} b={[118, 270]} at={0.4} appui={1.1} />
            <Doigt a={[118, 270]} b={[100, 168]} at={3.6} appui={4.4} />
        </div>
    ),

    /** Remplir la liste : le caddie doré envoie les ingrédients dans la liste. */
    fill: () => (
        <div className={styles.tel}>
            <div className={cls(styles.fillPlan, styles.fillSort)} style={d(2.2)}>
                <div className={styles.planOnglets}><span className={styles.pOn}>Semaine</span><span>Menu spécial</span></div>
                <div className={styles.planMini}>{Array.from({ length: 6 }).map((_, k) => <i key={k} />)}</div>
            </div>
            <div className={cls(styles.fillListe, styles.in)} style={d(2.4)}>
                <Titre t="MA LISTE" />
                {[['Fruits & Légumes', 24], ['Boucherie', 7], ['Épicerie', 18], ['Crèmerie', 9]].map(([r, n], k) => (
                    <div key={String(r)} className={cls(styles.rayon, styles.in)} style={d(2.8 + k * 0.4)}><b>{r}</b><span>{n} articles</span></div>
                ))}
            </div>
            {[0, 1, 2, 3, 4].map((k) => <i key={k} className={styles.vole} style={v({ '--d': `${1.2 + k * 0.16}s`, '--fy': `${k * 9}` })} />)}
            <BarreBas mode="plan" presse="caddie" at={0.4} />
            <Doigt a={[300, 300]} b={[224, 497]} at={0.1} appui={0.9} />
        </div>
    ),

    /** La liste : trois onglets, « Tu les as déjà ? », rangées avec rond à cocher. */
    views: () => (
        <div className={styles.tel}>
            <div className={styles.entete}>
                <span className={styles.retour}><Ic n="back" s={20} /></span>
                <h3 className={styles.pageTitre}>MA LISTE DE COURSES</h3>
                <span className={styles.nbArt}>76<small>articles à prendre</small></span>
            </div>
            <div className={styles.segment}>
                <span className={styles.sOn}>Tout acheter</span><span>Par jour</span><span>En +</span>
                <i className={styles.segGlisse} style={d(3)} />
            </div>
            <div className={styles.semaineLigne}><span className={styles.pointVert} />Semaine incluse dans la liste<i className={styles.partage}><Ic n="share" s={15} /></i></div>
            <div className={styles.listes}>
                <div className={cls(styles.listeVue, styles.vue1)}>
                    <div className={styles.dejaLa}>Tu les as déjà ? Ail, Beurre, Huile, Lait, Sel — <b>Oui, je les ai tous</b></div>
                    <div className={styles.groupeTitre}>Fruits &amp; Légumes <small>24</small></div>
                    {[['½ citron vert', 0], ['Ail', 1], ['Aubergines', 2]].map(([a, k], n) => (
                        <div key={String(a)} className={styles.artLigne}><span className={n === 0 ? styles.rondOn : styles.rond} style={n === 0 ? d(1.4) : undefined}><Ic n="check" s={12} w={3} /></span>
                            <span className={styles.artImg} style={{ background: TEINTES[Number(k)] }} /><span className={styles.artNom}>{a}<small>{['Jus d’½ citron vert', '7 gousses ail', '3 pièces'][Number(k)]}</small></span>
                            <i><Ic n="pencil" s={13} /></i><i><Ic n="trash" s={13} /></i></div>
                    ))}
                </div>
                <div className={cls(styles.listeVue, styles.vue2)}>
                    {['Lundi — Couscous royal', 'Mardi — Entrecôte', 'Mercredi — Tarte fine'].map((t) => (
                        <div key={t} className={styles.jourLigne}><b>{t.split(' — ')[0]}</b><span>{t.split(' — ')[1]}</span><i>12 articles</i></div>
                    ))}
                </div>
                <div className={cls(styles.listeVue, styles.vue3)}>
                    {['Citron · ajout manuel', 'Basilic · depuis une fiche', 'Vanille · depuis une fiche'].map((t) => <div key={t} className={styles.artLigne}><span className={styles.rond}><Ic n="check" s={12} w={3} /></span><span className={styles.artNom}>{t}</span></div>)}
                </div>
            </div>
            <BarreBas mode="liste" badge={76} />
            <Doigt a={[300, 300]} b={[60, 230]} at={0.6} appui={1.3} />
            <Doigt a={[120, 120]} b={[200, 106]} at={2.6} appui={3.2} />
        </div>
    ),

    /** Mes recettes : le lien TikTok / YouTube qu'on colle, la recette papier. */
    mesrecettes: ({ photos }) => (
        <div className={styles.tel}>
            <Titre t="MES RECETTES" />
            <div className={styles.mrOnglets}><span className={styles.mrOn}>Mes recettes</span><span>Reçues</span></div>
            <div className={styles.mrLien}>
                <span className={styles.mrChamp}><em className={styles.tape} style={v({ '--d': '0.6s', '--n': 22 })}>tiktok.com/@chef/video/…</em></span>
                <span className={cls(styles.mrAjouter, styles.mrAjouterOn)} style={d(2.4)}>Ajouter</span>
            </div>
            <div className={styles.mrPapier}><Ic n="camera" s={16} /> Recette papier</div>
            <div className={cls(styles.mrEtat, styles.in)} style={d(2.8)}><i />On note les ingrédients…</div>
            <div className={styles.mrListe}>
                <div className={cls(styles.mrCarte, styles.in)} style={d(4.6)}><Vignette p={photos[0]} /><span><b>{photos[0]?.title}</b><small>@chef · 35 min</small></span><i className={styles.mrEnv}><Ic n="plane" s={15} /></i><i className={styles.mrX}>✕</i></div>
                <div className={cls(styles.mrCarte, styles.in)} style={d(6)}><Vignette p={photos[3]} /><span><b>{photos[3]?.title}</b><small>Papier · 50 min</small></span><i className={styles.mrEnv}><Ic n="plane" s={15} /></i><i className={styles.mrX}>✕</i></div>
            </div>
            <Doigt a={[300, 260]} b={[330, 120]} at={1.6} appui={2.3} />
            <Doigt a={[200, 300]} b={[160, 162]} at={5} appui={5.6} />
        </div>
    ),

    /** L'envoi : l'avion en papier, l'adresse, la confirmation. */
    envoi: ({ photos }) => (
        <div className={styles.tel}>
            <Titre t="MES RECETTES" />
            <div className={styles.mrOnglets}><span className={styles.mrOn}>Mes recettes</span><span>Reçues</span></div>
            <div className={cls(styles.mrListe, styles.mrListeHaut)}>
                <div className={styles.mrCarte}><Vignette p={photos[0]} /><span><b>{photos[0]?.title}</b><small>@chef · 35 min</small></span><i className={cls(styles.mrEnv, styles.mrEnvOn)} style={d(1.2)}><Ic n="plane" s={15} /></i><i className={styles.mrX}>✕</i></div>
                <div className={cls(styles.envoiPanneau, styles.descend)} style={d(1.6)}>
                    <div className={styles.envoiTitre}>Envoyer à quelqu’un</div>
                    <div className={styles.envoiLigne}>
                        <span className={styles.envoiChamp}><em className={styles.tape} style={v({ '--d': '2.4s', '--n': 17 })}>camille@gmail.com</em></span>
                        <span className={cls(styles.envoiGo, styles.envoiGoOn)} style={d(4.4)}>Envoyer</span>
                    </div>
                    <div className={styles.recents}><span>paul@gmail.com</span><span>mamie@gmail.com</span></div>
                    <div className={cls(styles.envoiRetour, styles.in)} style={d(5.2)}>Envoyée à camille@gmail.com ✓</div>
                    <div className={cls(styles.envoiRetour, styles.envoiMail, styles.in)} style={d(6.8)}>Pas encore de compte : un e-mail d’invitation part avec le lien.</div>
                </div>
                <div className={styles.mrCarte}><Vignette p={photos[3]} /><span><b>{photos[3]?.title}</b><small>Papier · 50 min</small></span><i className={styles.mrEnv}><Ic n="plane" s={15} /></i><i className={styles.mrX}>✕</i></div>
            </div>
            <Doigt a={[300, 400]} b={[338, 100]} at={0.3} appui={1.1} />
            <Doigt a={[200, 400]} b={[336, 244]} at={3.6} appui={4.3} />
        </div>
    ),

    /** Les reçues : la pastille sur le menu, l'onglet, « Nouvelle », « Ajouter ». */
    recues: ({ photos }) => (
        <div className={styles.tel}>
            <div className={cls(styles.recuesMenu, styles.recuesMenuSort)} style={d(4.4)}>
                <div className={styles.tiroirLogo}><small>LES RECETTES</small><strong>MAGIQUES</strong></div>
                <div className={styles.tiroirTitre}>MA CUISINE</div>
                {[['heart', 'Favoris'], ['trophy', 'Palmarès'], ['wine', 'Ma cave'], ['heart', 'Affine mes goûts'], ['video', 'Mes recettes']].map(([ic, t]) => (
                    <div key={t} className={cls(styles.menuItem, t === 'Mes recettes' && styles.menuItemOn)}>
                        <Ic n={ic} s={16} />{t}
                        {t === 'Mes recettes' && <b className={styles.menuBulle}>1</b>}
                    </div>
                ))}
            </div>
            <div className={cls(styles.recuesPage, styles.in)} style={d(4.6)}>
                <Titre t="MES RECETTES" />
                <div className={styles.mrOnglets}><span>Mes recettes</span><span className={styles.mrOn}>Reçues</span></div>
                <div className={cls(styles.mrListe, styles.mrListeHaut)}>
                    <div className={styles.mrCarte}>
                        <Vignette p={photos[2]} />
                        <span><b>{photos[2]?.title}</b><small><em className={styles.nouvelle}>Nouvelle · </em>De Camille · 40 min</small></span>
                        <i className={cls(styles.ajouterBtn, styles.ajouterOn)} style={d(7)}>Ajouter</i><i className={styles.mrX}>✕</i>
                    </div>
                </div>
            </div>
            <div className={cls(styles.avant, styles.avantSort)} style={d(4.4)}>
                <div className={cls(styles.rangees, styles.estompeFixe)}>
                    <div className={styles.rangee}>
                        <div className={styles.rangeeT}>Les mieux notées <span>›</span></div>
                        <div className={styles.rangeeFrise}><div className={styles.rangeeCartes}>{[0, 1, 2, 3].map((k) => <div key={k} className={cls(styles.carteV, styles.carteTop)}><Img p={photos[k]} /><b>{k + 1}</b></div>)}</div></div>
                    </div>
                </div>
                <Burger pastille={1} />
                <BarreBas mode="accueil" badge={76} />
            </div>
            <Doigt a={[300, 300]} b={[37, 37]} at={0.5} appui={1.8} />
            <Doigt a={[37, 37]} b={[140, 306]} at={2.6} appui={3.9} />
            <Doigt a={[200, 300]} b={[300, 161]} at={5.4} appui={6.7} />
        </div>
    ),

    /** La cave : deux étagères, une bouteille qui entre seule depuis l'étiquette. */
    cave: () => (
        <Ecran burger={false} barre="accueil">
            <Titre t="MA CAVE" sous={<span className={styles.photoEtiq}><Ic n="camera" s={15} /></span>} />
            <div className={styles.etageres}>
                {['La cave', 'Goûté & approuvé'].map((t, e) => (
                    <div key={t} className={styles.etagere}>
                        <div className={styles.etagereT}>{t}</div>
                        <div className={styles.bouteilles}>
                            {['#7b1e2b', '#e6d27a', '#a23a4a'].map((c, k) => <span key={k} className={cls(styles.bouteille, styles.in)} style={{ ...d(0.3 + k * 0.25 + e * 0.8), ['--vin' as string]: c }}><i /></span>)}
                            {e === 0 && <span className={cls(styles.bouteille, styles.bouteilleArrive)} style={v({ ...d(2.4), '--vin': '#4b6b2c' })}><i /></span>}
                        </div>
                    </div>
                ))}
            </div>
            <div className={cls(styles.etiqGlisse, styles.monte)} style={d(1.6)}><Ic n="camera" s={14} /> Étiquette lue : Chianti Classico · 2019</div>
            <div className={cls(styles.quelle, styles.pop)} style={d(5)}>Quelle recette ? →</div>
            <Doigt a={[300, 330]} b={[352, 56]} at={0.4} appui={1.1} />
        </Ecran>
    ),

    /** Les trophées : six badges, quatre débloqués. */
    trophy: () => (
        <Ecran burger={false} barre="accueil">
            <Titre t="PALMARÈS" />
            <div className={styles.trophees}>
                {['Première flamme', 'Apprenti', 'Chef de maison', 'Collectionneur', 'Tour du monde', 'Organisé'].map((t, k) => (
                    <div key={t} className={cls(styles.trophee, k > 3 && styles.troGris, styles.pop)} style={d(0.6 + k * 0.7)}>
                        <span><Ic n={['flame', 'cal', 'user', 'heart', 'search', 'list'][k]} s={22} /></span><em>{t}</em>
                    </div>
                ))}
            </div>
        </Ecran>
    ),

    /** Affine mes goûts : le paquet de cartes qu'on glisse à droite ou à gauche. */
    taste: ({ photos }) => (
        <Ecran burger={false} barre="aucune">
            <div className={styles.tasteTete}>Affine mes goûts<small>1 / 10</small></div>
            <div className={styles.pile}>
                {[2, 1, 0].map((k) => (
                    <div key={k} className={cls(styles.cartePile, k === 0 ? styles.pileA : k === 1 ? styles.pileB : styles.pileC)}><Img p={photos[k + 3]} /><span>{photos[k + 3]?.title}</span></div>
                ))}
                <i className={cls(styles.stamp, styles.stampOui)}>J’AIME</i>
                <i className={cls(styles.stamp, styles.stampNon)}>JE PASSE</i>
            </div>
            <div className={styles.tasteBas}><span className={styles.tRond}>✕</span><span className={cls(styles.tRond, styles.tCoeur)}><Ic n="heart" s={22} /></span></div>
            <Doigt a={[195, 260]} b={[330, 250]} at={0.8} />
            <Doigt a={[195, 260]} b={[40, 250]} at={4.2} />
        </Ecran>
    ),

    /** La barre du bas : chaque bouton est nommé. */
    dock: ({ photos }) => (
        <Ecran presse="cal" pulse="loupe" barreAt={3.4}>
            <div className={cls(styles.rangees, styles.estompeFixe)}>
                <div className={styles.rangee}>
                    <div className={styles.rangeeT}>Les mieux notées <span>›</span></div>
                    <div className={styles.rangeeFrise}><div className={styles.rangeeCartes}>{[0, 1, 2, 3].map((k) => <div key={k} className={cls(styles.carteV, styles.carteTop)}><Img p={photos[k]} /><b>{k + 1}</b></div>)}</div></div>
                </div>
            </div>
            {[['Accueil', 58, 0.6], ['Favoris', 137, 1.4], ['Liste', 194, 2.2], ['Planning', 253, 3], ['Recherche', 327, 3.8]].map(([t, x, at]) => (
                <span key={String(t)} className={cls(styles.legBar, styles.in)} style={d(Number(at), { left: `calc(${x} * var(--u))` })}>{t}</span>
            ))}
            <Doigt a={[300, 300]} b={[58, 500]} c={[327, 500]} at={0.3} />
        </Ecran>
    ),

    /** Comme une app : Safari, « Partager », « Sur l'écran d'accueil », l'icône qui saute. */
    install: () => (
        <div className={cls(styles.tel, styles.telClair)}>
            <div className={styles.safari}>
                <div className={styles.urlBarre}>lesrecettesmagiques.fr</div>
                <div className={styles.safariPage}><b>Les Recettes Magiques</b></div>
                <div className={styles.safariBas}>
                    <span className={cls(styles.sDots, styles.presse)} style={d(1.2)}><Ic n="dots" s={20} w={3} /></span>
                </div>
            </div>
            <div className={cls(styles.partageFeuille, styles.monte)} style={d(1.8)}>
                <div className={styles.pfEnt}>Partager</div>
                <div className={styles.pfLigne}><Ic n="share" s={16} /> Copier le lien</div>
                <div className={cls(styles.pfLigne, styles.pfChoix)} style={d(3.6)}><Ic n="plus" s={16} /> Sur l’écran d’accueil</div>
                <div className={styles.pfLigne}><Ic n="list" s={16} /> Ajouter aux favoris</div>
            </div>
            <div className={cls(styles.accueilTel, styles.in)} style={d(5)}>
                {Array.from({ length: 8 }).map((_, k) => <i key={k} />)}
                <span className={cls(styles.iconeApp, styles.rebond)} style={d(5.6)}><b>M</b></span>
            </div>
            <Doigt a={[300, 420]} b={[350, 492]} at={0.3} appui={1.2} />
            <Doigt a={[300, 380]} b={[120, 370]} at={2.8} appui={3.6} />
        </div>
    ),
};
