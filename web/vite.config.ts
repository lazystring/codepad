import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    // The editor chunk (CodeMirror, languages, Vim and Emacs) is ~860 kB
    // before gzip. It loads only after joining a group, not on the home page.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        about: resolve(import.meta.dirname, 'about.html'),
      },
    },
  },
  server: {
    // `npm run dev` talks to a server started with `clojure -M:run` in ../server.
    proxy: { '/web-socket': { target: 'ws://localhost:8081', ws: true } },
  },
  test: {
    include: ['test/**/*.test.ts'],
  },
});
