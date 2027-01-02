import type { MouseEvent, ReactNode } from 'react'
import { useEffect, useState } from 'react'
import IconWind from '@tabler/icons-react/icons/IconWind'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { IconChevronLeft, IconCloudFilled, IconDropletsFilled, IconRadarFilled, IconSearchFilled } from '@/components/ui/icons'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useUiStore } from '../store/uiStore'
import { whenIdle } from '../utils/whenIdle'
import { LazyPart } from './LazyPart'
import { NetworkBanner } from './NetworkBanner'
import { observeNavBoundary } from './navBoundary'
import { hapticLight } from '../utils/haptics'
import { useSearchShortcut } from '../hooks/useSearchShortcut'

/** Long enough for the weather and the photo to arrive first; an earlier tap loads the picker itself. */
const PICKER_PRELOAD_DELAY_MS = 4000
const loadLocationPickerDialog = () => import('./LocationPickerDialog')

const pageNavItems = [
  { path: '/', label: 'Počasí', Icon: IconCloudFilled },
  { path: '/radar', label: 'Radar', Icon: IconRadarFilled },
  { path: '/hydro', label: 'Voda', Icon: IconDropletsFilled },
  { path: '/ovzdusi', label: 'Ovzduší', Icon: IconWind },
] as const

/** On the page that is open already, its tab leads back to the top. */
function scrollToTop(event: MouseEvent) {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return
  event.preventDefault()
  window.scrollTo({ top: 0 })
}

/** The tapped tab lights up at once, while its page may still take a moment to be built. */
function useActiveTab() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const [tapped, setTapped] = useState<{ path: string; from: string } | null>(null)
  const activePath = tapped?.from === pathname ? tapped.path : pathname

  function onTabClick(event: MouseEvent, path: string) {
    if (path === pathname) return scrollToTop(event)
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey) setTapped({ path, from: pathname })
  }
  return { activePath, onTabClick }
}

function BrandLink({ className }: { className?: string }) {
  return (
    <Link
      to="/"
      className={cn('flex min-w-0 items-center gap-2.5 text-inherit no-underline', className)}
      aria-label="SmirkPočasí — domů"
    >
      <img src="/logo.svg" alt="" width={28} height={17} className="h-7 w-auto shrink-0" decoding="async" />
      <span className="truncate text-base font-bold tracking-tight">SmirkPočasí</span>
    </Link>
  )
}

function TopNav() {
  const { activePath, onTabClick } = useActiveTab()
  const openLocationPicker = useUiStore((state) => state.openLocationPicker)

  return (
    <header className="top-bar sticky top-0 z-40 hidden shrink-0 sm:block">
      <div className="mx-auto flex h-full w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <BrandLink />
        <button
          type="button"
          onClick={openLocationPicker}
          aria-haspopup="dialog"
          aria-keyshortcuts="/ Control+K Meta+K"
          className="group ml-auto flex h-9 items-center gap-2 rounded-lg bg-foreground/8 pr-1.5 pl-3 text-sm text-muted-foreground outline-none transition-[background-color,color,transform] duration-(--t-base) ease-(--ease-out) hover:bg-foreground/13 hover:text-foreground hover:scale-[1.02] active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring"
        >
          <IconSearchFilled className="size-4 shrink-0 transition-transform duration-(--t-base) ease-(--ease-out) group-hover:scale-110" aria-hidden="true" />
          <span className="pr-6 max-md:sr-only transition-all duration-(--t-base) ease-(--ease-out)">Hledat místo</span>
          <kbd className="flex h-6 font-sans min-w-6 items-center justify-center rounded-md bg-foreground/10 px-1.5 text-xs pointer-coarse:hidden transition-colors duration-(--t-base) ease-(--ease-out) group-hover:bg-foreground/15">/</kbd>
        </button>
        <nav aria-label="Hlavní navigace" className="flex items-center gap-1">
          {pageNavItems.map(({ path, label, Icon }) => {
            const active = activePath === path
            return (
              <Link
                key={path}
                to={path}
                aria-current={active ? 'page' : undefined}
                onClick={(event) => onTabClick(event, path)}
                className={cn(
                  'group relative flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium no-underline outline-none',
                  'transition-[background-color,color,transform] duration-(--t-base) ease-(--ease-out)',
                  'hover:bg-foreground/8 hover:text-foreground active:scale-[0.97]',
                  'focus-visible:ring-2 focus-visible:ring-ring',
                  active ? 'bg-foreground/12 text-foreground' : 'text-muted-foreground',
                )}
              >
                <Icon className="size-4 shrink-0 transition-transform duration-(--t-base) ease-(--ease-out) group-hover:scale-110 group-active:scale-95" aria-hidden="true" />
                <span className="transition-all duration-(--t-base) ease-(--ease-out)">{label}</span>
                {active ? (
                  <span className="absolute inset-x-3 -bottom-0.5 h-0.5 rounded-full bg-primary transition-all duration-(--t-base) ease-(--ease-out)" />
                ) : null}
              </Link>
            )
          })}
        </nav>
      </div>
    </header>
  )
}

