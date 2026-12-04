// The server's clock, as seen in the Date header of ratings responses.
// Kept in memory only: nothing about it is stored or sent.

let offset = 0; // Server time minus this device's time, in milliseconds.

/** Takes the offset from any response, error or not. A missing or unparseable Date changes nothing. */
export function noteServerDate(res: Response): void {
    const header = res.headers.get('Date');
    if (!header) return;
    const server = Date.parse(header);
    if (Number.isNaN(server)) return;
    offset = server - Date.now();
}

/** The server's time in whole seconds since the epoch: the timestamp to sign. */
export function serverNow(): number {
    return Math.floor((Date.now() + offset) / 1000);
}

/** Milliseconds until serverNow() first exceeds `seconds`; 0 when it already does. */
export function msUntilAfter(seconds: number): number {
    return Math.max(0, (seconds + 1) * 1000 - (Date.now() + offset));
}

/** Test helper. Not part of the public API. */
export function __resetClockForTests(): void {
    offset = 0;
}
