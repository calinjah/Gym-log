import { describe, expect, it } from 'vitest'
import {
  blankExercise,
  convertUnit,
  deletePlan,
  finishSession,
  isExerciseUsed,
  moveEarlyWorkout,
  nextPlannedDay,
  parseData,
  pinPastDays,
  planCompletedOn,
  repeatingPlan,
  scheduledPlan,
  sessionsWithExercise,
  setDayPlan,
  startPlan,
  startSession,
  toggleWeekday,
  weekdayOf,
} from './store'
import { data, entry, plan, session, set } from './test/fixtures'

describe('parseData migrations', () => {
  const v1 = {
    version: 1,
    unit: 'kg',
    customExercises: [{ id: 'c1', name: 'Goblet squat', category: 'Legs', muscles: '', measure: 'reps', custom: true }],
    sessions: [
      {
        id: 's1',
        name: 'Push A',
        startedAt: '2026-10-01T10:00:00.000Z',
        finishedAt: '2026-10-01T11:00:00.000Z',
        entries: [{ exerciseId: 'lib-push-up', sets: [{ reps: 10, weight: 0 }], notes: 'easy' }],
      },
    ],
    active: { id: 'a1', name: '', startedAt: '2026-10-02T10:00:00.000Z', finishedAt: null, entries: [] },
  }

  it('upgrades v1 data all the way to the current version without losing anything', () => {
    const d = parseData(JSON.stringify(v1))
    expect(d.version).toBe(24)
    expect(d.beepVolume).toBe(0.7)
    expect(d.sessions[0].entries[0]).toEqual({
      exerciseId: 'lib-push-up',
      sets: [{ reps: 10, weight: 0, done: true }],
      section: null,
      notes: 'easy',
      rest: 90,
      supersetWithPrevious: false,
      swappedFrom: [],
    })
    expect(d.sessions[0].planId).toBeNull()
    expect(d.active?.planId).toBeNull()
    expect(d.plans).toEqual([])
    expect(d.schedule).toEqual({})
    expect('bodyweight' in d).toBe(false)
    expect(d.restUntil).toBeNull()
    expect(d.lastExportAt).toBeNull()
    expect(d.customExercises[0]).toMatchObject({ name: 'Goblet squat', pattern: null, level: 2, equipment: [] })
    expect(d.level).toBe('intermediate')
  })

  it('links v7 sessions to the plan with the same name', () => {
    const v7 = {
      ...data(),
      version: 7,
      plans: [{ id: 'pa', name: 'Push A', entries: [], weekdays: [] }, { id: 'blank', name: '', entries: [], weekdays: [] }],
      sessions: [session({ name: 'Push A' }), session({ name: 'Something else' }), session({ name: '' })],
    }
    const d = parseData(JSON.stringify(v7))
    expect(d.sessions.map((s) => s.planId)).toEqual(['pa', null, null])
    expect(d.plans.every((p) => p.dayType === null)).toBe(true)
  })

  it('keeps current-version data unchanged', () => {
    const current = data({ sessions: [session()], plans: [plan({ weekdays: [0] })], schedule: { '2026-10-07': null } })
    expect(parseData(JSON.stringify(current))).toEqual(current)
  })

  it.each([
    ['not JSON', 'hello'],
    ['null', 'null'],
    ['an array', '[]'],
    ['a number', '42'],
    ['a future version', JSON.stringify({ ...data(), version: 99 })],
    ['missing sessions', JSON.stringify({ ...data(), sessions: undefined })],
  ])('rejects %s', (_, text) => {
    expect(() => parseData(text)).toThrow()
  })

  it('explains clearly when the file is not gym data', () => {
    expect(() => parseData('null')).toThrow('Not a valid gym data file')
    expect(() => parseData('[]')).toThrow('Not a valid gym data file')
  })
})

