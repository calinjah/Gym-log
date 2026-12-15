import { describe, expect, it } from 'vitest'
import { LIBRARY } from './library'
import { finishWorkout, hitTarget, nextVariation, progressEntry } from './progression'
import { startPlan, startSession } from './store'
import { data, entry, plan, set } from './test/fixtures'
import type { DayType, Equipment, ExerciseEntry } from './types'

const ALL: Equipment[] = ['bar', 'rings', 'dip', 'band', 'barbell', 'dumbbells', 'bench', 'cable', 'machines', 'kettlebell']
const ex = (id: string) => {
  const e = LIBRARY.find((x) => x.id === id)
  if (!e) throw new Error(id)
  return e
}
const sets = (n: number, reps: number, weight = 0) => Array.from({ length: n }, () => set(reps, weight, false))
const progress = (e: ExerciseEntry, type: DayType, unit: 'kg' | 'lb' = 'kg', exclude: string[] = []) =>
  progressEntry(e, ex(e.exerciseId), type, LIBRARY, ALL, unit, new Set([e.exerciseId, ...exclude]))

describe('hitTarget', () => {
  it('needs every planned set matched or beaten, in reps and weight', () => {
    expect(hitTarget(sets(3, 10), [set(10), set(11), set(10)])).toBe(true)
    expect(hitTarget(sets(3, 10), [set(10), set(9), set(10)])).toBe(false)
    expect(hitTarget(sets(3, 10), [set(10), set(10)])).toBe(false) // a set missing
    expect(hitTarget(sets(2, 5, 10), [set(5, 10), set(5, 7.5)])).toBe(false) // lighter
  })
})

describe('progressEntry', () => {
  it('adds a rep per set below the ceiling', () => {
    const e = entry('lib-pull-up', sets(4, 5))
    expect(progress(e, 'strength')).toBe('Pull-up: 4×5 → 4×6')
    expect(e.sets.map((s) => s.reps)).toEqual([6, 6, 6, 6])
  })

  it('adds hold time: 5 s for exercises, 2 s for skills', () => {
    const plank = entry('lib-plank', sets(3, 30))
    expect(progress(plank, 'muscle')).toBe('Plank: 3×30s → 3×35s')
    const lever = entry('lib-tuck-front-lever', sets(3, 10))
    expect(progress(lever, 'strength')).toBe('Tuck Front Lever: 3×10s → 3×12s')
  })

  it('at the ceiling, moves a bodyweight exercise to the next harder variation from base reps', () => {
    const e = entry('lib-push-up', sets(3, 15)) // muscle ceiling is 15
    expect(progress(e, 'muscle')).toBe('Push-up → Decline Push-up (3×10)')
    expect(e.exerciseId).toBe('lib-decline-push-up')
    expect(e.sets.map((s) => s.reps)).toEqual([10, 10, 10])
  })

  it('skips harder variations already in the plan', () => {
    const e = entry('lib-push-up', sets(3, 15))
    progress(e, 'muscle', 'kg', ['lib-decline-push-up'])
    expect(e.exerciseId).toBe('lib-diamond-push-up')
  })

  it('at the ceiling, adds weight to a weighted exercise and resets reps', () => {
    const e = entry('lib-pull-up', sets(4, 8, 10)) // strength ceiling is 8
    expect(progress(e, 'strength')).toBe('Pull-up: 4×5 at 12.5 kg')
    expect(e.sets.every((s) => s.reps === 5 && s.weight === 12.5)).toBe(true)
    const lb = entry('lib-pull-up', sets(4, 8, 20))
    progress(lb, 'strength', 'lb')
    expect(lb.sets[0].weight).toBe(25)
  })

  it('uses a lower ceiling for pull-ups on endurance days', () => {
    expect(progress(entry('lib-pull-up', sets(3, 11)), 'endurance')).toBe('Pull-up: 3×11 → 3×12')
    expect(progress(entry('lib-pull-up', sets(3, 12)), 'endurance')).toContain('→ ')
  })

  it('leaves a maxed-out exercise alone when nothing harder exists', () => {
    const e = entry('lib-one-arm-push-up', sets(4, 8))
    expect(progress(e, 'strength')).toBeNull()
    expect(e.exerciseId).toBe('lib-one-arm-push-up')
    expect(e.sets[0].reps).toBe(8)
  })
})

