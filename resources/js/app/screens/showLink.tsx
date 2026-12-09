import { ExternalLinkIcon } from '../results/icons';

// The host only, never a whole URL: the built URL check fails on any absolute URL in the bundle.
const LWTV_HOST = 'lezwatchtv.com';

/**
 * The show's page on LezWatch.TV, or null when `url` is missing, isn't https, or points
 * anywhere but lezwatchtv.com. Parsing, not a prefix check, so `https://lezwatchtv.com.evil.example`
 * and `https://lezwatchtv.com@evil.example` are both refused.
 */
export function lezwatchUrl(url: unknown): string | null {
    if (typeof url !== 'string' || url === '') return null;
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return null;
    }
    if (parsed.protocol !== 'https:' || parsed.hostname !== LWTV_HOST) return null;
    if (parsed.port !== '' || parsed.username !== '' || parsed.password !== '') return null;
    return parsed.href;
}

/**
 * The way out to the full write-up. `_blank` is what takes an installed PWA out of its own
 * window; `noreferrer` keeps the app's URL, with the show ID, out of the request.
 */
export function ShowLink({ href }: { href: string }) {
    return (
        <p className="lw-app-show__more">
            <a href={href} target="_blank" rel="noopener noreferrer">
                Read more on LezWatch.TV <ExternalLinkIcon />
                <span className="lw-app-visually-hidden">(opens in your browser)</span>
            </a>
        </p>
    );
}
