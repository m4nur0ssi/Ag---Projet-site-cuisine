/**
 * Lire une vidéo, en tirer une recette.
 * =====================================
 *
 * Le bot de la maison sait déjà faire ça depuis des mois
 * (`tiktok-bot/recipe-processor.js`) : on en reprend ici la mécanique qui a
 * fait ses preuves, réduite à ce dont le site a besoin — pas de WordPress, pas
 * de file d'attente, pas de publication. On lit la page, on écoute la voix, on
 * demande au modèle de mettre tout ça en forme, et c'est fini.
 *
 * Deux choses valent d'être sues avant de toucher à ce fichier :
 *
 *   • TikTok publie SA PROPRE transcription de la voix dans la page
 *     (`subtitleInfos`, piste « ASR »). C'est elle qui donne les vraies étapes
 *     — la légende, elle, ne contient presque jamais la recette ;
 *   • aucun cookie n'est nécessaire (mesuré : page de 420 ko, transcription
 *     comprise, sans session). On accepte quand même TIKTOK_SESSION_ID s'il
 *     traîne dans l'environnement, mais on ne compte pas dessus.
 */

const NAVIGATEUR = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

export interface VideoLue {
    videoId: string;
    url: string;
    /** La légende, telle que l'auteur l'a écrite. */
    description: string;
    auteur: string;
    vignette?: string;
    /** La voix de la vidéo, transcrite par TikTok. C'est la matière première. */
    transcription?: string;
}

export interface RecetteImportee {
    title: string;
    description: string;
    category: string;
    difficulty: string;
    prepTime: number;
    cookTime: number;
    servings: number;
    ingredients: { quantity: string; name: string }[];
    steps: string[];
    tags: string[];
}

/** Le tableau JSON qui suit `"<clé>":[` dans la page, crochets comptés à la main. */
function tableauJson(page: string, cle: string): any[] | null {
    const i = page.indexOf(`"${cle}":[`);
    if (i < 0) return null;
    const debut = page.indexOf('[', i);
    let profondeur = 0;
    let echappe = false;
    let chaine = false;
    for (let j = debut; j < page.length; j++) {
        const c = page[j];
        if (echappe) { echappe = false; continue; }
        if (c === '\\') { echappe = true; continue; }
        if (c === '"') { chaine = !chaine; continue; }
        if (chaine) continue;
        if (c === '[') profondeur++;
        else if (c === ']' && --profondeur === 0) {
            try { return JSON.parse(page.slice(debut, j + 1)); } catch { return null; }
        }
    }
    return null;
}

/** Le WebVTT débarrassé de ses horodatages : un texte suivi. */
function vttEnTexte(vtt: string): string {
    return vtt.split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && l !== 'WEBVTT' && !l.includes('-->') && !/^\d+$/.test(l))
        .join(' ');
}

/** La transcription de la vidéo, la voix française d'abord. */
async function transcriptionDepuisPage(html: string): Promise<string | undefined> {
    const pistes = tableauJson(html, 'subtitleInfos') || [];
    const rang = (p: any) => {
        const fr = String(p.LanguageCodeName || '').startsWith('fr');
        const voix = p.Source === 'ASR';
        return fr && voix ? 0 : fr ? 1 : voix ? 2 : 3;
    };
    for (const piste of pistes.slice().sort((a, b) => rang(a) - rang(b))) {
        if (!piste?.Url) continue;
        try {
            const r = await fetch(piste.Url, {
                headers: { 'User-Agent': NAVIGATEUR, Referer: 'https://www.tiktok.com/' },
            });
            if (!r.ok) continue;
            const texte = vttEnTexte(await r.text());
            if (texte.length > 40) return texte;
        } catch { /* piste suivante */ }
    }
    return undefined;
}

/** Les liens partagés depuis l'application sont courts : on les déplie. */
async function deplierLien(lien: string): Promise<string> {
    if (!/vm\.tiktok\.com|vt\.tiktok\.com/.test(lien)) return lien;
    try {
        const res = await fetch(lien, { redirect: 'follow', headers: { 'User-Agent': NAVIGATEUR } });
        return res.url || lien;
    } catch {
        return lien;
    }
}

