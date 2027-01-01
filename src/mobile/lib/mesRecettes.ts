/**
 * « Mes recettes » : celles qu'on s'est faites soi-même, depuis une vidéo
 * (TikTok, YouTube) ou depuis une feuille de papier photographiée.
 * =======================================================================
 *
 * Elles ne vivent PAS dans le catalogue du site — celui-ci est compilé au
 * moment de la construction, une recette ajoutée n'y apparaîtrait qu'au
 * déploiement suivant. Elles vivent dans Supabase (`user_recipes`), lues à
 * l'exécution, visibles tout de suite, et seulement par leur auteur (RLS).
 */

import { supabase } from '@/mobile/lib/supabase';

export interface MaRecette {
    id: string;
    statut: 'en_cours' | 'prete' | 'echec';
    raison?: string | null;
    source_url: string;
    video_id?: string | null;
    created_at: string;
    recipe?: {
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
        auteur?: string;
        sourceUrl?: string;
        image?: string;
        videoHtml?: string;
        /** La photo générée a remplacé la vignette de la vidéo. */
        imageIA?: boolean;
        /** Recopiée d'une feuille : pas de vidéo. */
        papier?: boolean;
        /** Reçue d'un ami : son pseudo, et son avatar (emoji ou adresse de photo). */
        recuDe?: string;
        recuAvatar?: string;
    } | null;
}

/** Les miennes, les plus récentes d'abord. Hors session : rien à montrer. */
/** Vidéos transformées en recette (palmarès « J'ai vu une vidéo »). */
export const VIDEOS_KEY = 'videos-importees-v1';
export function lireVideosImportees(): number {
    try { return Number(localStorage.getItem(VIDEOS_KEY) || 0) || 0; } catch { return 0; }
}
function noterVideos(n: number) {
    try {
        if (n > lireVideosImportees()) {
            localStorage.setItem(VIDEOS_KEY, String(n));
            window.dispatchEvent(new Event('magic-trophy-check'));
        }
    } catch { /* noop */ }
}

export async function listerMesRecettes(): Promise<MaRecette[]> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return [];
    const { data, error } = await supabase
        .from('user_recipes')
        .select('id, statut, raison, source_url, video_id, created_at, recipe')
        .order('created_at', { ascending: false })
        .limit(60);
    if (error) return [];
    noterVideos((data || []).length);
    return (data || []) as MaRecette[];
}

export interface Resultat {
    ok: boolean;
    recette?: MaRecette;
    /** Le mot à afficher quand ça n'a pas marché — déjà écrit en français. */
    raison?: string;
}

/**
 * Envoie le lien au serveur, qui écoute la vidéo et écrit la fiche.
 *
 * L'appel porte le jeton de la session : la route refuse tout le reste, et
 * c'est voulu — une route qui fait travailler un modèle ne doit pas être
 * ouverte à la cantonade.
 */
async function envoyer(chemin: string, corps: unknown, defaut: string): Promise<{ ok: boolean; data: any; raison?: string }> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { ok: false, data: null, raison: 'Connecte-toi pour garder tes recettes.' };
    try {
        const res = await fetch(chemin, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${session.access_token}`,
            },
            body: JSON.stringify(corps),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, data, raison: data?.error || data?.raison || defaut };
        if (data?.statut === 'echec') return { ok: false, data, raison: data?.raison || defaut };
        return { ok: true, data };
    } catch {
        return { ok: false, data: null, raison: 'Le réseau a coupé avant la fin.' };
    }
}

export async function importerVideo(lien: string): Promise<Resultat> {
    const r = await envoyer('/api/importer-recette', { url: lien }, "Je n'ai pas pu lire cette vidéo.");
    if (!r.ok) return { ok: false, raison: r.raison };
    noterVideos(lireVideosImportees() + 1);
    return { ok: true, recette: r.data?.recette as MaRecette };
}

/** Les photos d'une feuille (déjà réduites en JPEG) deviennent une fiche. */
export async function importerPapier(photos: string[]): Promise<Resultat> {
    const r = await envoyer('/api/importer-recette', { photos }, "Je n'ai pas pu lire ces photos.");
    if (!r.ok) return { ok: false, raison: r.raison };
    return { ok: true, recette: r.data?.recette as MaRecette };
}

/** Fait la photo du plat ; rend son adresse, ou null si ça n'a pas marché. */
export async function genererImage(id: string): Promise<string | null> {
    const r = await envoyer('/api/image-recette', { id }, '');
    return r.ok ? (r.data?.image as string) || null : null;
}

/**
 * Une photo de l'appareil, réduite avant l'envoi : 1600 px suffisent à lire
 * une écriture, et un cliché d'iPhone pèserait sinon plusieurs mégaoctets.
 */
export async function reduirePhoto(fichier: File, cote = 1600): Promise<string> {
    const bitmap = await createImageBitmap(fichier);
    const k = Math.min(1, cote / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * k);
    canvas.height = Math.round(bitmap.height * k);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return canvas.toDataURL('image/jpeg', 0.82);
}

/** Une fiche à moi, relue depuis la base (la RLS ne rend que les miennes). */
export async function lireMaRecette(id: string): Promise<MaRecette | null> {
    const { data } = await supabase
        .from('user_recipes')
        .select('id, statut, raison, source_url, video_id, created_at, recipe')
        .eq('id', id).maybeSingle();
    return (data as MaRecette) || null;
}

/** Range la fiche corrigée. Directement, avec la session : la RLS fait le tri. */
export async function enregistrerRecette(id: string, recipe: NonNullable<MaRecette['recipe']>): Promise<boolean> {
    const { error } = await supabase
        .from('user_recipes')
        .update({ recipe, updated_at: new Date().toISOString() })
        .eq('id', id);
    return !error;
}

/** « 2 œufs au lieu de 3 » : le serveur rend la fiche corrigée, à relire avant de la ranger. */
export async function corrigerParPhrase(
    recipe: NonNullable<MaRecette['recipe']>,
    consigne: string,
): Promise<{ ok: boolean; recipe?: NonNullable<MaRecette['recipe']>; raison?: string }> {
    const r = await envoyer('/api/corriger-recette', { recipe, consigne }, "Je n'ai pas pu appliquer ça.");
    if (!r.ok) return { ok: false, raison: r.raison };
    return { ok: true, recipe: r.data?.recipe };
}

export async function oublierRecette(id: string): Promise<void> {
    await supabase.from('user_recipes').delete().eq('id', id);
}

/**
 * La forme que la fiche flottante attend.
 *
 * L'hôte de la fiche complète l'objet depuis le catalogue quand l'identifiant
 * s'y trouve ; le nôtre n'y est pas, donc tout doit être là — d'où les
 * tableaux garantis plutôt que « probablement présents ».
 */
export function versFiche(m: MaRecette): Record<string, unknown> | null {
    const r = m.recipe;
    if (!r) return null;
    return {
        id: m.id,
        title: r.title,
        description: r.description || '',
        image: r.image || '',
        category: r.category || 'plats',
        difficulty: r.difficulty || 'moyen',
        prepTime: r.prepTime ?? 0,
        cookTime: r.cookTime ?? 0,
        servings: r.servings ?? 4,
        ingredients: r.ingredients || [],
        steps: r.steps || [],
        tags: r.tags || [],
        // L'onglet « Vidéo » de la fiche s'ouvre sur cet embed.
        videoHtml: r.videoHtml || '',
        // De quoi créditer l'auteur de la vidéo dans la fiche.
        auteurVideo: r.auteur || '',
        sourceUrl: r.papier ? '' : (r.sourceUrl || m.source_url),
        perso: true,
    };
}
