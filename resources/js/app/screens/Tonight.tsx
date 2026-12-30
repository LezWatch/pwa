import type { Settings } from '../../store';
import { BottomNav } from '../results/BottomNav';
import { navigate } from '../router';

export function Tonight({ settings }: { settings: Settings }) {
    return (
        <main className="lw-app-settings lw-app-has-nav">
            <h1 className="lw-app-home__title">Tonight</h1>
            <a
                href="/shows"
                onClick={(e) => {
                    // A new tab or window is the browser's to open.
                    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    navigate({ name: 'shows' });
                }}
            >
                Browse all shows
            </a>
            <BottomNav current="tonight" />
        </main>
    );
}
