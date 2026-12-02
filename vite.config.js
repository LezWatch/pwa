import { defineConfig } from 'vite';
import laravel from 'laravel-vite-plugin';
import react from '@vitejs/plugin-react';

export default defineConfig({
    plugins: [
        laravel({
            input: ['resources/js/app/main.tsx'],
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
