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
    genererImage, importerPapier, importerVideo, lireMaRecette, listerMesRecettes, oublierRecette, reduirePhoto, versFiche,
    type MaRecette,
} from '@/mobile/lib/mesRecettes';
import {
    accepterRecue, adressesRecentes, envoyerInvitation, envoyerRecette, marquerLues, prevenirSoiMeme, recettesRecues, refuserRecue, type Recue,
} from '@/mobile/lib/envois';
import BulleEnvois from '@/components/BulleEnvois/BulleEnvois';
import styles from './MesRecettes.module.css';

const ATTENTE_VIDEO = ['On ouvre la vidéo…', 'On écoute ce qui se dit…', 'On note les ingrédients…', 'On met la recette au propre…'];
const REPONSES_ENVOI: Record<string, string> = {
    adresse: "Cette adresse n'a pas l'air valide.",
    toi: "C'est ta propre adresse.",
    deja: 'Cette recette attend déjà cette personne.',
    introuvable: 'Je ne retrouve plus cette recette.',
    limite: "Tu as atteint les 20 envois de la journée. Reviens demain.",
};

const ATTENTE_PAPIER = ['On lit ta feuille…', 'On recopie les ingrédients…', 'On remet les étapes dans l’ordre…', 'On dresse l’assiette…'];

/** « Préparation 15 min · Cuisson 20 min · Total 35 min » : chaque durée nommée, celles qui n'existent pas sont omises. */
function dureesDetail(r?: { prepTime?: number; cookTime?: number } | null): string {
    const prep = r?.prepTime || 0;
    const cuisson = r?.cookTime || 0;
    const morceaux: string[] = [];
    if (prep) morceaux.push(`Préparation ${formatMinutes(prep)}`);
    if (cuisson) morceaux.push(`Cuisson ${formatMinutes(cuisson)}`);
    if (prep && cuisson) morceaux.push(`Total ${formatMinutes(prep + cuisson)}`);
    return morceaux.join(' · ') || '—';
}

