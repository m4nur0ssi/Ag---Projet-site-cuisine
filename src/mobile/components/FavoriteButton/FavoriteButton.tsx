'use client';

import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { RESSORT_RAPIDE } from '@/lib/mouvement';
import { motion } from 'framer-motion';
import { supabase } from '@/mobile/lib/supabase';
import styles from './FavoriteButton.module.css';
import { ecrireStock } from '@/lib/stockage';

interface FavoriteButtonProps {
    recipeId: string;
    initialFavorite?: boolean;
    imageUrl?: string;
    className?: string;
    // Force l'affichage du cœur même déconnecté (fiche recette) → tap ouvre la connexion.
    alwaysShow?: boolean;
    // Fiche recette : à l'ajout, un gros cœur apparaît au centre de l'écran, reste ~1,5 s,
    // puis se réduit dans la bulle du petit cœur, qui s'allume à son arrivée.
    grosCoeur?: boolean;
}

// Durée totale du gros cœur (apparition + pause + envol vers la bulle).
const DUREE_GROS_COEUR = 1.5;
// Diamètre du gros cœur : la place de la carte de la recette, jamais tout l'écran.
const diametreGrosCoeur = () => Math.round(Math.min(window.innerWidth * 0.72, 300));

const HeartIcon = ({ filled }: { filled: boolean }) => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill={filled ? "#ff3b30" : "none"} stroke={filled ? "#ff3b30" : "#ffffff"} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
);

export default function FavoriteButton({ recipeId, initialFavorite = false, imageUrl, className, alwaysShow = false, grosCoeur = false }: FavoriteButtonProps) {
    const [isFavorite, setIsFavorite] = useState(initialFavorite);
    // Favoris réservés aux connectés → le cœur n'apparaît QUE si une session existe.
    const [isLoggedIn, setIsLoggedIn] = useState(false);
    // Incrémenté à chaque ajout : déclenche la pulsation du cœur (jamais au chargement).
    const [pulse, setPulse] = useState(0);
    // Gros cœur en vol : cible = centre de la bulle du petit cœur (mesuré au tap).
    const [vol, setVol] = useState<null | { id: number; d: number; dx: number; dy: number; fin: number }>(null);
    const bulle = useRef<HTMLDivElement>(null);

    useEffect(() => {
        // Source de vérité = Supabase (suit le compte).
        const load = async () => {
            const { data: { session } } = await supabase.auth.getSession();
            setIsLoggedIn(!!session);
            if (session) {
                const { data } = await supabase
                    .from('favorites')
                    .select('recipe_id')
                    .eq('user_id', session.user.id)
                    .eq('recipe_id', recipeId)
                    .maybeSingle();
                setIsFavorite(!!data);
                return;
            }
            // Déconnecté : aucun favori
            setIsFavorite(false);
        };
        load();
        const onChange = () => load();
        const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
            setIsLoggedIn(!!session);
            if (!session) setIsFavorite(false);
        });
        window.addEventListener('storage', onChange);
        window.addEventListener('magic-favorite-change', onChange);
        return () => {
            subscription.unsubscribe();
            window.removeEventListener('storage', onChange);
            window.removeEventListener('magic-favorite-change', onChange);
        };
    }, [recipeId]);

    // Déconnecté → rien (aucun cœur : cartes), sauf alwaysShow (fiche recette : tap ouvre la connexion)
    if (!isLoggedIn && !alwaysShow) return null;

    const toggleFavorite = async (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();

        // Favoris réservés aux connectés.
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
            window.dispatchEvent(new CustomEvent('magic-toast-notify', { detail: 'Connecte-toi pour enregistrer tes favoris ❤️' }));
            window.dispatchEvent(new CustomEvent('magic-open-auth'));
            return;
        }

        const newState = !isFavorite;
        setIsFavorite(newState);
        if (newState && grosCoeur && bulle.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            // Le petit cœur reste éteint jusqu'à l'arrivée du gros ; la pulsation se fait alors.
            const r = bulle.current.getBoundingClientRect();
            const d = diametreGrosCoeur();
            setVol({
                id: Date.now(),
                d,
                dx: r.left + r.width / 2 - window.innerWidth / 2,
                dy: r.top + r.height / 2 - window.innerHeight / 2,
                fin: 22 / d,
            });
        } else if (newState) {
            setPulse((p) => p + 1);
        }

        const favs = JSON.parse(localStorage.getItem('favorites') || '[]');
        if (newState) {
            if (!favs.includes(recipeId)) favs.push(recipeId);
        } else {
            const idx = favs.indexOf(recipeId);
            if (idx > -1) favs.splice(idx, 1);
        }
        ecrireStock('favorites', JSON.stringify(favs));

        if (newState) {
            await supabase.from('favorites').upsert({ user_id: session.user.id, recipe_id: recipeId });
        } else {
            await supabase.from('favorites').delete().eq('user_id', session.user.id).eq('recipe_id', recipeId);
        }

        if (newState && imageUrl) fetch(imageUrl, { mode: 'no-cors' }).catch(() => {});

        if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate(newState ? [15, 30, 15] : [10]);
        }

        window.dispatchEvent(new Event('storage'));
        window.dispatchEvent(new Event('magic-favorite-change'));
    };

    return (
        <motion.div
            ref={bulle}
            className={`${styles.favoriteBtn} ${className || ''} ${isFavorite && !vol ? styles.isFavorite : ''}`}
            onClick={toggleFavorite}
            whileTap={{ scale: 0.8 }}
            transition={RESSORT_RAPIDE}
            whileHover={{ scale: 1.1 }}
            role="button"
            tabIndex={0}
            aria-label={isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', transition: 'all 0.3s ease' }}
        >
            {/* Pulsation à l'ajout : le cœur grossit une fois et revient. */}
            <motion.span
                key={pulse}
                style={{ display: 'flex' }}
                initial={false}
                animate={pulse ? { scale: [1, 1.28, 1] } : undefined}
                transition={{ duration: 0.4, ease: [0.34, 1.2, 0.64, 1] }}
            >
                <HeartIcon filled={isFavorite && !vol} />
            </motion.span>
            {vol && typeof document !== 'undefined' && createPortal(
                <div style={{ position: 'fixed', inset: 0, zIndex: 2147483000, pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }} aria-hidden>
                    <motion.svg
                        key={vol.id}
                        width={vol.d}
                        height={vol.d}
                        viewBox="0 0 24 24"
                        fill="#ff3b30"
                        stroke="#ff3b30"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        style={{ filter: 'drop-shadow(0 18px 40px rgba(255,59,48,0.55))', willChange: 'transform, opacity' }}
                        initial={{ scale: 0, x: 0, y: 0, opacity: 0 }}
                        animate={{
                            scale: [0, 1.12, 1, 1, vol.fin],
                            x: [0, 0, 0, 0, vol.dx],
                            y: [0, 0, 0, 0, vol.dy],
                            opacity: [0, 1, 1, 1, 1],
                        }}
                        transition={{
                            duration: DUREE_GROS_COEUR,
                            times: [0, 0.2, 0.3, 0.72, 1],
                            ease: ['easeOut', 'easeOut', 'linear', [0.5, 0, 0.75, 0.2]],
                        }}
                        onAnimationComplete={() => { setVol(null); setPulse((p) => p + 1); }}
                    >
                        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                    </motion.svg>
                </div>,
                document.body
            )}
        </motion.div>
    );
}
