import type { ComponentType, ReactNode } from 'react'
import { useEffect } from 'react'
import { Link } from '@tanstack/react-router'
import { IconHomeFilled, IconRadarFilled, IconRefresh } from '@/components/ui/icons'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { claimAutomaticRecovery } from '@/lib/recovery'
import { cn } from '@/lib/utils'
import { hardRecoverApp, isStaleChunkError } from '../utils/hardRecover'
import { AppPage } from './AppChrome'
import { icons, type WeatherIconProps } from './WeatherIcons'

type StatusKind = 'not-found' | 'error' | 'crash'

/** The cloud of the logo in the weather that fits. It smirks only where nothing went wrong. */
const PICTURES: Record<StatusKind, { Icon: ComponentType<WeatherIconProps>; face?: boolean }> = {
  'not-found': { Icon: icons.fog, face: true },
  error: { Icon: icons.rainLight },
  crash: { Icon: icons.storm },
}

export function StatusScreen({
  kind,
  title,
  description,
  detail,
  primary,
  secondary,
  className,
}: {
  kind: StatusKind
  title: string
  description: string
  detail?: string | null
  primary?: ReactNode
  secondary?: ReactNode
  className?: string
}) {
  const { Icon, face } = PICTURES[kind]

  return (
    <div
      className={cn(
        'mx-auto flex min-h-[min(72dvh,38rem)] w-full max-w-md flex-col items-center justify-center py-8 text-center',
        className,
      )}
    >
      <Icon face={face} className="size-36 sm:size-44" aria-hidden="true" />
      <h1 className="mt-5 text-[1.75rem] leading-tight font-bold tracking-tight text-balance text-foreground">{title}</h1>
      <p className="mt-2 text-base leading-relaxed text-balance text-muted-foreground">{description}</p>

      {detail ? (
        <pre className="mt-5 max-h-32 w-full overflow-auto rounded-lg bg-foreground/5 px-3.5 py-3 text-left font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
          {detail}
        </pre>
      ) : null}

      <div className="mt-7 flex w-full flex-col justify-center gap-2 sm:flex-row">
        {primary}
        {secondary}
      </div>
    </div>
  )
}

/** The same cloud for a part of a page that has nothing to show, smaller and without a heading of its own page. */
export function EmptyNote({ Icon = icons.unknown, face, title, description, action }: {
  Icon?: ComponentType<WeatherIconProps>
  face?: boolean
  title: string
  description?: ReactNode
  action?: ReactNode
}) {
  return (
    <Empty className="gap-5 px-2 py-10 sm:py-14">
      <EmptyHeader>
        <Icon face={face} className="mb-1 size-24" aria-hidden="true" />
        <EmptyTitle className="tracking-tight">{title}</EmptyTitle>
        {description ? <EmptyDescription className="leading-relaxed">{description}</EmptyDescription> : null}
      </EmptyHeader>
      {action}
    </Empty>
  )
}

export function NotFoundScreen() {
  useEffect(() => {
    document.title = '404 · SmirkPočasí'
  }, [])

  return (
    <AppPage>
      <StatusScreen
        kind="not-found"
        title="Tady nic není"
        description={'Tahle adresa v\u00a0SmirkPočasí neexistuje. Možná je v\u00a0ní překlep, nebo stránka zmizela v\u00a0mlze.'}
        primary={
          <Button size="lg" render={<Link to="/" />}>
            <IconHomeFilled aria-hidden="true" />
            Domů na počasí
          </Button>
        }
        secondary={
          <Button size="lg" render={<Link to="/radar" />} variant="secondary">
            <IconRadarFilled aria-hidden="true" />
            Radar
          </Button>
        }
      />
    </AppPage>
  )
}

export function RouteErrorScreen({
  error,
  onRetry,
}: {
  error: unknown
  onRetry?: () => void
}) {
  const failure = error instanceof Error ? error : new Error(String(error))
  const staleChunk = isStaleChunkError(failure)

  useEffect(() => {
    document.title = 'Chyba · SmirkPočasí'
  }, [])

  useEffect(() => {
    if (staleChunk && claimAutomaticRecovery()) void hardRecoverApp('route-chunk')
  }, [staleChunk])

  return (
    <AppPage>
      <StatusScreen
        kind="error"
        title="Něco se pokazilo"
        description={
          staleChunk
            ? 'Aplikace se mezitím aktualizovala. Obnovení s\u00a0vyčištěním cache to spraví.'
            : 'Při načítání stránky nastala chyba. Pomůže nový pokus nebo návrat na přehled počasí.'
        }
        detail={import.meta.env.DEV ? failure.message : null}
        primary={
          <Button type="button" size="lg" onClick={() => void hardRecoverApp('retry')}>
            <IconRefresh stroke={2.25} aria-hidden="true" />
            Obnovit a vyčistit
          </Button>
        }
        secondary={
          <>
            {onRetry && !staleChunk ? (
              <Button type="button" size="lg" variant="secondary" onClick={onRetry}>
                <IconRefresh stroke={2.25} aria-hidden="true" />
                Zkusit znovu
              </Button>
            ) : null}
            <Button size="lg" render={<Link to="/" />} variant="secondary">
              <IconHomeFilled aria-hidden="true" />
              Domů
            </Button>
          </>
        }
      />
    </AppPage>
  )
}

/** Standalone crash UI (outside AppPage / when router shell may be broken). */
export function CrashScreen({ error }: { error: Error }) {
  const staleChunk = isStaleChunkError(error)

  useEffect(() => {
    document.title = 'Pád · SmirkPočasí'
  }, [])

  return (
    <div className="relative min-h-dvh bg-app text-foreground">
      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-4 py-6 sm:px-6 lg:px-8">
        <a
          href="/"
          className="flex w-fit items-center gap-2.5 text-foreground no-underline hover:opacity-85 active:opacity-60"
          aria-label="SmirkPočasí — domů"
        >
          <img src="/logo.svg" alt="" width={28} height={17} className="h-7 w-auto" decoding="async" />
          <span className="text-base font-bold tracking-tight">SmirkPočasí</span>
        </a>

        <StatusScreen
          kind="crash"
          title="Aplikace spadla"
          description={
            staleChunk
              ? 'Aplikace se mezitím aktualizovala. Obnovení s\u00a0vyčištěním cache to spraví.'
              : 'Pomůže obnovení stránky. Když problém zůstane, spraví ho Reset cache.'
          }
          detail={error.message}
          primary={
            <Button type="button" size="lg" onClick={() => void hardRecoverApp('crash')}>
              <IconRefresh stroke={2.25} aria-hidden="true" />
              Obnovit a vyčistit
            </Button>
          }
          secondary={
            <>
              <Button size="lg" render={<a href="/" />} variant="secondary">
                <IconHomeFilled aria-hidden="true" />
                Domů
              </Button>
              <Button size="lg" render={<a href="/clear-sw.html" />} variant="ghost">
                Reset cache
              </Button>
            </>
          }
        />
      </div>
    </div>
  )
}
