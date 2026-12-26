import { IconBoltFilled } from '@/components/ui/icons'
import { cn } from '@/lib/utils'
import { LIGHTNING_PICTURE_MS, type Lightning } from '../config/lightning'
import { formatTime } from '../utils/formatters'
import { coverageOf } from '../utils/lightning'

type Props = {
  lightning: Lightning | null
  /** The source does not answer, or stopped sending pictures. */
  isMissing: boolean
  isOn: boolean
  /** The button has been pressed, so it owes an answer even when there is nothing to draw. */
  wasAsked: boolean
  onToggle: () => void
  /** The measured moment on the map, 0 for a forecast. */
  timeMs: number
  timeZone?: string
}

/** Speaks only of what the satellite saw and when: it misses flashes, so nobody knows that there was none. */
function legendWords({ lightning, isMissing, timeMs, timeZone }: Props) {
  if (isMissing) return 'blesky teď nejsou k dispozici'
  if (!lightning) return 'načítání blesků…'
  const endMs = lightning.newestMs + LIGHTNING_PICTURE_MS
  const clock = (ms: number) => formatTime(new Date(ms), timeZone)
  if (!lightning.pictures.length) {
    if (lightning.gaps.length) return 'blesky: část snímků chybí'
    return `družice mezi ${clock(endMs - 60 * 60 * 1000)} a ${clock(endMs)} žádný blesk nezachytila`
  }
  const coverage = coverageOf(lightning, timeMs)
  if (coverage === 'none') return 'blesky jen hodinu zpět'
  return coverage === 'part' ? 'blesky: část snímků chybí' : `blesky z družice do ${clock(endMs)}`
}

/**
 * Only while there is something to show or to say: most days of the year have no lightning. Once pressed it stays, and it
 * stays the same button, or the keyboard focus would fall out of the page.
 */
export function LightningLegend(props: Props) {
  const { lightning, isMissing, isOn, wasAsked, onToggle } = props
  if (isOn && !isMissing && !lightning?.pictures.length && !wasAsked) return null
  return (
    <button
      type="button"
      aria-pressed={isOn}
      title={isOn ? 'Skrýt blesky' : 'Zobrazit blesky'}
      // As wide as its usual texts: another line in the credits would move the slider away from under the thumb.
      className="flex min-h-6 w-44 items-center justify-end gap-1 rounded-sm text-right outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      onClick={onToggle}
    >
      <IconBoltFilled aria-hidden="true" className={cn('size-3.5 shrink-0', isOn && 'text-white')} />
      {isOn ? legendWords(props) : 'zobrazit blesky'}
    </button>
  )
}
