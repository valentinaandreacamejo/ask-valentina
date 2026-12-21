import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Make sure no test can ever reach the real API with a real key.
    env: { ANTHROPIC_API_KEY: '' },
  },
});