describe('starting a plan in a deload week', () => {
  const programme = (dayType: 'strength' | null) => plan({ dayType, entries: [entry('lib-pull-up', [set(5), set(5), set(5), set(5)])] })

  it('gives a generated plan half the sets in the 5th programme week', () => {
    const p = programme('strength')
    const d = data({ plans: [p], programmeStart: '2026-09-07' }) // 4 weeks before the week of 5 Oct
    startPlan(d, p, '2026-10-07')
    expect(d.active?.entries[0].sets).toHaveLength(2)
    expect(d.active?.deload).toBe(true) // recorded, so History still knows after the programme changes
    expect(p.entries[0].sets).toHaveLength(4)
  })

  it('starts plans normally in other weeks, and never changes your own plans', () => {
    const generated = programme('strength')
    const d = data({ plans: [generated], programmeStart: '2026-09-14' })
    startPlan(d, generated, '2026-10-07')
    expect(d.active?.entries[0].sets).toHaveLength(4)
    expect(d.active?.deload).toBe(false)
    const own = programme(null)
    const d2 = data({ plans: [own], programmeStart: '2026-09-07' })
    startPlan(d2, own, '2026-10-07')
    expect(d2.active?.entries[0].sets).toHaveLength(4)
  })
})

describe('workout lifecycle', () => {
  it('starts a session from a plan with all sets unticked and a copy of the entries', () => {
    const p = plan({ entries: [entry('lib-push-up', [set(10, 0, true), set(10, 0, true)])] })
    const d = data({ plans: [p] })
    startSession(d, p.name, p.entries, p.id, false)
    expect(d.active?.planId).toBe(p.id)
    expect(d.active?.entries[0].sets.every((s) => !s.done)).toBe(true)
    d.active!.entries[0].sets[0].reps = 99
    expect(p.entries[0].sets[0].reps).toBe(10) // the plan is not changed by the workout
  })

  it('starts every exercise with an empty swap trail', () => {
    const d = data()
    startSession(d, '', [entry('lib-band-assisted-pull-up', [set(5)], { swappedFrom: ['lib-pull-up'] })], null, false)
    expect(d.active?.entries[0].swappedFrom).toEqual([])
  })

  it('refuses to start a second workout', () => {
    const d = data()
    startSession(d, '', [], null, false)
    expect(() => startSession(d, '', [], null, false)).toThrow()
  })

  it('finishing can drop unticked sets and exercises left empty', () => {
    const d = data()
    startSession(d, 'W', [entry('lib-push-up', [set(10), set(10)]), entry('lib-pull-up', [set(5)])], null, false)
    d.active!.entries[0].sets[0].done = true
    d.restUntil = Date.now() + 60_000
    finishSession(d, false)
    expect(d.active).toBeNull()
    expect(d.restUntil).toBeNull()
    expect(d.sessions[0].entries).toHaveLength(1)
    expect(d.sessions[0].entries[0].sets).toEqual([{ reps: 10, weight: 0, done: true }])
    expect(d.sessions[0].finishedAt).not.toBeNull()
  })

  it('finishing can keep unticked sets as done', () => {
    const d = data()
    startSession(d, 'W', [entry('lib-push-up', [set(10), set(8)])], null, false)
    finishSession(d, true)
    expect(d.sessions[0].entries[0].sets.map((s) => s.done)).toEqual([true, true])
  })

  it('cannot finish without an active workout', () => {
    expect(() => finishSession(data(), true)).toThrow()
  })
})

describe('exercise usage and history', () => {
  it('finds exercises used in sessions, plans and the active workout', () => {
    const d = data({ sessions: [session()], plans: [plan()], active: session({ entries: [entry('lib-dip-bar-knee-raise')] }) })
    expect(isExerciseUsed(d, 'lib-pull-up')).toBe(true)
    expect(isExerciseUsed(d, 'lib-push-up')).toBe(true)
    expect(isExerciseUsed(d, 'lib-dip-bar-knee-raise')).toBe(true)
    expect(isExerciseUsed(d, 'lib-plank')).toBe(false)
  })

  it('counts an exercise swapped away from as used: the swap trail still names it', () => {
    const swapped = entry('lib-push-up', undefined, { swappedFrom: ['c1'] })
    expect(isExerciseUsed(data({ active: session({ entries: [swapped] }) }), 'c1')).toBe(true)
    expect(isExerciseUsed(data({ sessions: [session({ entries: [swapped] })] }), 'c1')).toBe(true)
    expect(isExerciseUsed(data({ plans: [plan({ entries: [swapped] })] }), 'c1')).toBe(true)
  })

  it('lists sessions with an exercise newest first', () => {
    const older = session({ startedAt: '2026-10-01T10:00:00.000Z' })
    const newer = session({ startedAt: '2026-10-05T10:00:00.000Z' })
    expect(sessionsWithExercise(data({ sessions: [older, newer] }), 'lib-pull-up')).toEqual([newer, older])
  })

  it('makes blank exercises with unique ids and no generator tags', () => {
    const a = blankExercise()
    expect(a).toMatchObject({ custom: true, pattern: null, equipment: [] })
    expect(blankExercise().id).not.toBe(a.id)
  })
})

