// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
    requestPersistence: vi.fn(async () => true),
    storageStatus: vi.fn(async () => ({ persisted: false, installed: false, isEmpty: false })),
}));
vi.mock('../../store', () => store);

import { dismissInstall, finishSetup } from './finish';

const IOS_SAFARI =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const IOS_CHROME =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0 Mobile/15E148 Safari/604.1';

const agent = (ua: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);

beforeEach(() => {
    localStorage.clear();
    store.requestPersistence.mockClear();
    store.storageStatus.mockResolvedValue({ persisted: false, installed: false, isEmpty: false });
    agent(IOS_SAFARI);
});
afterEach(() => vi.restoreAllMocks());

it('requests persistence once', async () => {
    await finishSetup();
    expect(store.requestPersistence).toHaveBeenCalledTimes(1);
});

it('shows no sheet when already installed', async () => {
    store.storageStatus.mockResolvedValue({ persisted: true, installed: true, isEmpty: false });
    expect(await finishSetup()).toEqual({ showIosInstall: false });
});

it('shows the sheet on iOS Safari when not installed', async () => {
    expect(await finishSetup()).toEqual({ showIosInstall: true });
});

it('shows no sheet in another iOS browser or a desktop one', async () => {
    agent(IOS_CHROME);
    expect((await finishSetup()).showIosInstall).toBe(false);
    agent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/123 Safari/537.36');
    expect((await finishSetup()).showIosInstall).toBe(false);
});

it('does not show again after Not now', async () => {
    dismissInstall();
    expect(localStorage.getItem('lwtv:install-dismissed')).not.toBeNull();
    expect((await finishSetup()).showIosInstall).toBe(false);
});

it('still works when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('denied');
    });
    expect(await finishSetup()).toEqual({ showIosInstall: true });
    expect(() => dismissInstall()).not.toThrow();
});
