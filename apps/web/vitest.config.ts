import { defineConfig } from 'vitest/config';

// Unit tests for framework-free helpers (app/utils). Components are checked by typecheck and screenshots.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