describe('calendar scheduling', () => {
  const today = '2026-10-09' // a Friday
  const monday = '2026-10-12'

  it('computes Monday-first weekdays', () => {
    expect(weekdayOf('2026-10-12')).toBe(0) // Monday
    expect(weekdayOf('2026-10-09')).toBe(4) // Friday
    expect(weekdayOf('2026-10-11')).toBe(6) // Sunday
  })

  it('repeats a plan on its weekdays from today on, not in the past', () => {
    const p = plan({ weekdays: [0] })
    const d = data({ plans: [p] })
    expect(scheduledPlan(d, monday, today)).toBe(p)
    expect(scheduledPlan(d, '2026-10-05', today)).toBeNull() // past Monday
  })

  it('lets one day be skipped or swapped without changing the repeat', () => {
    const a = plan({ weekdays: [0] })
    const b = plan()
    const d = data({ plans: [a, b] })
    setDayPlan(d, monday, null, today)
    expect(scheduledPlan(d, monday, today)).toBeNull()
    setDayPlan(d, monday, b.id, today)
    expect(scheduledPlan(d, monday, today)).toBe(b)
    setDayPlan(d, monday, a.id, today) // back to what the repeat gives → no one-off left
    expect(d.schedule).toEqual({})
    expect(scheduledPlan(d, '2026-10-19', today)).toBe(a)
  })

  it('keeps one plan per weekday', () => {
    const a = plan({ weekdays: [0, 2] })
    const b = plan()
    const d = data({ plans: [a, b] })
    toggleWeekday(d, b.id, 2)
    expect(a.weekdays).toEqual([0])
    expect(b.weekdays).toEqual([2])
    toggleWeekday(d, b.id, 2)
    expect(b.weekdays).toEqual([])
    expect(repeatingPlan(d, '2026-10-14')).toBeNull()
  })

  it('deleting a plan clears its upcoming days, keeps its name on past days, and keeps skipped days', () => {
    const a = plan({ name: 'Push A' })
    const d = data({ plans: [a], schedule: { '2026-10-08': a.id, [today]: a.id, '2026-10-10': a.id, '2026-10-12': null } })
    deletePlan(d, a.id, today)
    expect(d.plans).toEqual([])
    expect(d.schedule).toEqual({ '2026-10-12': null })
    expect(d.pastPlanNames).toEqual({ '2026-10-08': 'Push A' })
  })

  it('choosing a plan for a past day whose plan was deleted replaces the kept name', () => {
    const b = plan()
    const d = data({ plans: [b], pastPlanNames: { '2026-10-08': 'Push A' } })
    setDayPlan(d, '2026-10-08', b.id, today)
    expect(d.pastPlanNames).toEqual({})
    expect(d.schedule).toEqual({ '2026-10-08': b.id })
  })

  it('never pins over a past day whose plan was deleted', () => {
    const a = plan({ weekdays: [3] })
    const d = data({ plans: [a], pinnedThrough: '2026-10-07', pastPlanNames: { '2026-10-08': 'Push A' } })
    pinPastDays(d, today)
    expect(d.schedule).toEqual({})
  })

  it('pins each past day to the plan that repeated on it, so changing the repeat later leaves it alone', () => {
    const a = plan({ weekdays: [3] }) // Thursdays
    const b = plan()
    const d = data({ plans: [a, b], pinnedThrough: '2026-10-07' })
    pinPastDays(d, today)
    expect(d.schedule).toEqual({ '2026-10-08': a.id })
    expect(d.pinnedThrough).toBe('2026-10-08')
    a.weekdays = []
    b.weekdays = [3]
    expect(scheduledPlan(d, '2026-10-08', today)).toBe(a) // yesterday: still what was planned
    expect(scheduledPlan(d, '2026-10-15', today)).toBe(b) // next Thursday: the new repeat
  })

  it('pins the last 7 days the first time, and never overwrites a day changed on its own', () => {
    const a = plan({ weekdays: [0, 3] }) // Mondays and Thursdays
    const d = data({ plans: [a], schedule: { '2026-10-05': null } }) // Monday 5th skipped
    pinPastDays(d, today)
    expect(d.schedule).toEqual({ '2026-10-05': null, '2026-10-08': a.id }) // not Thursday 1st: 8 days ago
    pinPastDays(d, '2026-10-13') // next opened on Tuesday
    expect(d.schedule).toEqual({ '2026-10-05': null, '2026-10-08': a.id, '2026-10-12': a.id })
  })

  it('keeps a past day’s choice even when it matches the repeat', () => {
    const a = plan({ weekdays: [3] })
    const d = data({ plans: [a] })
    setDayPlan(d, '2026-10-08', a.id, today)
    expect(d.schedule).toEqual({ '2026-10-08': a.id })
  })

  it('fails loudly if the schedule points at a missing plan', () => {
    expect(() => scheduledPlan(data({ schedule: { [today]: 'gone' } }), today, today)).toThrow()
  })

  it('knows when a plan was completed on a day (local time)', () => {
    const p = plan()
    const d = data({ plans: [p], sessions: [session({ planId: p.id, startedAt: new Date('2026-10-09T08:00:00').toISOString() })] })
    expect(planCompletedOn(d, p.id, '2026-10-09')).toBe(true)
    expect(planCompletedOn(d, p.id, '2026-10-08')).toBe(false)
    expect(planCompletedOn(d, 'other', '2026-10-09')).toBe(false)
  })

  it('finds the next planned day after today, within a week', () => {
    const a = plan({ weekdays: [0, 2] }) // Mondays and Wednesdays
    const b = plan()
    const d = data({ plans: [a, b], schedule: { '2026-10-10': b.id, '2026-10-12': null } })
    expect(nextPlannedDay(d, today)).toEqual({ day: '2026-10-10', plan: b }) // a one-off counts
    delete d.schedule['2026-10-10']
    expect(nextPlannedDay(d, today)).toEqual({ day: '2026-10-14', plan: a }) // the skipped Monday doesn't
    a.weekdays = [4] // only Fridays: today is not "next"
    expect(nextPlannedDay(d, today)).toEqual({ day: '2026-10-16', plan: a })
    a.weekdays = []
    expect(nextPlannedDay(d, today)).toBeNull()
  })

  const doneToday = (planId: string) => session({ planId, startedAt: new Date(`${today}T08:00:00`).toISOString() })

  it('doing the next planned workout early moves it to today', () => {
    const a = plan({ weekdays: [0] })
    const d = data({ plans: [a], sessions: [doneToday(a.id)] })
    moveEarlyWorkout(d, today)
    expect(scheduledPlan(d, today, today)).toBe(a)
    expect(scheduledPlan(d, monday, today)).toBeNull()
    expect(scheduledPlan(d, '2026-10-19', today)).toBe(a) // the repeat carries on
  })

  it('an early workout on a day with its own plan keeps that plan and clears the early one’s day', () => {
    const a = plan({ weekdays: [4] }) // today
    const b = plan({ weekdays: [0] })
    const d = data({ plans: [a, b], sessions: [doneToday(a.id), doneToday(b.id)] })
    moveEarlyWorkout(d, today)
    expect(scheduledPlan(d, today, today)).toBe(a)
    expect(scheduledPlan(d, monday, today)).toBeNull()
  })

  it('leaves the calendar alone for today’s own plan, another plan, an empty workout, or a workout dated another day', () => {
    const a = plan({ weekdays: [4] }) // today
    const b = plan({ weekdays: [0] }) // next up
    const c = plan()
    for (const s of [
      doneToday(a.id),
      doneToday(c.id),
      session({ startedAt: new Date(`${today}T08:00:00`).toISOString() }),
      session({ planId: b.id, startedAt: new Date('2026-10-08T08:00:00').toISOString() }),
    ]) {
      const d = data({ plans: [a, b, c], sessions: [s] })
      moveEarlyWorkout(d, today)
      expect(d.schedule).toEqual({})
    }
  })
})

