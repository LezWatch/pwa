import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Separate from vite.config.js so the Laravel plugin stays out of tests.
// Store tests run on node; .test.tsx files opt into jsdom with
// `// @vitest-environment jsdom`.
export default defineConfig({
    plugins: [react()],
    test: {
        environment: 'node',
        include: ['resources/js/**/*.test.{ts,tsx}'],
        setupFiles: ['resources/js/store/test-setup.ts'],
    },
});
