'use client';

/**
 * « Mon profil » et l'invitation à choisir un pseudo.
 * ===================================================
 *
 * Monté une fois par accueil (téléphone, bureau). S'ouvre :
 *   • à la demande, par l'évènement `magic-open-profil` (menu, bouton du compte) ;
 *   • tout seul, une fois, à la première connexion : « Quel pseudo pour tes amis ? ».
 *     Passer l'invitation enregistre un profil vide : on ne la redemande pas.
 *
 * Le pseudo est ce qui s'affiche sur les recettes qu'on envoie (« Reçu de la part
 * de … »). La connexion reste l'adresse Gmail.
 */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import styles from './Profil.module.css';
import Avatar from './Avatar';
import { useAuth } from '@/mobile/hooks/useAuth';
import { useProfil, enregistrerProfil, televerserAvatar, debutAdresse, estPhoto } from '@/mobile/lib/profil';

export const OUVRIR_PROFIL = 'magic-open-profil';
export const ouvrirProfil = () => window.dispatchEvent(new Event(OUVRIR_PROFIL));

const EMOJIS = ['🍳', '👩‍🍳', '👨‍🍳', '🥘', '🍕', '🍝', '🥗', '🍰', '🧁', '🍓', '🍋', '🌶️', '🥑', '🧀', '🍷', '🦊', '🐻', '🐼', '🐯', '🦁', '🐸', '🦄', '🌻', '⭐'];

export default function ProfilHote() {
    const { user } = useAuth();
    const { charge, existe, profil, uid, courriel } = useProfil();
    const [mode, setMode] = useState<'profil' | 'invite' | null>(null);
    const [pseudo, setPseudo] = useState('');
    const [avatar, setAvatar] = useState<string | null>(null); // emoji ou adresse de photo
    const [occupe, setOccupe] = useState(false);
    const [message, setMessage] = useState('');
    const photoRef = useRef<HTMLInputElement>(null);
    const cameraRef = useRef<HTMLInputElement>(null);

    const ouvrir = (m: 'profil' | 'invite') => {
        setPseudo(profil.pseudo || (m === 'invite' ? debutAdresse(courriel) : ''));
        setAvatar(profil.avatar_url || profil.emoji || null);
        setMessage('');
        setMode(m);
    };

    // À la demande.
    useEffect(() => {
        const on = () => { if (user) ouvrir('profil'); else window.dispatchEvent(new Event('magic-open-auth')); };
        window.addEventListener(OUVRIR_PROFIL, on);
        return () => window.removeEventListener(OUVRIR_PROFIL, on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, profil, courriel]);

    // Première connexion : pas de profil du tout → une seule invitation.
    useEffect(() => {
        if (!charge || !uid || existe || mode) return;
        let passee = false;
        try { passee = localStorage.getItem(`profil-invite-passee-v1:${uid}`) === '1'; } catch { /* noop */ }
        if (passee) return;
        const t = window.setTimeout(() => ouvrir('invite'), 3500);
        return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [charge, uid, existe, mode]);

    const fermer = async (passer = false) => {
        if (passer && uid) {
            try { localStorage.setItem(`profil-invite-passee-v1:${uid}`, '1'); } catch { /* noop */ }
            if (!existe) await enregistrerProfil({ pseudo: null, emoji: null, avatar_url: null });
        }
        setMode(null);
    };

    const valider = async () => {
        const p = pseudo.trim();
        if (p && p.length < 2) { setMessage('Le pseudo doit faire au moins 2 caractères.'); return; }
        setOccupe(true);
        const r = await enregistrerProfil({
            pseudo: p || null,
            emoji: avatar && !estPhoto(avatar) ? avatar : null,
            avatar_url: avatar && estPhoto(avatar) ? avatar : null,
        });
        setOccupe(false);
        if (r === 'ok') { if (uid) try { localStorage.setItem(`profil-invite-passee-v1:${uid}`, '1'); } catch { /* noop */ } setMode(null); return; }
        if (r === 'appareil') {
            setMessage('Enregistré sur cet appareil. La synchronisation avec ton compte sera active dès que le site aura été mis à jour.');
            return;
        }
        setMessage(r);
    };

    const choisirPhoto = async (f?: File | null) => {
        if (!f) return;
        setOccupe(true); setMessage('');
        const url = await televerserAvatar(f);
        setOccupe(false);
        if (url) setAvatar(url); else setMessage('La photo n’a pas pu être envoyée. Réessaie, ou choisis un emoji.');
    };

    if (!mode || typeof document === 'undefined') return null;
    const google = user?.user_metadata?.avatar_url || null;
    const initiale = pseudo || user?.user_metadata?.full_name || courriel || '?';
    const invite = mode === 'invite';

    return createPortal(
        <div className={styles.voile} onClick={() => fermer(invite)} role="presentation">
            <div className={styles.carte} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={invite ? 'Choisis ton pseudo' : 'Mon profil'}>
                <button className={styles.fermer} onClick={() => fermer(invite)} aria-label="Fermer">✕</button>
                <p className={styles.kicker}>{invite ? 'Bienvenue' : 'Mon profil'}</p>
                <h2 className={styles.titre}>{invite ? 'Quel pseudo pour tes amis ?' : 'Pseudo et avatar'}</h2>
                <p className={styles.texte}>
                    {invite
                        ? 'C’est le nom qu’ils verront quand tu leur envoies une recette. Tu pourras le changer à tout moment dans « Mon profil ».'
                        : 'Ils s’affichent sur les recettes que tu envoies. Tu te connectes toujours avec ton adresse Gmail.'}
                </p>

                <div className={styles.apercu}>
                    <Avatar valeur={avatar} photoGoogle={google} initiale={initiale} taille={72} />
                    <input
                        className={styles.champ}
                        value={pseudo}
                        maxLength={24}
                        placeholder="Ton pseudo"
                        onChange={(e) => setPseudo(e.target.value)}
                        aria-label="Pseudo"
                        autoComplete="off"
                    />
                </div>

                <div className={styles.emojis} role="group" aria-label="Choisir un emoji">
                    {EMOJIS.map((e) => (
                        <button key={e} type="button" className={`${styles.emoji} ${avatar === e ? styles.emojiOn : ''}`} onClick={() => setAvatar(e)} aria-label={`Emoji ${e}`}>{e}</button>
                    ))}
                </div>

                <div className={styles.photos}>
                    <button type="button" className={styles.secondaire} disabled={occupe} onClick={() => photoRef.current?.click()}>Photothèque</button>
                    <button type="button" className={styles.secondaire} disabled={occupe} onClick={() => cameraRef.current?.click()}>Appareil photo</button>
                    {(avatar || profil.avatar_url || profil.emoji) && google && (
                        <button type="button" className={styles.lien} onClick={() => setAvatar(null)}>Reprendre ma photo Google</button>
                    )}
                </div>
                <input ref={photoRef} type="file" accept="image/*" hidden onChange={(e) => { choisirPhoto(e.target.files?.[0]); e.target.value = ''; }} />
                <input ref={cameraRef} type="file" accept="image/*" capture="user" hidden onChange={(e) => { choisirPhoto(e.target.files?.[0]); e.target.value = ''; }} />

                {message && <p className={styles.message}>{message}</p>}

                <div className={styles.actions}>
                    <button type="button" className={styles.secondaire} onClick={() => fermer(invite)}>{invite ? 'Plus tard' : 'Annuler'}</button>
                    <button type="button" className={styles.principal} disabled={occupe} onClick={valider}>{occupe ? '…' : 'Enregistrer'}</button>
                </div>
            </div>
        </div>,
        document.body,
    );
}