/**
 * Un lien tel qu'on le colle. Sans « https:// » le plus souvent : c'est ce que
 * rend un copier-coller depuis la barre d'adresse d'un téléphone, et refuser
 * ça pour un motif de protocole n'aiderait personne.
 */
export function normaliserLien(lien: string): string {
    const propre = lien.trim().replace(/^[«"'\s]+|[»"'\s]+$/g, '');
    return /^https?:\/\//i.test(propre) ? propre : `https://${propre}`;
}

/** Le lien collé est-il exploitable ? Rend l'identifiant de la vidéo. */
export function identifiantVideo(url: string): string | null {
    return url.match(/\/video\/(\d+)/)?.[1] || url.match(/\/v\/(\d+)/)?.[1] || null;
}

export function estLienTikTok(lien: string): boolean {
    try {
        const h = new URL(normaliserLien(lien)).hostname.replace(/^www\./, '');
        return h === 'tiktok.com' || h.endsWith('.tiktok.com');
    } catch {
        return false;
    }
}

// ── YouTube ────────────────────────────────────────────────────────────────

/** L'identifiant à 11 caractères, quelle que soit la forme du lien collé. */
export function idYouTube(lien: string): string | null {
    try {
        const u = new URL(normaliserLien(lien));
        const h = u.hostname.replace(/^(www|m|music)\./, '');
        if (h === 'youtu.be') return u.pathname.slice(1, 12) || null;
        if (h !== 'youtube.com' && h !== 'youtube-nocookie.com') return null;
        const v = u.searchParams.get('v');
        if (v) return v.slice(0, 11);
        return u.pathname.match(/\/(?:shorts|embed|live|v)\/([\w-]{11})/)?.[1] || null;
    } catch {
        return null;
    }
}

export function estLienYouTube(lien: string): boolean {
    return !!idYouTube(lien);
}

/** Le WebVTT de YouTube : balises de mots et lignes répétées en défilement. */
function vttYouTube(vtt: string): string {
    const lignes: string[] = [];
    for (const brute of vtt.split(/\r?\n/)) {
        const l = brute.replace(/<[^>]+>/g, '').trim();
        if (!l || l === 'WEBVTT' || l.includes('-->') || /^(Kind|Language):/.test(l)) continue;
        if (lignes[lignes.length - 1] !== l) lignes.push(l);
    }
    return lignes.join(' ');
}

/**
 * Lit une vidéo YouTube : titre, auteur, description, et la voix quand YouTube
 * la livre. La page web cache ses sous-titres derrière un jeton ; l'API de
 * l'application mobile, elle, les donne (mesuré : client ANDROID puis IOS).
 * Depuis un centre de données YouTube peut refuser : la description, où les
 * auteurs de cuisine écrivent souvent la recette, prend alors le relais.
 */
export async function lireYouTube(lien: string): Promise<VideoLue> {
    const id = idYouTube(lien);
    if (!id) throw new Error("Ce lien ne mène pas à une vidéo YouTube que je sache lire.");
    const court = /\/shorts\//.test(lien);
    const clients = [
        { client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 30 }, ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip' },
        { client: { clientName: 'IOS', clientVersion: '20.10.4', deviceModel: 'iPhone16,2' }, ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)' },
    ];
    let titre = '';
    let auteur = '';
    let description = '';
    let transcription: string | undefined;
    for (const c of clients) {
        try {
            const r = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'User-Agent': c.ua },
                body: JSON.stringify({ context: { client: { ...c.client, hl: 'fr', gl: 'FR' } }, videoId: id }),
            });
            if (!r.ok) continue;
            const p = await r.json();
            const d = p?.videoDetails || {};
            titre ||= d.title || '';
            auteur ||= d.author || '';
            description ||= d.shortDescription || '';
            const pistes: any[] = p?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
            const rang = (t: any) => (String(t.languageCode).startsWith('fr') ? 0 : 1) + (t.kind === 'asr' ? 0 : 0.5);
            for (const t of pistes.slice().sort((a, b) => rang(a) - rang(b))) {
                try {
                    const u = String(t.baseUrl).replace(/&fmt=\w+/, '') + '&fmt=vtt';
                    const texte = vttYouTube(await (await fetch(u, { headers: { 'User-Agent': NAVIGATEUR } })).text());
                    if (texte.length > 40) { transcription = texte; break; }
                } catch { /* piste suivante */ }
            }
            if (transcription) break;
        } catch { /* client suivant */ }
    }
    if (!titre) {
        // L'oEmbed répond toujours : au moins le titre et l'auteur.
        const o = await fetch(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`);
        if (!o.ok) throw new Error("YouTube n'a pas voulu me montrer cette vidéo.");
        const info = await o.json();
        titre = info?.title || '';
        auteur = info?.author_name || '';
    }
    return {
        videoId: `yt-${id}`,
        url: court ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
        description: [titre, description].filter(Boolean).join('\n\n'),
        auteur,
        vignette: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        transcription,
    };
}

/** Le lecteur de la fiche : même rôle que l'embed TikTok du catalogue. */
export function embedYouTube(videoId: string, court: boolean): string {
    const id = videoId.replace(/^yt-/, '');
    return `<div class="youtube-embed" data-youtube-id="${id}" data-youtube-short="${court ? 1 : 0}"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="Vidéo YouTube" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>`;
}

/**
 * Lit la page de la vidéo. Deux chemins, du plus riche au plus maigre :
 * les données de réhydratation (légende + auteur exacts), puis l'oEmbed
 * public — qui, lui, répond toujours, même depuis un centre de données.
 */
export async function lireVideo(lien: string): Promise<VideoLue> {
    const url = await deplierLien(normaliserLien(lien));
    const cookie = [
        process.env.TIKTOK_SESSION_ID ? `sessionid=${process.env.TIKTOK_SESSION_ID}` : '',
        process.env.TIKTOK_WEBID ? `ttwid=${process.env.TIKTOK_WEBID}` : '',
    ].filter(Boolean).join('; ');

    let html = '';
    let finale = url;
    try {
        const res = await fetch(url, {
            headers: {
                'User-Agent': NAVIGATEUR,
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'fr-FR,fr;q=0.9',
                ...(cookie ? { Cookie: cookie } : {}),
            },
            redirect: 'follow',
        });
        html = await res.text();
        finale = res.url || url;
    } catch { /* la page nous est refusée : l'oEmbed prendra le relais */ }

    const videoId = identifiantVideo(finale) || identifiantVideo(url);
    if (!videoId) throw new Error("Ce lien ne mène pas à une vidéo TikTok que je sache lire.");

    const transcription = html ? await transcriptionDepuisPage(html) : undefined;

    const brut = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application\/json">([\s\S]*?)<\/script>/);
    if (brut) {
        try {
            const scope = JSON.parse(brut[1])?.__DEFAULT_SCOPE__ || {};
            const item = scope['webapp.video-detail']?.itemInfo?.itemStruct
                || scope['webapp.reflow.video.detail']?.itemInfo?.itemStruct;
            if (item?.desc) {
                const pseudo = item.author?.uniqueId;
                return {
                    videoId,
                    // L'adresse canonique, avec le vrai pseudo : le lien collé
                    // porte souvent « @a » (l'astuce de l'oEmbed) ou un lien
                    // court, et c'est ce lien-là qu'on montrera sous la fiche.
                    url: pseudo ? `https://www.tiktok.com/@${pseudo}/video/${videoId}` : finale,
                    description: item.desc,
                    auteur: item.author?.uniqueId || item.author?.nickname || '',
                    vignette: item.video?.cover || item.video?.dynamicCover,
                    transcription,
                };
            }
        } catch { /* on tente l'oEmbed */ }
    }

    // Repli : l'oEmbed public. Il ne donne ni la voix ni les étapes, mais il
    // donne toujours le titre et l'auteur — de quoi ne pas rentrer bredouille.
    const o = await fetch(`https://www.tiktok.com/oembed?url=https://www.tiktok.com/@a/video/${videoId}`);
    if (!o.ok) throw new Error("TikTok n'a pas voulu me montrer cette vidéo.");
    const info = await o.json();
    return {
        videoId,
        url: info?.author_url ? `${info.author_url}/video/${videoId}` : finale,
        description: info?.title || '',
        auteur: info?.author_name || '',
        vignette: info?.thumbnail_url,
        transcription,
    };
}

