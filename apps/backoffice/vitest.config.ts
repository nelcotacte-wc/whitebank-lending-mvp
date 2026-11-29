import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./', import.meta.url)) } },
  // Half the cores: the full `turbo test` also runs the database-backed API suites at the same time,
  // and with every core taken, async page tests intermittently hit their timeouts.
  test: { environment: 'jsdom', globals: true, setupFiles: ['./vitest.setup.ts'], maxWorkers: '50%' },
});
