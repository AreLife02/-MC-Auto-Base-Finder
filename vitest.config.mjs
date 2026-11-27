import { defineConfig } from 'vitest/config';

// Explicit config so test discovery never walks packaged output (release/, dist/).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['electron/**/*.test.mjs', 'src/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'dist/**', 'release/**']
  }
});
