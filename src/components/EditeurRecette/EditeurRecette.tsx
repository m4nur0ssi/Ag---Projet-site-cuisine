'use client';

/**
 * Corriger une recette à soi.
 * ==========================
 *
 * Une recette lue sur une photo n'est jamais parfaite du premier coup : un « 3 »
 * pris pour un « 8 », une étape sautée. L'écran est fait pour que la correction
 * prenne dix secondes, au pouce :
 *
 *   • un champ « Dis ce qui ne va pas » : on tape (ou on dicte, avec le micro du
 *     clavier) « 2 œufs au lieu de 3, ajoute 10 min de cuisson », l'IA applique,
 *     et la fiche corrigée s'affiche pour qu'on la relise — rien n'est rangé
 *     avant « Enregistrer » ;
 *   • sinon, chaque ligne se corrige sur place : une quantité, un nom, une étape.
 *     « ↑ » remonte une ligne d'un cran (descendre = remonter la suivante), « ✕ »
 *     la retire, « + » en ajoute une. Entrée, dans un ingrédient, ouvre la
 *     suivante.
 *
 * Les fiches sont à leur auteur seul (RLS) : c'est lui qui corrige, personne
 * d'autre n'a la main dessus, administrateur compris.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { haptic } from '@/mobile/screens/tv/TVHome';
import {
    corrigerParPhrase, enregistrerRecette, lireMaRecette, versFiche, type MaRecette,
} from '@/mobile/lib/mesRecettes';
import styles from './EditeurRecette.module.css';

type Fiche = NonNullable<MaRecette['recipe']>;
type Ligne = { quantity: string; name: string; cle: number };
type Etape = { texte: string; cle: number };

let compteur = 0;
const cle = () => ++compteur;

/** Zone de texte qui grandit avec son contenu : une étape se lit en entier. */
function Auto({ valeur, onChange, ...reste }: { valeur: string; onChange: (v: string) => void } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>) {
    const ref = useRef<HTMLTextAreaElement>(null);
    useLayoutEffect(() => {
        const t = ref.current;
        if (!t) return;
        t.style.height = '0px';
        t.style.height = `${t.scrollHeight}px`;
    }, [valeur]);
    return <textarea ref={ref} rows={1} value={valeur} onChange={(e) => onChange(e.target.value)} {...reste} />;
}

/**
 * Une durée en heures et minutes : « 1 h 30 » plutôt que « 90 ». L'état reste en
 * minutes (c'est ce que la fiche range) ; les deux champs ne sont qu'une façon
 * de l'écrire. 75 minutes tapées à droite deviennent 1 h 15 dès qu'on les quitte.
 */
function Duree({ libelle, valeur, onChange }: { libelle: string; valeur: string; onChange: (minutes: string) => void }) {
    const total = Math.max(0, Math.round(Number(valeur)) || 0);
    const [h, setH] = useState(String(Math.floor(total / 60) || ''));
    const [m, setM] = useState(String(total % 60 || ''));
    // La fiche peut changer sous nos pieds (correction par phrase) : on suit —
    // mais pas pour ce que NOUS venons d'écrire, sinon « 90 » devient « 30 »
    // pendant la frappe. La mise en forme se fait à la sortie du champ.
    const dernier = useRef(total);
    useEffect(() => {
        if (total === dernier.current) return;
        dernier.current = total;
        setH(String(Math.floor(total / 60) || ''));
        setM(String(total % 60 || ''));
    }, [total]);
    const envoyer = (hh: string, mm: string) => {
        const t = (Number(hh) || 0) * 60 + (Number(mm) || 0);
        dernier.current = t;
        onChange(String(t));
    };
    return (
        <div className={styles.petit}>
            <span>{libelle}</span>
            <div className={styles.duree}>
                <label>
                    <input
                        value={h}
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0"
                        aria-label={`${libelle} : heures`}
                        onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 2); setH(v); envoyer(v, m); }}
                    />
                    <i>h</i>
                </label>
                <label>
                    <input
                        value={m}
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0"
                        aria-label={`${libelle} : minutes`}
                        onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 3); setM(v); envoyer(h, v); }}
                        // 75 min deviennent 1 h 15 en quittant le champ.
                        onBlur={() => { setH(String(Math.floor(total / 60) || '')); setM(String(total % 60 || '')); }}
                    />
                    <i>min</i>
                </label>
            </div>
        </div>
    );
}

