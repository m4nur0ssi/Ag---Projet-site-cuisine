import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
    metadataBase: new URL('https://www.lesrecettesmagiques.fr'),
    title: {
        default: 'Les Recettes Magiques – Recettes de cuisine faciles et gourmandes',
        template: '%s | Les Recettes Magiques',
    },
    description: 'Les Recettes Magiques : des centaines de recettes de cuisine faciles, rapides et gourmandes, avec ingrédients, étapes et temps de préparation.',
    keywords: ['recettes', 'recettes magiques', 'cuisine', 'magie', 'gastronomie', 'recette facile'],
    manifest: '/manifest.json',
    /*
     * Plein écran sur les iPhone d'avant iOS 16.4.
     *
     * Depuis 16.4, Safari lit le manifeste et honore `display: standalone`.
     * En dessous, sans ces balises, le site ajouté à l'écran d'accueil s'ouvre
     * AVEC la barre d'adresse — c'est-à-dire sans l'allure d'application qui
     * justifie l'installation.
     */
    appleWebApp: {
        capable: true,
        title: 'Recettes Magiques',
        // Le contenu passe sous l'heure et la batterie, qui restent lisibles en
        // blanc sur nos fonds sombres.
        statusBarStyle: 'black-translucent',
    },
    icons: [
        { rel: 'icon', url: '/icons/icon-192x192.png', type: 'image/png' },
        // Une SEULE icône tactile, opaque, à une adresse neuve : iOS retombe sur une
        // simple lettre si le téléchargement échoue, et garde l'échec en cache.
        { rel: 'apple-touch-icon', sizes: '180x180', url: '/icons/apple-touch-icon-v2.png' },
        /*
         * Écrans de lancement iOS. Apple ne met pas ces images à l'échelle : il
         * faut la taille exacte de l'écran, sélectionnée par media query, sinon
         * il retombe sur un rectangle vide. Générés par
         * `node scripts/build-splash-ios.js`.
         */
        ...[
            [1320, 2868, 3], [1290, 2796, 3], [1206, 2622, 3], [1179, 2556, 3],
            [1170, 2532, 3], [1125, 2436, 3], [828, 1792, 2], [750, 1334, 2],
        ].map(([l, h, d]) => ({
            rel: 'apple-touch-startup-image',
            url: `/splash/splash-v3-${l}x${h}.png`,
            media: `(device-width: ${l / d}px) and (device-height: ${h / d}px) and (-webkit-device-pixel-ratio: ${d}) and (orientation: portrait)`,
        })),
    ],
    alternates: {
        canonical: '/',
    },
    verification: {
        google: 'l5_KoAzgAspcUA3QbFQclHlk_TKHiUUTghCytvfauaY',
    },
    robots: {
        index: true,
        follow: true,
    },
    openGraph: {
        type: 'website',
        locale: 'fr_FR',
        url: 'https://www.lesrecettesmagiques.fr',
        siteName: 'Les Recettes Magiques',
        title: 'Les Recettes Magiques – Recettes de cuisine faciles et gourmandes',
        description: 'Des centaines de recettes de cuisine faciles, rapides et gourmandes, avec ingrédients et étapes.',
    },
}

export const viewport = {
    width: 'device-width',
    initialScale: 1,
    maximumScale: 1,
    userScalable: false,
    viewportFit: 'cover',
    /* Noir au départ, quelle que soit la préférence du téléphone : c'est la couleur que la vue web
       montre avant son premier affichage. En clair elle valait #f5f5f7 → un voile gris par-dessus
       l'image de lancement, juste avant l'écran d'attente (le « flash »). La couleur « clair »
       est rétablie une fois l'écran d'attente parti (voir lib/boot-ready.ts et le script ci-dessous). */
    themeColor: '#000000',
}

import AppShell from '@/components/AppShell'
import CookieConsent from '@/components/CookieConsent/CookieConsent'
import { Analytics } from '@vercel/analytics/react'
import { COMPAT_SCRIPT } from '@/lib/compatScript'
import bootInfo from '@/lib/boot-info.json'

