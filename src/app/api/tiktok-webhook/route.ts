import { NextResponse } from 'next/server';
import { ipDe, trop } from '@/lib/garde-api';
import { mockRecipes } from '@/data/mockData';

// Menu du raccourci iOS : pays, catégories et thématiques (sans emojis).
// Le tri alphabétique français (accents ignorés) est appliqué au runtime —
// on peut ajouter un item n'importe où dans la liste, l'ordre reste garanti.
const MENU_ITEMS = [
    "Accompagnements", "Afrique", "Airfryer", "Apéritifs", "Asie", "Astuces",
    "Barbecue", "Bébé", "C'est l'hiver", "Cocktails", "Desserts", "Entrées", "Épicé", "Espagne",
    "Express", "Famille", "France", "Gratins", "Grèce", "Healthy", "Italie",
    "Les Glaces", "Liban", "Mexique", "Minceur", "Noël", "Orient", "Pas Cher",
    "Pâques", "Pâtes", "Pâtisserie", "Plats", "Poissons et crustacés", "Portugal",
    "Rafraîchissements", "Restaurants", "Salades", "Sandwichs",
    "Sans gluten", "Sans lactose", "Sans sel", "Sans sucre", "Sauces",
    "Simplissime", "Soupes", "Tarte", "USA", "Végétarien", "Voilà l'été"
];

/**
 * Comparaison tolérante aux accents : le raccourci renvoie tantôt « Bébé »,
 * tantôt « Bebe », et une fois sur deux le texte revient mal encodé du
 * presse-papiers iOS. Un menu qui s'écrit « Grèce » ou « Pâques » ne peut pas
 * dépendre de l'accent pour se reconnaître.
 */
