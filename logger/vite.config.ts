import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * StrongLog: the logging app. A separate build from StrongInsight on purpose --
 * this one talks to a backend, that one never does.
 *
 * It imports StrongInsight's stylesheet, primitives and CSV readers from
 * `../src` rather than copying them, so the two cannot drift apart. `fs.allow`
 * lets the dev server read one directory up for exactly that.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5174, fs: { allow: ['..'] } },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