describe('switching weight unit', () => {
  it('converts sets everywhere, and converts back', () => {
    const d = data({
      sessions: [session({ entries: [entry('lib-pull-up', [set(5, 10), set(8, 0)])] })],
      plans: [plan({ entries: [entry('lib-pull-up', [set(5, 20)])] })],
      active: session({ finishedAt: null, entries: [entry('lib-pull-up', [set(5, 2.5)])] }),
    })
    convertUnit(d, 'lb')
    expect(d.unit).toBe('lb')
    expect(d.sessions[0].entries[0].sets.map((s) => s.weight)).toEqual([22, 0])
    expect(d.plans[0].entries[0].sets[0].weight).toBe(44.1)
    expect(d.active!.entries[0].sets[0].weight).toBe(5.5)
    convertUnit(d, 'kg')
    expect(d.sessions[0].entries[0].sets[0].weight).toBe(10)
  })

  it('does nothing when the unit is unchanged', () => {
    const d = data({ sessions: [session({ entries: [entry('lib-pull-up', [set(5, 10)])] })] })
    convertUnit(d, 'kg')
    expect(d.sessions[0].entries[0].sets[0].weight).toBe(10)
  })
})

describe('beep volume setting', () => {
  it('gives v10 data the default volume', () => {
    const v10 = { ...data(), version: 10, beepVolume: undefined }
    expect(parseData(JSON.stringify(v10)).beepVolume).toBe(0.7)
  })
})

