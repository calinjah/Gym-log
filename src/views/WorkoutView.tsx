import { useState } from 'react'
import { backupStatus, exportData, needsBackup } from '../backup'
import { dayKey } from '../format'
import { SessionDateField } from '../components/SessionDateField'
import { WorkoutEditor } from '../components/WorkoutEditor'
import { DELOAD_EFFORT, isDeloadWeek } from '../deload'
import { EFFORT } from '../generator'
import { GeneratorView } from './GeneratorView'
import { finishWorkout } from '../progression'
import {
  deletePlan,
  exerciseMap,
  moveEarlyWorkout,
  newId,
  nextPlannedDay,
  planCompletedOn,
  scheduledPlan,
  startPlan,
  startSession,
  toggleWeekday,
  weekdayOf,
  type Update,
} from '../store'
import type { Data, Session } from '../types'

type Props = { data: Data; update: Update; screenMayLock: string | null } // why the screen may lock mid-workout

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function WorkoutView({ data, update, screenMayLock }: Props) {
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const [confirmingFinish, setConfirmingFinish] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [today] = useState(() => dayKey(new Date())) // read the clock once, not on every render
  const active = data.active

  if (active) {
    const editActive = (mutate: (s: Session) => void) =>
      update((d) => {
        if (!d.active) throw new Error('No active workout')
        mutate(d.active)
      })

    const dayType = data.plans.find((p) => p.id === active.planId)?.dayType ?? null // effort target for programme days
    const sets = active.entries.flatMap((e) => e.sets)
    const unticked = sets.filter((s) => !s.done).length
    const finish = (keepUnticked: boolean) => {
      update((d) => {
        finishWorkout(d, keepUnticked)
        moveEarlyWorkout(d, dayKey(new Date()))
      })
      setConfirmingFinish(false)
    }
    const askToFinish = () => (unticked > 0 ? setConfirmingFinish(true) : finish(true))
    const discard = () =>
      update((d) => {
        d.active = null
        d.restUntil = null
        d.hold = null
      })
    const askToDiscard = () => confirm('Discard this workout? It will not be saved.') && discard()
    const back = () => (unticked < sets.length ? askToDiscard() : discard()) // nothing ticked: nothing to lose

    return (
      <>
        <div className="workout-bar">
          <div className="workout-bar-row">
            <button className="workout-bar-back" aria-label="Back" onClick={back}>
              ‹
            </button>
            <button className="workout-bar-name" aria-expanded={detailsOpen} onClick={() => setDetailsOpen(!detailsOpen)}>
              <strong>{active.name || 'Untitled workout'}</strong>
              <small>
                {sets.length - unticked} of {sets.length} sets
              </small>
            </button>
            <button disabled={sets.length === 0} onClick={askToFinish}>
              Finish
            </button>
          </div>
          <div className="progress">
            <div style={{ width: `${sets.length === 0 ? 0 : Math.round(((sets.length - unticked) / sets.length) * 100)}%` }} />
          </div>
        </div>
        {screenMayLock && <p className="muted small">The screen may lock: {screenMayLock}</p>}
        {dayType && <p className="muted small">{active.deload ? DELOAD_EFFORT : EFFORT[dayType]}</p>}
        <WorkoutEditor data={data} update={update} workout={active} edit={editActive} live showDetails={detailsOpen}>
          <SessionDateField session={active} edit={editActive} />
        </WorkoutEditor>
        {confirmingFinish && (
          <div className="modal" role="dialog">
            <div className="modal-body form">
              <p>
                {unticked} of {sets.length} sets aren’t ticked. Did you do them?
              </p>
              <button autoFocus onClick={() => finish(true)}>
                Yes, save them as done
              </button>
              <button className="danger" disabled={unticked === sets.length} onClick={() => finish(false)}>
                No, leave them out
              </button>
              <button onClick={() => setConfirmingFinish(false)}>Back to workout</button>
            </div>
          </div>
        )}
        <div className="row actions">
            <button
              className="danger"
              onClick={askToDiscard}
            >
              Discard
            </button>
            <button className="primary" disabled={sets.length === 0} onClick={askToFinish}>
              Finish & save
            </button>
          </div>
      </>
    )
  }

  if (generating) return <GeneratorView data={data} update={update} onClose={() => setGenerating(false)} />

  const plan = data.plans.find((p) => p.id === editingPlanId)

  if (plan) {
    return (
      <>
        <div className="row">
          <button onClick={() => setEditingPlanId(null)}>← Back</button>
        </div>
        <h2>Edit plan</h2>
        <WorkoutEditor
          data={data}
          update={update}
          workout={plan}
          live={false}
          showDetails
          edit={(mutate) =>
            update((d) => {
              const p = d.plans.find((x) => x.id === plan.id)
              if (!p) throw new Error(`Plan ${plan.id} not found`)
              mutate(p)
            })
          }
        >
          <div className="weekdays">
            <span>Repeat every week on</span>
            <div className="chips">
              {WEEKDAYS.map((name, w) => (
                <button
                  key={w}
                  className={plan.weekdays.includes(w) ? 'chip on' : 'chip'}
                  aria-pressed={plan.weekdays.includes(w)}
                  onClick={() => update((d) => toggleWeekday(d, plan.id, w))}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
        </WorkoutEditor>
        <div className="row actions">
          <button
            className="danger"
            onClick={() => {
              if (!confirm('Delete this plan?')) return
              update((d) => deletePlan(d, plan.id, today))
              setEditingPlanId(null)
            }}
          >
            Delete plan
          </button>
          <button className="primary" onClick={() => setEditingPlanId(null)}>
            Done
          </button>
        </div>
      </>
    )
  }

  const exercises = exerciseMap(data)
  const todaysPlan = scheduledPlan(data, today, today)
  const todayDone = todaysPlan !== null && planCompletedOn(data, todaysPlan.id, today)
  const nextUp = todaysPlan === null || todayDone ? nextPlannedDay(data, today) : null

  return (
    <>
      {todaysPlan && (
        <div className="card today-plan">
          <span>
            Today: <strong>{todaysPlan.name || 'Untitled plan'}</strong>
            {todaysPlan.dayType && isDeloadWeek(data.programmeStart, today) && <span className="tag">deload week</span>}
          </span>
          {todayDone ? (
            <span className="completed">✓ Completed</span>
          ) : (
            <button
              className="primary"
              disabled={todaysPlan.entries.length === 0}
              onClick={() => update((d) => startPlan(d, todaysPlan, today))}
            >
              Start
            </button>
          )}
        </div>
      )}
      {nextUp && (
        <div className="card next-up">
          <span>
            Next up ({WEEKDAYS[weekdayOf(nextUp.day)]}): <strong>{nextUp.plan.name || 'Untitled plan'}</strong>
            {nextUp.plan.dayType && isDeloadWeek(data.programmeStart, today) && <span className="tag">deload week</span>}
          </span>
          <button
            className="primary"
            disabled={nextUp.plan.entries.length === 0}
            onClick={() => update((d) => startPlan(d, nextUp.plan, today))}
          >
            Start now
          </button>
        </div>
      )}
      {data.progressNotes.length > 0 && (
        <div className="card next-time">
          <div className="entry-head">
            <h3>Next time</h3>
            <button className="icon" aria-label="Dismiss" onClick={() => update((d) => void (d.progressNotes = []))}>
              ✕
            </button>
          </div>
          <p className="muted small">You hit your targets, so your programme moves up:</p>
          <ul className="progress-notes">
            {data.progressNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}
      {needsBackup(data) && (
        <div className="card backup-reminder">
          <span>
            {backupStatus(data)}. Save a copy in case this browser’s data is cleared.
          </span>
          <button className="primary" onClick={() => exportData(data, update)}>
            Back up now
          </button>
        </div>
      )}
      <p className="muted">No workout in progress.</p>
      <button className="primary wide" onClick={() => update((d) => startSession(d, '', [], null, false))}>
        Start empty workout
      </button>

      <h2>Plans</h2>
      <button className="wide" onClick={() => setGenerating(true)}>
        ✨ Generate a weekly programme
      </button>
      {data.plans.length === 0 && (
        <p className="muted small">Plan your workouts in advance, then start one with a tap at the gym.</p>
      )}
      <ul className="list">
        {data.plans.map((p) => (
          <li key={p.id} className="card plan">
            <strong>
              {p.name || 'Untitled plan'}
              {p.dayType && <span className="tag">programme</span>}
            </strong>
            {p.weekdays.length > 0 && <small>Every {p.weekdays.map((w) => WEEKDAYS[w]).join(', ')}</small>}
            <small className="muted">
              {p.entries.length === 0
                ? 'No exercises yet'
                : p.entries.map((e) => `${exercises.get(e.exerciseId)?.name} (${e.sets.length} ${e.sets.length === 1 ? 'set' : 'sets'})`).join(', ')}
            </small>
            <div className="row">
              <button onClick={() => setEditingPlanId(p.id)}>Edit</button>
              <button
                className="primary"
                disabled={p.entries.length === 0}
                onClick={() => update((d) => startPlan(d, p, today))}
              >
                Start
              </button>
            </div>
          </li>
        ))}
      </ul>
      <button
        className="wide"
        onClick={() => {
          const id = newId()
          update((d) => void d.plans.push({ id, name: '', entries: [], weekdays: [], dayType: null }))
          setEditingPlanId(id)
        }}
      >
        + New plan
      </button>
    </>
  )
}
