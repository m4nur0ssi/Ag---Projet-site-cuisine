// Service worker — offline pour favoris + liste de courses.
// Stratégies : navigations network-first (fallback cache → page offline),
// statiques cache-first, images cache-first pendant 7 jours.
// v5 : bascule de l'accueil mobile vers TVHome (2026-08-14). Changer ce nom
// PURGE les anciens caches à l'activation — sans ça, un visiteur déjà venu
// pouvait continuer à recevoir l'ancienne page (repli hors-ligne des
// navigations + chunks JS servis cache-first).
// v6 : « Partager en image » réparé (2026-08-20). Un iPhone déjà venu gardait
// l'ancien lot de fichiers et continuait d'afficher un aperçu vide.
// v7 : la PWA revenait parfois sur une VIEILLE page (2026-08-23). Au lancement,
// la radio de l'iPhone n'est pas encore prête : le premier `fetch` échouait,
// on servait la copie en cache — un HTML d'il y a plusieurs jours, avec ses
// anciens fichiers, tous encore là (ils ne sont jamais purgés). D'où une app
// d'apparence complète, mais périmée. Voir `reseauAvecSecondeChance`.
// v8 : l'app se relançait en tapant « Ajouter au planificateur » (2026-09-06).
// Un morceau de code chargé À LA DEMANDE est le seul à partir APRÈS le
// démarrage — donc le seul exposé à une microcoupure. On répondait alors
// `Response.error()`, sans appel : Next.js constate le morceau manquant et
// recharge la page, écran d'ouverture compris. Les statiques ont désormais la
// même seconde chance que les navigations.
// v9 : écran blanc et rechargement complet au toucher d'un bouton (2026-09-16).
// Une navigation interne (Accueil → Favoris) ne demande pas une page : elle
// demande son contenu au format de Next.js (requête « RSC »). Ces requêtes
// tombaient dans la règle 4, SANS seconde chance : une microcoupure et Next.js,
// privé de réponse, abandonnait la navigation douce pour recharger tout le
// document. Elles ont désormais la même seconde chance que le reste.
// v10 : partage d'une recette = lien seul `/r/<id>` (2026-09-29). Un téléphone
// déjà venu gardait l'ancien code et envoyait image + texte + lien en double.
// v11 (2026-10-20) : lancement rapide. La page n'attend plus le réseau plus
// de 900 ms : passé ce délai, la copie en cache (si elle a moins de 3 jours)
// s'affiche tout de suite et le réseau la rafraîchit en arrière-plan pour le
// prochain lancement. Le nom du cache ne change pas : rien n'est purgé.
// v12 (2026-11-30) : purge des anciennes images de recettes (ex. 8283 : la
// carte du planning affichait l'ancienne photo). Changer le nom purge les
// caches précédents à l'activation.
// v13 (2026-12-31) : purge des images en cache (6874 : la photo régénérée n'apparaissait pas, le
// téléphone gardait l'ancienne 7 jours en cache-first). À refaire quand des photos sont remplacées.
const CACHE = 'recettes-magiques-v13';
/** Attente maximale du réseau avant d'ouvrir la copie en cache. */
const DELAI_RESEAU_MS = 900;
/** Au-delà, une copie est trop vieille pour être servie en raccourci. */
const COPIE_MAX_MS = 3 * 24 * 3600 * 1000;
/** Une image en cache est servie sans réseau pendant 7 jours. */
const IMAGE_MAX_MS = 7 * 24 * 3600 * 1000;
const OFFLINE_URL = new URL('offline.html', self.location).toString();

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        // Page de repli offline (relative au scope du SW → marche en dev et sous /recettes/).
        try { await cache.add(new Request(OFFLINE_URL, { cache: 'reload' })); } catch (_) {}
        self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
        await self.clients.claim();
    })());
});

// Precache à la demande : la page poste les URLs des recettes favorites + leurs images.
self.addEventListener('message', (event) => {
    const data = event.data || {};
    if (data.type === 'SKIP_WAITING') { self.skipWaiting(); return; }
    if (data.type === 'CACHE_URLS' && Array.isArray(data.urls)) {
        event.waitUntil((async () => {
            const cache = await caches.open(CACHE);
            await Promise.all(data.urls.map(async (u) => {
                try {
                    const res = await fetch(u, { cache: 'reload' });
                    if (res && (res.ok || res.type === 'opaque')) await cache.put(u, res.clone());
                } catch (_) { /* hors-ligne : on ignore */ }
            }));
        })());
    }
});

/**
 * Le réseau, avec une seconde chance.
 *
 * Au démarrage d'une PWA, la première requête part souvent avant que la
 * connexion soit établie et échoue aussitôt. Un demi-instant plus tard, elle
 * passe. Sans ce rattrapage, cet échec d'une fraction de seconde condamnait
 * toute la session à la copie en cache.
 */
async function reseauAvecSecondeChance(request) {
    try {
        return await fetch(request);
    } catch (_) {
        await new Promise((r) => setTimeout(r, 500));
        return await fetch(request);
    }
}

/** Range une page en cache avec son heure de rangement (en-tête maison). */
async function rangerPage(request, response) {
    try {
        if (!response || response.status !== 200 || response.type === 'opaque') return;
        const headers = new Headers(response.headers);
        headers.set('x-sw-range-le', String(Date.now()));
        const corps = await response.blob();
        const cache = await caches.open(CACHE);
        await cache.put(request, new Response(corps, { status: 200, statusText: response.statusText, headers }));
    } catch (_) { /* quota, réponse illisible : on ignore */ }
}