const sansAccents = (t: string) =>
    (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function getSortedMenu(): string[] {
    return [...MENU_ITEMS].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
}

/**
 * Le menu en TEXTE, un nom par ligne, dans l'ordre alphabétique.
 *
 * C'est la forme dont l'ordre traverse iOS intact : « Scinder le texte » par
 * nouvelles lignes rend une liste, et une liste garde son ordre.
 */
function menuTexte(): string {
    return getSortedMenu().join('\n');
}

// 1ʳᵉ branche (appel sans URL) : c'est CELLE que le raccourci iOS frappe pour
// afficher son menu. Depuis le 2026-09-11, le raccourci fait « Obtenir le
// contenu de l'URL » → « Scinder le texte selon Nouvelles lignes » → « Choisir
// dans » : il lui faut du TEXTE, un nom par ligne, dans l'ordre voulu.
//
// Pourquoi plus de JSON : iOS reconstruisait un dictionnaire, qui n'a pas
// d'ordre — le menu sortait en vrac (« Soupes, Astuces… ») quel que soit le
// tri envoyé. Et « Choisir dans » ignorait le tableau `pays` qu'on lui
// donnait à la place. Une liste née de « Scinder le texte », elle, garde
// l'ordre des lignes.
function buildMenuResponse() {
    const response = new Response(menuTexte(), {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return response;
}

// 2ᵉ branche (URL présente mais pas de pays) : c'est ELLE que frappe le
// raccourci lancé depuis le partage TikTok — son premier appel transmet déjà
// le lien. Même réponse que la 1ʳᵉ branche : le menu en TEXTE, un nom par
// ligne, que le raccourci scinde puis propose. Le JSON d'avant y arrivait
// comme un seul bloc, et la liste n'offrait qu'un choix : le JSON entier.
function buildCountryPromptResponse() {
    return buildMenuResponse();
}

export async function POST(request: Request) {
    return handleRequest(request);
}

export async function GET(request: Request) {
    return handleRequest(request);
}

/**
 * Au-delà de RAFALE ajouts dans l'heure, la recette entre en file avec
 * « [skip ci] » : pas de workflow lancé tout de suite, c'est le passage
 * horaire (cron à H:15 de auto-recipe.yml) qui la traite. Rien n'est refusé,
 * et un secret qui fuiterait ne peut pas déclencher un run par appel.
 */
const RAFALE = 15;
/** Garde-fou absolu : au-delà, la file est jugée anormale (boucle, abus). */
const FILE_MAX = 300;

async function addToQueue(videoUrl: string, country: string, differer: boolean) {
    const githubToken = process.env.GITHUB_PAT;
    const githubRepo = process.env.GITHUB_REPO || 'm4nur0ssi/Ag---Projet-site-cuisine';
    const queuePath = 'tiktok-bot/queue.json';

    try {
        // 1. Lire le fichier actuel
        const getRes = await fetch(`https://api.github.com/repos/${githubRepo}/contents/${queuePath}`, {
            headers: { 'Authorization': `Bearer ${githubToken}`, 'Accept': 'application/vnd.github.v3+json' }
        });
        let currentData: any = { queue: [] };
        let fileSha = undefined;

        if (getRes.ok) {
            const getFile = await getRes.json();
            fileSha = getFile.sha;
            try {
                currentData = JSON.parse(Buffer.from(getFile.content, 'base64').toString());
            } catch (e) {
                // If the file is empty or invalid JSON, we just start fresh
                currentData = { queue: [] };
            }
        } else if (getRes.status === 401 || getRes.status === 403) {
            return { ok: false, error: 'Token GitHub invalide ou manquant (env GITHUB_PAT).' };
        } else if (getRes.status !== 404) {
            return { ok: false, error: 'Erreur inattendue Github API: ' + getRes.statusText };
        }

        // 2. Vérifier les doublons
        if (!currentData.queue) currentData.queue = [];

        // 2.a - Doublon dans la file d'attente ?
        const isDuplicateInQueue = currentData.queue.some((item: any) => item.videoUrl === videoUrl);
        if (isDuplicateInQueue) {
            return { ok: false, error: 'already_queued', message: '⚠️ Cette recette est déjà en file d\'attente !' };
        }

        // 2.b - Doublon déjà publié ?
        const match = videoUrl.match(/video\/(\d+)/);
        const videoId = match ? match[1] : null;
        if (videoId) {
            const isAlreadyPublished = mockRecipes.some(r => r.videoHtml && r.videoHtml.includes(videoId));
            if (isAlreadyPublished) {
                return { ok: false, error: 'already_published', message: '✅ Cette recette est déjà publiée sur le site !' };
            }
        }

        if (currentData.queue.length >= FILE_MAX) {
            return { ok: false, error: 'queue_full', message: `⚠️ La file contient déjà ${currentData.queue.length} recettes. Réessaie quand elle aura avancé.` };
        }

        currentData.queue.push({ videoUrl, country, timestamp: new Date().toISOString() });

        // 3. Sauvegarder sur GitHub
        const payload: any = {
            message: differer
                ? '➕ Nouvelle recette distante en attente [skip ci]'
                : '➕ Nouvelle recette distante en attente',
            content: Buffer.from(JSON.stringify(currentData, null, 2)).toString('base64')
        };

        if (fileSha) {
            payload.sha = fileSha; // Requis pour mettre à jour un fichier existant
        }

        const putRes = await fetch(`https://api.github.com/repos/${githubRepo}/contents/${queuePath}`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${githubToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        if (!putRes.ok) {
            const errorDetails = await putRes.text();
            return { ok: false, error: 'Erreur lors de la sauvegarde sur Github: ' + errorDetails };
        }

        return { ok: true, position: currentData.queue.length };
    } catch (e: any) {
        return { ok: false, error: e.message };
    }
}

async function handleRequest(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const secret = searchParams.get('secret') || '';
        const action = searchParams.get('action') || '';
        const checkOnly = searchParams.get('checkOnly') === 'true';

        let body: any = {};
        let rawBodyText = '';
        if (request.method === 'POST') {
            // Lire le body UNE SEULE FOIS en texte brut, puis tenter le parse JSON
            try { rawBodyText = await request.text(); } catch (e) { }
            if (rawBodyText) {
                try { body = JSON.parse(rawBodyText); } catch (e) { }
            }
        }

        const finalSecret = secret || body.secret || '';
        const envSecret = process.env.WEBHOOK_SECRET || '2TlsVemp';

        if (finalSecret !== envSecret) {
            return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
        }
        /*
         * Le bon secret ouvre une file qui fait tourner GitHub Actions avec le
         * jeton du dépôt. Or ce secret a longtemps vécu en clair dans le code :
         * tant qu'il n'est pas changé, cette borne est ce qui sépare un
         * raccourci iPhone d'une boucle qui épuise les minutes du dépôt.
         */
        /*
         * Plus de refus ici (2026-12-15). Le compteur comptait AUSSI l'appel
         * « menu » de chaque lancement : 20 appels, c'était ~10 recettes par
         * heure, et la onzième était perdue (« Trop d'appels »). Le compteur
         * ne porte plus que sur les ajouts en file, plus bas, et au-delà il
         * met en file SANS lancer le workflow : le passage horaire reprend.
         */

        // --- MODE TIKTOK ---
        // Cherche l'URL dans les params GET, le body JSON, ou le texte brut du body
        let videoUrl = searchParams.get('url') || body.url || body.videoUrl || '';
        if (!videoUrl && rawBodyText && rawBodyText.includes('tiktok.com')) {
            videoUrl = rawBodyText.trim();
        }

        // --- MODE MENU PAYS (sans URL = afficher le menu des pays) ---
        // Le raccourci iOS appelle sans URL pour obtenir la liste des pays
        // Que ce soit avec checkOnly=true ou non
        if (!videoUrl) {
            /*
             * …sauf quand la catégorie, elle, est là : c'est alors le SECOND
             * appel du raccourci, celui qui met en cuisine, et il est parti
             * sans lien TikTok — le raccourci a été lancé depuis l'app au lieu
             * du bouton Partager, où le lien n'existe pas.
             *
             * Lui renvoyer le menu était exact mais illisible : l'iPhone
             * affichait le dictionnaire brut en notification, ce qui ressemble
             * à une panne. On répond en français ce qui s'est passé.
             */
            const choixDejaFait = searchParams.get('country') || body.country
                || searchParams.get('pays') || body.pays || body.selection || '';
            if (choixDejaFait) {
                return new Response(
                    `Aucun lien TikTok reçu (catégorie « ${choixDejaFait} »). Lance le raccourci depuis le bouton Partager de TikTok.`,
                    { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
                );
            }
            return buildMenuResponse();
        }

        // --- DETECTION DU PAYS ET DOUBLON ---
        let selectedCountry = searchParams.get('country') || body.country || searchParams.get('pays') || body.pays || body.selection || '';

        // Si c'est un POST avec du texte brut (souvent le cas des raccourcis iOS)
        if (!selectedCountry && request.method === 'POST' && rawBodyText) {
            // Si le corps contient juste le nom du pays ou "pays=France"
            if (rawBodyText.length < 50) {
                if (rawBodyText.includes('=')) {
                    selectedCountry = rawBodyText.split('=')[1];
                } else {
                    selectedCountry = rawBodyText.trim();
                }
            }
        }

        const githubToken = process.env.GITHUB_PAT;

        // On vérifie d'abord si la recette est DÉJÀ en base AVANT de demander le pays !
        if (!checkOnly) {
            let isDup = false;
            let dupMessage = '';

            // Check Github Queue via API (rapide)
            try {
                if (githubToken) {
                    const getRes = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPO || 'm4nur0ssi/Ag---Projet-site-cuisine'}/contents/tiktok-bot/queue.json`, {
                        headers: { 'Authorization': `Bearer ${githubToken}`, 'Accept': 'application/vnd.github.v3+json' }
                    });
                    if (getRes.ok) {
                        const data = JSON.parse(Buffer.from((await getRes.json()).content, 'base64').toString());
                        if (data.queue && data.queue.some((item: any) => item.videoUrl === videoUrl)) {
                            isDup = true; dupMessage = '⚠️ Cette recette est déjà en file d\'attente !';
                        }
                    }
                }
            } catch (e) { }

            // Check Published Recipes
            const match = videoUrl.match(/video\/(\d+)/);
            const videoId = match ? match[1] : null;
            if (!isDup && videoId && mockRecipes.some(r => r.videoHtml && r.videoHtml.includes(videoId))) {
                isDup = true; dupMessage = '✅ Cette recette est déjà publiée sur le site !';
            }

            if (isDup) {
                return new Response(dupMessage, {
                    status: 200,
                    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
                });
            }
        }

        // Étape 1 : Si on n'a pas de pays, on cherche partout dans les params et le body
        if (!selectedCountry) {
            const knownCountries = [
                "Accompagnements", "Accompagnement",
                "Afrique", "Airfryer", "Aperitifs", "Aperitif", "Apéritifs", "Apéritif", "Asie", "Astuces",
                "Barbecue", "Bbq", "Cocktails", "Cocktail",
                // « Bébé » manquait ici : le raccourci renvoie son choix dans une clé
                // que ce filet est seul à lire, et un mot absent de la liste vaut
                // « rien choisi » — le webhook renvoyait alors le menu, et l'iPhone
                // affichait le dictionnaire brut au lieu de lancer la recette.
                "Bébé", "Bebe", "Bébés", "Bebes",
                "C'est l'hiver", "Cest l'hiver", "C'est lhiver", "Hiver",
                "Desserts", "Dessert", "Entrees", "Entree", "Entrées", "Entrée",
                "Epice", "Epicé", "Épicé", "Espagne",
                "Express", "Famille", "France",
                "Glaces", "Glace", "Les Glaces",
                "Gratins", "Gratin", "Grece", "Grèce", "Healthy", "Italie", "Liban", "Mexique", "Portugal",
                "Noel", "Noël", "Orient", "Paques", "Pâques", "Pas Cher", "Pas-Cher",
                "Pates", "Pâtes", "Patisserie", "Pâtisserie",
                "Plats", "Plat",
                "Poissons et crustacés", "Poissons et crustaces", "Poissons", "Poisson", "Crustacés", "Crustaces",
                "Sandwichs", "Sandwich",
                "Rafraichissements", "Rafraîchissements",
                "Restaurants", "Restaurant",
                "Minceur",
                "Sans gluten", "Sans-gluten", "Sans lactose", "Sans-lactose",
                "Sans sucre", "Sans-sucre", "Sans sel", "Sans-sel",
                "Tarte", "Tartes",
                "Salades", "Salade", "Sauces", "Sauce", "Simplissime",
                "Soupes", "Soupe",
                "USA", "Vegetarien", "Végétarien",
                "Voilà l'été", "Voila l'été", "Voilà lété", "Eté", "Été"
            ];

            // Scan TOUS les paramètres de l'URL
            searchParams.forEach((val) => {
                if (!selectedCountry && val) {
                    const lval = sansAccents(val);
                    for (const c of knownCountries) {
                        if (lval.includes(sansAccents(c))) { selectedCountry = val; break; }
                    }
                }
            });

            // Scan TOUTES les clés du body (y compris Choixpays, selection, paysChoice...)
            if (!selectedCountry && body && typeof body === 'object') {
                for (const [key, val] of Object.entries(body)) {
                    if (!selectedCountry && typeof val === 'string') {
                        // Clé connue OU valeur qui ressemble à un pays
                        if (['Choixpays', 'choixpays', 'selection', 'paysChoice', 'pays', 'country'].includes(key)) {
                            selectedCountry = val;
                            break;
                        }
                        const lval = sansAccents(val);
                        for (const c of knownCountries) {
                            if (lval.includes(sansAccents(c))) { selectedCountry = val; break; }
                        }
                    }
                }
            }
        }

        // Si toujours pas de pays → on renvoie le menu (texte, lu par le raccourci)
        if (!selectedCountry) {
            console.log('🔍 Pays non trouvé — on affiche le menu de sélection');
            return buildCountryPromptResponse();
        }

        /*
         * La catégorie doit être UNE entrée du menu, telle quelle. Le 2026-09-11,
         * l'iPhone a renvoyé comme « catégorie » le menu JSON entier (le seul
         * élément d'une liste mal scindée) : il contenait « Restaurants »,
         * « Bébé », « Les Glaces »… et le bot, qui cherche ces mots DANS la
         * valeur, en a fait une fiche restaurant — une vidéo de téléphones
         * publiée sans passer le contrôle « est-ce une recette ? ».
         * Une valeur qui n'est pas au menu ne part plus en cuisine.
         */
        const canon = (t: string) => sansAccents(t).replace(/^[^a-z0-9]+/, '').trim();
        const choisie = MENU_ITEMS.find((m) => canon(m) === canon(selectedCountry));
        if (!choisie) {
            console.log(`🚫 Catégorie hors menu refusée : ${String(selectedCountry).slice(0, 80)}`);
            return new Response(
                'Catégorie non reconnue : la recette n’a pas été envoyée. Relance le raccourci et choisis une entrée de la liste.',
                { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
            );
        }
        selectedCountry = choisie;

        // Étape 2 : Si on a un pays (ou que c'est un POST forcé), on ENVOIE EN CUISINE !
        console.log(`✅ Webhook : Envoi en cuisine ! (Pays : ${selectedCountry || 'Autre'})`);

        const differer = trop(`tiktok:${ipDe(request)}`, RAFALE, 60 * 60_000);
        const queueResult: { ok: boolean; error?: string; message?: string; position?: number } =
            await addToQueue(videoUrl, selectedCountry || 'Autre', differer);

        // Message personnalisé si c'est un doublon
        if (queueResult.ok === false && queueResult.message) {
            return new Response(queueResult.message, {
                status: 200,
                headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            });
        }

        // Message d'erreur s'il y a eu un autre souci (ex: Token manquant)
        if (queueResult.ok === false) {
            return new Response(`Erreur: ${queueResult.error}. Verifiez la clé GITHUB_PAT sur Vercel !`, {
                status: 500,
                headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            });
        }

        if (differer) {
            return new Response(
                `En file d'attente (${queueResult.position}e) — beaucoup d'envois cette heure-ci, elle sera cuisinée au prochain passage automatique. (Pays: ${selectedCountry})`,
                { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
            );
        }

        return new Response(`C'est en cuisine ! (Pays: ${selectedCountry || 'Autre'})`, {
            status: 200,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
    } catch (err: any) {
        console.error('❌ Critical Error:', err.message);
        return NextResponse.json({ error: err.message, status: 'error' }, { status: 500 });
    }
}
