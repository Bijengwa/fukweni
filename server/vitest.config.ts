import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost:5433/fukweni_test',
    },
    fileParallelism: false,
    globalSetup: ['./tests/global-setup.ts'],
    testTimeout: 20000,
  },
});
