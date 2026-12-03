const REVOKE_AFTER_MS = 1000;

/** Saves `blob` to the person's device as `filename`. Nothing leaves the device. */
export function saveFile(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.hidden = true;
    document.body.append(a);
    try {
        a.click();
    } finally {
        a.remove();
        // Not in the same tick: Safari (iOS included) can save an empty file when the URL goes at once.
        setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
    }
}
