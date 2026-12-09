import { describe, expect, it } from 'vitest'
import { endHold, GET_READY_MS, nextSet, setDone, startHold, upNext } from './sets'
import { data, entry, session, set } from './test/fixtures'

const T = 1_000_000
/** A workout with a 30 s plank (rest 60 s) in a superset with push-ups. */
const workout = () =>
  data({
    active: session({
      finishedAt: null,
      entries: [entry('lib-plank', [set(30, 0, false), set(30, 0, false)], { rest: 60 }), entry('lib-push-up', [set(10, 0, false)], { supersetWithPrevious: true, rest: 90 })],
    }),
  })

describe('ticking sets', () => {
  it('rests only after the last exercise of a superset, and unticking stops the rest', () => {
    const d = workout()
    setDone(d, 0, 0, true, T)
    expect(d.restUntil).toBeNull()
    setDone(d, 1, 0, true, T)
    expect(d.restUntil).toBe(T + 90_000)
    setDone(d, 1, 0, false, T)
    expect(d.restUntil).toBeNull()
  })
})

describe('the next set to do', () => {
  const open = set(10, 0, false)
  const ticked = set(10, 0, true)
  const linked = { supersetWithPrevious: true }

  it('in a superset, the next exercise in the group comes next, then back to the first for the next round', () => {
    const entries = [entry('lib-pull-up', [ticked, open]), entry('lib-dip', [open, open], linked)]
    expect(nextSet(entries, 0)).toEqual({ entry: 1, set: 0 })
    const round = [entry('lib-pull-up', [ticked, open]), entry('lib-dip', [ticked, open], linked)]
    expect(nextSet(round, 1)).toEqual({ entry: 0, set: 1 })
  })

  it('skips an exercise of the group that is already finished', () => {
    const entries = [entry('lib-pull-up', [ticked, open]), entry('lib-dip', [ticked], linked), entry('lib-plank', [open, open], linked)]
    expect(nextSet(entries, 2)).toEqual({ entry: 0, set: 1 })
  })

  it('once the group is finished, the first open set of a later exercise comes next', () => {
    const entries = [entry('lib-pull-up', [ticked]), entry('lib-dip', [ticked], linked), entry('lib-plank', [ticked]), entry('lib-push-up', [ticked, open])]
    expect(nextSet(entries, 1)).toEqual({ entry: 3, set: 1 })
  })

  it('an exercise on its own continues with its own next set', () => {
    const entries = [entry('lib-pull-up', [ticked, open]), entry('lib-dip', [open])]
    expect(nextSet(entries, 0)).toEqual({ entry: 0, set: 1 })
  })

  it('is null when nothing is left below, even if a set further up was skipped', () => {
    const entries = [entry('lib-pull-up', [open]), entry('lib-dip', [ticked])]
    expect(nextSet(entries, 1)).toBeNull()
  })
})

describe('up next during a rest', () => {
  const open = set(10, 0, false)
  const ticked = set(10, 0, true)

  it('is the first set still to do, in workout order', () => {
    const entries = [entry('lib-pull-up', [ticked, ticked]), entry('lib-dip', [ticked, open, open])]
    expect(upNext(entries)).toEqual({ entry: 1, set: 1 })
  })

  it('is null once every set is ticked', () => {
    expect(upNext([entry('lib-pull-up', [ticked])])).toBeNull()
  })
})

describe('hold timer', () => {
  it('starts after a get-ready countdown, runs for the target, and stops any rest', () => {
    const d = { ...workout(), restUntil: T + 50_000 }
    startHold(d, 0, 1, T)
    expect(d.hold).toEqual({ entry: 0, set: 1, startsAt: T + GET_READY_MS, endsAt: T + GET_READY_MS + 30_000 })
    expect(d.restUntil).toBeNull()
  })

  it('reaching the target ticks the set as planned (late is fine too)', () => {
    const d = workout()
    startHold(d, 0, 0, T)
    endHold(d, T + GET_READY_MS + 45_000)
    expect(d.hold).toBeNull()
    expect(d.active!.entries[0].sets[0]).toEqual(set(30, 0, true))
  })

  it('stopping early records the whole seconds held', () => {
    const d = workout()
    startHold(d, 0, 0, T)
    endHold(d, T + GET_READY_MS + 21_700)
    expect(d.active!.entries[0].sets[0]).toEqual(set(21, 0, true))
  })

  it('cancelling during get-ready records nothing', () => {
    const d = workout()
    startHold(d, 0, 0, T)
    endHold(d, T + 3000)
    expect(d.hold).toBeNull()
    expect(d.active!.entries[0].sets[0]).toEqual(set(30, 0, false))
  })

  it('a finished hold on the last exercise of a group starts the rest', () => {
    const d = data({ active: session({ finishedAt: null, entries: [entry('lib-plank', [set(30, 0, false)], { rest: 60 })] }) })
    startHold(d, 0, 0, T)
    const end = T + GET_READY_MS + 30_000
    endHold(d, end)
    expect(d.restUntil).toBe(end + 60_000)
  })

  it('needs a running hold to end', () => {
    expect(() => endHold(workout(), T)).toThrow()
  })
})
