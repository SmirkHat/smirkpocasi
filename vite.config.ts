import { createHash } from 'node:crypto'
import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { nitro } from 'nitro/vite'
import viteReact from '@vitejs/plugin-react'
import viteTsConfigPaths from 'vite-tsconfig-paths'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { pageHead, pageSourceHash } from './pageHeadPlugin'

/** The page needs GPS and nothing else from the device, and no other site has a reason to frame it. */
const SECURITY_HEADERS = {
  'Content-Security-Policy': "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
}

export default defineConfig({
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  server: {
    allowedHosts: ['prcek.snapper-darter.ts.net', 'prcek.local', '.trycloudflare.com'],
  },
  plugins: [
    devtools({ consolePiping: { enabled: false } }),
    viteTsConfigPaths({ projects: ['./tsconfig.json'] }),
    tailwindcss(),
    pageHead(),
    tanstackStart(),
    nitro({
      routeRules: {
        '/**': { headers: SECURITY_HEADERS },
        // Without a stored copy the browser cannot ask "changed since?". Nitro would answer that by file
        // time, and a rollback to an older build has older files, so it would never reach anyone.
        '/sw.js': { headers: { 'Cache-Control': 'no-store' } },
        '/sw-update.js': { headers: { 'Cache-Control': 'no-store' } },
      },
      // Without a region Vercel renders pages for Czech visitors in Washington. Other hosts ignore this.
      vercel: { functions: { regions: ['fra1'] } },
    }),
    viteReact(),
    ...VitePWA({
      // A new worker waits until no page is visible, see src/lib/serviceWorkerScript.ts.
      registerType: 'prompt',
      injectRegister: false,
      filename: 'sw.js',
      // Icons are left out: the browser and the system fetch those on their own.
      includeAssets: ['logo.svg'],
      manifest: false,
      integration: {
        configureOptions(viteConfig, options) {
          // Nitro picks the static dir per preset (.output/public, .vercel/output/static).
          options.outDir = viteConfig.environments.client.build.outDir
        },
      },
      workbox: {
        importScripts: ['sw-update.js'],
        // Every script and style belongs here: a cached page may need any of them after the next deploy
        // has removed them from the server.
        globPatterns: ['assets/*.{js,css,woff2,png}'],
        // Rarely shown, and their names change only with the font itself, so they are cached when first used.
        globIgnores: ['assets/*Italic*', 'assets/GeistMono*', 'assets/Geist-Rest*'],
        manifestTransforms: [
          (entries) => {
            // The pages render the same skeleton for everyone, so the app opens without waiting for the
            // server, and offline too. They link the files of the build and hold its styles and its first script.
            const revision = createHash('sha256').update(JSON.stringify(entries)).update(pageSourceHash()).digest('hex').slice(0, 16)
            const pages = ['/', '/radar', '/hydro', '/ovzdusi', '/benchmark'].map((url) => ({ url, revision, size: 0 }))
            return { manifest: [...entries, ...pages], warnings: [] }
          },
        ],
        navigateFallback: null,
        clientsClaim: true,
        runtimeCaching: [
          {
            // Hashed names never change their content.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'smirkpocasi-assets',
              expiration: { maxEntries: 40 },
            },
          },
          {
            // Only answers that do not age. Weather stays out on purpose: the hooks stamp whatever
            // a fetch returns as fresh, so a cached copy would pass for current weather.
            urlPattern: ({ url }) => url.pathname === '/api/geocode' || url.pathname === '/api/place-image',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'smirkpocasi-api',
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 12 },
            },
          },
          // Map and radar tiles stay out: their servers say how long each may be kept and the browser's own cache
          // honours it. Kept longer here, an old radar forecast would come back as the measurement.
        ],
      },
    }).map((plugin) => ({
      ...plugin,
      // Nitro records each public file's size after the client build and serves exactly that many
      // bytes, so regenerating sw.js in a later environment would reach the browser truncated.
      applyToEnvironment: (environment) => environment.name === 'client',
    })),
  ],
})
