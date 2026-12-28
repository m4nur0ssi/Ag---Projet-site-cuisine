/**
 * Écrans de lancement iOS.
 * =======================
 *
 * Sans eux, une PWA iOS s'ouvre sur un rectangle vide le temps du démarrage.
 * Apple ne sait pas les mettre à l'échelle : il faut une image par taille
 * d'écran, à la bonne densité, sinon iOS l'ignore et retombe sur le vide.
 *
 * On garde les tailles des iPhone encore en service, du SE au Pro Max, en
 * portrait — l'app est verrouillée dans ce sens.
 *
 * Depuis le 2026-12-28 : l'image de lancement est la MARQUE (« Les recettes
 * Magiques »), pas un noir uni. Avant, iOS montrait du noir pendant tout le
 * démarrage (service worker, réseau, analyse du HTML) avant que l'écran
 * d'attente HTML puisse se peindre : plusieurs secondes d'écran noir.
 *
 * Les images sont RENDUES à partir du bloc CSS « Écran d'attente HTML » de
 * src/app/globals.css et du balisage de src/app/layout.tsx : même police,
 * mêmes positions, au pixel près, pour que le passage de l'image iOS à
 * l'écran HTML soit invisible. Le nombre de recettes et le trait n'y figurent
 * pas (invisibles, mais leur place est réservée) : iOS garde l'image figée à
 * l'installation, le chiffre y serait vite faux. L'écran HTML les fait
 * apparaître en fondu.
 *
 * Nécessite Google Chrome (rendu) et sharp. À relancer si le bloc CSS change,
 * avec une nouvelle VERSION : iOS garde les anciennes images en cache tant que
 * l'adresse ne change pas, et ne relit les balises qu'à l'ajout à l'écran
 * d'accueil (il faut retirer puis réajouter la PWA pour voir un nouveau dessin).
 *
 *   node scripts/build-splash-ios.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const sharp = require('sharp');

const RACINE = path.join(__dirname, '..');
const SORTIE = path.join(RACINE, 'public', 'splash');
const VERSION = 'v3'; // à changer à chaque nouveau dessin (et dans src/app/layout.tsx)
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/** [largeur, hauteur, densité] en pixels physiques. */
const ECRANS = [
    [1290, 2796, 3], // 15/16 Pro Max, 14 Pro Max
    [1179, 2556, 3], // 15/16, 14 Pro
    [1206, 2622, 3], // 16 Pro
    [1320, 2868, 3], // 16 Pro Max
    [1170, 2532, 3], // 12/13/14
    [1125, 2436, 3], // X, XS, 11 Pro
    [828, 1792, 2],  // XR, 11
    [750, 1334, 2],  // SE 2/3, 8
];

const css = fs.readFileSync(path.join(RACINE, 'src/app/globals.css'), 'utf8');
const debut = css.indexOf("/* ── Écran d'attente HTML");
if (debut < 0) throw new Error("Bloc CSS « Écran d'attente HTML » introuvable dans globals.css");
const blocBoot = css.slice(debut);
const police = path.join(RACINE, 'public/fonts/outfit-400-latin.woff2');

const page = (l, h, d) => `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<style>
@font-face { font-family: 'Outfit'; font-weight: 100 900; src: url('file://${police}') format('woff2'); }
html, body { margin: 0; width: ${l / d}px; height: ${h / d}px; background: #000; overflow: hidden; }
${blocBoot}
/* Chrome impose une fenêtre d'au moins ~500 px : on fige la taille de l'écran de
   l'iPhone et on remplace les « vw » du mot par leur valeur en pixels. */
#app-boot { right: auto; bottom: auto; box-sizing: border-box; width: ${l / d}px; height: ${h / d}px; }
#app-boot .ab-word { font-size: clamp(46px, ${(15.5 * l / d / 100).toFixed(3)}px, 104px); }
/* Rendu figé : rien ne bouge, le nombre et le trait gardent leur place sans se voir. */
#app-boot, #app-boot * { animation: none !important; transition: none !important; }
#app-boot .ab-count, #app-boot .ab-rule { visibility: hidden; }
</style></head><body>
<div id="app-boot">
  <div class="ab-kicker">Les recettes</div>
  <div class="ab-word"><span>Magiques</span></div>
  <div class="ab-count">0000 recettes</div>
  <div class="ab-rule"></div>
</div></body></html>`;

(async () => {
    fs.mkdirSync(SORTIE, { recursive: true });
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'splash-'));
    for (const [l, h, d] of ECRANS) {
        const html = path.join(tmp, `s-${l}x${h}.html`);
        const brut = path.join(tmp, `s-${l}x${h}.png`);
        fs.writeFileSync(html, page(l, h, d));
        execFileSync(CHROME, [
            '--headless=new', '--disable-gpu', '--hide-scrollbars',
            `--force-device-scale-factor=${d}`,
            `--window-size=${Math.max(l / d, 600)},${h / d}`,
            '--virtual-time-budget=3000',
            `--screenshot=${brut}`,
            `file://${html}`,
        ], { stdio: 'ignore' });
        // Chrome peut ajouter une barre : on recadre sur la taille EXACTE de l'écran.
        await sharp(brut).extract({ left: 0, top: 0, width: l, height: h }).png().toFile(path.join(SORTIE, `splash-${VERSION}-${l}x${h}.png`));
    }
    console.log(`${ECRANS.length} écrans de lancement écrits dans public/splash (${VERSION})`);
})();
