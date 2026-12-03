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
        // The click has started the download by the time it returns.
        URL.revokeObjectURL(url);
    }
}
