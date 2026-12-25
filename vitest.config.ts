import { defineConfig } from 'vitest/config'
import viteTsConfigPaths from 'vite-tsconfig-paths'

// Without its own config Vitest loads vite.config.ts and starts the whole Start and Nitro dev server for unit tests.
export default defineConfig({
  plugins: [
    viteTsConfigPaths({ projects: ['./tsconfig.json'] }),
    // Built from the components under test. Its own test builds it for real.
    { name: 'no-early-page', resolveId: (id) => (id === 'virtual:early-page' ? `\0${id}` : undefined), load: (id) => (id === '\0virtual:early-page' ? "export default ''" : undefined) },
  ],
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'handlers/**/*.test.ts'],
    // No test waits for real time, so this only ends one that hangs. The first test of a file also loads the modules of
    // the whole server: 3 s on a free machine, 18 s on one core shared with four busy processes.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
})