/** Une copie récente de cette page, ou null. */
async function copieRecente(request) {
    const cached = await caches.match(request);
    if (!cached) return null;
    const le = Number(cached.headers.get('x-sw-range-le') || 0);
    return le && Date.now() - le < COPIE_MAX_MS ? cached : null;
}

/** Prévient les pages ouvertes qu'elles affichent une copie, pas le site. */
async function signalerCopie() {
    const clients = await self.clients.matchAll({ type: 'window' });
    clients.forEach((c) => c.postMessage({ type: 'SERVED_FROM_CACHE' }));
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);

    // Dev : ne jamais intercepter en local (sinon chunks Next stale servis cache-first).
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return;

    // 1) Navigations : réseau d'abord, sinon cache, sinon page offline.
    if (request.mode === 'navigate') {
        /*
         * Lancement rapide : le réseau a 900 ms pour répondre. Au-delà, si une
         * copie RÉCENTE existe, elle s'affiche aussitôt — c'est le cas typique
         * du lancement sur iPhone, quand la radio se réveille. Le réseau, lui,
         * continue et range la page fraîche pour le prochain lancement ; s'il
         * apporte une nouvelle version, VersionAJour la charge au retour.
         */
        const reseau = reseauAvecSecondeChance(request);
        const rangement = reseau.then((net) => rangerPage(request, net.clone())).catch(() => {});
        event.waitUntil(rangement);
        event.respondWith((async () => {
            try {
                const vite = await Promise.race([
                    reseau.then((net) => ({ net })),
                    new Promise((r) => setTimeout(() => r({ lent: true }), DELAI_RESEAU_MS)),
                ]);
                if (vite.net) return vite.net;
                const copie = await copieRecente(request);
                if (copie) return copie;
                return await reseau;
            } catch (_) {
                const cached = await caches.match(request);
                if (cached) {
                    // La page saura se recharger dès le retour du réseau : une
                    // vieille copie dépanne hors ligne, elle ne doit pas devenir
                    // la version que l'on croit à jour.
                    event.waitUntil(signalerCopie());
                    return cached;
                }
                return (await caches.match(OFFLINE_URL)) || Response.error();
            }
        })());
        return;
    }

    // 2) Images + CDN du site : cache d'abord, réseau seulement si la copie
    //    a plus de 7 jours. Avant (v10), chaque affichage relançait une
    //    requête Vercel même quand l'image était déjà sur le téléphone.
    //    Les réponses opaques (images d'un autre domaine) ne peuvent pas
    //    recevoir notre en-tête de date : elles restent revalidées à chaque
    //    fois, comme avant.
    if (request.destination === 'image' || url.hostname.includes('lesrec3ttesm4giques.fr')) {
        event.respondWith((async () => {
            const cache = await caches.open(CACHE);
            const cached = await cache.match(request);
            const range = cached ? Number(cached.headers.get('x-sw-range-le') || 0) : 0;
            if (cached && range && Date.now() - range < IMAGE_MAX_MS) return cached;
            try {
                const r = await fetch(request);
                if (!r || (r.status !== 200 && r.type !== 'opaque')) return r;
                if (r.type === 'opaque') { cache.put(request, r.clone()); return r; }
                const corps = await r.clone().blob();
                const headers = new Headers(r.headers);
                headers.set('x-sw-range-le', String(Date.now()));
                cache.put(request, new Response(corps, { status: 200, statusText: r.statusText, headers }));
                return r;
            } catch (_) {
                return cached || Response.error();
            }
        })());
        return;
    }

    // 3) Statiques même origine (_next/static, css, js, fonts) : cache-first.
    const isStatic = url.origin === self.location.origin &&
        (url.pathname.includes('/_next/static') || ['style', 'script', 'font'].includes(request.destination));
    if (isStatic) {
        event.respondWith((async () => {
            const cached = await caches.match(request);
            if (cached) return cached;
            try {
                /*
                 * La MÊME seconde chance que les navigations.
                 *
                 * Les morceaux de code chargés à la demande (un volet, une
                 * fiche) partent APRÈS le démarrage : ce sont les seuls à
                 * traverser le réseau en pleine utilisation, quand on passe
                 * sous un porche ou que la radio décroche une seconde. Un échec
                 * d'une fraction de seconde renvoyait `Response.error()` — et
                 * Next.js, voyant le morceau manquant, rechargeait la page.
                 */
                const net = await reseauAvecSecondeChance(request);
                if (net && net.status === 200) { const c = await caches.open(CACHE); c.put(request, net.clone()); }
                return net;
            } catch (_) { return cached || Response.error(); }
        })());
        return;
    }

    // 4) Reste — dont les navigations internes de Next.js : réseau avec seconde
    //    chance, puis copie en cache s'il y en a une. Jamais `undefined` : une
    //    réponse vide est une erreur réseau pour la page, autant la dire nette.
    event.respondWith((async () => {
        try {
            return await reseauAvecSecondeChance(request);
        } catch (_) {
            return (await caches.match(request)) || Response.error();
        }
    })());
});
