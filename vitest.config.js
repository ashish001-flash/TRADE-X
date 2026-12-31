import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['[sS]erver/**/__tests__/**/*.test.js', 'db/**/__tests__/**/*.test.js'],
    testTimeout: 15_000,
  },
});
