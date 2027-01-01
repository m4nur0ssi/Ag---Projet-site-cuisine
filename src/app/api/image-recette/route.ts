import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { consignePhoto } from '@/lib/photo-recette';

/**
 * La photo d'une recette à soi, faite comme celles du catalogue.
 * ==============================================================
 *
 * Mêmes principes que `scripts/generate-recipe-images.js` (voir AGENTS.md) :
 * photo réaliste vue du dessus, table et cuisine autour, vaisselle variée, pas
 * de mains, pas de texte. Image générique, faite à partir du titre seul.
 *
 * L'image est rangée dans le bucket public `cooking-photos`, dans le dossier
 * `<id de la personne>/` — comme les photos du carnet et de la cave — et
 * envoyée AVEC SON JETON : les règles du bucket n'autorisent l'écriture que
 * dans son propre dossier. Aucune clé de service ici.
 */

export const runtime = 'nodejs';
export const maxDuration = 300;

const echec = (message: string, code = 400) => NextResponse.json({ error: message }, { status: code });

export async function POST(request: Request) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return echec('Supabase non configuré', 500);
    if (!process.env.OPENAI_API_KEY) return echec('La génération d’images n’est pas branchée sur ce serveur.', 503);

    const jeton = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!jeton) return echec('Il faut être connecté.', 401);
    const supabase = createClient(url, anon, {
        global: { headers: { Authorization: `Bearer ${jeton}` } },
        auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return echec('Session expirée : reconnecte-toi.', 401);

    let id = '';
    try { id = String((await request.json())?.id || ''); } catch { /* vide */ }
    if (!id) return echec('Quelle recette ?');

    // Lue avec le jeton de la personne : si elle n'est pas à elle, rien ne revient.
    const { data: ligne } = await supabase.from('user_recipes').select('id, recipe').eq('id', id).maybeSingle();
    const r: any = ligne?.recipe;
    if (!ligne || !r?.title) return echec('Recette introuvable.', 404);
    if (r.imageIA) return NextResponse.json({ image: r.image });

    // Image générique tirée du seul titre : rapide, et ne dépend pas d'une vignette
    // TikTok souvent inaccessible.

    const rep = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
            model: process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2',
            prompt: consignePhoto(r, id),
            size: '1024x1536',
            quality: process.env.OPENAI_IMAGE_QUALITY_PERSO || 'medium',
            n: 1,
        }),
    });
    if (!rep.ok) {
        console.error('[image-recette] OpenAI', rep.status, (await rep.text().catch(() => '')).slice(0, 300));
        return echec("Je n'ai pas pu préparer la photo.", 502);
    }
    const b64 = (await rep.json())?.data?.[0]?.b64_json;
    if (!b64) return echec("Je n'ai pas pu préparer la photo.", 502);

    // 1024×1536 (2:3) recadré au format des fiches du site (1200×1586).
    const webp = await sharp(Buffer.from(b64, 'base64'))
        .resize(1200, 1586, { fit: 'cover', position: 'centre' })
        .webp({ quality: 82 })
        .toBuffer();

    // Nom unique : pas d'upsert (il exigerait aussi une règle de lecture sur le bucket).
    const chemin = `${user.id}/mes-recettes/${id}-${Date.now().toString(36)}.webp`;
    const { error: erreurEnvoi } = await supabase.storage.from('cooking-photos')
        .upload(chemin, webp, { contentType: 'image/webp', upsert: false });
    let image: string;
    if (!erreurEnvoi) {
        image = supabase.storage.from('cooking-photos').getPublicUrl(chemin).data.publicUrl;
    } else {
        // Le bucket refuse : la photo part quand même, rangée dans la recette elle-même
        // (plus petite), pour qu'elle s'affiche et voyage avec l'envoi.
        console.error('[image-recette] stockage', erreurEnvoi.message);
        const petite = await sharp(Buffer.from(b64, 'base64'))
            .resize(600, 793, { fit: 'cover', position: 'centre' })
            .webp({ quality: 72 })
            .toBuffer();
        image = `data:image/webp;base64,${petite.toString('base64')}`;
    }

    const { error: erreurMaj } = await supabase.from('user_recipes')
        .update({ recipe: { ...r, image, imageIA: true }, updated_at: new Date().toISOString() })
        .eq('id', id);
    if (erreurMaj) return echec("La photo est prête mais je n'ai pas pu la ranger.", 500);

    return NextResponse.json({ image });
}
