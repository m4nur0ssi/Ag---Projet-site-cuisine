'use client';

import { useState, useEffect } from 'react';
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
}

const HeartIcon = ({ filled }: { filled: boolean }) => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill={filled ? "#ff3b30" : "none"} stroke={filled ? "#ff3b30" : "#ffffff"} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
);

export default function FavoriteButton({ recipeId, initialFavorite = false, imageUrl, className, alwaysShow = false }: FavoriteButtonProps) {
    const [isFavorite, setIsFavorite] = useState(initialFavorite);
    // Favoris réservés aux connectés → le cœur n'apparaît QUE si une session existe.
    const [isLoggedIn, setIsLoggedIn] = useState(false);
    // Incrémenté à chaque ajout : déclenche la pulsation du cœur (jamais au chargement).
    const [pulse, setPulse] = useState(0);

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
        if (newState) setPulse((p) => p + 1);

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
            className={`${styles.favoriteBtn} ${className || ''} ${isFavorite ? styles.isFavorite : ''}`}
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
                <HeartIcon filled={isFavorite} />
            </motion.span>
        </motion.div>
    );
}
