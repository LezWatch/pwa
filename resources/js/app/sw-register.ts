import { useEffect, useState } from 'react';
import { noteError } from '../store';
import { reload as reloadPage } from './reload';

/*
 * Registers /sw.js and watches for a new version. The worker never takes over
 * by itself, and iOS often suspends a home-screen app instead of closing it,
 * so the home screen offers "A new version is ready." with a Reload button.
 * Reload asks the waiting worker to skip waiting, then reloads the page once
 * that worker controls it.
 */

// If the new worker hasn't taken over by then, reload anyway rather than leave a dead button.
const TAKEOVER_TIMEOUT_MS = 5000;

let registration: ServiceWorkerRegistration | null = null;
let ready = false;
let reloading = false;
const listeners = new Set<() => void>();

function markReady(): void {
    if (ready) return;
    ready = true;
    listeners.forEach((l) => l());
}

function reloadOnce(): void {
    if (!reloading) return;
    reloading = false;
    reloadPage();
}

function watch(reg: ServiceWorkerRegistration, sw: ServiceWorkerContainer): void {
    registration = reg;

    // Only a page that a worker already controls has an old version to replace.
    // On the very first install there is no controller, and nothing to offer.
    if (reg.waiting && sw.controller) markReady();

    const follow = (worker: ServiceWorker | null) => {
        if (!worker) return;
        worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && sw.controller) markReady();
        });
    };
    // An install already under way when we got the registration fires no updatefound.
    follow(reg.installing);
    reg.addEventListener('updatefound', () => follow(reg.installing));
}

export function registerWorker(): void {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !navigator.serviceWorker) return;
    const sw = navigator.serviceWorker;

    sw.addEventListener('controllerchange', () => {
        // Our Reload asked for this. If another tab did, this page is now
        // running old code under the new worker, so offer a reload here too.
        if (reloading) reloadOnce();
        else markReady();
    });

    sw.register('/sw.js', { scope: '/' }).then(
        (reg) => watch(reg, sw),
        (error) => {
            console.warn('LezWatch.TV: the offline worker did not register.', error);
            void noteError('worker');
        },
    );

    // A suspended app never navigates, so the browser never checks for a new
    // worker. Check when it comes back to the front.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && registration) {
            // Offline, the check fails for want of a network, not because anything broke.
            registration.update().catch(() => {
                if (navigator.onLine !== false) void noteError('worker');
            });
        }
    });
}

function reload(): void {
    const waiting = registration?.waiting;
    if (!waiting) {
        reloadPage();
        return;
    }
    reloading = true;
    waiting.postMessage({ type: 'skip-waiting' });
    setTimeout(reloadOnce, TAKEOVER_TIMEOUT_MS);
}

export function useUpdateReady(): { ready: boolean; reload(): void } {
    const [, tick] = useState(0);
    useEffect(() => {
        const l = () => tick((n) => n + 1);
        listeners.add(l);
        return () => {
            listeners.delete(l);
        };
    }, []);
    return { ready, reload };
}
