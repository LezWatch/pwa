// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
    requestPersistence: vi.fn(async () => true),
    isInstalled: vi.fn(() => false),
}));
vi.mock('../../store', () => store);

import { dismissInstall, finishSetup, installOffer, useInstallPrompt } from './finish';

const IOS_SAFARI =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const IOS_CHROME =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0 Mobile/15E148 Safari/604.1';
const ANDROID_CHROME =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0 Mobile Safari/537.36';
const DESKTOP_FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.4; rv:125.0) Gecko/20100101 Firefox/125.0';

const agent = (ua: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);

/** Chromium has the handler property before the event fires; Firefox and Safari don't. */
function chromium(on: boolean) {
    if (on) (window as { onbeforeinstallprompt?: unknown }).onbeforeinstallprompt = null;
    else delete (window as { onbeforeinstallprompt?: unknown }).onbeforeinstallprompt;
}

function promptEvent(outcome: 'accepted' | 'dismissed') {
    const e = new Event('beforeinstallprompt') as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: typeof outcome }>;
    };
    e.prompt = vi.fn(async () => {});
    e.userChoice = Promise.resolve({ outcome });
    return e;
}

beforeEach(() => {
    localStorage.clear();
    store.requestPersistence.mockClear();
    store.isInstalled.mockReturnValue(false);
    agent(IOS_SAFARI);
    chromium(false);
});
afterEach(() => {
    vi.restoreAllMocks();
    chromium(false);
});

it('finishSetup requests persistence once', async () => {
    await finishSetup();
    expect(store.requestPersistence).toHaveBeenCalledTimes(1);
});

describe('installOffer', () => {
    it('offers the Share steps on iOS Safari', () => {
        expect(installOffer(false)).toBe('ios');
    });

    it('offers Install in a Chromium browser, before or after the prompt fires', () => {
        agent(ANDROID_CHROME);
        chromium(true);
        expect(installOffer(false)).toBe('prompt');
    });

    it('offers nothing once installed', () => {
        store.isInstalled.mockReturnValue(true);
        expect(installOffer(false)).toBeNull();
        agent(ANDROID_CHROME);
        chromium(true);
        expect(installOffer(false)).toBeNull();
    });

    it("offers nothing in a browser that can't install", () => {
        agent(DESKTOP_FIREFOX);
        expect(installOffer(false)).toBeNull();
        agent(IOS_CHROME);
        expect(installOffer(false)).toBeNull();
    });

    it('offers nothing after Skip', () => {
        dismissInstall();
        expect(localStorage.getItem('lwtv:install-dismissed')).not.toBeNull();
        expect(installOffer(false)).toBeNull();
    });

    it('offers nothing once setup is done', () => {
        expect(installOffer(true)).toBeNull();
    });

    it('still works when localStorage throws', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('denied');
        });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('denied');
        });
        expect(installOffer(false)).toBe('ios');
        expect(() => dismissInstall()).not.toThrow();
    });
});

describe('useInstallPrompt', () => {
    it('updates when the prompt arrives late, and reports what the person chose', async () => {
        const { result } = renderHook(() => useInstallPrompt());
        expect(result.current.canInstall).toBe(false);
        const e = promptEvent('accepted');
        act(() => {
            window.dispatchEvent(e);
        });
        expect(result.current.canInstall).toBe(true);
        let outcome: string | undefined;
        await act(async () => {
            outcome = await result.current.install();
        });
        expect(e.prompt).toHaveBeenCalledTimes(1);
        expect(outcome).toBe('accepted');
        // A prompt can be used only once.
        expect(result.current.canInstall).toBe(false);
        expect(await result.current.install()).toBe('unavailable');
    });
});