export default function EditeurRecette({ id, onFermer }: { id: string; onFermer: () => void }) {
    const [ligne, setLigne] = useState<MaRecette | null>(null);
    const [titre, setTitre] = useState('');
    const [portions, setPortions] = useState('4');
    const [prep, setPrep] = useState('0');
    const [cuisson, setCuisson] = useState('0');
    const [ingredients, setIngredients] = useState<Ligne[]>([]);
    const [etapes, setEtapes] = useState<Etape[]>([]);
    const [phrase, setPhrase] = useState('');
    const [enCours, setEnCours] = useState<'phrase' | 'enregistre' | null>(null);
    const [message, setMessage] = useState('');
    const [modifie, setModifie] = useState(false);
    /** Lignes que la dernière correction a changées : elles s'allument un instant. */
    const [changees, setChangees] = useState<Set<number>>(new Set());
    const focusIngRef = useRef<number | null>(null);

    /** `avant` : les lignes d'avant, pour repérer celles que la correction a touchées. */
    const remplir = (r: Fiche, avant?: { ing: Set<string>; etapes: Set<string> }) => {
        const nouvelles = new Set<number>();
        setTitre(r.title || '');
        setPortions(String(r.servings ?? 4));
        setPrep(String(r.prepTime ?? 0));
        setCuisson(String(r.cookTime ?? 0));
        setIngredients((r.ingredients || []).map((i) => {
            const c = cle();
            if (avant && !avant.ing.has(`${i.quantity}|${i.name}`)) nouvelles.add(c);
            return { ...i, cle: c };
        }));
        setEtapes((r.steps || []).map((texte) => {
            const c = cle();
            if (avant && !avant.etapes.has(texte)) nouvelles.add(c);
            return { texte, cle: c };
        }));
        setChangees(nouvelles);
        if (nouvelles.size) setTimeout(() => setChangees(new Set()), 1800);
    };

    useEffect(() => {
        let vivant = true;
        lireMaRecette(id).then((m) => {
            if (!vivant) return;
            if (!m?.recipe) { onFermer(); return; }
            setLigne(m);
            remplir(m.recipe);
        });
        return () => { vivant = false; };
    }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

    // Le nouvel ingrédient reçoit le curseur : on enchaîne sans retoucher l'écran.
    useEffect(() => {
        if (focusIngRef.current == null) return;
        const el = document.querySelector<HTMLTextAreaElement>(`[data-ing="${focusIngRef.current}"]`);
        el?.focus();
        focusIngRef.current = null;
    }, [ingredients]);

    const touche = () => { setModifie(true); setMessage(''); };

    const nombre = (v: string, defaut: number) => {
        const n = Math.round(Number(v));
        return Number.isFinite(n) && n >= 0 ? n : defaut;
    };

    /** La fiche telle que l'écran la montre, par-dessus la fiche d'origine. */
    const assembler = (): Fiche | null => {
        if (!ligne?.recipe) return null;
        return {
            ...ligne.recipe,
            title: titre.trim() || ligne.recipe.title,
            servings: Math.max(1, nombre(portions, 4)),
            prepTime: nombre(prep, 0),
            cookTime: nombre(cuisson, 0),
            ingredients: ingredients.map((i) => ({ quantity: i.quantity.trim(), name: i.name.trim() })).filter((i) => i.name),
            steps: etapes.map((e) => e.texte.trim()).filter(Boolean),
        };
    };

    const monter = <T,>(liste: T[], i: number): T[] => {
        if (i <= 0) return liste;
        const c = liste.slice();
        [c[i - 1], c[i]] = [c[i], c[i - 1]];
        return c;
    };

    const appliquer = async () => {
        const consigne = phrase.trim();
        const actuelle = assembler();
        if (!consigne || !actuelle || enCours) return;
        setEnCours('phrase');
        setMessage('');
        haptic(10);
        const r = await corrigerParPhrase(actuelle, consigne);
        setEnCours(null);
        if (!r.ok || !r.recipe) { setMessage(r.raison || "Je n'ai pas pu appliquer ça."); return; }
        remplir({ ...actuelle, ...r.recipe }, {
            ing: new Set(actuelle.ingredients.map((i) => `${i.quantity}|${i.name}`)),
            etapes: new Set(actuelle.steps),
        });
        setPhrase('');
        setModifie(true);
        setMessage('Corrigé : les lignes changées sont allumées. Relis, puis enregistre.');
    };

    const enregistrer = async () => {
        const fiche = assembler();
        if (!fiche || enCours) return;
        if (!fiche.ingredients.length || !fiche.steps.length) {
            setMessage('Il faut au moins un ingrédient et une étape.');
            return;
        }
        setEnCours('enregistre');
        haptic(10);
        const ok = await enregistrerRecette(id, fiche);
        setEnCours(null);
        if (!ok) { setMessage("Je n'ai pas pu enregistrer. Es-tu toujours connecté ?"); return; }
        // La fiche s'ouvre à nouveau, à jour : on voit tout de suite le résultat.
        const m = { ...(ligne as MaRecette), recipe: fiche };
        const detail = versFiche(m);
        onFermer();
        if (detail) setTimeout(() => window.dispatchEvent(new CustomEvent('openRecipeFromPlanner', { detail })), 60);
        window.dispatchEvent(new Event('mes-recettes-maj'));
    };

    const fermer = () => {
        if (modifie && !window.confirm('Abandonner les changements ?')) return;
        onFermer();
    };

    return (
        <div className={styles.fond} role="dialog" aria-label="Corriger la recette">
            <header className={styles.haut}>
                <button className={styles.rond} onClick={fermer} aria-label="Fermer">✕</button>
                <h2 className={styles.titreEcran}>Corriger</h2>
                <button className={styles.valider} onClick={enregistrer} disabled={!modifie || !!enCours}>
                    {enCours === 'enregistre' ? '…' : 'Enregistrer'}
                </button>
            </header>

            {!ligne ? <div className={styles.attente}>…</div> : (
                <div className={styles.corps}>
                    <div className={styles.phrase}>
                        <Auto
                            valeur={phrase}
                            onChange={setPhrase}
                            placeholder="Dis ce qui ne va pas…"
                            enterKeyHint="send"
                            autoCapitalize="sentences"
                            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); appliquer(); } }}
                            disabled={enCours === 'phrase'}
                        />
                        <button className={styles.envoyer} onClick={appliquer} disabled={!phrase.trim() || !!enCours} aria-label="Appliquer">
                            {enCours === 'phrase' ? <span className={styles.rondAttente} /> : '→'}
                        </button>
                    </div>
                    {message && <div className={styles.message}>{message}</div>}

                    <input
                        className={styles.titreChamp}
                        value={titre}
                        onChange={(e) => { setTitre(e.target.value); touche(); }}
                        aria-label="Titre"
                    />

                    <div className={styles.trois}>
                        <label className={styles.petit}>
                            <span>Personnes</span>
                            <input value={portions} inputMode="numeric" pattern="[0-9]*" onChange={(e) => { setPortions(e.target.value.replace(/\D/g, '')); touche(); }} />
                        </label>
                        <Duree libelle="Préparation" valeur={prep} onChange={(v) => { setPrep(v); touche(); }} />
                        <Duree libelle="Cuisson" valeur={cuisson} onChange={(v) => { setCuisson(v); touche(); }} />
                    </div>

                    <h3 className={styles.section}>Ingrédients</h3>
                    {/* Les titres des colonnes : mêmes largeurs que les champs dessous. */}
                    <div className={styles.entetes} aria-hidden="true">
                        <span className={styles.enteteVide} />
                        <span className={styles.enteteQte}>Quantité</span>
                        <span className={styles.enteteNom}>Ingrédient</span>
                        <span className={styles.enteteVide} />
                    </div>
                    {ingredients.map((ing, i) => (
                        <div key={ing.cle} className={`${styles.ligne} ${styles.ligneEtape} ${changees.has(ing.cle) ? styles.flash : ''}`}>
                            <button className={styles.haut1} onClick={() => { setIngredients(monter(ingredients, i)); touche(); }} disabled={i === 0} aria-label="Monter">↑</button>
                            <input
                                className={styles.qte}
                                value={ing.quantity}
                                placeholder="Qté"
                                onChange={(e) => { setIngredients(ingredients.map((x) => (x.cle === ing.cle ? { ...x, quantity: e.target.value } : x))); touche(); }}
                                aria-label="Quantité"
                            />
                            {/* Un nom d'ingrédient peut être long (« épices, mélange espagnol ») :
                                un champ d'une ligne le coupait, on le laisse grandir. */}
                            <Auto
                                className={styles.nom}
                                data-ing={ing.cle}
                                valeur={ing.name}
                                placeholder="Ingrédient"
                                enterKeyHint="next"
                                onChange={(v) => { setIngredients(ingredients.map((x) => (x.cle === ing.cle ? { ...x, name: v } : x))); touche(); }}
                                onKeyDown={(e) => {
                                    if (e.key !== 'Enter') return;
                                    e.preventDefault();
                                    const n = { quantity: '', name: '', cle: cle() };
                                    focusIngRef.current = n.cle;
                                    setIngredients([...ingredients.slice(0, i + 1), n, ...ingredients.slice(i + 1)]);
                                    touche();
                                }}
                                aria-label="Ingrédient"
                            />
                            <button className={styles.x} onClick={() => { setIngredients(ingredients.filter((x) => x.cle !== ing.cle)); touche(); }} aria-label="Retirer">✕</button>
                        </div>
                    ))}
                    <button
                        className={styles.ajout}
                        onClick={() => {
                            const n = { quantity: '', name: '', cle: cle() };
                            focusIngRef.current = n.cle;
                            setIngredients([...ingredients, n]);
                            touche();
                        }}
                    >+ Ingrédient</button>

                    <h3 className={styles.section}>Étapes</h3>
                    {etapes.map((e, i) => (
                        <div key={e.cle} className={`${styles.ligne} ${styles.ligneEtape} ${changees.has(e.cle) ? styles.flash : ''}`}>
                            <span className={styles.num}>{i + 1}</span>
                            <Auto
                                valeur={e.texte}
                                onChange={(v) => { setEtapes(etapes.map((x) => (x.cle === e.cle ? { ...x, texte: v } : x))); touche(); }}
                                aria-label={`Étape ${i + 1}`}
                            />
                            <div className={styles.colonne}>
                                <button className={styles.haut1} onClick={() => { setEtapes(monter(etapes, i)); touche(); }} disabled={i === 0} aria-label="Monter">↑</button>
                                <button className={styles.x} onClick={() => { setEtapes(etapes.filter((x) => x.cle !== e.cle)); touche(); }} aria-label="Retirer">✕</button>
                            </div>
                        </div>
                    ))}
                    <button className={styles.ajout} onClick={() => { setEtapes([...etapes, { texte: '', cle: cle() }]); touche(); }}>+ Étape</button>
                    <div style={{ height: 'calc(60px + env(safe-area-inset-bottom, 0px))' }} />
                </div>
            )}
        </div>
    );
}
