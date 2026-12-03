import { defineConfig } from 'vite';
import laravel from 'laravel-vite-plugin';
import react from '@vitejs/plugin-react';

export default defineConfig({
    plugins: [
        laravel({
            // The admin gets its own entry so Bootstrap never reaches the public bundle.
            input: ['resources/js/app/main.tsx', 'resources/js/admin/admin.ts'],
            refresh: true,
        }),
        react(),
    ],
    server: {
        fs: {
            allow: ['.', 'docs/design/system'],
        },
        watch: {
            ignored: ['**/storage/framework/views/**'],
        },
    },
});
