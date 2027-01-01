/**
 * Envoyer une recette à quelqu'un, et recevoir celles qu'on nous envoie.
 * =====================================================================
 *
 * On envoie UNE COPIE, à l'adresse d'un compte (Google) qui existe sur le site.
 * Côté base (`sql/recettes-envoyees.sql`) seule la personne destinataire peut la
 * lire. Ce fichier tient aussi le compteur de la bulle : un seul relevé partagé
 * entre le menu du téléphone, celui du bureau et l'onglet « Reçues », rafraîchi
 * toutes les 90 s tant que la page est visible.
 */

import { useSyncExternalStore } from 'react';
import { supabase } from '@/mobile/lib/supabase';
import type { MaRecette } from '@/mobile/lib/mesRecettes';

export type Recue = {
    id: string;
    de_nom: string;
    de_avatar?: string | null;
    lue: boolean;
    created_at: string;
    recipe: NonNullable<MaRecette['recipe']>;
};

const RECENTS_KEY = 'envois-destinataires-v1';

export function adressesRecentes(): string[] {
    try { return JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]').slice(0, 4); } catch { return []; }
}
function retenirAdresse(a: string) {
    try {
        const liste = [a, ...adressesRecentes().filter((x) => x !== a)].slice(0, 4);
        localStorage.setItem(RECENTS_KEY, JSON.stringify(liste));
    } catch { /* noop */ }
}

/**
 * 'envoyee' (la personne a un compte) | 'invitee' (pas de compte : la recette
 * l'attend) | 'adresse' | 'toi' | 'deja' | 'introuvable' | 'limite'.
 * Lève 'service' si la base n'a pas encore les fonctions d'envoi.
 */
export async function envoyerRecette(adresse: string, id: string): Promise<string> {
    const propre = adresse.trim().toLowerCase();
    const { data, error } = await supabase.rpc('envoyer_recette', { courriel: propre, recette: id });
    if (error) {
        const manque = error.code === 'PGRST202' || /could not find the function|does not exist/i.test(error.message);
        throw new Error(manque ? 'service' : error.message);
    }
    if (data === 'envoyee' || data === 'invitee' || data === 'deja') retenirAdresse(propre);
    return data as string;
}

/** Prévient par e-mail une personne sans compte. Rend false si le courrier n'a pas pu partir. */
export async function envoyerInvitation(adresse: string): Promise<boolean> {
    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return false;
        const r = await fetch('/api/inviter-recette', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
            body: JSON.stringify({ adresse: adresse.trim().toLowerCase() }),
        });
        if (!r.ok) return false;
        return !!(await r.json()).mail;
    } catch {
        return false;
    }
}

/** De quoi prévenir la personne soi-même (message, WhatsApp…) quand le courrier ne part pas tout seul. */
export async function prevenirSoiMeme(): Promise<void> {
    const url = `${window.location.origin}/?recue=1`;
    const texte = "Je t'ai envoyé une recette sur Les Recettes Magiques. Connecte-toi avec Google pour la retrouver dans Mes recettes › Reçues :";
    if (navigator.share) {
        try { await navigator.share({ title: 'Une recette pour toi', text: texte, url }); } catch { /* annulé */ }
    } else {
        try { await navigator.clipboard.writeText(`${texte} ${url}`); } catch { /* noop */ }
    }
}

export async function recettesRecues(): Promise<Recue[]> {
    const { data, error } = await supabase
        .from('recettes_envoyees')
        .select('id, de_nom, de_avatar, lue, created_at, recipe')
        .order('created_at', { ascending: false })
        .limit(60);
    if (error) return [];
    return (data || []) as Recue[];
}

export async function marquerLues(): Promise<void> {
    await supabase.rpc('marquer_recettes_lues');
    await rafraichirCompteur();
}

/** Refuser une reception la supprime. */
export async function refuserRecue(id: string): Promise<void> {
    await supabase.from('recettes_envoyees').delete().eq('id', id);
    await rafraichirCompteur();
}

/** L'ajouter à mes recettes : une copie à moi, modifiable, puis la réception disparaît. */
export async function accepterRecue(r: Recue): Promise<boolean> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return false;
    const { error } = await supabase.from('user_recipes').insert({
        user_id: session.user.id,
        statut: 'prete',
        source_url: r.recipe.sourceUrl || 'envoi',
        // Le @ de la vidéo disparaît : c'est l'expéditeur qu'on affiche.
        recipe: { ...r.recipe, auteur: undefined, recuDe: r.de_nom, recuAvatar: r.de_avatar || undefined, importedAt: new Date().toISOString() },
    });
    if (error) return false;
    await supabase.from('recettes_envoyees').delete().eq('id', r.id);
    await rafraichirCompteur();
    return true;
}

// ───────── Le compteur de la bulle : un relevé partagé ─────────

let compteur = 0;
const abonnes = new Set<() => void>();
let minuteur: ReturnType<typeof setInterval> | null = null;

function publier(n: number) {
    if (n === compteur) return;
    compteur = n;
    abonnes.forEach((f) => f());
}

export async function rafraichirCompteur(): Promise<void> {
    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) { publier(0); return; }
        const { data, error } = await supabase.rpc('nb_recettes_recues');
        if (!error) publier(Number(data) || 0);
    } catch { /* hors ligne : on garde le dernier chiffre */ }
}

function surVisibilite() {
    if (document.visibilityState === 'visible') rafraichirCompteur();
}

function abonner(f: () => void) {
    abonnes.add(f);
    if (abonnes.size === 1) {
        rafraichirCompteur();
        minuteur = setInterval(surVisibilite, 90_000);
        document.addEventListener('visibilitychange', surVisibilite);
    }
    return () => {
        abonnes.delete(f);
        if (abonnes.size === 0 && minuteur) {
            clearInterval(minuteur);
            minuteur = null;
            document.removeEventListener('visibilitychange', surVisibilite);
        }
    };
}

/** Le nombre de recettes reçues et pas encore vues. */
export function useRecettesRecues(): number {
    return useSyncExternalStore(abonner, () => compteur, () => 0);
}
