import { useEffect, useState } from 'react';
import { requestPersistence, storageStatus } from '../../store';

export const INSTALL_DISMISSED_KEY = 'lwtv:install-dismissed';

export const STAR_DESCRIPTIONS: Record<'gold' | 'silver' | 'bronze' | 'anti', string> = {
    gold: 'A show with openly queer creators, majority queer female characters and stories made for a queer audience.',
    silver: 'A show with openly queer creators and majority queer characters and stories made for a queer audience, but not focused on female characters.',
    bronze: 'A show with openly queer creators, many queer characters and plots, made for a general audience.',
    anti: 'A show with openly heterosexual creators, many queer characters and plots, made for a queer audience. This is not a good thing.',
};

function isIosSafari(): boolean {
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
        // Storage is unavailable; the sheet may show again, which is harmless.
    }
}

/** Step 1 and 2 of "End of setup". The result of persistence is not shown. */
export async function finishSetup(): Promise<{ showIosInstall: boolean }> {
    await requestPersistence();
    const { installed } = await storageStatus();
    return { showIosInstall: !installed && isIosSafari() && !installDismissed() };
}

interface InstallPromptEvent extends Event {
    prompt(): Promise<void>;
}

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

export function useInstallPrompt(): { canInstall: boolean; install(): Promise<void> } {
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
            if (!event) return;
            deferred = null;
            listeners.forEach((l) => l());
            await event.prompt();
        },
    };
}