/* Identifiant de mesure Google Analytics 4 (propriété « Les Recettes Magiques »).
   Ce n'est pas un secret : il part dans le HTML de chaque page. Écrit ici pour
   qu'aucun réglage d'hébergeur ne soit nécessaire ; NEXT_PUBLIC_GA_ID peut le
   remplacer (autre propriété), et la chaîne vide coupe la mesure. */
const GA_ID = process.env.NEXT_PUBLIC_GA_ID ?? 'G-DRF282F5YG'

export default function RootLayout({
    children,
}: {
    children: React.ReactNode
}) {
    return (
        <html lang="fr" suppressHydrationWarning>
            <head>
                <link rel="preload" href="/fonts/outfit-400-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
                {/* Premier affichage tout noir, avant même la feuille de style. */}
                <style dangerouslySetInnerHTML={{ __html: 'html:not(.app-boot-out):not(.app-ready){background:#000}' }} />
                <script
                    dangerouslySetInnerHTML={{
                        __html: `(function(){try{
var h=document.documentElement;
/* App installée : la vue web peut démarrer plus courte que l'écran, puis se redimensionner — le
   titre centré montait de ~30 px avant de retomber. On cale l'écran d'attente sur la hauteur
   RÉELLE de l'écran, comme l'image de lancement iOS. */
if(window.navigator.standalone||matchMedia('(display-mode: standalone)').matches){h.style.setProperty('--boot-h',Math.max(screen.height,innerHeight)+'px');}
}catch(e){}})();`,
                    }}
                />
{/* Rattrapage des vieux appareils : en tout premier, avant tout autre script. */}
                <script dangerouslySetInnerHTML={{ __html: COMPAT_SCRIPT }} />
                {/* Google Consent Mode v2 — refus par défaut tant que l'utilisateur n'a pas consenti.
                    Aucun cookie de mesure/pub n'est autorisé avant le clic sur "Accepter". */}
                <script
                    dangerouslySetInnerHTML={{
                        __html: `
                            window.dataLayer = window.dataLayer || [];
                            function gtag(){dataLayer.push(arguments);}
                            window.gtag = gtag;
                            gtag('consent', 'default', {
                                ad_storage: 'denied',
                                analytics_storage: 'denied',
                                ad_user_data: 'denied',
                                ad_personalization: 'denied',
                                wait_for_update: 500
                            });
                        `,
                    }}
                />
                {/* Google Analytics 4 — CHARGÉ SEULEMENT APRÈS « Accepter ».

                    Le mode consentement ne suffisait pas : même réglé sur « denied »,
                    le script de Google était téléchargé dès la première page et
                    continuait d'envoyer des relevés sans cookie, donc l'adresse IP du
                    visiteur, à un serveur hors UE. La CNIL n'exempte pas cette mesure.
                    Rien ne part donc chez Google tant que le bandeau n'a pas été accepté.

                    Le chargeur est posé sur window : le bandeau l'appelle au clic, sans
                    recharger la page. Jamais en local (les visites de développement
                    fausseraient les chiffres). */}
                {GA_ID && (
                    <script
                        dangerouslySetInnerHTML={{
                            __html: `
                                (function() {
                                    var h = location.hostname;
                                    if (h === 'localhost' || h === '127.0.0.1') return;
                                    window.__chargerMesure = function() {
                                        if (window.__mesureChargee) return;
                                        window.__mesureChargee = true;
                                        gtag('js', new Date());
                                        gtag('config', '${GA_ID}');
                                        var s = document.createElement('script');
                                        s.async = true;
                                        s.src = 'https://www.googletagmanager.com/gtag/js?id=${GA_ID}';
                                        document.head.appendChild(s);
                                    };
                                    /* Visiteur déjà consentant : on n'attend pas que React
                                       ait monté le bandeau pour reprendre la mesure. */
                                    try {
                                        var brut = localStorage.getItem('cookie-consent-v1');
                                        if (brut && brut.indexOf('accepted') !== -1) {
                                            gtag('consent', 'update', {
                                                ad_storage: 'granted',
                                                analytics_storage: 'granted',
                                                ad_user_data: 'granted',
                                                ad_personalization: 'granted'
                                            });
                                            window.__chargerMesure();
                                        }
                                    } catch (e) {}
                                })();
                            `,
                        }}
                    />
                )}
                <script
                    dangerouslySetInnerHTML={{
                        __html: `
                            (function() {
                                /* Clair ou sombre : la réponse est écrite ICI, avant le
                                   premier affichage, et une bonne fois.

                                   Les feuilles de style posaient la question de deux
                                   façons — l'attribut data-theme, et la préférence
                                   du système. Or data-theme n'était posé que par le
                                   bouton de thème, qui n'est pas monté sur tous les
                                   écrans : téléphone en mode clair, l'attribut restait
                                   absent. Les règles « système clair » blanchissaient
                                   les fonds, celles de data-theme laissaient les
                                   textes en blanc — on lisait du blanc sur du blanc.

                                   Une seule source, donc : le choix de l'utilisateur
                                   s'il en a fait un, sinon le réglage du téléphone. */
                                try {
                                    var t = localStorage.getItem('theme');
                                    if (t !== 'light' && t !== 'dark') {
                                        t = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
                                    }
                                    document.documentElement.setAttribute('data-theme', t);
                                    /* Écran d'attente réservé à l'accueil : ailleurs, il n'a rien à faire. */
                                    if (location.pathname !== '/') document.documentElement.classList.add('app-ready');
                                } catch (e) {
                                    document.documentElement.setAttribute('data-theme', 'dark');
                                }
                                try {
                                    var ua = navigator.userAgent || '';
                                    var narrow = window.matchMedia('(max-width: 1024px)').matches;
                                    var mobUA = /iPhone|iPod|iPad|Android|Mobile/i.test(ua);
                                    window.__isMobile = !!(narrow || mobUA);
                                    document.documentElement.classList.add(window.__isMobile ? 'is-mobile' : 'is-desktop');

                                } catch (e) { window.__isMobile = false; }
                            })();
                        `,
                    }}
                />
            </head>
            <body>
                {/* Écran d'attente : la marque, visible dès le HTML, avant tout
                    JavaScript. Même signature que l'accueil (Outfit, dégradé doré)
                    et même total de recettes. Il reste au moins 2 s puis s'efface
                    en fondu quand l'accueil est monté (voir lib/boot-ready.ts). */}
                <div id="app-boot" aria-hidden="true">
                    <div className="ab-cadre">
                        {/* Le cadre doré se trace depuis le haut, fait le tour et se referme, une fois les
                            lettres posées (classe ab-go, posée par le script plus bas). Au repos il est invisible. */}
                        <svg className="ab-cadre-trait" focusable="false">
                            <defs>
                                <linearGradient id="abOr" x1="0" y1="0" x2="1" y2="1">
                                    <stop offset="0" stopColor="#fff6e7" />
                                    <stop offset="0.4" stopColor="#ffd08e" />
                                    <stop offset="0.7" stopColor="#ffb66e" />
                                    <stop offset="1" stopColor="#ffd08e" />
                                </linearGradient>
                            </defs>
                            <rect x="1" y="1" rx="22" pathLength="1" />
                        </svg>
                        <div className="ab-kicker">Les r<span className="ab-e">e</span>c<span className="ab-e">e</span>tt<span className="ab-e">e</span>s</div>
                        <div className="ab-word"><span>Magiques</span></div>
                        <div className="ab-count">{bootInfo.count} recettes</div>
                        <div className="ab-rule" />
                    </div>
                </div>
                {/* Les trois « e » de « recettes » sautent chacun à la place du suivant (le dernier
                    revient au premier), une seule fois. Script en
                    ligne : il part avec le HTML, sans attendre React. Au repos rien ne change,
                    l'image de lancement iOS reste donc identique. */}
                <script
                    dangerouslySetInnerHTML={{
                        __html: `(function(){try{
var es=document.querySelectorAll('#app-boot .ab-e');
if(es.length<2||!es[0].animate||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
var D=950,n=es.length,DEPART=250,CADRE=1100;
/* Date de FIN de l'animation, lue par lib/boot-ready.ts : l'écran d'attente ne part pas avant.
   En app installée le HTML arrive tard : l'écran était retiré (2,5 s après le début de la
   navigation) alors que l'animation commençait à peine. */
window.__bootAnimFin=performance.now()+DEPART+D+(n-1)*70+CADRE;
function tour(){
 var root=document.documentElement;
 if(root.classList.contains('app-ready')||root.classList.contains('app-boot-out'))return;
 var x=[];for(var i=0;i<n;i++)x.push(es[i].offsetLeft);
 var lettres=D+(n-1)*70;
 setTimeout(function(){var b=document.getElementById('app-boot');if(b)b.classList.add('ab-go');},lettres);
 for(var j=0;j<n;j++){
  var dx=x[(j+1)%n]-x[j],back=j===n-1,h=back?18:-16;
  es[j].animate([
   {transform:'translate(0,0) scale(1)'},
   {transform:'translate('+(dx*0.5)+'px,'+h+'px) scale(1.25)',offset:0.5},
   {transform:'translate('+dx+'px,0) scale(1)'}
  ],{duration:D,easing:'cubic-bezier(0.34,1.4,0.64,1)',delay:j*70,fill:'none'});
 }
}
/* Lancement d'app installée : la page peut être encore cachée (écran de lancement système).
   On attend qu'elle soit visible pour que l'animation soit VUE, puis on recale la fin. */
function go(){
 window.__bootAnimFin=performance.now()+DEPART+D+(n-1)*70+CADRE;
 setTimeout(tour,DEPART);
}
if(document.hidden){
 var vis=function(){if(document.hidden)return;document.removeEventListener('visibilitychange',vis);go();};
 document.addEventListener('visibilitychange',vis);
}else go();
}catch(e){}})();`,
                    }}
                />
                {/* Hors accueil (pas d'écran d'attente) : la couleur de la barre suit le téléphone, comme avant. */}
                <script
                    dangerouslySetInnerHTML={{
                        __html: `(function(){try{if(location.pathname==='/')return;var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',matchMedia('(prefers-color-scheme: light)').matches?'#f5f5f7':'#000000');}catch(e){}})();`,
                    }}
                />
                <AppShell>
                    {children}
                </AppShell>
                <CookieConsent />
                {/* Vercel Web Analytics (Hobby, gratuit) : visiteurs + pages vues. */}
                <Analytics />
                <script
                    dangerouslySetInnerHTML={{
                        __html: `
                            if ('serviceWorker' in navigator) {
                                var isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
                                if (isLocal) {
                                    // Dev : pas de SW (sinon chunks Next stale -> originalFactory undefined).
                                    navigator.serviceWorker.getRegistrations().then(function(rs){ rs.forEach(function(r){ r.unregister(); }); });
                                    if (window.caches) caches.keys().then(function(ks){ ks.forEach(function(k){ caches.delete(k); }); });
                                } else {
                                    window.addEventListener('load', function() {
                                        navigator.serviceWorker.register('/sw.js');
                                    });
                                    /* Le service worker prévient quand il a servi une COPIE
                                       (réseau injoignable au lancement). On ne reste pas sur
                                       une page d'il y a trois jours : dès que la connexion
                                       revient, on recharge. Une seule fois — pas de boucle
                                       si le réseau vacille. */
                                    navigator.serviceWorker.addEventListener('message', function (e) {
                                        if (!e.data || e.data.type !== 'SERVED_FROM_CACHE') return;
                                        if (window.__copieSignalee) return;
                                        window.__copieSignalee = true;
                                        var rafraichir = function () {
                                            if (!navigator.onLine) return;
                                            window.removeEventListener('online', rafraichir);
                                            location.reload();
                                        };
                                        window.addEventListener('online', rafraichir);
                                    });
                                }
                            }
                        `,
                    }}
                />
            </body>
        </html>
    )
}
// Force rebuild - Rollback stable
