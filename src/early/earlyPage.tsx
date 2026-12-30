import { HomeTop } from '../components/HomeTop'
import { WeekList } from '../components/WeekList'
import { COLUMN_CLASS, HOME_GRID_CLASS } from '../components/homeLayout'
import { homeFields, type HomeStage } from '../utils/homeFields'
import { homeView } from '../utils/homeView'

/** The first screen of the home page from one answer, or from none. The app draws the same with the same components. */
export function earlyPage({ stage, place, bundle }: { stage: HomeStage; place: any; bundle: any }, now: number) {
  const home = homeFields(bundle)
  const view = homeView(home, { latitude: Number(place?.lat), now, isOutdated: stage === 'older' })
  if (stage === 'blank') return { page: <HomeTop stage={stage} place={place} home={home} view={view} now={now} />, colors: null }
  const page = (
    <>
      <HomeTop stage={stage} place={place} home={home} view={view} now={now} />
      <div className={HOME_GRID_CLASS}>
        <div className={COLUMN_CLASS}>
          <section className="order-1 min-w-0" aria-label="Předpověď na týden">
            <WeekList days={view.days} now={now} timeZone={view.timeZone} isEvening={view.isEvening} notes={view.notes} />
          </section>
        </div>
      </div>
    </>
  )
  return { page, colors: view.colors }
}