describe('nextVariation', () => {
  it('keeps gym lifts and bodyweight exercises apart', () => {
    expect(nextVariation(ex('lib-push-up'), LIBRARY, ALL, new Set(), 'harder')?.id).toBe('lib-decline-push-up')
    expect(nextVariation(ex('lib-dumbbell-bench-press'), LIBRARY, ALL, new Set(), 'harder')?.id).toBe('lib-incline-dumbbell-press')
    expect(nextVariation(ex('lib-dumbbell-bench-press'), LIBRARY, ALL, new Set(), 'easier')?.id).toBe('lib-chest-press-machine')
  })

  it('respects your equipment', () => {
    expect(nextVariation(ex('lib-ring-row'), LIBRARY, ['rings'], new Set(), 'harder')?.id).toBe('lib-feet-elevated-ring-row')
    expect(nextVariation(ex('lib-australian-row'), LIBRARY, ['bar'], new Set(), 'harder')?.id).toBe('lib-front-lever-row')
    expect(nextVariation(ex('lib-australian-row'), LIBRARY, [], new Set(), 'harder')).toBeNull()
  })

  it('steps one difficulty level either way, to the closest level that exists', () => {
    // Pull-up is difficulty 3: easier is the hardest below (2), harder the easiest above (4); ties by name.
    expect(nextVariation(ex('lib-pull-up'), LIBRARY, ['bar'], new Set(), 'easier')?.id).toBe('lib-band-assisted-pull-up')
    expect(nextVariation(ex('lib-pull-up'), LIBRARY, ['bar'], new Set(), 'harder')?.id).toBe('lib-explosive-pull-up')
    // Exercises already in the workout are skipped.
    expect(nextVariation(ex('lib-pull-up'), LIBRARY, ['bar'], new Set(['lib-band-assisted-pull-up']), 'easier')?.id).toBe('lib-negative-pull-up')
  })

  it('has nothing past the easiest or hardest, or for exercises without a movement', () => {
    expect(nextVariation(ex('lib-incline-push-up'), LIBRARY, [], new Set(), 'easier')).toBeNull() // difficulty 1
    expect(nextVariation(ex('lib-one-arm-push-up'), LIBRARY, [], new Set(), 'harder')).toBeNull()
    expect(nextVariation(ex('lib-burpee'), LIBRARY, [], new Set(), 'harder')).toBeNull() // no movement pattern
  })
})

describe('finishWorkout', () => {
  const generated = () =>
    plan({
      id: 'gen',
      dayType: 'strength',
      entries: [
        entry('lib-band-pull-apart', sets(1, 12)),
        entry('lib-pull-up', sets(2, 5)),
        entry('lib-parallel-bar-dip', sets(2, 5)),
        entry('lib-lat-stretch', sets(1, 30)),
      ],
    })

  it('progresses only the exercises you fully completed, never warm-ups or stretches', () => {
    const d = data({ plans: [generated()] })
    startSession(d, 'Strength', d.plans[0].entries, 'gen', false)
    for (const e of d.active!.entries) for (const s of e.sets) s.done = true
    d.active!.entries[2].sets[1].reps = 4 // one dip short
    finishWorkout(d, false)
    expect(d.progressNotes).toEqual(['Pull-up: 2×5 → 2×6'])
    expect(d.plans[0].entries.map((e) => e.sets[0].reps)).toEqual([12, 6, 5, 30])
  })

  it('a deload-week workout (half the sets) never raises the targets', () => {
    const d = data({ plans: [generated()], programmeStart: '2026-09-07' })
    startPlan(d, d.plans[0], '2026-10-07') // the 5th week
    for (const e of d.active!.entries) for (const s of e.sets) s.done = true
    finishWorkout(d, false)
    expect(d.progressNotes).toEqual([])
    expect(d.plans[0].entries.map((e) => e.sets.length)).toEqual([1, 2, 2, 1])
  })

  it('never progresses ramp-up sets', () => {
    const p = plan({ id: 'gen', dayType: 'strength', entries: [entry('lib-push-up', sets(1, 5), { section: 'rampUp' }), entry('lib-pull-up', sets(2, 5))] })
    const d = data({ plans: [p] })
    startSession(d, 'Strength', p.entries, 'gen', false)
    for (const e of d.active!.entries) for (const s of e.sets) s.done = true
    finishWorkout(d, false)
    expect(d.progressNotes).toEqual(['Pull-up: 2×5 → 2×6'])
    expect(d.plans[0].entries[0].sets[0].reps).toBe(5)
  })

  it('leaves your own plans exactly as written', () => {
    const own = { ...generated(), dayType: null }
    const d = data({ plans: [own], progressNotes: ['old note'] })
    startSession(d, 'Mine', own.entries, own.id, false)
    for (const e of d.active!.entries) for (const s of e.sets) s.done = true
    finishWorkout(d, false)
    expect(d.progressNotes).toEqual([])
    expect(d.plans[0].entries[1].sets[0].reps).toBe(5)
  })

  it('does nothing for a workout not started from a plan', () => {
    const d = data({ plans: [generated()] })
    startSession(d, '', [entry('lib-pull-up', sets(2, 5))], null, false)
    for (const s of d.active!.entries[0].sets) s.done = true
    finishWorkout(d, false)
    expect(d.progressNotes).toEqual([])
    expect(d.plans[0].entries[1].sets[0].reps).toBe(5)
  })

  it('counts sets you keep as done when finishing', () => {
    const d = data({ plans: [generated()] })
    startSession(d, 'Strength', d.plans[0].entries, 'gen', false) // nothing ticked
    finishWorkout(d, true)
    expect(d.progressNotes).toHaveLength(2)
  })
})

