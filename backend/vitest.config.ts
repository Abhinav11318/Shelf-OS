import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    // DB integration tests share one test database; run files serially.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 30000
  }
});
