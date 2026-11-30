import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  // The form tests type a whole application key by key before they submit, which can take over Vitest's default
  // 5s on a busy CI runner; give them 15s. Half the cores, as in the backoffice, because the full `turbo test`
  // runs the database-backed API suites at the same time.
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    maxWorkers: '50%',
    testTimeout: 15_000,
  },
});
