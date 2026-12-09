import { useState } from 'react'
import { HoldTimer } from './components/HoldTimer'
import { RestTimer } from './components/RestTimer'
import { formatSet } from './format'
import { upNext } from './sets'
import { exerciseMap, useData } from './store'
import type { Data } from './types'
import { ExercisesView } from './views/ExercisesView'
import { HistoryView } from './views/HistoryView'
import { SettingsView } from './views/SettingsView'
import { WorkoutView } from './views/WorkoutView'
import { useWakeLock } from './wakeLock'

const TABS = ['Workout', 'History', 'Exercises', 'Settings'] as const
type Tab = (typeof TABS)[number]

/** Tapping the tab you're on (or double-tapping any tab) scrolls back to the top, on every screen of that tab. */
const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' })

/** What the rest bar names as next, e.g. "Pull-up set 2, 10 reps"; null when no workout or nothing is left. */
function upNextLabel(data: Data): string | null {
  if (!data.active) return null
  const next = upNext(data.active.entries)
  if (!next) return null
  const entry = data.active.entries[next.entry]
  const exercise = exerciseMap(data).get(entry.exerciseId)
  if (!exercise) throw new Error(`Unknown exercise ${entry.exerciseId}`)
  return `${exercise.name} set ${next.set + 1}, ${formatSet(entry.sets[next.set], exercise, data.unit)}`
}

export default function App() {
  const [data, update] = useData()
  const [tab, setTab] = useState<Tab>('Workout')
  const screenMayLock = useWakeLock(data.active !== null) // on every tab, for the whole workout

  return (
    <>
      <main>
        <h1>{tab}</h1>
        {tab === 'Workout' && <WorkoutView data={data} update={update} screenMayLock={screenMayLock} />}
        {tab === 'History' && <HistoryView data={data} update={update} onStarted={() => setTab('Workout')} />}
        {tab === 'Exercises' && <ExercisesView data={data} update={update} />}
        {tab === 'Settings' && <SettingsView data={data} update={update} />}
      </main>
      {data.restUntil !== null && <RestTimer restUntil={data.restUntil} next={upNextLabel(data)} beepVolume={data.beepVolume} update={update} />}
      {data.hold && data.active && (
        <HoldTimer
          hold={data.hold}
          exerciseName={exerciseMap(data).get(data.active.entries[data.hold.entry].exerciseId)?.name ?? ''}
          beepVolume={data.beepVolume}
          update={update}
        />
      )}
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t} className={t === tab ? 'on' : ''} onClick={() => (t === tab ? scrollToTop() : setTab(t))}>
            {t}
            {t === 'Workout' && data.active && <span className="dot" aria-label="in progress" />}
          </button>
        ))}
      </nav>
    </>
  )
}
