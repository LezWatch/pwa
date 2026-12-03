// Staff admin entry. Loaded only by resources/views/admin/layout.blade.php, never by the PWA.
import './admin.css';
// Bootstrap's data API (data-bs-toggle and friends) starts on import.
import 'bootstrap';

// Bootstrap follows the OS colour scheme by itself; tokens.css needs [data-theme] set.
const dark = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme(): void {
    document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light';
}

applyTheme();
dark.addEventListener('change', applyTheme);