describe('v11 → v12', () => {
  it('turns the generated flag into the day type, read from the plan name', () => {
    const v11 = {
      ...data(),
      version: 11,
      plans: [
        { ...plan({ name: 'Full Body · Strength' }), dayType: undefined, generated: true },
        { ...plan({ name: 'Lower Body · Endurance' }), dayType: undefined, generated: true },
        { ...plan({ name: 'My plan' }), dayType: undefined, generated: false },
      ],
    }
    const d = parseData(JSON.stringify(v11))
    expect(d.plans.map((p) => p.dayType)).toEqual(['strength', 'endurance', null])
    expect(d.plans.every((p) => !('generated' in p))).toBe(true)
  })
})

describe('v16 → v17', () => {
  it('gives every exercise an empty swap trail', () => {
    const strip = (e: ReturnType<typeof entry>) => {
      const { swappedFrom: _, ...rest } = e
      return rest
    }
    const v16 = { ...data(), version: 16, plans: [{ ...plan(), entries: [strip(entry('lib-pull-up'))] }], sessions: [{ ...session(), entries: [strip(entry('lib-pull-up'))] }] }
    const d = parseData(JSON.stringify(v16))
    expect(d.plans[0].entries[0].swappedFrom).toEqual([])
    expect(d.sessions[0].entries[0].swappedFrom).toEqual([])
  })
})

describe('v23 → v24', () => {
  it('keeps everything as it was: accessories are new', () => {
    const v23 = { ...data(), version: 23, sessions: [session()], plans: [plan()] }
    const d = parseData(JSON.stringify(v23))
    expect(d).toEqual({ ...v23, version: 24 })
  })
})

