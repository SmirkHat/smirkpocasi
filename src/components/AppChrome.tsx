import type { MouseEvent, ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { IconArrowBigLeftFilled, IconCloudFilled, IconDropletsFilled, IconRadarFilled } from '@/components/ui/icons'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useUiStore } from '../store/uiStore'
import { whenIdle } from '../utils/whenIdle'
import { LazyPart } from './LazyPart'
import { NetworkBanner } from './NetworkBanner'
import { hapticLight } from '../utils/haptics'

/** Long enough for the weather and the photo to arrive first; an earlier tap loads the picker itself. */
const PICKER_PRELOAD_DELAY_MS = 4000
const loadLocationPickerDialog = () => import('./LocationPickerDialog')

const pageNavItems = [
  { path: '/', label: 'Počasí', Icon: IconCloudFilled },
  { path: '/radar', label: 'Radar', Icon: IconRadarFilled },
  { path: '/hydro', label: 'Voda', Icon: IconDropletsFilled },
] as const

/** On the page that is open already, its tab leads back to the top. */
function scrollToTopWhenActive(event: MouseEvent, active: boolean) {
  if (!active || event.metaKey || event.ctrlKey || event.shiftKey) return
  event.preventDefault()
  window.scrollTo({ top: 0 })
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

/** `onSky` lets it continue the colour of the page under it. */
function TopNav({ onSky }: { onSky: boolean }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  return (
    <header className={cn('sticky top-0 z-40 hidden shrink-0 transition-[background-color,color] duration-(--t-slow) ease-(--ease-out) sm:block', onSky ? 'on-sky bg-(--sky) text-(--sky-ink)' : 'bg-background')}>
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <BrandLink />
        <nav aria-label="Hlavní navigace" className="flex items-center gap-1">
          {pageNavItems.map(({ path, label, Icon }) => {
            const active = pathname === path
            return (
              <Link
                key={path}
                to={path}
                aria-current={active ? 'page' : undefined}
                onClick={(event) => scrollToTopWhenActive(event, active)}
                className={cn(
                  'flex h-10 items-center gap-2 rounded-lg px-3 text-sm no-underline transition-[background-color,color,transform] duration-(--t-fast) ease-(--ease-out) hover:bg-foreground/12 active:scale-[0.97]',
                  active ? 'bg-foreground/12 font-semibold text-foreground' : 'font-medium text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {label}
              </Link>
            )
          })}
        </nav>
      </div>
    </header>
  )
}

function BottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  return (
    <nav
      aria-label="Hlavní navigace"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background sm:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-3 gap-1 px-2 pt-1.5 pb-[max(env(safe-area-inset-bottom),--spacing(1.5))]">
        {pageNavItems.map(({ path, label, Icon }) => {
          const active = pathname === path
          return (
            <Link
              key={path}
              to={path}
              aria-current={active ? 'page' : undefined}
              onClick={(event) => {
                hapticLight()
                scrollToTopWhenActive(event, active)
              }}
              className={cn(
                'flex h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-xs no-underline transition-[background-color,color,transform] duration-(--t-fast) ease-(--ease-out) hover:bg-foreground/7 active:scale-[0.96]',
                active ? 'font-semibold text-foreground [&_svg]:text-primary' : 'font-medium text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="size-5 shrink-0" aria-hidden="true" />
              <span>{label}</span>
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
  /** The page brings its own margins, and the bar above it continues the colour of the sky. */
  edgeToEdge?: boolean
  /** Lock page to 100dvh with no page scroll (radar). */
  fillViewport?: boolean
}) {
  const locationPickerOpen = useUiStore((state) => state.locationPickerOpen)
  const setLocationPickerOpen = useUiStore((state) => state.setLocationPickerOpen)
  const [pickerRequested, setPickerRequested] = useState(false)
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
        <TopNav onSky={edgeToEdge} />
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
  eyebrow,
  description,
  backTo,
  actions,
  className,
}: {
  title: string
  eyebrow?: string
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
              className="sm:hidden"
              onClick={() => navigate({ to: backTo })}
            >
              <IconArrowBigLeftFilled aria-hidden="true" />
            </Button>
          ) : null}
          <div className="min-w-0">
            {eyebrow ? (
              <p className="truncate text-xs font-medium uppercase tracking-normal text-muted-foreground">
                {eyebrow}
              </p>
            ) : null}
            <h1 className="truncate text-xl font-semibold tracking-normal text-foreground sm:text-2xl">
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
