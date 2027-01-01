/**
 * L'e-mail d'invitation : « Untel t'a envoyé une recette ».
 * ========================================================
 *
 * Envoyé à quelqu'un qui n'a pas encore de compte. Il dit qui envoie quoi,
 * explique en quelques lignes ce qu'est le site, et donne le lien pour se
 * connecter avec Google. La recette elle-même n'est PAS dans le message : elle
 * attend dans le compte, et n'apparaît qu'après connexion.
 */

export const SITE = 'https://lesrecettesmagiques.fr';

const echapper = (t: string) =>
    t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Un nom venu d'un profil ou d'une IA : une seule ligne, pas de retour chariot dans un en-tête. */
const uneLigne = (t: string, max: number) => t.replace(/[\r\n\u2028\u2029]+/g, ' ').trim().slice(0, max);

export function composerMail(deNom: string, titre: string) {
    const de = uneLigne(deNom, 60) || 'Un ami';
    const plat = uneLigne(titre, 120) || 'une recette';
    const lien = `${SITE}/?recue=1`;

    const sujet = `${de} t’a envoyé une recette : ${plat}`;

    const texte = [
        `Bonjour,`,
        ``,
        `${de} t’a envoyé la recette « ${plat} » sur Les Recettes Magiques.`,
        ``,
        `Les Recettes Magiques, c’est un site de cuisine gratuit : plus de 1 000 recettes faciles,`,
        `un planificateur de repas pour la semaine, une liste de courses qui se remplit toute seule,`,
        `des minuteurs dans les recettes, et la possibilité de garder tes propres recettes`,
        `(depuis une vidéo TikTok ou YouTube, ou une feuille de papier photographiée).`,
        ``,
        `Pour ouvrir la recette : connecte-toi avec ton compte Google ici`,
        lien,
        ``,
        `Tu la retrouveras dans « Mes recettes », onglet « Reçues », avec une pastille rouge « 1 ».`,
        `Tu pourras l’ouvrir, l’ajouter à tes recettes ou la refuser.`,
        ``,
        `Si tu ne connais pas ${de}, ignore simplement ce message : rien ne se passe sans ta connexion.`,
    ].join('\n');

    const html = `<!doctype html>
<html lang="fr"><body style="margin:0;padding:0;background:#f4efe8;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1712">
<div style="max-width:520px;margin:0 auto;padding:28px 18px">
  <div style="background:#15100b;border-radius:18px;padding:26px 24px;color:#fff">
    <div style="font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#ffcf91">Les Recettes Magiques</div>
    <h1 style="margin:14px 0 6px;font-size:22px;line-height:1.25">${echapper(de)} t’a envoyé une recette</h1>
    <p style="margin:0;font-size:18px;color:#ffd08e;font-weight:700">${echapper(plat)}</p>
  </div>
  <div style="padding:22px 6px 0;font-size:15px;line-height:1.55">
    <p style="margin:0 0 14px">Les Recettes Magiques est un site de cuisine gratuit :</p>
    <ul style="margin:0 0 18px;padding-left:20px">
      <li>plus de 1&nbsp;000 recettes faciles et gourmandes</li>
      <li>un planificateur de repas pour la semaine</li>
      <li>une liste de courses qui se remplit toute seule</li>
      <li>des minuteurs dans les recettes</li>
      <li>tes propres recettes, depuis une vidéo TikTok ou YouTube, ou une feuille de papier photographiée</li>
    </ul>
    <p style="margin:0 0 20px">Pour ouvrir la recette, connecte-toi avec ton compte Google :</p>
    <p style="margin:0 0 22px"><a href="${lien}" style="display:inline-block;background:#ffb66e;color:#170f08;text-decoration:none;font-weight:800;padding:13px 22px;border-radius:999px">Ouvrir la recette</a></p>
    <p style="margin:0 0 14px">Tu la retrouveras dans <b>Mes recettes</b>, onglet <b>Reçues</b>, avec une pastille rouge «&nbsp;1&nbsp;». Tu pourras l’ouvrir, l’ajouter à tes recettes ou la refuser.</p>
    <p style="margin:18px 0 0;font-size:13px;color:#6b6157">Tu ne connais pas ${echapper(de)} ? Ignore simplement ce message : rien ne se passe sans ta connexion.</p>
  </div>
</div></body></html>`;

    return { sujet, texte, html, lien };
}
