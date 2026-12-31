'use client';

/**
 * « Mes recettes » — les recettes à soi.
 * =====================================
 *
 * Deux portes, rien d'autre à lire :
 *   • un lien TikTok ou YouTube : le serveur écoute la vidéo et écrit la fiche ;
 *   • « Recette papier » : on photographie (ou on choisit) une feuille, on
 *     valide, et la fiche est recopiée — sans vidéo, cette fois.
 * Dans les deux cas une photo du plat est ensuite faite comme celles du site.
 * Les fiches n'appartiennent qu'à leur auteur : rien n'est publié.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { haptic } from './TVHome';
import { formatMinutes } from './timing';
import {
    genererImage, importerPapier, importerVideo, listerMesRecettes, oublierRecette, reduirePhoto, versFiche,
    type MaRecette,
} from '@/mobile/lib/mesRecettes';
import styles from './MesRecettes.module.css';

const ATTENTE_VIDEO = ['On ouvre la vidéo…', 'On écoute ce qui se dit…', 'On note les ingrédients…', 'On met la recette au propre…'];
const ATTENTE_PAPIER = ['On lit ta feuille…', 'On recopie les ingrédients…', 'On remet les étapes dans l’ordre…', 'On dresse l’assiette…'];

export default function MesRecettes({ onClose, embedded = false }: { onClose?: () => void; embedded?: boolean }) {
    const [lien, setLien] = useState('');
    const [enCours, setEnCours] = useState<null | 'video' | 'papier'>(null);
    const [etape, setEtape] = useState(0);
    const [erreur, setErreur] = useState('');
    const [mesRecettes, setMesRecettes] = useState<MaRecette[]>([]);
    const [photos, setPhotos] = useState<string[]>([]);
    /** Fiches dont la photo est en train d'être faite. */
    const [enPhoto, setEnPhoto] = useState<string[]>([]);
    const saisieRef = useRef<HTMLInputElement>(null);
    const fichierRef = useRef<HTMLInputElement>(null);

    const recharger = useCallback(async () => setMesRecettes(await listerMesRecettes()), []);
    useEffect(() => { recharger(); }, [recharger]);

    // Le texte d'attente avance tout seul : il raconte le travail réel, dont on
    // connaît l'ordre même si on ne connaît pas la durée.
    useEffect(() => {
        if (!enCours) { setEtape(0); return; }
        const liste = enCours === 'papier' ? ATTENTE_PAPIER : ATTENTE_VIDEO;
        const t = setInterval(() => setEtape((n) => Math.min(n + 1, liste.length - 1)), enCours === 'papier' ? 4000 : 2600);
        return () => clearInterval(t);
    }, [enCours]);

    const ouvrirFiche = (m: MaRecette) => {
        const fiche = versFiche(m);
        if (!fiche) return;
        haptic(8);
        // La fiche flottante de l'app : même feuille que pour les recettes du
        // site, donc minuteur, liste de courses et planificateur compris.
        window.dispatchEvent(new CustomEvent('openRecipeFromPlanner', { detail: fiche }));
    };

    /** La photo du plat, faite après coup : la fiche n'attend pas pour exister. */
    const photographier = async (m: MaRecette) => {
        if (m.recipe?.imageIA) return null;
        setEnPhoto((l) => [...l, m.id]);
        const image = await genererImage(m.id);
        setEnPhoto((l) => l.filter((x) => x !== m.id));
        if (image) setMesRecettes((liste) => liste.map((x) => (x.id === m.id && x.recipe ? { ...x, recipe: { ...x.recipe, image, imageIA: true } } : x)));
        return image;
    };

    const lancer = async () => {
        const url = lien.trim();
        if (!url || enCours) return;
        setErreur('');
        setEnCours('video');
        haptic(10);
        const r = await importerVideo(url);
        setEnCours(null);
        if (!r.ok) { setErreur(r.raison || "Je n'ai pas pu lire cette vidéo."); return; }
        setLien('');
        await recharger();
        if (r.recette) {
            // La vignette de la vidéo tient lieu de photo le temps que la vraie arrive.
            ouvrirFiche(r.recette);
            photographier(r.recette);
        }
    };

    const choisirPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const fichiers = Array.from(e.target.files || []).slice(0, 4 - photos.length);
        e.target.value = '';
        if (!fichiers.length) return;
        setErreur('');
        try {
            const reduites = await Promise.all(fichiers.map((f) => reduirePhoto(f)));
            setPhotos((p) => [...p, ...reduites].slice(0, 4));
        } catch {
            setErreur("Je n'arrive pas à ouvrir cette photo.");
        }
    };

    const validerPapier = async () => {
        if (!photos.length || enCours) return;
        setErreur('');
        setEnCours('papier');
        haptic(10);
        const r = await importerPapier(photos);
        if (!r.ok || !r.recette) {
            setEnCours(null);
            setErreur(r.raison || "Je n'ai pas pu lire ces photos.");
            return;
        }
        setPhotos([]);
        await recharger();
        // Sans vidéo, il n'y a pas d'image d'attente : on attend la photo du plat
        // avant d'ouvrir la fiche (elle s'ouvre quand même si la photo échoue).
        const image = await photographier(r.recette);
        setEnCours(null);
        const recette = r.recette.recipe && image ? { ...r.recette, recipe: { ...r.recette.recipe, image, imageIA: true } } : r.recette;
        ouvrirFiche(recette);
    };

    const oublier = async (e: React.MouseEvent, m: MaRecette) => {
        e.stopPropagation();
        haptic(8);
        setMesRecettes((liste) => liste.filter((x) => x.id !== m.id));
        await oublierRecette(m.id);
    };

    const pretes = mesRecettes.filter((m) => m.statut === 'prete' && m.recipe);

    return (
        /* Dans le cadre de bureau, l'écran s'installe DANS le panneau : ni fond
           opaque par-dessus la page, ni flèche de retour — la barre de gauche
           reste là et c'est elle qui fait la navigation. */
        <div className={embedded ? styles.embedded : styles.root}>
            <header className={styles.head}>
                {!embedded && (
                    <button className={styles.back} onClick={onClose} aria-label="Fermer">
                        <svg viewBox="0 0 8 14" fill="none" width="13" height="13">
                            <path d="M7 1L1 7l6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </button>
                )}
                <h1 className={styles.title}>Mes recettes</h1>
            </header>

            <div className={styles.champ}>
                <input
                    ref={saisieRef}
                    className={styles.saisie}
                    value={lien}
                    onChange={(e) => setLien(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); lancer(); } }}
                    placeholder="Lien TikTok ou YouTube"
                    type="url"
                    inputMode="url"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="go"
                />
                <button className={styles.go} onClick={lancer} disabled={!lien.trim() || !!enCours}>
                    {enCours === 'video' ? '…' : 'Ajouter'}
                </button>
            </div>

            {/* Sans « capture » : iOS propose alors l'appareil photo, la photothèque
                et les fichiers — de quoi prendre la feuille ou retrouver un cliché. */}
            <input
                ref={fichierRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={choisirPhotos}
            />
            <div className={styles.papier}>
                <button
                    className={styles.papierBouton}
                    onClick={() => fichierRef.current?.click()}
                    disabled={!!enCours || photos.length >= 4}
                >
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
                        <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.3-1.8A1.5 1.5 0 0 1 10.6 3.6h2.8a1.5 1.5 0 0 1 1.2.6L15.9 6h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                        <circle cx="12" cy="12.4" r="3.4" stroke="currentColor" strokeWidth="1.7" />
                    </svg>
                    {photos.length ? 'Ajouter une page' : 'Recette papier'}
                </button>
                {photos.length > 0 && (
                    <button className={styles.valider} onClick={validerPapier} disabled={!!enCours} aria-label="Valider">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                            <path d="M5 12.5l4.2 4.2L19 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        Valider
                    </button>
                )}
            </div>
            {photos.length > 0 && (
                <div className={styles.pages}>
                    {photos.map((p, i) => (
                        <div key={i} className={styles.page}>
                            <img src={p} alt="" />
                            {!enCours && (
                                <button
                                    className={styles.pageOubli}
                                    onClick={() => setPhotos((l) => l.filter((_, j) => j !== i))}
                                    aria-label="Retirer cette photo"
                                >✕</button>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {enCours && (
                <div className={styles.travail}>
                    <div className={styles.rond} />
                    <div className={styles.travailTexte}>{(enCours === 'papier' ? ATTENTE_PAPIER : ATTENTE_VIDEO)[etape]}</div>
                </div>
            )}

            {erreur && <div className={styles.erreur}>{erreur}</div>}

            <div className={styles.liste}>
                {pretes.map((m) => (
                    <div key={m.id} className={styles.carte}>
                        <button className={styles.principal} onClick={() => ouvrirFiche(m)}>
                            <div className={`${styles.cadreVignette} ${enPhoto.includes(m.id) ? styles.enPhoto : ''}`}>
                                {m.recipe?.image
                                    ? <img className={styles.vignette} src={m.recipe.image} alt="" loading="lazy" />
                                    : <div className={styles.vignette} />}
                            </div>
                            <div className={styles.infos}>
                                <div className={styles.nom}>{m.recipe?.title}</div>
                                <div className={styles.meta}>
                                    {m.recipe?.papier ? 'Papier · ' : m.recipe?.auteur ? `@${m.recipe.auteur} · ` : ''}
                                    {formatMinutes((m.recipe?.prepTime || 0) + (m.recipe?.cookTime || 0)) || '—'}
                                </div>
                            </div>
                        </button>
                        <button className={styles.oubli} onClick={(e) => oublier(e, m)} aria-label="Retirer">✕</button>
                    </div>
                ))}
            </div>
        </div>
    );
}