// ── Mise en forme par le modèle ────────────────────────────────────────────

const CONSIGNE = `Tu transformes une vidéo de cuisine en fiche recette pour un site français.

On te donne la légende de la vidéo et, quand elle existe, la TRANSCRIPTION DE LA VOIX. La voix est la source la plus fiable : les quantités et les gestes s'y trouvent. La légende sert surtout au titre et à l'ambiance.

Règles :
- Écris en français, sans emoji, sans hashtag, sans « dans cette vidéo » ni mention de TikTok ou YouTube.
- La vidéo peut être dans une autre langue : TRADUIS tout en français, le titre compris ("Crunchy Gnocchi Salat" devient "Salade de gnocchis croustillants"). Garde tel quel le nom propre d'un plat quand il n'a pas d'équivalent (tiramisu, tacos, parmigiana).
- Un titre court et appétissant (moins de 60 caractères), sans point final.
- "quantity" ne contient QUE la quantité : un nombre et son unité ("2", "200 g", "1 c. à s."). Jamais le nom de l'ingrédient, jamais un adjectif. Exemple : {"quantity":"1 kg","name":"pomme de terre"}, jamais {"quantity":"1","name":"kg de pomme de terre"}. Si la vidéo ne la donne pas, laisse la chaîne vide — n'invente rien. Les quantités en mots restent dans "quantity" : "1 pincée", "un peu", "au goût", "1 filet", "1 gros", "quelques gouttes". Une quantité absente de la source reste vide, mais ne vide JAMAIS une quantité écrite.
- "name" ne contient QUE l'ingrédient, au singulier quand c'est naturel ("filet de poulet", "moutarde à l'ancienne").
- Les étapes sont des phrases d'action, à l'impératif, une par geste réel, dans l'ordre où on les fait. Entre 3 et 12.
- Les ingrédients suivent l'ordre où ils servent dans la recette.
- category : exactement l'une de "aperitifs","entrees","plats","accompagnements","desserts","patisserie","glaces".
- difficulty : "facile", "moyen" ou "difficile". prepTime et cookTime en MINUTES, servings en nombre de personnes.
- tags : 2 à 5 mots simples (pays, régime, moment), sans dièse.
- Si ce n'est manifestement PAS une recette de cuisine, réponds {"recette":null}.

Schéma JSON exact :
{"recette":{"title":string,"description":string,"category":string,"difficulty":string,"prepTime":number,"cookTime":number,"servings":number,"ingredients":[{"quantity":string,"name":string}],"steps":[string],"tags":[string]}}`;

