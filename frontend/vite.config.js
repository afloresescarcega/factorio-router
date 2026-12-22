import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    globals: true,
    environment: 'node',
    setupFiles: './src/setupTests.js',
    include: ['src/**/*.test.{js,jsx}'],
    // Full-plan renders take 2 s locally but can pass Vitest's 5 s default on slow CI runners.
    testTimeout: 30000,
    coverage: {
      reporter: ['text', 'lcov'],
    },
  },
});
