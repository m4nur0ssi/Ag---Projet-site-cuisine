import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { composerMail } from '@/lib/mail-invitation';
import { CONTACT_EMAIL } from '@/lib/legal';

/**
 * Prévenir par e-mail quelqu'un qui n'a pas encore de compte.
 * ==========================================================
 *
 * Appelée juste après un envoi vers une adresse inconnue. Ce n'est PAS un relais
 * de courrier ouvert : le serveur n'écrit à une adresse que si la base confirme
 * que CETTE personne connectée vient de lui envoyer une recette (moins de 15 min,
 * mail pas encore parti), et une seule fois. Les envois sont en outre plafonnés à
 * 20 par jour par personne, côté base.
 *
 * Toujours envoyé depuis l'adresse de contact du site. Seul secret requis : son
 * mot de passe d'application, dans GMAIL_APP_PASSWORD (Vercel, jamais dans le code).
 * Sans ce mot de passe, la route
 * répond `mail: false` : la recette attend quand même, et l'écran propose de
 * prévenir la personne par un message.
 */

export const runtime = 'nodejs';
export const maxDuration = 30;

const echec = (message: string, code = 400) => NextResponse.json({ error: message }, { status: code });

export async function POST(request: Request) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return echec('Supabase non configuré', 500);

    const jeton = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!jeton) return echec('Il faut être connecté.', 401);
    const supabase = createClient(url, anon, {
        global: { headers: { Authorization: `Bearer ${jeton}` } },
        auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return echec('Session expirée : reconnecte-toi.', 401);

    let corps: any;
    try { corps = await request.json(); } catch { return echec('Requête illisible.'); }
    const adresse = String(corps?.adresse || '').trim().toLowerCase();
    if (!adresse || adresse.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adresse)) return echec('Adresse invalide.');

    const { data: attente, error } = await supabase.rpc('invitation_a_envoyer', { courriel: adresse });
    const ligne = Array.isArray(attente) ? attente[0] : null;
    if (error || !ligne) return echec('Aucun envoi en attente pour cette adresse.', 403);

    const boite = CONTACT_EMAIL;
    const motDePasse = process.env.GMAIL_APP_PASSWORD;
    if (!motDePasse) return NextResponse.json({ mail: false });

    const { sujet, texte, html } = composerMail(ligne.de_nom, ligne.titre);
    try {
        // @ts-ignore — le paquet n'embarque pas ses types
        const nodemailer = (await import('nodemailer')).default;
        const transport = nodemailer.createTransport({ service: 'gmail', auth: { user: boite, pass: motDePasse } });
        await transport.sendMail({
            from: `"Les Recettes Magiques" <${boite}>`,
            to: adresse,
            subject: sujet,
            text: texte,
            html,
        });
    } catch {
        return NextResponse.json({ mail: false });
    }
    await supabase.rpc('invitation_envoyee', { courriel: adresse });
    return NextResponse.json({ mail: true });
}
