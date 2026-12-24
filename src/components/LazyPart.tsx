import { Component, Suspense, lazy, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'
import { hardRecoverApp } from '../utils/hardRecover'

type Loader<Props> = () => Promise<{ default: ComponentType<Props> }>

/** A lazy component remembers its failure for good, so a new attempt needs a new one. */
const parts = new Map<Loader<any>, LazyExoticComponent<ComponentType<any>>>()

function partFor(load: Loader<any>) {
  const part = parts.get(load) ?? lazy(load)
  parts.set(load, part)
  return part
}

class PartBoundary extends Component<{ failure: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    console.error(error)
  }

  render() {
    return this.state.failed ? this.props.failure : this.props.children
  }
}

/** Loads a part of the page on its own. When that fails, only the part is missing, never the weather. */
export function LazyPart<Props extends object>({
  load,
  props,
  loading,
  failure,
}: {
  load: Loader<Props>
  props: Props
  loading: ReactNode
  failure: (retry: () => void) => ReactNode
}) {
  const [attempt, setAttempt] = useState(0)
  const Part = partFor(load)

  function retry() {
    // Failing twice usually means that a deploy removed the file; only a fresh page knows its new name.
    if (attempt > 0) {
      void hardRecoverApp('part')
      return
    }
    parts.delete(load)
    setAttempt(1)
  }

  return (
    <PartBoundary key={attempt} failure={failure(retry)}>
      <Suspense fallback={loading}>
        <Part {...props} />
      </Suspense>
    </PartBoundary>
  )
}
