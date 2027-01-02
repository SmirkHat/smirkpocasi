import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build, type Plugin, type Rollup } from 'vite'

const EARLY_PAGE = 'virtual:early-page'
const PAGE_STYLES = 'virtual:page-styles'
const atRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url)).replaceAll('\\', '/')

const STYLES = atRoot('./src/styles.css')

/** Only the browser's build puts files where the browser finds them, so it has to meet the fonts the styles ask for. */
async function fontImports() {
  const styles = await readFile(STYLES, 'utf8')
  return [...styles.matchAll(/url\("\.\/([^"]+)"\)/g)].map(([, file]) => `import '${atRoot(`./src/${file}`)}'`).join('\n')
}

/**
 * Changes with everything the HTML is made of. The list of the browser's files does not: the styles and the script of
 * the first screen are only in the page, so a page that is kept for offline use would never learn of a fix in them.
 */
export function pageSourceHash() {
  const hash = createHash('sha256')
  const files = fs.readdirSync(atRoot('./src'), { recursive: true, encoding: 'utf8' }).filter((file) => /\.(css|tsx?|woff2)$/.test(file) && !/\.test\./.test(file))
  for (const file of [...files.map((name) => `./src/${name.replaceAll('\\', '/')}`).sort(), './pageHeadPlugin.ts', './package-lock.json']) {
    hash.update(file).update(fs.readFileSync(atRoot(file)))
  }
  return hash.digest('hex')
}

/** The components of the first screen with a tiny stand-in for React, as one plain script. */
async function buildEarlyPage(mode: string) {
  const staticReact = atRoot('./src/early/staticReact.ts')
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    mode,
    root: atRoot('.'),
    publicDir: false,
    // The runtime for development comes from React itself.
    esbuild: { jsx: 'automatic', jsxDev: false },
    resolve: {
      alias: [
        { find: /^react(\/jsx-runtime)?$/, replacement: staticReact },
        // It only runs in the app, and the script is a part of every page.
        { find: '../lib/weatherShader', replacement: staticReact },
        { find: '@/lib/utils', replacement: atRoot('./src/early/classNames.ts') },
        { find: '@', replacement: atRoot('./src') },
      ],
    },
    build: {
      write: false,
      minify: true,
      lib: { entry: atRoot('./src/early/main.tsx'), formats: ['iife'], name: 'earlyPage' },
    },
  })
  const [{ output }] = [result].flat() as Rollup.RollupOutput[]
  return { code: output[0].code.trim(), files: Object.keys(output[0].modules) }
}

/**
 * What the server writes into every page: the styles, and the script that draws the first screen before the app has
 * loaded. The browser's own bundle gets empty strings for both.
 */
export function pageHead(): Plugin {
  let mode = 'production'
  let earlyFiles = new Set<string>()
  return {
    name: 'page-head',
    configResolved(config) {
      mode = config.mode
    },
    hotUpdate({ file }) {
      // The nested build is invisible to Vite's normal dependency tracking.
      if (!earlyFiles.has(file)) return
      const graph = this.environment.moduleGraph
      const early = graph.getModuleById(`\0${EARLY_PAGE}`)
      if (early) graph.invalidateModule(early)
    },
    resolveId(source) {
      return source === EARLY_PAGE || source === PAGE_STYLES ? `\0${source}` : undefined
    },
    async load(id) {
      const isBrowser = this.environment.name === 'client'
      if (id === `\0${PAGE_STYLES}`) return isBrowser ? `${await fontImports()}\nexport default ''` : `export { default } from '${STYLES}?inline'`
      if (id !== `\0${EARLY_PAGE}`) return undefined
      if (isBrowser) return "export default ''"
      const { code, files } = await buildEarlyPage(mode)
      earlyFiles = new Set(files)
      return `export default ${JSON.stringify(code.replaceAll('</script', '<\\/script'))}`
    },
  }
}
