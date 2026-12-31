import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { corrigerRecette, ficheValide } from '@/lib/import-video';

/**
 * « Corriger avec une phrase » : « 2 œufs au lieu de 3, ajoute 10 min de cuisson ».
 * ================================================================================
 *
 * Le serveur applique la demande à la fiche en cours d'édition et rend la
 * version corrigée. Il ne range RIEN : l'écran la montre, la personne relit,
 * puis enregistre — ou jette. Une correction de l'IA n'écrase donc jamais une
 * fiche sans qu'on l'ait vue.
 *
 * Même garde que les autres routes IA : une session est obligatoire.
 */

export const runtime = 'nodejs';
export const maxDuration = 60;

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
    const consigne = String(corps?.consigne || '').trim();
    if (!consigne) return echec('Dis ce qu’il faut changer.');
    // Une fiche ne pèse pas plus de quelques ko : au-delà, ce n'est pas une fiche.
    if (JSON.stringify(corps?.recipe || {}).length > 20000) return echec('Fiche trop longue.');
    const actuelle = ficheValide(corps?.recipe);
    if (!actuelle) return echec('Cette fiche est incomplète : il lui faut un titre, des ingrédients et des étapes.');

    try {
        const corrigee = await corrigerRecette(actuelle, consigne);
        if (!corrigee) return echec("Je n'ai pas compris ce qu'il fallait changer. Essaie avec d'autres mots ?", 422);
        // On rend la fiche complète : les champs que l'éditeur ne montre pas
        // (auteur, vidéo, photo…) sont recopiés tels quels par le client.
        return NextResponse.json({ recipe: corrigee });
    } catch (e: any) {
        console.error('[corriger-recette]', e?.message);
        return echec("Je n'ai pas pu appliquer ça.", 502);
    }
}
