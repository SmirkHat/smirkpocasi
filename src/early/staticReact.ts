/**
 * Stands in for React in the script that draws the page before the app has loaded: it runs the same components once and
 * returns their HTML. State, effects and handlers belong to the app, which takes over within a second or two and draws
 * the same thing. A test holds the output against React's own.
 */

type Element = { type: unknown; props: Record<string, any> }

export const Fragment = Symbol('fragment')

export function jsx(type: unknown, props: Record<string, any> | null): Element {
  return { type, props: props ?? {} }
}
export const jsxs = jsx

export function createElement(type: unknown, props: Record<string, any> | null, ...children: unknown[]): Element {
  return jsx(type, children.length ? { ...props, children: children.length > 1 ? children : children[0] } : props)
}

type Render = (props: any, ref: unknown) => unknown
export const forwardRef = (render: Render) => (props: any) => render(props, null)
export const memo = <T>(component: T) => component
export const createContext = (value: unknown) => ({ value })
export const useContext = (context: { value: unknown }) => context.value

export const useState = <T>(initial: T | (() => T)) => [typeof initial === 'function' ? (initial as () => T)() : initial, () => {}] as const
export const useMemo = <T>(compute: () => T) => compute()
export const useCallback = <T>(callback: T) => callback
export const useRef = <T>(current: T) => ({ current })
export const useEffect = () => {}
export const useLayoutEffect = () => {}

let ids = 0
export const useId = () => `early-${(ids += 1)}`

const VOID_ELEMENTS = new Set(['img', 'input', 'br', 'hr'])
/** These keep their capitals in HTML, or are numbers of a drawing that React does not rename either. */
const KEPT_NAMES = new Set(['viewBox', 'preserveAspectRatio', 'gradientUnits', 'popoverTarget'])
const RENAMED: Record<string, string> = { className: 'class', htmlFor: 'for', popoverTarget: 'popovertarget' }
const NOT_RENDERED = new Set(['children', 'key', 'ref', 'dangerouslySetInnerHTML', 'suppressHydrationWarning'])
const UNITLESS_STYLES = new Set(['opacity', 'flex', 'zIndex', 'fontWeight', 'lineHeight'])

const escape = (value: unknown) => String(value).replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`)
const hyphenated = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)

function styleText(style: Record<string, string | number | null | undefined>) {
  return Object.entries(style)
    .filter(([, value]) => value != null && value !== '')
    .map(([name, value]) => `${name.startsWith('--') ? name : hyphenated(name)}:${typeof value === 'number' && value !== 0 && !UNITLESS_STYLES.has(name) ? `${value}px` : value}`)
    .join(';')
}

function attribute([name, value]: [string, any]) {
  if (value == null || NOT_RENDERED.has(name) || typeof value === 'function') return ''
  const isAria = name.startsWith('aria-') || name.startsWith('data-')
  if (value === false && !isAria) return ''
  if (name === 'style') return ` style="${escape(styleText(value))}"`
  const written = RENAMED[name] ?? (KEPT_NAMES.has(name) || isAria ? name : hyphenated(name))
  return value === true && !isAria ? ` ${written}=""` : ` ${written}="${escape(value)}"`
}

export function renderToString(node: any): string {
  if (node == null || typeof node === 'boolean') return ''
  if (Array.isArray(node)) return node.map(renderToString).join('')
  if (typeof node !== 'object') return escape(node)
  const { type, props } = node as Element
  if (type === Fragment) return renderToString(props.children)
  if (typeof type === 'function') return renderToString(type(props))
  const open = `<${type}${Object.entries(props).map(attribute).join('')}>`
  return VOID_ELEMENTS.has(type as string) ? open : `${open}${renderToString(props.children)}</${type}>`
}
