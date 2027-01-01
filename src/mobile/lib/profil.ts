/**
 * Le profil d'un membre : un pseudo et un avatar (emoji ou photo).
 * ================================================================
 *
 * La connexion reste l'adresse Gmail ; le profil ne sert qu'à l'affichage. Il vit
 * dans la table `profils` (`sql/profils.sql`), lisible par son seul propriétaire.
 * Les autres voient le pseudo et l'avatar COPIÉS dans chaque recette envoyée.
 *
 * Un relevé partagé (comme le compteur de la bulle) : le bouton du haut, la fenêtre
 * de profil et l'onglet « Reçues » lisent le même profil, et changent ensemble.
 *
 * Si la table n'existe pas encore (SQL pas collé), le profil est gardé sur
 * l'appareil : rien ne casse, mais rien ne suit le compte — `enregistrerProfil`
 * le dit.
 */

import { useSyncExternalStore } from 'react';
import { supabase } from '@/mobile/lib/supabase';

export type Profil = { pseudo: string | null; emoji: string | null; avatar_url: string | null };

type Etat = { charge: boolean; existe: boolean; profil: Profil; uid: string | null; courriel: string };

const VIDE: Profil = { pseudo: null, emoji: null, avatar_url: null };
const CACHE = 'profil-cache-v1';

let etat: Etat = { charge: false, existe: false, profil: VIDE, uid: null, courriel: '' };
const abonnes = new Set<() => void>();
let lance = false;

function publier(n: Partial<Etat>) {
    etat = { ...etat, ...n };
    abonnes.forEach((f) => f());
}

function lireCache(uid: string): Profil | null {
    try {
        const c = JSON.parse(localStorage.getItem(CACHE) || 'null');
        return c && c.uid === uid ? (c.profil as Profil) : null;
    } catch { return null; }
}
function ecrireCache(uid: string, profil: Profil) {
    try { localStorage.setItem(CACHE, JSON.stringify({ uid, profil })); } catch { /* noop */ }
}

export async function chargerProfil(): Promise<void> {
    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) { publier({ charge: true, existe: false, profil: VIDE, uid: null, courriel: '' }); return; }
        const uid = session.user.id;
        const courriel = session.user.email || '';
        const { data, error } = await supabase.from('profils').select('pseudo, emoji, avatar_url').eq('user_id', uid).maybeSingle();
        if (error) {
            // Table absente ou hors ligne : on s'en tient à ce qui est gardé sur l'appareil.
            const c = lireCache(uid);
            publier({ charge: true, existe: !!c, profil: c || VIDE, uid, courriel });
            return;
        }
        if (data) {
            const p = data as Profil;
            ecrireCache(uid, p);
            publier({ charge: true, existe: true, profil: p, uid, courriel });
        } else {
            publier({ charge: true, existe: false, profil: VIDE, uid, courriel });
        }
    } catch {
        publier({ charge: true });
    }
}

function abonner(f: () => void) {
    abonnes.add(f);
    if (!lance) {
        lance = true;
        chargerProfil();
        supabase.auth.onAuthStateChange((evenement) => {
            if (evenement === 'SIGNED_IN' || evenement === 'SIGNED_OUT' || evenement === 'USER_UPDATED') chargerProfil();
        });
    }
    return () => { abonnes.delete(f); };
}

export function useProfil(): Etat {
    return useSyncExternalStore(abonner, () => etat, () => etat);
}

/** Le début de l'adresse (jamais l'adresse entière). */
export const debutAdresse = (courriel: string) => (courriel || '').split('@')[0];

/** Le nom à montrer : pseudo, sinon nom Google, sinon début de l'adresse. */
export function nomAffiche(
    user: { email?: string | null; user_metadata?: Record<string, string> } | null | undefined,
    profil?: Profil | null,
): string {
    if (profil?.pseudo) return profil.pseudo;
    const m = user?.user_metadata || {};
    return m.given_name || m.full_name?.split(' ')[0] || debutAdresse(user?.email || '') || '';
}

/**
 * Enregistre le profil. Rend 'ok', ou 'appareil' si la base n'a pas encore la table
 * (le profil est alors gardé sur cet appareil seulement), ou un message d'erreur.
 */
export async function enregistrerProfil(p: Profil): Promise<'ok' | 'appareil' | string> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return 'Connecte-toi d’abord.';
    const uid = session.user.id;
    const propre: Profil = {
        pseudo: p.pseudo?.trim() || null,
        emoji: p.avatar_url ? null : (p.emoji || null),
        avatar_url: p.avatar_url || null,
    };
    const { error } = await supabase.rpc('enregistrer_profil', { pseudo: propre.pseudo, emoji: propre.emoji, avatar: propre.avatar_url });
    ecrireCache(uid, propre);
    publier({ existe: true, profil: propre, charge: true, uid });
    if (!error) return 'ok';
    const manque = error.code === 'PGRST202' || /could not find the function|does not exist/i.test(error.message);
    if (manque) return 'appareil';
    if (/trop court/i.test(error.message)) return 'Le pseudo doit faire au moins 2 caractères.';
    return error.message;
}

/** Réduit la photo en carré 256 px (un avatar n'a pas besoin de plus) puis la range dans le dossier du membre. */
export async function televerserAvatar(fichier: File): Promise<string | null> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    const bitmap = await createImageBitmap(fichier).catch(() => null);
    if (!bitmap) return null;
    const cote = Math.min(bitmap.width, bitmap.height);
    const toile = document.createElement('canvas');
    toile.width = 256; toile.height = 256;
    const ctx = toile.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, (bitmap.width - cote) / 2, (bitmap.height - cote) / 2, cote, cote, 0, 0, 256, 256);
    const blob: Blob | null = await new Promise((ok) => toile.toBlob(ok, 'image/jpeg', 0.85));
    if (!blob) return null;
    const chemin = `${session.user.id}/avatar-${Date.now()}.jpg`;
    const { error } = await supabase.storage.from('cooking-photos').upload(chemin, blob, { contentType: 'image/jpeg', upsert: false });
    if (error) return null;
    return supabase.storage.from('cooking-photos').getPublicUrl(chemin).data.publicUrl;
}

/** Quand l'avatar enregistré est une adresse (photo) plutôt qu'un emoji. */
export const estPhoto = (a?: string | null) => !!a && /^https?:\/\//.test(a);
