/**
 * Fusion de tiktok-bot/queue.json quand le push du runner est refusé.
 *
 * Pendant qu'un run traite la file, le raccourci iPhone peut y ajouter des
 * recettes (commit direct sur main). Le rebase du runner bute alors sur
 * queue.json et, avant, le travail du run était perdu.
 *
 * Appelé APRÈS `git rebase --abort`, avec HEAD = commit du run, HEAD~1 = la
 * base qu'il avait lue au départ. On calcule :
 *   file = ce qui reste ici + ce que main a reçu depuis la base
 *   echecs, vidéos traitées = union
 * puis on se replace sur origin/main et on y écrit le résultat. Le workflow
 * n'a plus qu'à committer ces deux fichiers.
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const sh = (c) => execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const lire = (rev, f) => { try { return JSON.parse(sh(`git show ${rev}:${f}`)); } catch { return null; } };

const Q = 'tiktok-bot/queue.json';
const P = 'tiktok-bot/processed-videos.json';

sh('git fetch -q origin main');
const base = lire('HEAD~1', Q) || { queue: [] };
const ici = lire('HEAD', Q) || { queue: [] };
const main = lire('origin/main', Q) || { queue: [] };

const url = (i) => i.videoUrl || i.url;
const dansBase = new Set((base.queue || []).map(url));
const restants = ici.queue || [];
const dejaLa = new Set(restants.map(url));
const nouvelles = (main.queue || []).filter((i) => !dansBase.has(url(i)) && !dejaLa.has(url(i)));

const cleEchec = (e) => `${url(e)}|${e.quand || ''}`;
const echecs = [...(main.echecs || [])];
const vus = new Set(echecs.map(cleEchec));
for (const e of ici.echecs || []) if (!vus.has(cleEchec(e))) echecs.push(e);

const fusion = { ...main, queue: [...restants, ...nouvelles], echecs: echecs.slice(-20) };

const pIci = lire('HEAD', P);
const pMain = lire('origin/main', P);
let traites = pMain || pIci;
if (pIci && pMain && Array.isArray(pIci.videoIds) && Array.isArray(pMain.videoIds)) {
    traites = { ...pMain, videoIds: [...new Set([...pMain.videoIds, ...pIci.videoIds])].slice(-1000) };
}

sh('git reset -q --hard origin/main');
fs.writeFileSync(path.join(process.cwd(), Q), JSON.stringify(fusion, null, 2));
if (traites) fs.writeFileSync(path.join(process.cwd(), P), JSON.stringify(traites, null, 2));
console.log(`🔀 File fusionnée : ${restants.length} restante(s) + ${nouvelles.length} arrivée(s) pendant le run.`);
