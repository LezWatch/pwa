// What the phone says about where it is. Read on the phone only; never sent anywhere.

/** The IANA time zone, like America/Toronto, or undefined when the browser won't say. */
export function deviceTimeZone(): string | undefined {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
    } catch {
        return undefined;
    }
}

/** The preferred languages in order, like ['en-US', 'fr-CA']. */
export function deviceLanguages(): readonly string[] {
    if (navigator.languages?.length) return navigator.languages;
    return navigator.language ? [navigator.language] : [];
}
