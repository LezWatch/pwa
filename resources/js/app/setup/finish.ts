import { useEffect, useState } from 'react';
import { isInstalled, requestPersistence } from '../../store';

export const INSTALL_DISMISSED_KEY = 'lwtv:install-dismissed';

export const STAR_DESCRIPTIONS: Record<'gold' | 'silver' | 'bronze' | 'anti', string> = {
    gold: 'A show with openly queer creators, majority queer female characters and stories made for a queer audience.',
    silver: 'A show with openly queer creators and majority queer characters and stories made for a queer audience, but not focused on female characters.',
    bronze: 'A show with openly queer creators, many queer characters and plots, made for a general audience.',
    anti: 'A show with openly heterosexual creators, many queer characters and plots, made for a queer audience. This is not a good thing.',
};

export function isIosSafari(): boolean {
    const ua = navigator.userAgent;
    const ios =
        /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
    return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
}

export function installDismissed(): boolean {
    try {
        return localStorage.getItem(INSTALL_DISMISSED_KEY) !== null;
    } catch {
        return false;
    }
}

export function dismissInstall(): void {
    try {
        localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
    } catch {
        // Storage is unavailable; the install screen may show again, which is harmless.
    }
}

/** True in a browser that has `beforeinstallprompt`, whether or not it has fired yet. */
export function promptSupported(): boolean {
    return typeof window !== 'undefined' && 'onbeforeinstallprompt' in window;
}

/**
 * Which install screen opens setup, if any. iOS Safari gets the Share steps;
 * a Chromium browser gets Install (or its menu steps until the prompt fires).
 * Nothing once setup is done, once installed, after Skip, or in a browser
 * that can't install, such as Firefox on a computer.
 */
export type InstallOffer = 'ios' | 'prompt' | null;

export function installOffer(setupComplete: boolean): InstallOffer {
    if (setupComplete || isInstalled() || installDismissed()) return null;
    if (isIosSafari()) return 'ios';
    return promptSupported() ? 'prompt' : null;
}

/** The end of setup. The install question comes first now, so only persistence is left. */
export async function finishSetup(): Promise<void> {
    await requestPersistence();
}

interface InstallPromptEvent extends Event {
    prompt(): Promise<void>;
    readonly userChoice?: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** What the person did with the browser's install prompt, or 'unavailable' when there was none. */
export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

// The event can fire before any screen that wants it has mounted, so keep it here.
let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferred = e as InstallPromptEvent;
        listeners.forEach((l) => l());
    });
    window.addEventListener('appinstalled', () => {
        deferred = null;
        listeners.forEach((l) => l());
    });
}

export function useInstallPrompt(): { canInstall: boolean; install(): Promise<InstallOutcome> } {
    const [, tick] = useState(0);
    useEffect(() => {
        const l = () => tick((n) => n + 1);
        listeners.add(l);
        return () => {
            listeners.delete(l);
        };
    }, []);
    return {
        canInstall: deferred !== null,
        install: async () => {
            const event = deferred;
            if (!event) return 'unavailable';
            deferred = null;
            listeners.forEach((l) => l());
            await event.prompt();
            return (await event.userChoice)?.outcome ?? 'dismissed';
        },
    };
}