describe('v22 → v23', () => {
  it('splits "Weights / kettlebell" into the gym equipment, for you and your own exercises', () => {
    const custom = (equipment: string[]) => ({ ...blankExercise(), id: `c-${equipment.join()}`, name: 'Mine', equipment })
    const v22 = {
      ...data(),
      version: 22,
      equipment: ['bar', 'weights'],
      customExercises: [custom(['weights']), custom(['rings', 'weights']), custom(['bar']), custom([])],
    }
    const d = parseData(JSON.stringify(v22))
    const gym = ['barbell', 'dumbbells', 'bench', 'cable', 'machines', 'kettlebell']
    expect(d.version).toBe(24)
    expect(d.equipment).toEqual(['bar', ...gym])
    expect(d.customExercises.map((e) => e.equipment)).toEqual([gym, ['rings', ...gym], ['bar'], []])
  })

  it('refuses the old equipment in current data', () => {
    expect(() => parseData(JSON.stringify({ ...data(), equipment: ['weights'] }))).toThrow()
  })
})

describe('v21 → v22', () => {
  it('moves section labels out of notes into their own field, and keeps the notes you wrote', () => {
    const old = (notes: string) => {
      const { section: _, ...rest } = entry('lib-push-up', [set(8)], { notes })
      return rest
    }
    const entries = ['Warm-up', 'Skill', 'Ramp-up', 'Core', 'Stretch', ' Core ', 'easy', 'Core day felt good', ''].map(old)
    const v21 = {
      ...data(),
      version: 21,
      plans: [{ ...plan(), entries }],
      sessions: [{ ...session(), entries }],
      active: { ...session({ finishedAt: null }), entries },
    }
    const d = parseData(JSON.stringify(v21))
    expect(d.version).toBe(24)
    for (const workout of [d.plans[0], d.sessions[0], d.active!]) {
      expect(workout.entries.map((e) => [e.section, e.notes])).toEqual([
        ['warmup', ''],
        ['skill', ''],
        ['rampUp', ''],
        ['core', ''],
        ['stretch', ''],
        ['core', ''],
        [null, 'easy'],
        [null, 'Core day felt good'],
        [null, ''],
      ])
    }
  })
})

describe('v15 → v16', () => {
  it('marks every existing workout as not a deload', () => {
    const strip = (s: ReturnType<typeof session>) => {
      const { deload: _, ...rest } = s
      return rest
    }
    const v15 = { ...data(), version: 15, sessions: [strip(session())], active: strip(session({ finishedAt: null })) }
    const d = parseData(JSON.stringify(v15))
    expect(d.sessions[0].deload).toBe(false)
    expect(d.active?.deload).toBe(false)
  })
})

describe('v20 → v21', () => {
  it('has no deleted plans kept on past days', () => {
    const { pastPlanNames: _, ...v20 } = { ...data(), version: 20 }
    expect(parseData(JSON.stringify(v20)).pastPlanNames).toEqual({})
  })
})

describe('v19 → v20', () => {
  it('has not pinned any past days yet', () => {
    const { pinnedThrough: _, pastPlanNames: _p, ...v19 } = { ...data(), version: 19 }
    expect(parseData(JSON.stringify(v19)).pinnedThrough).toBeNull()
  })
})

describe('v14 → v15', () => {
  it('adds an empty starting test', () => {
    const { fitnessTest: _, ...v14 } = { ...data(), version: 14 }
    expect(parseData(JSON.stringify(v14)).fitnessTest).toBeNull()
  })
})

describe('v13 → v14', () => {
  it('adds the programme start date, unset until the programme is next saved', () => {
    const { programmeStart: _, fitnessTest: _t, ...v13 } = { ...data(), version: 13 }
    const d = parseData(JSON.stringify(v13))
    expect(d.version).toBe(24)
    expect(d.programmeStart).toBeNull()
  })
})

describe('v12 → v13', () => {
  it('drops the removed bodyweight log and keeps everything else', () => {
    const v12 = { ...data(), version: 12, bodyweight: [{ date: '2026-10-08', weight: 70 }], sessions: [session()] }
    const d = parseData(JSON.stringify(v12))
    expect(d.version).toBe(24)
    expect('bodyweight' in d).toBe(false)
    expect(d.sessions).toHaveLength(1)
  })
})
