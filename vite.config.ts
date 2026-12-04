import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/** Answers "is the build on screen this checkout?" from the footer / meta tag. */
function appVersionMeta(version: string): Plugin {
  return {
    name: 'spendlens-version-meta',
    transformIndexHtml(html) {
      return html.replace(
        '</head>',
        `  <meta name="app-version" content="${version}" />\n  </head>`,
      );
    },
  };
}

export default defineConfig({
  // Relative base so the same bundle loads from file:// (Electron) and
  // https://localhost (Capacitor) as well as a web server.
  base: './',
  plugins: [react(), tailwindcss(), appVersionMeta(pkg.version)],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
  server: {
    host: '127.0.0.1',
    port: 5183,
    strictPort: true,
  },
});
