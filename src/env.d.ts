/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_ENABLE_API_KEY_PROVIDERS?: string
  readonly VITE_ENABLE_EXPERIMENTAL_SOURCES?: string
  /** Absolute API origin for split Vercel UI + VPS API deploys. Empty = same-origin. */
  readonly VITE_API_BASE?: string
  /** Referer-restricted public CARTO basemaps key (empty falls back to OpenStreetMap tiles). */
  readonly VITE_CARTO_API_KEY?: string
  readonly DEV: boolean
  readonly PROD: boolean
  readonly MODE: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** A missing slot was never asked for; null means the app already took it. */
type PrefetchSlots = Partial<Record<'home' | 'first' | 'geo' | 'radar' | 'hydro', Prefetched | null>>

type Prefetched = {
  url: string
  response: Promise<Response>
  at: number
  /** Only for the weather, once it has arrived. */
  answer?: { body: any; headers: Headers; receivedAt: number }
}

interface Window {
  /** Filled by the inline head script, see src/lib/headPrefetch.ts. */
  __prefetch?: PrefetchSlots
  /** The place the head script asked for, from storage or by the visitor's network. */
  __earlyPlace?: any
  /** Draws the page from what is known so far, until React takes over, see src/early/main.tsx. */
  __drawEarly?: () => void
  /** Selectors of what somebody focused and tapped before React was there to answer. */
  __early?: { focus?: string; tap?: string }
}

/** Both come from pageHeadPlugin.ts and are empty in the browser. */
declare module 'virtual:early-page' {
  const script: string
  export default script
}

declare module 'virtual:page-styles' {
  const css: string
  export default css
}
