import { amountFor, isAvailable } from './generator'
import { isLoaded } from './library'
import { allExercises, finishSession } from './store'
import type { Data, DayType, Equipment, Exercise, ExerciseEntry, SetEntry, Unit } from './types'

/**
 * Auto-progression for generated plans: when a finished workout hits every target set of an
 * exercise, next time asks for a little more — reps (or hold seconds) first, up to a ceiling for
 * the day type; at the ceiling, more weight if the exercise is weighted, otherwise the next harder
 * variation of the same movement, starting again from the base reps. Gym lifts always progress by
 * weight, and their plan keeps the weight you last lifted.
 */

/** Rep and hold ceilings per day type; past these, progress comes from load or a harder variation. */
const CEILING: Record<DayType, { reps: number; hold: number }> = {
  strength: { reps: 8, hold: 30 },
  muscle: { reps: 15, hold: 45 },
  endurance: { reps: 25, hold: 60 },
}
const ENDURANCE_PULL_CEILING = 12
const SKILL_CEILING = { reps: 5, hold: 20 }
const CORE_CEILING = { reps: 20, hold: 60 }
/** Accessories (side shoulders, calves) start at 12 reps on every day type. */
const ACCESSORY_CEILING = 20
const ACCESSORIES = new Set<Exercise['pattern']>(['sideDelt', 'calves'])
const WEIGHT_STEP: Record<Unit, number> = { kg: 2.5, lb: 5 }

function ceilingFor(exercise: Exercise, type: DayType): number {
  const seconds = exercise.measure === 'seconds'
  if (exercise.pattern === 'skill') return seconds ? SKILL_CEILING.hold : SKILL_CEILING.reps
  if (exercise.pattern === 'core') return seconds ? CORE_CEILING.hold : CORE_CEILING.reps
  if (ACCESSORIES.has(exercise.pattern)) return ACCESSORY_CEILING
  if (!seconds && type === 'endurance' && exercise.pattern === 'vpull' && !isLoaded(exercise)) return ENDURANCE_PULL_CEILING
  return seconds ? CEILING[type].hold : CEILING[type].reps
}

const stepFor = (exercise: Exercise) => (exercise.measure === 'seconds' ? (exercise.pattern === 'skill' ? 2 : 5) : 1)

/** Every planned set was matched or beaten (reps and weight) in the workout. */
export function hitTarget(planned: SetEntry[], done: SetEntry[]): boolean {
  return done.length >= planned.length && planned.every((p, i) => done[i].reps >= p.reps && done[i].weight >= p.weight)
}

/**
 * The closest easier or harder exercise for the same movement that you can do with your equipment
 * (ties by name), or null if there is none. Exercises without a movement have no variations; gym lifts
 * vary only to gym lifts, bodyweight exercises only to bodyweight ones.
 */
export function nextVariation(
  exercise: Exercise,
  exercises: Exercise[],
  equipment: Equipment[],
  exclude: Set<string>,
  direction: 'easier' | 'harder',
): Exercise | null {
  if (exercise.pattern === null) return null
  const step = direction === 'harder' ? 1 : -1
  return (
    exercises
      .filter(
        (e) =>
          e.pattern === exercise.pattern &&
          isLoaded(e) === isLoaded(exercise) &&
          (e.level - exercise.level) * step > 0 &&
          isAvailable(e, equipment) &&
          !exclude.has(e.id),
      )
      .sort((a, b) => (a.level - b.level) * step || a.name.localeCompare(b.name))[0] ?? null
  )
}

const amountText = (exercise: Exercise, amount: number) => (exercise.measure === 'seconds' ? `${amount}s` : `${amount}`)

/** Raise one plan entry's target; returns a description of the change, or null if it's maxed out. */
export function progressEntry(
  entry: ExerciseEntry,
  exercise: Exercise,
  type: DayType,
  exercises: Exercise[],
  equipment: Equipment[],
  unit: Unit,
  planIds: Set<string>,
): string | null {
  const sets = entry.sets.length
  const current = Math.max(...entry.sets.map((s) => s.reps))
  const next = current + stepFor(exercise)
  if (next <= ceilingFor(exercise, type)) {
    for (const s of entry.sets) s.reps = next
    return `${exercise.name}: ${sets}×${amountText(exercise, current)} → ${sets}×${amountText(exercise, next)}`
  }
  const base = amountFor(exercise, type)
  const weight = Math.max(...entry.sets.map((s) => s.weight))
  if (weight > 0) {
    const heavier = weight + WEIGHT_STEP[unit]
    for (const s of entry.sets) Object.assign(s, { reps: base, weight: heavier })
    return `${exercise.name}: ${sets}×${amountText(exercise, base)} at ${heavier} ${unit}`
  }
  if (isLoaded(exercise)) return null // no weight logged yet: nothing to add to
  const harder = nextVariation(exercise, exercises, equipment, planIds, 'harder')
  if (!harder) return null
  const harderBase = amountFor(harder, type)
  entry.exerciseId = harder.id
  for (const s of entry.sets) Object.assign(s, { reps: harderBase, weight: 0 })
  return `${exercise.name} → ${harder.name} (${sets}×${amountText(harder, harderBase)})`
}

/**
 * Finish the active workout and, if it came from a generated plan, progress that plan's targets for
 * every exercise you fully completed. The changes are kept in `progressNotes` to show the user.
 */
export function finishWorkout(d: Data, keepUnticked: boolean) {
  const planId = d.active?.planId ?? null
  finishSession(d, keepUnticked)
  const plan = d.plans.find((p) => p.id === planId)
  d.progressNotes = []
  if (!plan?.dayType) return
  const session = d.sessions[d.sessions.length - 1]
  const exercises = allExercises(d)
  const byId = new Map(exercises.map((e) => [e.id, e]))
  const planIds = new Set(plan.entries.map((e) => e.exerciseId))
  for (const entry of plan.entries) {
    const exercise = byId.get(entry.exerciseId)
    if (!exercise) throw new Error(`Unknown exercise ${entry.exerciseId}`)
    if (exercise.pattern === 'warmup' || exercise.pattern === 'stretch' || entry.section === 'rampUp') continue
    const done = session.entries.find((e) => e.exerciseId === entry.exerciseId)?.sets ?? []
    const hit = hitTarget(entry.sets, done)
    if (isLoaded(exercise)) keepLiftedWeight(entry, done)
    if (!hit) continue
    const note = progressEntry(entry, exercise, plan.dayType, exercises, d.equipment, d.unit, planIds)
    if (note) {
      d.progressNotes.push(note)
      planIds.add(entry.exerciseId)
    }
  }
}

/** A gym lift's plan takes the heaviest weight you lifted in the workout, if you logged one. */
function keepLiftedWeight(entry: ExerciseEntry, done: SetEntry[]) {
  const lifted = Math.max(0, ...done.map((s) => s.weight))
  if (lifted > 0) for (const s of entry.sets) s.weight = lifted
}
