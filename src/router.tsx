import { createRouter as createTanStackRouter, useRouter, type ErrorComponentProps } from '@tanstack/react-router'
import { NotFoundScreen, RouteErrorScreen } from './components/StatusScreen'
import { routeTree } from './routeTree.gen'

function DefaultErrorComponent({ error }: ErrorComponentProps) {
  const router = useRouter()
  return (
    <RouteErrorScreen
      error={error}
      onRetry={() => {
        router.invalidate()
      }}
    />
  )
}

export function getRouter() {
  // @ts-expect-error The router's types refuse to work without strictNullChecks, which the older modules do not pass yet.
  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    // Each page keeps its position, as the tabs of an app do. By default only the back button returns to it.
    getScrollRestorationKey: ({ pathname }) => pathname,
    defaultViewTransition: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    trailingSlash: 'never',
    defaultNotFoundComponent: NotFoundScreen,
    defaultErrorComponent: DefaultErrorComponent,
  })

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
