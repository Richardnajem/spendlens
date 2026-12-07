import { defineConfig } from 'vitest/config';

/**
 * Only this app's own tests. `tmp/` holds a Chrome/Electron profile whose
 * extension ships its own `*.spec.js` files, and vitest's default glob would
 * collect them (263 foreign test files, every one of them failing).
 */
export default defineConfig({
  test: {
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['node_modules/**', 'tmp/**', 'dist/**', 'android/**'],
  },
});