function BottomNav() {
  const { activePath, onTabClick } = useActiveTab()

  return (
    <nav
      aria-label="Hlavní navigace"
      className="bottom-bar fixed inset-x-0 bottom-0 z-40 border-t border-border sm:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-4 gap-1 px-2 pt-1.5 pb-[max(env(safe-area-inset-bottom),--spacing(1.5))]">
        {pageNavItems.map(({ path, label, Icon }) => {
          const active = activePath === path
          return (
            <Link
              key={path}
              to={path}
              aria-current={active ? 'page' : undefined}
              onClick={(event) => {
                hapticLight()
                onTabClick(event, path)
              }}
              className={cn(
                'group relative flex h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-xs font-medium no-underline outline-none',
                'transition-[color,transform,background-color] duration-(--t-base) ease-(--ease-out)',
                'active:scale-95 hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring',
                active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="size-6 shrink-0 transition-transform duration-(--t-base) ease-(--ease-out) group-hover:scale-110 group-active:scale-90 [&_svg]:transition-colors" aria-hidden="true" />
              <span className="transition-all duration-(--t-base) ease-(--ease-out)">{label}</span>
              {active ? (
                <span className="absolute bottom-1 h-1 w-1 rounded-full bg-primary transition-all duration-(--t-base) ease-(--ease-out)" />
              ) : null}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

/** The width and margins of everything between the bars. */
export const PAGE_CLASS = 'mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8'

export function AppPage({
  children,
  className,
  contentClassName,
  edgeToEdge = false,
  fillViewport = false,
}: {
  children: ReactNode
  className?: string
  contentClassName?: string
  /** The page brings its own margins. */
  edgeToEdge?: boolean
  /** Lock page to 100dvh with no page scroll (radar). */
  fillViewport?: boolean
}) {
  const locationPickerOpen = useUiStore((state) => state.locationPickerOpen)
  const setLocationPickerOpen = useUiStore((state) => state.setLocationPickerOpen)
  const [pickerRequested, setPickerRequested] = useState(false)
  useSearchShortcut(setLocationPickerOpen)
  if (locationPickerOpen && !pickerRequested) setPickerRequested(true)

  useEffect(() => {
    const timer = setTimeout(() => whenIdle(() => loadLocationPickerDialog().catch(() => {})), PICKER_PRELOAD_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])

  return (
    <div
      className={cn(
        // The installed app draws under the phone's status bar.
        'relative bg-app pt-[env(safe-area-inset-top)] text-foreground',
        fillViewport
          ? 'flex h-dvh max-h-dvh flex-col overflow-hidden pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:pb-0'
          : 'min-h-dvh pb-20 sm:pb-0',
        className,
      )}
    >
      <a
        href="#obsah"
        className="fixed top-2 left-2 z-50 -translate-y-20 rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground focus:translate-y-0"
      >
        Přeskočit na obsah
      </a>
      <div className={cn('relative z-10', fillViewport && 'flex min-h-0 flex-1 flex-col')}>
        {fillViewport ? null : <span aria-hidden="true" ref={observeNavBoundary} className="nav-start pointer-events-none absolute top-0 left-0 h-2 w-px" />}
        <TopNav />
        {fillViewport ? null : <NetworkBanner />}
        <main id="obsah" tabIndex={-1} className={cn('outline-none', fillViewport && 'flex min-h-0 flex-1 flex-col')}>
          {edgeToEdge ? (
            children
          ) : (
            <div className={cn(PAGE_CLASS, 'py-4 sm:py-6', fillViewport && 'flex min-h-0 flex-1 flex-col p-0 sm:p-0 lg:p-0', contentClassName)}>
              {children}
            </div>
          )}
        </main>
        <BottomNav />
      </div>
      {pickerRequested ? (
        <LazyPart
          load={loadLocationPickerDialog}
          props={{ open: locationPickerOpen, onOpenChange: setLocationPickerOpen }}
          loading={null}
          failure={(retry) =>
            locationPickerOpen ? (
              <div
                role="alert"
                className="motion-rise fixed inset-x-4 bottom-24 z-50 mx-auto flex max-w-md flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-popover p-4 text-sm"
              >
                <span>Výběr místa se nepodařilo načíst.</span>
                <span className="flex gap-2">
                  <Button type="button" size="sm" onClick={retry}>
                    Zkusit znovu
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setLocationPickerOpen(false)}>
                    Zavřít
                  </Button>
                </span>
              </div>
            ) : null
          }
        />
      ) : null}
    </div>
  )
}

export function PageHeader({
  title,
  description,
  backTo,
  actions,
  className,
}: {
  title: string
  description?: string
  backTo?: string
  actions?: ReactNode
  className?: string
}) {
  const navigate = useNavigate()

  return (
    <header className={cn('mb-4 flex items-center justify-between gap-3', className)}>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          {backTo ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Zpět"
              className="-ml-2 sm:hidden"
              onClick={() => navigate({ to: backTo })}
            >
              <IconChevronLeft stroke={2.25} className="size-5" aria-hidden="true" />
            </Button>
          ) : null}
          <div className="min-w-0">
            <h1 className="truncate text-[1.75rem] leading-tight font-bold tracking-tight text-foreground">
              {title}
            </h1>
          </div>
        </div>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  )
}
