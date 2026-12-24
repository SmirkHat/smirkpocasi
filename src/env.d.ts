/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_ENABLE_API_KEY_PROVIDERS?: string
  readonly VITE_ENABLE_EXPERIMENTAL_SOURCES?: string
  readonly VITE_ENABLE_OPEN_METEO_DEV_PROXY?: string
  readonly VITE_OPEN_METEO_DEV_PROXY?: string
  /** Absolute API origin for split Vercel UI + VPS API deploys. Empty = same-origin. */
  readonly VITE_API_BASE?: string
  readonly DEV: boolean
  readonly PROD: boolean
  readonly MODE: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** A missing slot was never asked for; null means the app already took it. */
type PrefetchSlots = Partial<Record<'home' | 'geo' | 'image', { url: string; response: Promise<Response>; at: number } | null>>

interface Window {
  /** Filled by the inline head script, see src/lib/headPrefetch.ts. */
  __prefetch?: PrefetchSlots
}

declare module '*.css?url' {
  const href: string
  export default href
}
