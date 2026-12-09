// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('./reload', () => ({ reload: vi.fn() }));
vi.mock('../store', () => ({ noteError: vi.fn(async () => {}) }));

class FakeWorker extends EventTarget {
    state = 'installed';
    postMessage = vi.fn();
}

class FakeRegistration extends EventTarget {
    installing: FakeWorker | null = null;
    waiting: FakeWorker | null = null;
    active: FakeWorker | null = null;
    update = vi.fn(() => Promise.resolve());
}

class FakeContainer extends EventTarget {
    controller: FakeWorker | null = null;
    registration = new FakeRegistration();
    register = vi.fn(() => Promise.resolve(this.registration));
}

let container: FakeContainer;

async function load() {
    vi.resetModules();
    const mod = await import('./sw-register');
    const { reload } = await import('./reload');
    const { noteError } = await import('../store');
    return { ...mod, reloadPage: vi.mocked(reload), noteError: vi.mocked(noteError) };
}

function install(c: FakeContainer | null) {
    if (c) {
        Object.defineProperty(navigator, 'serviceWorker', { value: c, configurable: true });
    } else {
        delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    }
}

beforeEach(() => {
    container = new FakeContainer();
    install(container);
});

afterEach(() => {
    install(null);
    vi.useRealTimers();
});

it('registers /sw.js with scope / when service workers exist', async () => {
    const { registerWorker } = await load();
    registerWorker();
    expect(container.register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
});

it('does nothing without service workers', async () => {
    install(null);
    const { registerWorker, useUpdateReady } = await load();
    expect(() => registerWorker()).not.toThrow();
    const { result } = renderHook(() => useUpdateReady());
    expect(result.current.ready).toBe(false);
});

it('is ready when a new worker is already waiting', async () => {
    container.controller = new FakeWorker();
    container.registration.waiting = new FakeWorker();
    const { registerWorker, useUpdateReady } = await load();
    const { result } = renderHook(() => useUpdateReady());
    expect(result.current.ready).toBe(false);

    await act(async () => {
        registerWorker();
        await Promise.resolve();
    });

    expect(result.current.ready).toBe(true);
});

it('becomes ready when an update finishes installing', async () => {
    container.controller = new FakeWorker();
    const { registerWorker, useUpdateReady } = await load();
    const { result } = renderHook(() => useUpdateReady());
    await act(async () => {
        registerWorker();
        await Promise.resolve();
    });
    expect(result.current.ready).toBe(false);

    const next = new FakeWorker();
    next.state = 'installing';
    container.registration.installing = next;
    act(() => {
        container.registration.dispatchEvent(new Event('updatefound'));
    });
    expect(result.current.ready).toBe(false);

    act(() => {
        next.state = 'installed';
        container.registration.waiting = next;
        next.dispatchEvent(new Event('statechange'));
    });
    expect(result.current.ready).toBe(true);
});

it('is not ready after the very first install', async () => {
    // No controller: this page was never served by a worker.
    const { registerWorker, useUpdateReady } = await load();
    const { result } = renderHook(() => useUpdateReady());
    await act(async () => {
        registerWorker();
        await Promise.resolve();
    });

    const first = new FakeWorker();
    container.registration.installing = first;
    act(() => {
        container.registration.dispatchEvent(new Event('updatefound'));
        first.dispatchEvent(new Event('statechange'));
    });

    expect(result.current.ready).toBe(false);
});

it('reload() asks the waiting worker to take over, then reloads once it controls the page', async () => {
    container.controller = new FakeWorker();
    const waiting = new FakeWorker();
    container.registration.waiting = waiting;
    const { registerWorker, useUpdateReady, reloadPage } = await load();
    const { result } = renderHook(() => useUpdateReady());
    await act(async () => {
        registerWorker();
        await Promise.resolve();
    });

    act(() => result.current.reload());
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'skip-waiting' });
    expect(reloadPage).not.toHaveBeenCalled();

    container.dispatchEvent(new Event('controllerchange'));
    container.dispatchEvent(new Event('controllerchange'));
    expect(reloadPage).toHaveBeenCalledTimes(1);
});

it('reload() reloads the page when no worker is waiting any more', async () => {
    container.controller = new FakeWorker();
    container.registration.waiting = new FakeWorker();
    const { registerWorker, useUpdateReady, reloadPage } = await load();
    const { result } = renderHook(() => useUpdateReady());
    await act(async () => {
        registerWorker();
        await Promise.resolve();
    });

    container.registration.waiting = null;
    act(() => result.current.reload());
    expect(reloadPage).toHaveBeenCalledTimes(1);
});

it('reload() still reloads if the worker never takes over', async () => {
    vi.useFakeTimers();
    container.controller = new FakeWorker();
    container.registration.waiting = new FakeWorker();
    const { registerWorker, useUpdateReady, reloadPage } = await load();
    const { result } = renderHook(() => useUpdateReady());
    await act(async () => {
        registerWorker();
        await Promise.resolve();
    });

    act(() => result.current.reload());
    expect(reloadPage).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect(reloadPage).toHaveBeenCalledTimes(1);
});

it('checks for an update when the app comes back to the front', async () => {
    const { registerWorker } = await load();
    await act(async () => {
        registerWorker();
        await Promise.resolve();
    });

    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(container.registration.update).toHaveBeenCalled();
});

it('offers a reload when another tab let the new worker take over', async () => {
    container.controller = new FakeWorker();
    const { registerWorker, useUpdateReady, reloadPage } = await load();
    const { result } = renderHook(() => useUpdateReady());
    await act(async () => {
        registerWorker();
        await Promise.resolve();
    });
    expect(result.current.ready).toBe(false);

    act(() => {
        container.dispatchEvent(new Event('controllerchange'));
    });
    expect(result.current.ready).toBe(true);
    expect(reloadPage).not.toHaveBeenCalled();

    act(() => result.current.reload());
    expect(reloadPage).toHaveBeenCalledTimes(1);
});

it('becomes ready when an update was already installing at registration', async () => {
    container.controller = new FakeWorker();
    const next = new FakeWorker();
    next.state = 'installing';
    container.registration.installing = next;
    const { registerWorker, useUpdateReady } = await load();
    const { result } = renderHook(() => useUpdateReady());
    await act(async () => {
        registerWorker();
        await Promise.resolve();
    });
    expect(result.current.ready).toBe(false);

    act(() => {
        next.state = 'installed';
        container.registration.waiting = next;
        next.dispatchEvent(new Event('statechange'));
    });
    expect(result.current.ready).toBe(true);
});

it('a worker that fails to register is counted as a worker error, if the usage counts are on', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    container.register = vi.fn(() => Promise.reject(new Error('SecurityError: nope')));
    const { registerWorker, noteError } = await load();
    registerWorker();
    await vi.waitFor(() => expect(noteError).toHaveBeenCalledWith('worker'));
    expect(noteError).toHaveBeenCalledTimes(1);
});

it('a failed update check counts as a worker error online, but not offline', async () => {
    const { registerWorker, noteError } = await load();
    registerWorker();
    await Promise.resolve();
    await Promise.resolve();
    container.registration.update = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    const online = vi.spyOn(navigator, 'onLine', 'get');

    online.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 0));
    expect(noteError).not.toHaveBeenCalled();

    online.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(noteError).toHaveBeenCalledWith('worker'));
    online.mockRestore();
});