export default function MesRecettes({ onClose, embedded = false }: { onClose?: () => void; embedded?: boolean }) {
    const [lien, setLien] = useState('');
    const [enCours, setEnCours] = useState<null | 'video' | 'papier'>(null);
    const [etape, setEtape] = useState(0);
    const [erreur, setErreur] = useState('');
    /** Confirmation douce (envoi réussi, recette ajoutée). */
    const [envoye, setEnvoye] = useState('');
    /** Personne sans compte dont l'e-mail n'a pas pu partir : on propose de la prévenir soi-même. */
    const [aPrevenir, setAPrevenir] = useState(false);
    const [mesRecettes, setMesRecettes] = useState<MaRecette[]>([]);
    const [photos, setPhotos] = useState<string[]>([]);
    /** Fiches dont la photo est en train d'être faite. */
    const [enPhoto, setEnPhoto] = useState<string[]>([]);
    const [onglet, setOnglet] = useState<'recettes' | 'recues'>('recettes');
    /** Recette dont le panneau « Envoyer à… » est ouvert. */
    const [envoiPour, setEnvoiPour] = useState<string | null>(null);
    const [adresse, setAdresse] = useState('');
    const [envoiEnCours, setEnvoiEnCours] = useState(false);
    const [retourEnvoi, setRetourEnvoi] = useState('');
    const [recues, setRecues] = useState<Recue[]>([]);
    /** Reçues qui étaient nouvelles à l'ouverture : on les marque « Nouvelle » même après lecture. */
    const [nouvelles, setNouvelles] = useState<string[]>([]);
    const [recuesChargees, setRecuesChargees] = useState(false);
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
    const photosEnCours = useRef<Map<string, Promise<string | null>>>(new Map());
    const photographier = (m: MaRecette): Promise<string | null> => {
        if (m.recipe?.imageIA) return Promise.resolve(null);
        // Une seule génération par recette à la fois : l'envoi et l'import s'appuient sur la même.
        const deja = photosEnCours.current.get(m.id);
        if (deja) return deja;
        setEnPhoto((l) => [...l, m.id]);
        const p = genererImage(m.id).then((image) => {
            setEnPhoto((l) => l.filter((x) => x !== m.id));
            photosEnCours.current.delete(m.id);
            if (image) setMesRecettes((liste) => liste.map((x) => (x.id === m.id && x.recipe ? { ...x, recipe: { ...x.recipe, image, imageIA: true } } : x)));
            return image;
        });
        photosEnCours.current.set(m.id, p);
        return p;
    };

    // Recettes restées sans photo (génération ratée, import plus ancien) : on la
    // refait une fois par visite, sans rien demander.
    const photosTentees = useRef<Set<string>>(new Set());
    useEffect(() => {
        const sans = mesRecettes.filter((m) => m.statut === 'prete' && m.recipe?.title && !m.recipe?.imageIA && !photosTentees.current.has(m.id)).slice(0, 3);
        for (const m of sans) { photosTentees.current.add(m.id); photographier(m); }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mesRecettes]);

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

    // Ouvrir « Reçues » : on lit la boîte, puis la bulle repart à zéro.
    useEffect(() => {
        if (onglet !== 'recues') return;
        let vivant = true;
        (async () => {
            const liste = await recettesRecues();
            if (!vivant) return;
            setRecues(liste);
            setNouvelles(liste.filter((r) => !r.lue).map((r) => r.id));
            setRecuesChargees(true);
            if (liste.some((r) => !r.lue)) marquerLues();
        })();
        return () => { vivant = false; };
    }, [onglet]);

    const ouvrirEnvoi = (m: MaRecette) => {
        haptic(8);
        setRetourEnvoi('');
        setAdresse('');
        setEnvoiPour((cur) => (cur === m.id ? null : m.id));
    };

    const envoyer = async (m: MaRecette, a = adresse) => {
        const cible = a.trim();
        if (!cible || envoiEnCours) return;
        setEnvoiEnCours(true);
        setRetourEnvoi('');
        try {
            // La personne doit recevoir la recette AVEC la photo du plat (faite par OpenAI), pas avec
            // la vignette de la vidéo : si elle n'est pas encore prête, on l'attend avant d'envoyer.
            let sansPhoto = false;
            if (!m.recipe?.imageIA) {
                setRetourEnvoi('Je prépare la photo du plat avant d’envoyer…');
                const image = await photographier(m);
                setRetourEnvoi('');
                // Relue dans la liste si la génération avait déjà été lancée ailleurs.
                const relue = image || (await lireMaRecette(m.id))?.recipe?.imageIA;
                sansPhoto = !relue;
            }
            const r = await envoyerRecette(cible, m.id);
            if (r === 'envoyee' || r === 'invitee') {
                haptic(10);
                setRetourEnvoi('');
                setEnvoiPour(null);
                setErreur('');
                setAPrevenir(false);
                if (r === 'envoyee') {
                    setEnvoye(`Envoyée à ${cible.toLowerCase()}. Elle la verra dans « Reçues », avec une pastille.${sansPhoto ? ' La photo du plat n’a pas pu être préparée : elle est partie avec l’image d’origine.' : ''}`);
                } else {
                    // Pas de compte : la recette l'attend, et un e-mail l'invite à se connecter.
                    setEnvoye(`${cible.toLowerCase()} n'a pas encore de compte. La recette l'attend…`);
                    const parti = await envoyerInvitation(cible);
                    if (parti) {
                        setEnvoye(`${cible.toLowerCase()} n'a pas encore de compte : je lui ai écrit pour expliquer le site. La recette l'attend dans « Reçues ».`);
                    } else {
                        setEnvoye(`${cible.toLowerCase()} n'a pas encore de compte. La recette l'attend, mais l'e-mail n'a pas pu partir : préviens la personne toi-même.`);
                        setAPrevenir(true);
                    }
                }
            } else {
                setRetourEnvoi(REPONSES_ENVOI[r] || "Je n'ai pas pu envoyer cette recette.");
            }
        } catch (e) {
            setRetourEnvoi(e instanceof Error && e.message === 'service'
                ? "L'envoi de recettes n'est pas encore activé sur le site. Réessaie un peu plus tard."
                : "Je n'ai pas pu envoyer cette recette. Vérifie ta connexion.");
        }
        setEnvoiEnCours(false);
    };

    const ouvrirRecue = (r: Recue) => {
        const fiche = versFiche({ id: r.id, statut: 'prete', source_url: r.recipe.sourceUrl || '', created_at: r.created_at, recipe: r.recipe });
        if (!fiche) return;
        haptic(8);
        window.dispatchEvent(new CustomEvent('openRecipeFromPlanner', { detail: { ...fiche, perso: false, recuDe: r.de_nom } }));
    };

    const ajouterRecue = async (r: Recue) => {
        haptic(10);
        if (await accepterRecue(r)) {
            setRecues((l) => l.filter((x) => x.id !== r.id));
            setEnvoye(`« ${r.recipe.title} » est dans Mes recettes.`);
            recharger();
        } else {
            setErreur("Je n'ai pas pu l'ajouter à tes recettes.");
        }
    };

    const refuserRecueUI = async (r: Recue) => {
        haptic(8);
        setRecues((l) => l.filter((x) => x.id !== r.id));
        await refuserRecue(r.id);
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
                <div>
                    {embedded && <div className={styles.pageKicker}>Ma bibliothèque</div>}
                    <h1 className={styles.title}>Mes recettes</h1>
                </div>
            </header>

            <div className={styles.onglets} role="tablist">
                <button role="tab" aria-selected={onglet === 'recettes'} className={`${styles.onglet} ${onglet === 'recettes' ? styles.ongletActif : ''}`} onClick={() => setOnglet('recettes')}>Mes recettes</button>
                <button role="tab" aria-selected={onglet === 'recues'} className={`${styles.onglet} ${onglet === 'recues' ? styles.ongletActif : ''}`} onClick={() => setOnglet('recues')}>
                    Reçues <BulleEnvois className={styles.bulleOnglet} />
                </button>
            </div>

            {envoye && (
                <div className={styles.envoye} role="status">
                    {envoye}
                    {aPrevenir && <button className={styles.prevenir} onClick={() => prevenirSoiMeme()}>Lui envoyer le lien</button>}
                </div>
            )}

            {onglet === 'recues' ? (
                <div className={styles.liste}>
                    {recuesChargees && recues.length === 0 && (
                        <p className={styles.videRecues}>Rien de reçu pour l’instant. Quand quelqu’un t’envoie une recette, elle arrive ici.</p>
                    )}
                    {recues.map((r) => (
                        <div key={r.id} className={styles.bloc}>
                            <div className={styles.carte}>
                                <button className={styles.principal} onClick={() => ouvrirRecue(r)}>
                                    <div className={styles.cadreVignette}>
                                        {r.recipe.image
                                            ? <img className={styles.vignette} src={r.recipe.image} alt="" loading="lazy" />
                                            : <div className={styles.vignette} />}
                                    </div>
                                    <div className={styles.infos}>
                                        <div className={styles.nom}>{r.recipe.title}</div>
                                        <div className={styles.meta}>
                                            {nouvelles.includes(r.id) && <span className={styles.nouvelle}>Nouvelle · </span>}
                                            <span className={styles.expediteur}>De {r.de_nom}</span>
                                        </div>
                                    </div>
                                </button>
                                <button className={styles.ajouter} onClick={() => ajouterRecue(r)}>Ajouter</button>
                                <button className={styles.oubli} onClick={() => refuserRecueUI(r)} aria-label="Refuser">✕</button>
                            </div>
                        </div>
                    ))}
                </div>
            ) : (<>

            <div className={styles.champ}>
                {/* Une seule pilule : le lien se colle, la flèche dorée l'ajoute. */}
                <div className={styles.pilule}>
                    <svg className={styles.piluleIcone} viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                        <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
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
                    <button className={styles.go} onClick={lancer} disabled={!lien.trim() || !!enCours} aria-label="Ajouter la recette" title="Ajouter la recette">
                        {enCours === 'video'
                            ? <span className={styles.goAttente} />
                            : <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                    </button>
                </div>
                {/* Recette papier : un simple bouton rond, l'appareil photo ou la photothèque. */}
                <button
                    className={styles.papierBouton}
                    onClick={() => fichierRef.current?.click()}
                    disabled={!!enCours || photos.length >= 4}
                    aria-label={photos.length ? 'Ajouter une page' : 'Recette papier : photographier une feuille'}
                    title={photos.length ? 'Ajouter une page' : 'Recette papier'}
                >
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
                        <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.3-1.8A1.5 1.5 0 0 1 10.6 3.6h2.8a1.5 1.5 0 0 1 1.2.6L15.9 6h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                        <circle cx="12" cy="12.4" r="3.4" stroke="currentColor" strokeWidth="1.7" />
                    </svg>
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
            {photos.length > 0 && (
                <div className={styles.papier}>
                    <span className={styles.papierCompte}>{photos.length} page{photos.length > 1 ? 's' : ''} de recette papier</span>
                    <button className={styles.valider} onClick={validerPapier} disabled={!!enCours} aria-label="Valider">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                            <path d="M5 12.5l4.2 4.2L19 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        Valider
                    </button>
                </div>
            )}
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
                    <div key={m.id} className={styles.bloc}>
                    <div className={styles.carte}>
                        <button className={styles.principal} onClick={() => ouvrirFiche(m)}>
                            <div className={`${styles.cadreVignette} ${enPhoto.includes(m.id) ? styles.enPhoto : ''}`}>
                                {m.recipe?.image
                                    ? <img className={styles.vignette} src={m.recipe.image} alt="" loading="lazy" />
                                    : <div className={styles.vignette} />}
                            </div>
                            <div className={styles.infos}>
                                <div className={styles.nom}>{m.recipe?.title}</div>
                                {/* Reçue d'un ami : son pseudo et son avatar remplacent le @ de la vidéo. */}
                                {m.recipe?.recuDe ? (
                                    <div className={styles.meta}><span className={styles.expediteur}>De {m.recipe.recuDe}</span></div>
                                ) : (
                                    <>
                                        {(m.recipe?.papier || m.recipe?.auteur) && (
                                            <div className={styles.meta}>{m.recipe?.papier ? 'Papier' : `@${m.recipe?.auteur}`}</div>
                                        )}
                                        <div className={styles.meta}>{dureesDetail(m.recipe)}</div>
                                    </>
                                )}
                            </div>
                        </button>
                        <button className={`${styles.envoyer} ${envoiPour === m.id ? styles.envoyerOn : ''}`} onClick={() => ouvrirEnvoi(m)} aria-label="Envoyer à quelqu'un" aria-expanded={envoiPour === m.id}>
                            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5z" /></svg>
                        </button>
                        <button className={styles.oubli} onClick={(e) => oublier(e, m)} aria-label="Retirer">✕</button>
                    </div>
                    {envoiPour === m.id && (
                        <div className={styles.envoi}>
                            <div className={styles.envoiTitre}>Envoyer à quelqu’un qui a un compte</div>
                            <div className={styles.envoiLigne}>
                                <input
                                    className={styles.envoiChamp}
                                    type="email"
                                    inputMode="email"
                                    autoCapitalize="off"
                                    autoCorrect="off"
                                    spellCheck={false}
                                    autoFocus
                                    value={adresse}
                                    onChange={(e) => { setAdresse(e.target.value); setRetourEnvoi(''); }}
                                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); envoyer(m); } }}
                                    placeholder="Son adresse Gmail"
                                />
                                <button className={styles.envoiGo} onClick={() => envoyer(m)} disabled={!adresse.trim() || envoiEnCours}>
                                    {envoiEnCours ? '…' : 'Envoyer'}
                                </button>
                            </div>
                            {adressesRecentes().length > 0 && (
                                <div className={styles.recents}>
                                    {adressesRecentes().map((a) => (
                                        <button key={a} className={styles.recent} onClick={() => envoyer(m, a)} disabled={envoiEnCours}>{a}</button>
                                    ))}
                                </div>
                            )}
                            {retourEnvoi && <div className={styles.envoiRetour}>{retourEnvoi}</div>}
                        </div>
                    )}
                    </div>
                ))}
            </div>
            </>)}
        </div>
    );
}
