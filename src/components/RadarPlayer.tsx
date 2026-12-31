import { IconPlayerPauseFilled, IconPlayerPlayFilled } from '@/components/ui/icons'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { cn } from '@/lib/utils'
import { formatTime } from '../utils/formatters'
import { frameAgeLabel, isForecast, type RadarFrame } from '../utils/radarFrames'
import type { FrameStatus } from '../utils/radarPainter'

function statusLabel(frame: RadarFrame, status: FrameStatus, now: number) {
  if (status === 'loading') return 'načítání…'
  if (status === 'failed') return 'nenačteno'
  if (status === 'incomplete') return 'neúplné'
  return frameAgeLabel(frame, now)
}

const QUARTER_MS = 15 * 60 * 1000

/** Where on the slider the full hours of the place lie, counted in frames. They may fall between two: ČHMÚ also measures at :05. */
export function hourMarks(frames: RadarFrame[], timeZone?: string) {
  const marks: { at: number; label: string }[] = []
  if (!frames.length) return marks
  const lastMs = frames.at(-1).timeMs
  // In quarters, as some zones are not whole hours away from the others.
  for (let timeMs = Math.ceil(frames[0].timeMs / QUARTER_MS) * QUARTER_MS; timeMs <= lastMs; timeMs += QUARTER_MS) {
    const label = formatTime(new Date(timeMs), timeZone)
    if (!label.endsWith(':00')) continue
    const before = frames.findLastIndex((frame) => frame.timeMs <= timeMs)
    const stepMs = (frames[before + 1]?.timeMs ?? Infinity) - frames[before].timeMs
    marks.push({ at: before + (timeMs - frames[before].timeMs) / stepMs, label })
  }
  return marks
}

/** The slider brings the thumb; what it slides on is drawn here: a line for what was measured, dots for the forecast. */
function Timeline({ frames, index, observationIndex, timeZone, valueText, onSelect }: {
  frames: RadarFrame[]
  index: number
  observationIndex: number
  timeZone?: string
  valueText: (index: number) => string
  onSelect: (index: number) => void
}) {
  const last = frames.length - 1
  const positionOf = (frame: number) => `${(frame / last) * 100}%`

  return (
    <div className="relative h-9 min-w-0 flex-[1_0_auto] rounded-md has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-ring">
      {/* Narrower by the radius of the thumb, whose middle marks the frame. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-2.5 top-2.5 sm:inset-x-2">
        <span
          className="absolute -left-2.5 h-1 -translate-y-1/2 rounded-full bg-muted-foreground/70 sm:-left-2"
          style={{ right: `calc(100% - ${positionOf(observationIndex)})` }}
        />
        {frames.map((frame, position) =>
          isForecast(frame) ? (
            <span key={frame.id} className="absolute size-1 -translate-1/2 rounded-full bg-muted-foreground/70" style={{ left: positionOf(position) }} />
          ) : null,
        )}
        {observationIndex < last ? (
          <span className="absolute h-3.5 w-0.5 -translate-1/2 rounded-full bg-foreground" style={{ left: positionOf(observationIndex) }} />
        ) : null}
        {hourMarks(frames, timeZone).map(({ at, label }) => (
          <span
            key={label}
            className="absolute top-2.5 -translate-x-1/2 text-xs leading-4 text-muted-foreground tabular-nums sm:max-md:odd:hidden"
            style={{ left: positionOf(at) }}
          >
            {label}
          </span>
        ))}
      </div>
      <Slider
        aria-label="Čas radaru"
        // The finger may land on the hours too, but not on the time above, which is a button.
        className="absolute inset-x-0 -top-1 [&_[data-slot=slider-control]]:min-w-0 [&_[data-slot=slider-control]]:pt-[11px] [&_[data-slot=slider-control]]:pb-[27px] [&_[data-slot=slider-indicator]]:bg-transparent [&_[data-slot=slider-track]]:before:bg-transparent"
        getAriaValueText={(_: unknown, value: number) => valueText(value)}
        min={0}
        max={last}
        step={1}
        value={[index]}
        onValueChange={(values: number | number[]) => {
          const next = Array.isArray(values) ? values[0] : values
          if (Number.isFinite(next)) onSelect(Math.round(next))
        }}
      />
    </div>
  )
}

/** Always as high as while it loads, so that nothing under it moves. */
export function RadarPlayer({ frames, index, observationIndex, statuses, playing, onPlayingChange, onSelect, clock, timeZone, failed, choosing = false, visible, oneLine = false }: {
  frames: RadarFrame[]
  index: number
  observationIndex: number
  statuses: FrameStatus[]
  playing: boolean
  onPlayingChange: (playing: boolean) => void
  onSelect: (index: number) => void
  /** Now, but never before the newest measurement. */
  clock: number
  timeZone?: string
  failed: boolean
  choosing?: boolean
  visible?: RadarFrame
  /** The time stands next to the slider where the screen is wide enough, not above it. */
  oneLine?: boolean
}) {
  const frame = frames[index]
  const height = cn('h-15', oneLine && 'sm:h-11')
  if (!frame) {
    return (
      // Without this an empty map reads as "no rain anywhere".
      <p className={cn('flex items-center text-sm', height)} role="status">
        {failed ? 'Snímky radaru se nepodařilo načíst. Mapa teď srážky neukazuje.' : 'Načítání snímků radaru…'}
      </p>
    )
  }

  const timeOf = ({ timeMs }: RadarFrame) => formatTime(new Date(timeMs), timeZone)
  const hasMore = frames.length > 1
  return (
    <div className={cn('flex items-center gap-2.5', height)}>
      {hasMore ? (
        <Button variant="secondary" className="size-11 px-0 sm:size-11" aria-label={playing ? 'Zastavit animaci' : 'Přehrát animaci'} onClick={() => onPlayingChange(!playing)}>
          {playing ? <IconPlayerPauseFilled aria-hidden="true" className="size-5" /> : <IconPlayerPlayFilled aria-hidden="true" className="size-5" />}
        </Button>
      ) : null}
      <div className={cn('flex min-w-0 flex-1 flex-col', oneLine && 'sm:flex-row sm:items-center sm:gap-2')}>
        <button
          type="button"
          className={cn(
            'relative flex h-6 items-baseline gap-2 self-start rounded-md whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring',
            'pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-top-4 pointer-coarse:after:-bottom-1',
            oneLine && 'sm:h-11 sm:w-28 sm:flex-col sm:justify-center sm:gap-0 sm:self-center sm:px-1.5 sm:after:hidden sm:hover:bg-foreground/7',
          )}
          title={frame.extrapolated ? 'Odhad posunu srážek podle větru ve výšce' : 'Zpátky na poslední měření'}
          onClick={() => onSelect(observationIndex)}
        >
          <span className="text-2xl leading-6 font-semibold tracking-tight tabular-nums">{timeOf(visible ?? frame)}</span>
          <span className={cn('text-sm tabular-nums', oneLine && 'sm:text-xs', isForecast(frame) ? 'text-foreground' : 'text-muted-foreground')}>
            {statusLabel(frame, choosing ? 'loading' : statuses[index], clock)}
          </span>
          <span className="sr-only">, zpátky na poslední měření</span>
        </button>
        {hasMore ? (
          <Timeline
            frames={frames}
            index={index}
            observationIndex={observationIndex}
            timeZone={timeZone}
            valueText={(value) => (frames[value] ? `${timeOf(frames[value])}, ${statusLabel(frames[value], statuses[value], clock)}` : '')}
            onSelect={onSelect}
          />
        ) : null}
      </div>
    </div>
  )
}
