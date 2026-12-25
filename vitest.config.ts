import { defineConfig } from 'vitest/config'
import viteTsConfigPaths from 'vite-tsconfig-paths'

// Without its own config Vitest loads vite.config.ts and starts the whole Start and Nitro dev server for unit tests.
export default defineConfig({
  plugins: [viteTsConfigPaths({ projects: ['./tsconfig.json'] })],
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'handlers/**/*.test.ts'],
    // The first test of a file also loads its modules, which takes over 5 s on a busy machine.
    testTimeout: 20_000,
  },
})