async function viaGroq(message: string): Promise<string> {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.GROQ_API_KEY}` },
        body: JSON.stringify({
            model: process.env.IMPORT_GROQ_MODEL || 'openai/gpt-oss-20b',
            temperature: 0.4,
            max_tokens: 2000,
            // Sans cette consigne, gpt-oss « réfléchit » dans le vide et rend une
            // réponse vide en ayant consommé tout le budget de sortie.
            reasoning_effort: 'low',
            response_format: { type: 'json_object' },
            messages: [
                { role: 'system', content: CONSIGNE },
                { role: 'user', content: message },
            ],
        }),
    });
    if (!res.ok) throw new Error(`Groq ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
    return (await res.json())?.choices?.[0]?.message?.content || '';
}

/** OpenAI : texte seul, ou texte et photos (la feuille papier). */
async function viaOpenai(consigne: string, message: string, photos: string[] = [], modele = 'gpt-4.1-mini'): Promise<string> {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify({
            model: process.env.IMPORT_OPENAI_MODEL || modele,
            temperature: 0.3,
            max_tokens: 2500,
            response_format: { type: 'json_object' },
            messages: [
                { role: 'system', content: consigne },
                {
                    role: 'user',
                    content: photos.length
                        ? [{ type: 'text', text: message }, ...photos.map((url) => ({ type: 'image_url', image_url: { url, detail: 'high' } }))]
                        : message,
                },
            ],
        }),
    });
    if (!res.ok) throw new Error(`OpenAI ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
    return (await res.json())?.choices?.[0]?.message?.content || '';
}

async function viaGemini(message: string): Promise<string> {
    const modele = process.env.IMPORT_GEMINI_MODEL || 'gemini-2.5-flash';
    const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modele}:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: CONSIGNE }] },
                contents: [{ role: 'user', parts: [{ text: message }] }],
                generationConfig: { responseMimeType: 'application/json', temperature: 0.4, maxOutputTokens: 2000 },
            }),
        },
    );
    if (!res.ok) throw new Error(`Gemini ${res.status}`);
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text).join('') || '';
}

/** Le JSON du modèle, même emballé dans du texte ou une clôture markdown. */
function lireJson(brut: string): any {
    if (!brut) return null;
    try { return JSON.parse(brut); } catch { /* il a bavardé autour */ }
    const debut = brut.indexOf('{');
    const fin = brut.lastIndexOf('}');
    if (debut < 0 || fin <= debut) return null;
    try { return JSON.parse(brut.slice(debut, fin + 1)); } catch { return null; }
}

const CATEGORIES = ['aperitifs', 'entrees', 'plats', 'accompagnements', 'desserts', 'patisserie', 'glaces'];

/**
 * Le modèle laisse parfois l'unité dans le nom (« 1 » + « kg de pomme de
 * terre ») : la liste de courses additionnerait alors des « 1 » sans unité.
 * On la remonte dans la quantité.
 */
const UNITE_EN_TETE = /^((?:k?g|mg|c?l|ml|dl|cuill[eè]res?|c\. ?à ?(?:s|c|soupe|café)\.?|cs|cc|pinc[ée]es?|sachets?|pots?|verres?|tasses?|bottes?|brins?|gousses?|tranches?|boîtes?|noix|filets?)\s+(?:de\s+|d['’]))(.+)$/i;
function rangerUnite(i: { quantity: string; name: string }): { quantity: string; name: string } {
    // « sel au goût » : la mention va dans la quantité, le nom reste « sel ».
    const gout = !i.quantity && i.name.match(/^(.+?)[\s,]+(au go[ûu]t|à volonté|selon (?:le )?go[ûu]t)$/i);
    if (gout) return { quantity: gout[2].toLowerCase(), name: gout[1].trim() };
    const m = i.name.match(UNITE_EN_TETE);
    // « gousse d'ail » sans quantité, ou « 1 gousse d'ail » : c'est un nom, on n'y touche pas.
    if (!m || !/\d/.test(i.quantity) || /[a-zà-ü]/i.test(i.quantity) || /^(gousses?|noix|filets?|brins?|tranches?)/i.test(m[1])) return i;
    return { quantity: `${i.quantity} ${m[1].replace(/\s+(de|d['’])\s*$/i, '').trim()}`, name: m[2].trim() };
}

/** Ce que le modèle rend n'est pas une recette tant qu'on ne l'a pas vérifié. */
function nettoyer(brut: any): RecetteImportee | null {
    const r = brut?.recette;
    if (!r || typeof r !== 'object') return null;
    const titre = String(r.title || '').trim();
    const etapes = Array.isArray(r.steps) ? r.steps.map((s: any) => String(s || '').trim()).filter(Boolean) : [];
    const ingredients = Array.isArray(r.ingredients)
        ? r.ingredients
            .map((i: any) => ({ quantity: String(i?.quantity ?? '').trim(), name: String(i?.name ?? '').trim() }))
            .filter((i: { name: string }) => i.name)
            .map(rangerUnite)
        : [];
    // Une fiche sans titre, sans gestes ou sans ingrédients n'est pas une recette :
    // mieux vaut le dire que de ranger une coquille vide dans la bibliothèque.
    if (!titre || etapes.length < 2 || ingredients.length < 2) return null;

    const entier = (v: any, defaut: number, max: number) => {
        const n = Math.round(Number(v));
        return Number.isFinite(n) && n > 0 && n <= max ? n : defaut;
    };
    return {
        title: titre.slice(0, 120),
        description: String(r.description || '').trim().slice(0, 600),
        category: CATEGORIES.includes(String(r.category)) ? String(r.category) : 'plats',
        difficulty: ['facile', 'moyen', 'difficile'].includes(String(r.difficulty)) ? String(r.difficulty) : 'moyen',
        prepTime: entier(r.prepTime, 15, 600),
        cookTime: entier(r.cookTime, 0, 600),
        servings: entier(r.servings, 4, 20),
        ingredients: ingredients.slice(0, 40),
        steps: etapes.slice(0, 20),
        tags: (Array.isArray(r.tags) ? r.tags : []).map((t: any) => String(t).replace(/^#/, '').trim()).filter(Boolean).slice(0, 5),
    };
}

/**
 * De la vidéo lue à la fiche. Groq d'abord (gratuit), OpenAI puis Gemini en repli — un
 * quota épuisé ne doit pas être le mot de la fin pour celui qui attend.
 */
export async function structurerRecette(video: VideoLue): Promise<RecetteImportee | null> {
    const message = JSON.stringify({
        legende: video.description || '(vide)',
        voix: video.transcription || '(pas de transcription disponible)',
        auteur: video.auteur || '(inconnu)',
    });

    const erreurs: string[] = [];
    for (const fournisseur of [
        { nom: 'Groq', actif: !!process.env.GROQ_API_KEY, appel: viaGroq },
        { nom: 'OpenAI', actif: !!process.env.OPENAI_API_KEY, appel: (m: string) => viaOpenai(CONSIGNE, m) },
        { nom: 'Gemini', actif: !!process.env.GEMINI_API_KEY, appel: viaGemini },
    ]) {
        if (!fournisseur.actif) continue;
        try {
            const recette = nettoyer(lireJson(await fournisseur.appel(message)));
            if (recette) return recette;
            erreurs.push(`${fournisseur.nom} : réponse inexploitable`);
        } catch (e: any) {
            erreurs.push(`${fournisseur.nom} : ${e.message}`);
        }
    }
    if (erreurs.length) console.error('[import-video]', erreurs.join(' | '));
    return null;
}

// ── La recette papier ──────────────────────────────────────────────────────

const CONSIGNE_PAPIER = `Tu recopies une recette de cuisine photographiée (feuille manuscrite, fiche imprimée, page de livre ou de magazine) en fiche recette pour un site français.

Règles :
- Recopie FIDÈLEMENT ce qui est écrit : quantités, ingrédients, gestes. N'invente aucune quantité ; si elle est illisible ou absente, laisse "quantity" vide.
- L'écriture peut être manuscrite et la photo de travers : lis avec soin, plusieurs photos peuvent être les pages d'une même recette, dans l'ordre.
- Écris en français, sans emoji. Traduis si la recette est dans une autre langue.
- Un titre court (moins de 60 caractères), sans point final. S'il n'y en a pas, donne au plat son nom le plus simple.
- "quantity" ne contient QUE la quantité et son unité ; "name" QUE l'ingrédient (avec ses précisions : « épices, mélange espagnol »). Les quantités en mots restent dans "quantity" : "1 pincée", "un peu", "au goût", "1 filet", "1 gros", "quelques gouttes". Une quantité absente de la source reste vide, mais ne vide JAMAIS une quantité écrite.
- Les ingrédients dans l'ordre où ils servent. Les étapes à l'impératif, une par geste, dans l'ordre, entre 2 et 15. Si la feuille ne donne que des ingrédients et un geste vague, écris les étapes évidentes qui manquent, sobrement.
- description : une phrase simple qui dit ce qu'est le plat.
- category : exactement l'une de "aperitifs","entrees","plats","accompagnements","desserts","patisserie","glaces".
- difficulty : "facile", "moyen" ou "difficile". prepTime et cookTime en MINUTES (estime-les si la feuille ne les donne pas), servings en nombre de personnes (4 si rien n'est dit).
- tags : 2 à 5 mots simples, sans dièse.
- Si les photos ne montrent PAS une recette lisible, réponds {"recette":null}.

Schéma JSON exact :
{"recette":{"title":string,"description":string,"category":string,"difficulty":string,"prepTime":number,"cookTime":number,"servings":number,"ingredients":[{"quantity":string,"name":string}],"steps":[string],"tags":[string]}}`;

/**
 * Des photos d'une feuille à la fiche. Seul OpenAI lit l'écriture à la main
 * assez bien pour qu'on lui confie les quantités : pas de repli plus faible,
 * mieux vaut dire « je n'ai pas su lire » que recopier de travers.
 */
export async function lirePapier(photos: string[]): Promise<RecetteImportee | null> {
    if (!process.env.OPENAI_API_KEY) throw new Error('La lecture des photos n’est pas encore branchée sur ce serveur.');
    const brut = await viaOpenai(
        CONSIGNE_PAPIER,
        photos.length > 1 ? `Voici ${photos.length} photos, dans l'ordre.` : 'Voici la photo.',
        photos,
        'gpt-4.1',
    );
    return nettoyer(lireJson(brut));
}

// ── Corriger une fiche ─────────────────────────────────────────────────────

const CONSIGNE_CORRECTION = `Tu corriges une fiche recette selon la demande de la personne qui l'a recopiée.

Règles :
- Applique EXACTEMENT ce qui est demandé, et rien d'autre. Tout ce qui n'est pas visé reste mot pour mot.
- Si la demande change une quantité, un ingrédient ou une étape, répercute-le partout où il apparaît (étapes comprises).
- Si elle demande d'ajouter, de retirer ou de déplacer un ingrédient ou une étape, fais-le à la bonne place.
- "quantity" ne contient QUE la quantité et son unité ; "name" QUE l'ingrédient. Les étapes restent à l'impératif. Les quantités en mots restent dans "quantity" : "1 pincée", "un peu", "au goût", "1 filet", "1 gros", "quelques gouttes". Une quantité absente de la source reste vide, mais ne vide JAMAIS une quantité écrite.
- N'invente aucune quantité que la personne ne donne pas.
- N'ajoute un ingrédient ou une étape QUE si la demande le dit en toutes lettres. Déplacer une étape n'ajoute rien à la liste des ingrédients.
- Même schéma JSON que l'entrée :
{"recette":{"title":string,"description":string,"category":string,"difficulty":string,"prepTime":number,"cookTime":number,"servings":number,"ingredients":[{"quantity":string,"name":string}],"steps":[string],"tags":[string]}}`;

export async function corrigerRecette(actuelle: RecetteImportee, demande: string): Promise<RecetteImportee | null> {
    if (!process.env.OPENAI_API_KEY) throw new Error('La correction n’est pas branchée sur ce serveur.');
    const brut = await viaOpenai(
        CONSIGNE_CORRECTION,
        JSON.stringify({ demande: demande.slice(0, 600), recette: actuelle }),
    );
    return nettoyer(lireJson(brut));
}

/** Ce que l'éditeur renvoie, ramené à une fiche valide (ou rien). */
export function ficheValide(brut: any): RecetteImportee | null {
    return nettoyer({ recette: brut });
}