describe('gym lifts', () => {
  const gymPlan = (weight: number, reps = 10) => plan({ id: 'gen', dayType: 'muscle', entries: [entry('lib-barbell-back-squat', sets(3, reps, weight))] })
  const lift = (d: ReturnType<typeof data>, done: [reps: number, weight: number][]) => {
    startSession(d, 'Muscle', d.plans[0].entries, 'gen', false)
    d.active!.entries[0].sets = done.map(([reps, weight]) => set(reps, weight, true))
    finishWorkout(d, false)
  }

  it('the first workout sets the weight: the plan keeps what you lifted and adds a rep', () => {
    const d = data({ plans: [gymPlan(0)] })
    lift(d, [[10, 60], [10, 60], [10, 60]])
    expect(d.plans[0].entries[0].sets.map((s) => [s.reps, s.weight])).toEqual([[11, 60], [11, 60], [11, 60]])
  })

  it('keeps the weight you lifted even when you miss reps, without adding any', () => {
    const d = data({ plans: [gymPlan(60)] })
    lift(d, [[10, 55], [9, 55], [8, 55]])
    expect(d.progressNotes).toEqual([])
    expect(d.plans[0].entries[0].sets.map((s) => [s.reps, s.weight])).toEqual([[10, 55], [10, 55], [10, 55]])
  })

  it('at the top of the rep range, adds 2.5 kg to what you lifted and goes back to the base reps', () => {
    const d = data({ plans: [gymPlan(60, 15)] }) // muscle ceiling is 15
    lift(d, [[15, 60], [15, 60], [15, 60]])
    expect(d.progressNotes).toEqual(['Barbell Back Squat: 3×10 at 62.5 kg'])
  })

  it('never swaps a gym lift for a harder exercise, even with no weight logged', () => {
    const e = entry('lib-barbell-back-squat', sets(3, 15))
    expect(progress(e, 'muscle')).toBeNull()
    expect(e.exerciseId).toBe('lib-barbell-back-squat')
  })
})

describe('accessories', () => {
  it('add a rep up to 20, then weight for gym lifts or a harder variation for bodyweight ones', () => {
    expect(progress(entry('lib-calf-raise', sets(3, 19)), 'strength')).toBe('Calf Raise: 3×19 → 3×20')
    const calf = entry('lib-calf-raise', sets(3, 20))
    expect(progress(calf, 'strength')).toBe('Calf Raise → Single-leg Calf Raise (3×12)')
    expect(progress(entry('lib-lateral-raise', sets(3, 20, 6)), 'endurance')).toBe('Lateral Raise: 3×12 at 8.5 kg')
  })
})
