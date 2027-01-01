'use client';

import { useEffect, useState } from 'react';
import styles from './InstallInvite.module.css';
import { ecrireStock } from '@/lib/stockage';
import InstallerApp from '@/components/InstallerApp/InstallerApp';

/**
 * L'invitation à installer l'application.
 * ======================================
 *
 * Une bannière « installez-nous » au premier écran est le réflexe de tout le
 * monde, et le plus mauvais : elle coûte une interruption à CHAQUE visiteur
 * pour convertir une poignée. Celle-ci est voulue dès la première visite
 * (décision du propriétaire), mais elle attend que le bas de l'écran soit
 * libre, ne s'affiche qu'une fois, et se refuse définitivement.
 *
 * Les deux systèmes n'offrent pas la même chose :
 *
 *   • Android expose `beforeinstallprompt`. On garde l'événement de côté et on
 *     déclenche la VRAIE fenêtre du système au moment choisi : une tape suffit.
 *   • iOS n'expose rien. Apple ne fournit aucune invite d'installation ; aucun
 *     site ne peut s'installer seul. Tout ce qu'on peut faire, c'est montrer le
 *     geste — Partager, puis « Sur l'écran d'accueil ».
 */
const CLE_REFUS = 'magic-install-refus-v1';
const CLE_VISITES = 'magic-visites-v1';
const VISITES_AVANT_INVITATION = 1;

type Invite = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Déjà installée : lancée depuis l'écran d'accueil, il n'y a rien à proposer. */
const dejaInstallee = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

const surIOS = () =>
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    // iPadOS se fait passer pour un Mac, mais il a un écran tactile.
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const surAndroid = () => /android/i.test(navigator.userAgent);

export default function InstallInvite() {
    const [visible, setVisible] = useState(false);
    const [choix, setChoix] = useState<'ios' | 'android' | null>(null);
    const [invite, setInvite] = useState<Invite | null>(null);

    useEffect(() => {
        if (typeof window === 'undefined' || dejaInstallee()) return;
        let refuse = false;
        let visites = 0;
        try {
            refuse = localStorage.getItem(CLE_REFUS) === 'oui';
            visites = Number(localStorage.getItem(CLE_VISITES) || 0) + 1;
            localStorage.setItem(CLE_VISITES, String(visites));
        } catch { return; /* stockage refusé : on n'insiste pas */ }
        if (refuse || visites < VISITES_AVANT_INVITATION) return;

        /** Le bas de l'écran est-il libre de toute autre sollicitation ? */
        const placeLibre = () => !document.querySelector(
            '[class*="CookieConsent_banner"], [class*="Tip_wrap"], [class*="navScroll"], [class*="RecipeSheet_sheet"], [data-recipe-sheet]',
        );

        // Android : on capte l'invite du système et on la garde pour plus tard.
        let captee = false;
        const capter = (e: Event) => {
            e.preventDefault();
            captee = true;
            setInvite(e as Invite);
            // Android : on n'affiche que lorsque le bas de l'écran est libre.
            if (placeLibre()) setVisible(true);
        };
        window.addEventListener('beforeinstallprompt', capter);

        /*
         * Une seule sollicitation à la fois.
         *
         * Le bandeau cookies et la bulle d'astuce occupent déjà le bas de
         * l'écran ; trois cartes empilées, c'est un couloir de notifications et
         * plus personne ne lit rien. On attend donc que la place soit libre, et
         * on renonce au bout de 90 secondes — l'invitation reviendra à la
         * prochaine visite, elle n'a rien d'urgent.
         */
        let essais = 0;
        const guetter = window.setInterval(() => {
            if (placeLibre()) {
                window.clearInterval(guetter);
                // iOS n'émettra jamais `beforeinstallprompt` : on montre le geste.
                // Android : l'invite du système a pu arriver pendant qu'un menu était ouvert.
                if (surIOS() || surAndroid() || captee) setVisible(true);
            } else if (++essais > 90) window.clearInterval(guetter);
        }, 1000);

        return () => { window.removeEventListener('beforeinstallprompt', capter); clearInterval(guetter); };
    }, []);

    /**
     * Le choix est fait : on ne redemandera plus. La bannière reste à l'écran
     * — le pas-à-pas s'ouvre PAR-DESSUS elle, et la faire disparaître ici
     * démonterait le composant qui porte ce pas-à-pas.
     */
    const noterVu = () => {
        try { ecrireStock(CLE_REFUS, 'oui'); } catch { /* noop */ }
    };

    const refuser = () => {
        noterVu();
        setVisible(false);
    };

    if (!visible) return null;

    const choisir = (os: 'ios' | 'android') => { noterVu(); setChoix(os); };

    return (
        <>
        {!choix && <div className={styles.carte} role="dialog" aria-label="Installer l'application">
            <button className={styles.fermer} onClick={refuser} aria-label="Non merci">✕</button>

            <p className={styles.sur}>SUR TON ÉCRAN D{'\u2019'}ACCUEIL</p>
            <p className={styles.titre}>Les Recettes Magiques, en plein écran</p>
            <p className={styles.texte}>
                {'Une icône sur ton téléphone, plus de barre d\u2019adresse, et ta liste de courses sous la main. Tu as quel téléphone\u00a0?'}
            </p>
            <div className={styles.choix}>
                <button className={styles.principal} onClick={() => choisir('ios')}>iPhone</button>
                <button className={styles.principal} onClick={() => choisir('android')}>Android</button>
            </div>
            <button className={styles.plusTard} onClick={refuser}>Non merci</button>

        </div>}
            {/* Le pas-à-pas de la plateforme choisie : hors de la carte, pour passer au-dessus de la barre du bas. */}
            <InstallerApp
                sansDeclencheur
                plateforme={choix || undefined}
                ouvertExterne={!!choix}
                onFermeExterne={() => { setChoix(null); setVisible(false); }}
                inviteExterne={invite}
            />
        </>
    );
}
