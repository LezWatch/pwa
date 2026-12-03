export function DeleteDialog({ onClose }: { onClose(): void }) {
    // Task 6.
    return <div role="alertdialog" aria-label="Delete everything?" onClick={onClose} />;
}
