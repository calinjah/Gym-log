import { DEFAULT_REST, newId } from './store'
import { testLevels } from './fitnessTest'
import { countsEachSide, HEAVIEST_LIFT, isLoaded, MAX_LEVEL, needsBench } from './library'
import type { Accessory, DayType, Equipment, Exercise, ExerciseEntry, FitnessTest, Level, Pattern, Plan, Section, Session } from './types'

export type { DayType }

/**
 * Rules-based weekly programme generator. Each day trains the whole body (or upper/lower on
 * 4-day weeks) with a different emphasis, so one week covers strength, muscle mass and muscle
 * endurance (daily undulating periodisation). Every session: warm-up for the joints the session
 * loads → (strength days) skill block → main work in push/pull pairs or a circuit → core finisher →
 * stretches for the muscles worked. Main work follows weekly volume targets per muscle group, within
 * the time limit.
 */

export type Focus = 'full' | 'upper' | 'lower'
/**
 * `frequency`: sessions a week that train each of this day's muscle groups (spreads the weekly volume).
 * `minimal`: which workout of the minimal style this is (A or B), or null for a full session.
 */
export type DaySpec = { type: DayType; focus: Focus; frequency: number; minimal: 'A' | 'B' | null }

/** Full sessions sized to the time limit, or the minimal style: three exercises a session. */
export type Style = 'full' | 'minimal'

/**
 * What the main work is made of: bodyweight exercises, gym lifts (barbell, dumbbells, cables,
 * machines), or the best of both for each movement. Warm-ups, core and stretches are the same for all.
 */
export type TrainingType = 'calisthenics' | 'gym' | 'mixed'

export type GeneratorSettings = {
  exercises: Exercise[]
  equipment: Equipment[]
  level: Level // used for movements with no recent history
  minutes: number
  sessions: Session[] // finished workouts: difficulty and weights come from these
  now: number // epoch ms, for the history window
  test: FitnessTest | null // starting test: sets levels until you log workouts after it
  preferRings: boolean // pick ring exercises when one is as close to your level as any other
  trainingType: TrainingType
}

export type GeneratedDay = { spec: DaySpec; plan: Plan }

/** Which sessions make up the week, by number of training days. */
export function splitFor(days: number): DaySpec[] {
  if (days === 2) return [{ type: 'strength', focus: 'full', frequency: 2, minimal: null }, { type: 'muscle', focus: 'full', frequency: 2, minimal: null }]
  if (days === 3) {
    return [
      { type: 'strength', focus: 'full', frequency: 3, minimal: null },
      { type: 'muscle', focus: 'full', frequency: 3, minimal: null },
      { type: 'endurance', focus: 'full', frequency: 3, minimal: null },
    ]
  }
  if (days === 4) {
    return [
      { type: 'strength', focus: 'upper', frequency: 2, minimal: null },
      { type: 'strength', focus: 'lower', frequency: 2, minimal: null },
      { type: 'muscle', focus: 'upper', frequency: 2, minimal: null },
      { type: 'endurance', focus: 'lower', frequency: 2, minimal: null },
    ]
  }
  throw new Error(`A programme has 2 to 4 training days, not ${days}`)
}

type MainPattern = 'squat' | 'lunge' | 'hinge' | 'hpush' | 'vpush' | 'hpull' | 'vpull'

/** Muscle groups that weekly volume is counted for. */
type Group = 'push' | 'pull' | 'legs' | 'hips'
const GROUP: Record<MainPattern, Group> = {
  hpush: 'push',
  vpush: 'push',
  hpull: 'pull',
  vpull: 'pull',
  squat: 'legs',
  lunge: 'legs',
  hinge: 'hips',
}

/** Hard sets per muscle group per week: the middle of the 10–20 range research supports for growth. */
const WEEKLY_SETS = 14
/** Fewest sets per exercise when a session is short of time; below this, exercises are dropped instead. */
const MIN_SETS = 3
/** Shorter sessions get one core exercise, leaving time for the main work. */
const FULL_CORE_MINUTES = 60

/** Main-work patterns in priority order; pairs read push+pull (or quads+hips) so they superset well. */
const MAIN: Record<DayType, Record<Focus, MainPattern[]>> = {
  strength: {
    // Chest press before overhead press: it trains the chest and the front shoulders, an overhead press only the
    // shoulders, and 3-day weeks fit one push on this day (user's choice, after Mondays had no chest work).
    full: ['vpull', 'hpush', 'squat', 'hinge', 'hpull', 'vpush', 'lunge'],
    upper: ['vpull', 'vpush', 'hpull', 'hpush', 'vpull', 'vpush'],
    lower: ['squat', 'hinge', 'lunge', 'hinge', 'squat', 'lunge'],
  },
  muscle: {
    full: ['vpull', 'hpush', 'hpull', 'vpush', 'squat', 'hinge', 'lunge'],
    upper: ['vpull', 'hpush', 'hpull', 'vpush', 'vpull', 'hpush'],
    lower: ['squat', 'hinge', 'lunge', 'hinge', 'squat', 'lunge'],
  },
  endurance: {
    full: ['squat', 'hpush', 'hpull', 'lunge', 'vpush', 'vpull', 'hinge'],
    upper: ['hpush', 'hpull', 'vpush', 'vpull', 'hpush', 'hpull'],
    lower: ['squat', 'lunge', 'hinge', 'squat', 'lunge', 'hinge'],
  },
}

/** Sets, reps (or hold seconds) and rest after each pair/round, per day type. */
const SCHEME: Record<DayType, { sets: number; reps: number; hold: number; rest: number; format: 'pairs' | 'circuit' }> = {
  strength: { sets: 4, reps: 5, hold: 15, rest: 150, format: 'pairs' }, // heavy sets need 2–3 min to recover
  muscle: { sets: 3, reps: 10, hold: 30, rest: 90, format: 'pairs' },
  endurance: { sets: 3, reps: 15, hold: 45, rest: 60, format: 'circuit' },
}

/** How hard each set should be, by day type: a trainer's effort target (reps in reserve). */
export const EFFORT: Record<DayType, string> = {
  strength: 'Effort: stop each set with 2–3 good reps left in the tank.',
  muscle: 'Effort: take each set close to failure, stopping 1–2 reps short.',
  endurance: 'Effort: keep a steady pace and stop 1–2 reps short of failure.',
}

const BASE_LEVEL: Record<Level, number> = { beginner: 2, intermediate: 3, advanced: 4 }
const HISTORY_DAYS = 56

/**
 * Bodyweight difficulty step you can handle for ~6–12 reps, per movement, from the last 8 weeks (and only since
 * the starting test, so a new test takes over until you train again): an exercise
 * done for 12+ reps (30+ s holds, or 6+ reps with added weight) counts a step above its own
 * difficulty, 6–11 reps (15–29 s) at it, fewer one below. The best result per movement wins.
 */
export function historyLevels(settings: GeneratorSettings): Partial<Record<Pattern, number>> {
  const byId = new Map(settings.exercises.map((e) => [e.id, e]))
  const since = Math.max(settings.now - HISTORY_DAYS * 86_400_000, settings.test ? Date.parse(settings.test.takenAt) : -Infinity)
  const levels: Partial<Record<Pattern, number>> = {}
  for (const session of settings.sessions) {
    if (Date.parse(session.startedAt) < since) continue
    for (const entry of session.entries) {
      const exercise = byId.get(entry.exerciseId)
      if (!exercise?.pattern || exercise.pattern === 'warmup' || exercise.pattern === 'stretch' || entry.sets.length === 0) continue
      if (isLoaded(exercise)) continue // the weight, not the exercise, says how strong you are
      const best = Math.max(...entry.sets.map((s) => s.reps))
      const [good, ok] = exercise.measure === 'seconds' ? [30, 15] : [12, 6]
      const weighted = entry.sets.some((s) => s.weight > 0 && s.reps >= 6)
      const level = clampLevel(exercise.level + (best >= good || weighted ? 1 : best >= ok ? 0 : -1))
      levels[exercise.pattern] = Math.max(levels[exercise.pattern] ?? 0, level)
    }
  }
  return levels
}

/** The weight last used for an exercise, so plans start from it; 0 if never weighted. */
function lastWeight(sessions: Session[], exerciseId: string): number {
  const latest = sessions
    .filter((s) => s.entries.some((e) => e.exerciseId === exerciseId))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]
  if (!latest) return 0
  return Math.max(0, ...latest.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets.map((s) => s.weight)))
}

/** Harder variations for strength, easier ones for high-rep endurance work. */
const LEVEL_OFFSET: Record<DayType, number> = { strength: 1, muscle: 0, endurance: -1 }

/** Movements a session trains; warm-ups and stretches are chosen to match them. */
type Trained = Exclude<Pattern, 'warmup' | 'stretch'>

/** Movements with warm-ups of their own: core and accessories need none. */
type Warmed = Exclude<Trained, 'core' | Accessory>

/** Warm-ups that prepare each working movement, most useful first. */
export const WARMUP_FOR: Record<Warmed, string[]> = {
  skill: ['lib-wrist-circles', 'lib-band-dislocate', 'lib-scapular-push-up', 'lib-arm-circles'],
  vpull: ['lib-scapular-pull-up', 'lib-active-hang', 'lib-band-face-pull', 'lib-band-pull-apart'],
  hpull: ['lib-band-pull-apart', 'lib-band-face-pull', 'lib-scapular-pull-up'],
  vpush: ['lib-band-dislocate', 'lib-band-external-rotation', 'lib-arm-circles', 'lib-scapular-push-up'],
  hpush: ['lib-scapular-push-up', 'lib-wrist-circles', 'lib-band-external-rotation', 'lib-arm-circles'],
  squat: ['lib-banded-squat', 'lib-ankle-rock', 'lib-hip-circle'],
  lunge: ['lib-leg-swing', 'lib-hip-circle', 'lib-banded-squat'],
  hinge: ['lib-banded-glute-bridge', 'lib-cat-cow', 'lib-leg-swing'],
}
const WARMUP_SIZE = 5
const WARMUP_REST = 30

/** Stretches for the muscles each movement works, most useful first. */
export const STRETCH_FOR: Record<Trained, string[]> = {
  skill: ['lib-wrist-flexor-stretch', 'lib-cross-body-shoulder-stretch'],
  vpull: ['lib-lat-stretch', 'lib-biceps-wall-stretch', 'lib-child-s-pose'],
  hpull: ['lib-biceps-wall-stretch', 'lib-cross-body-shoulder-stretch', 'lib-lat-stretch'],
  vpush: ['lib-overhead-triceps-stretch', 'lib-cross-body-shoulder-stretch', 'lib-chest-stretch'],
  hpush: ['lib-chest-stretch', 'lib-overhead-triceps-stretch', 'lib-wrist-flexor-stretch'],
  squat: ['lib-standing-quad-stretch', 'lib-calf-stretch', 'lib-pigeon-stretch'],
  lunge: ['lib-kneeling-hip-flexor-stretch', 'lib-standing-quad-stretch', 'lib-pigeon-stretch'],
  hinge: ['lib-seated-hamstring-stretch', 'lib-pigeon-stretch', 'lib-child-s-pose'],
  core: ['lib-cobra-stretch'],
  sideDelt: ['lib-cross-body-shoulder-stretch'],
  calves: ['lib-calf-stretch'],
}
const STRETCH_SIZE = 4

/**
 * Accessories, in 60-minute sessions only: direct work for the small muscles the main lifts barely train
 * (side shoulders, calves; user's choice). Arms and rear shoulders get plenty from pulls and pushes.
 */
const ACCESSORY_FOR: Record<Focus, Accessory[]> = { full: ['sideDelt', 'calves'], upper: ['sideDelt'], lower: ['calves'] }
const ACCESSORY_PATTERNS = new Set<Pattern>(ACCESSORY_FOR.full)
const ACCESSORY_SETS = 3
const ACCESSORY_REPS = 12
const ACCESSORY_REST = 60
const ACCESSORY_MINUTES = 60
const STRETCH_HOLD = 30
const STRETCH_REST = 30

const SECONDS_PER_REP = 3
const CIRCUIT_SIZE = 3 // endurance work is split into short circuits (tri-sets) so rest comes every few minutes
/** Slow eccentric drills: tiring strength builders, never circuit work or ramp-ups. */
const SLOW_NEGATIVES = new Set(['lib-negative-dip', 'lib-negative-pull-up'])
/** Endurance reps for bodyweight vertical pulls: 15 pull-ups a round is unrealistic for most people. */
const ENDURANCE_PULL_REPS = 8
const SETUP_SECONDS = 30 // moving to and setting up each exercise
/** Time set aside for the warm-up before main work is sized: it is chosen afterwards, to match it. */
const WARMUP_SECONDS = WARMUP_SIZE * (amountForWarmup('reps') * SECONDS_PER_REP + SETUP_SECONDS) + WARMUP_REST
const STRETCH_SECONDS = STRETCH_SIZE * (STRETCH_HOLD + SETUP_SECONDS) + STRETCH_REST

/** Strength days: one set of an easier variation of each exercise in the first superset, right before it. */
const RAMP_UP_REST = 60
const RAMP_UP_SECONDS = 2 * (SCHEME.strength.reps * SECONDS_PER_REP + SETUP_SECONDS) + RAMP_UP_REST

type Block = { items: { exercise: Exercise; amount: number }[]; sets: number; rest: number; section: Section | null }

const clampLevel = (n: number) => Math.min(MAX_LEVEL, Math.max(1, n))

const chunk = <T,>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size))

/** Seconds of work for one set: holds count their seconds, reps 3 s each; one-side-at-a-time exercises twice. */
const setSeconds = (exercise: Exercise, amount: number) =>
  (exercise.measure === 'seconds' ? amount : amount * SECONDS_PER_REP) * (countsEachSide(exercise) ? 2 : 1)

const workSeconds = (b: Block) => b.items.reduce((s, i) => s + setSeconds(i.exercise, i.amount), 0)
const blockSeconds = (b: Block) => b.sets * (workSeconds(b) + b.rest) + SETUP_SECONDS * b.items.length

function amountForWarmup(measure: Exercise['measure']): number {
  return measure === 'seconds' ? 30 : 12
}

/** Reps or hold seconds for an exercise in a given role on a given day type. */
export function amountFor(exercise: Exercise, type: DayType): number {
  const pattern = exercise.pattern
  if (pattern === 'warmup') return amountForWarmup(exercise.measure)
  if (pattern === 'stretch') return STRETCH_HOLD
  if (pattern === 'skill') return exercise.measure === 'seconds' ? 10 : 3
  if (pattern === 'core') return exercise.measure === 'seconds' ? (type === 'endurance' ? 40 : 30) : type === 'endurance' ? 15 : 12
  if (pattern !== null && ACCESSORY_PATTERNS.has(pattern)) return ACCESSORY_REPS
  const scheme = SCHEME[type]
  if (exercise.measure === 'seconds') return scheme.hold
  return type === 'endurance' && pattern === 'vpull' && !isLoaded(exercise) ? ENDURANCE_PULL_REPS : scheme.reps
}

export function isAvailable(exercise: Exercise, equipment: Equipment[]): boolean {
  const has = exercise.equipment.length === 0 || exercise.equipment.some((e) => equipment.includes(e))
  return has && (!needsBench(exercise) || equipment.includes('bench'))
}

const MAIN_PATTERNS = new Set<Pattern>(['squat', 'lunge', 'hinge', 'hpush', 'vpush', 'hpull', 'vpull'])

/** Whether the training type allows an exercise: it decides the main work, accessories and skills, not warm-ups, core or stretches. */
function fitsType(exercise: Exercise, type: TrainingType): boolean {
  if (type === 'mixed' || exercise.pattern === null) return true
  if (exercise.pattern === 'skill') return type === 'calisthenics'
  if (!MAIN_PATTERNS.has(exercise.pattern) && !ACCESSORY_PATTERNS.has(exercise.pattern)) return true
  return isLoaded(exercise) === (type === 'gym')
}

/** The generator may use the exercise: you have its equipment and it fits the training type. */
const usable = (settings: GeneratorSettings, exercise: Exercise) =>
  isAvailable(exercise, settings.equipment) && fitsType(exercise, settings.trainingType)

/** How far an exercise is from the target difficulty. Gym lifts top out at the main barbell lifts: past them, weight does the work. */
const distance = (exercise: Exercise, target: number) =>
  Math.abs(exercise.level - (isLoaded(exercise) ? Math.min(target, HEAVIEST_LIFT) : target))

/**
 * Best exercise for a pattern: closest to the target difficulty, preferring ones not already used
 * this week; a little randomness breaks ties so regenerating gives variety.
 */
function pick(
  settings: GeneratorSettings,
  pattern: Pattern,
  target: number,
  dayIds: Set<string>,
  weekIds: Set<string>,
  random: () => number,
  avoidMeasure?: Exercise['measure'],
  circuit = false,
): Exercise | null {
  const options = settings.exercises
    .filter((e) => e.pattern === pattern && usable(settings, e) && !dayIds.has(e.id))
    .filter((e) => !(circuit && SLOW_NEGATIVES.has(e.id)))
  // Prefer rings: only ring exercises, if one is as close to the target difficulty as anything available.
  const closest = Math.min(...options.map((e) => distance(e, target)))
  const rings = options.filter((e) => e.equipment.includes('rings') && distance(e, target) === closest)
  const scored = (settings.preferRings && rings.length > 0 ? rings : options)
    .map((e) => ({
      e,
      score: distance(e, target) * 2 + (weekIds.has(e.id) ? 1 : 0) + (e.measure === avoidMeasure ? 3 : 0) + random() * 0.9,
    }))
    .sort((a, b) => a.score - b.score)
  return scored[0]?.e ?? null
}

/** The hardest exercise for the same movement that is easier than `main` (random among ties), for a ramp-up set. */
function easierThan(settings: GeneratorSettings, main: Exercise, dayIds: Set<string>, random: () => number): Exercise | null {
  const options = settings.exercises.filter(
    (e) => e.pattern === main.pattern && e.level < main.level && usable(settings, e) && !dayIds.has(e.id) && !SLOW_NEGATIVES.has(e.id),
  )
  if (options.length === 0) return null
  const top = Math.max(...options.map((e) => e.level))
  const best = options.filter((e) => e.level === top)
  return best[Math.floor(random() * best.length)]
}

function toEntries(blocks: Block[], sessions: Session[]): ExerciseEntry[] {
  return blocks.flatMap((b) =>
    b.items.map((item, i) => ({
      exerciseId: item.exercise.id,
      sets: Array.from({ length: b.sets }, () => ({ reps: item.amount, weight: lastWeight(sessions, item.exercise.id), done: false })),
      section: b.section,
      notes: '',
      rest: b.rest,
      supersetWithPrevious: i > 0,
      swappedFrom: [],
    })),
  )
}

const DAY_NAMES: Record<DayType, string> = { strength: 'Strength', muscle: 'Muscle', endurance: 'Endurance' }
const FOCUS_NAMES: Record<Focus, string> = { full: 'Full Body', upper: 'Upper Body', lower: 'Lower Body' }

/** Your level for a movement: from recent history, else the starting test, else the level setting (skills a step lower). */
function levelsFor(settings: GeneratorSettings, byId: Map<string, Exercise>): (pattern: Pattern) => number {
  const fromHistory = historyLevels(settings)
  const fromTest = testLevels(settings.test, byId)
  const base = BASE_LEVEL[settings.level]
  return (pattern) => fromHistory[pattern] ?? fromTest[pattern] ?? (pattern === 'skill' ? base - 1 : base)
}

/** Hard sets per muscle group in the main work of the given plans. */
function groupSets(plans: Plan[], byId: Map<string, Exercise>): Partial<Record<Group, number>> {
  const sets: Partial<Record<Group, number>> = {}
  for (const plan of plans) for (const entry of plan.entries) {
    const pattern = byId.get(entry.exerciseId)?.pattern
    if (entry.section !== null || !pattern || !(pattern in GROUP)) continue
    const group = GROUP[pattern as MainPattern]
    sets[group] = (sets[group] ?? 0) + entry.sets.length
  }
  return sets
}

/**
 * One session for a day spec. `weekIds` are exercises already used on other days (avoided where
 * possible); `otherDays` are the week's other sessions, so time cuts fall on the groups with most sets.
 */
export function generateDay(settings: GeneratorSettings, spec: DaySpec, weekIds: Set<string>, otherDays: Plan[], random: () => number): Plan {
  if (spec.minimal) return generateMinimalDay(settings, spec.minimal, weekIds, random)
  const byId = new Map(settings.exercises.map((e) => [e.id, e]))
  const dayIds = new Set<string>()
  const take = (e: Exercise) => {
    dayIds.add(e.id)
    return { exercise: e, amount: amountFor(e, spec.type) }
  }
  const levelFor = levelsFor(settings, byId)

  // Skill practice while fresh, on strength days only.
  const skill = spec.type === 'strength' ? pick(settings, 'skill', clampLevel(levelFor('skill')), dayIds, weekIds, random) : null
  const skillBlock: Block | null = skill && { items: [take(skill)], sets: 3, rest: 120, section: 'skill' }

  // Core finisher: one exercise on strength days and short sessions, otherwise a pair mixing reps and a hold.
  const coreItems: Block['items'] = []
  for (let i = 0; i < (spec.type === 'strength' || settings.minutes < FULL_CORE_MINUTES ? 1 : 2); i++) {
    const core = pick(settings, 'core', clampLevel(levelFor('core')), dayIds, weekIds, random, coreItems[0]?.exercise.measure)
    if (core) coreItems.push(take(core))
  }
  const core: Block = { items: coreItems, sets: 3, rest: 45, section: 'core' }

  // Main work: each muscle group's share of its weekly sets, within the time limit (sessions can end early).
  const scheme = SCHEME[spec.type]
  const fixed = [skillBlock, core].filter((b): b is Block => !!b && b.items.length > 0)
  const rampUpSeconds = spec.type === 'strength' ? RAMP_UP_SECONDS : 0
  const budget = settings.minutes * 60 - WARMUP_SECONDS - STRETCH_SECONDS - rampUpSeconds - fixed.reduce((s, b) => s + blockSeconds(b), 0)
  let sets = scheme.sets
  const perGroup = Math.max(1, Math.round(WEEKLY_SETS / spec.frequency / scheme.sets))
  const groupCount: Partial<Record<Group, number>> = {}
  const mainBlocks = (items: Block['items']): Block[] =>
    scheme.format === 'circuit'
      ? chunk(items, CIRCUIT_SIZE).map((c) => ({ items: c, sets, rest: scheme.rest, section: null }))
      : chunk(items, 2).map((pair) => ({ items: pair, sets, rest: scheme.rest, section: null }))
  const mainSeconds = (items: Block['items']) => mainBlocks(items).reduce((s, b) => s + blockSeconds(b), 0)
  const mainItems: (Block['items'][number] & { rank: number })[] = []
  // Two passes over the patterns, so a group can get a second, different exercise.
  const patterns = [...MAIN[spec.type][spec.focus], ...MAIN[spec.type][spec.focus]]
  for (const pattern of patterns) {
    const group = GROUP[pattern]
    if ((groupCount[group] ?? 0) === perGroup) continue
    const target = clampLevel(levelFor(pattern) + LEVEL_OFFSET[spec.type])
    const exercise = pick(settings, pattern, target, dayIds, weekIds, random, undefined, scheme.format === 'circuit')
    if (!exercise) continue
    groupCount[group] = (groupCount[group] ?? 0) + 1
    mainItems.push({ ...take(exercise), rank: groupCount[group] })
  }
  if (mainItems.length === 0) throw new Error('No exercises match your equipment for this session')
  // Each group's first exercise, then each group's second…; if time is short, first do fewer sets of
  // everything, then drop exercises, so every group loses volume evenly over the week.
  mainItems.sort((a, b) => a.rank - b.rank)
  while (sets > MIN_SETS && mainSeconds(mainItems) > budget) sets -= 1
  // Exercises are dropped from the group with the most sets this week, counting the other days. Ties drop a pull
  // first (a tight 45-minute day keeps its legs and loses its pull: user's choice), then the last one.
  const weekSets = groupSets(otherDays, byId)
  const dropOne = () => {
    const total = (i: (typeof mainItems)[number]) => {
      const group = GROUP[i.exercise.pattern as MainPattern]
      return (weekSets[group] ?? 0) + sets * mainItems.filter((m) => GROUP[m.exercise.pattern as MainPattern] === group).length
    }
    let drop = mainItems.length - 1
    const isPull = (i: (typeof mainItems)[number]) => GROUP[i.exercise.pattern as MainPattern] === 'pull'
    for (let k = mainItems.length - 2; k >= 0; k--) {
      const [a, b] = [total(mainItems[k]), total(mainItems[drop])]
      if (a > b || (a === b && isPull(mainItems[k]) && !isPull(mainItems[drop]))) drop = k
    }
    mainItems.splice(drop, 1)
  }
  while (mainItems.length > 2 && mainSeconds(mainItems) > budget) dropOne()

  // Accessories (60-minute sessions): one exercise for each small muscle this session's focus covers.
  const accessoryItems: Block['items'] =
    settings.minutes >= ACCESSORY_MINUTES
      ? ACCESSORY_FOR[spec.focus].flatMap((muscle) => pick(settings, muscle, clampLevel(levelFor(muscle)), dayIds, weekIds, random) ?? []).map(take)
      : []

  // Warm-up, ramp-up and stretches are chosen for the main work, then the whole session is checked against
  // the time limit: one-side-at-a-time picks can make them longer than the time set aside for them. Over
  // the limit, it does fewer stretches (down to one), then drops accessories, then main exercises.
  const mainIds = new Set(dayIds)
  let stretchCount = STRETCH_SIZE
  const sessionBlocks = (): Block[] => {
    dayIds.clear()
    for (const id of mainIds) dayIds.add(id)
    // Warm-up and stretches: one short circuit each for what this session actually trains, in training order.
    const worked = [...(skill ? [skill] : []), ...[...mainItems, ...accessoryItems, ...coreItems].map((i) => i.exercise)]
      .map((e) => e.pattern)
      .filter((p): p is Trained => p !== null && p in STRETCH_FOR)
    const warmupPatterns = worked.filter((p): p is Warmed => p in WARMUP_FOR)
    const warmupItems = routineFor(WARMUP_FOR, warmupPatterns, WARMUP_SIZE, byId, settings.equipment).map(take)
    const warmup: Block = { items: warmupItems, sets: 1, rest: WARMUP_REST, section: 'warmup' }
    const stretchItems = routineFor(STRETCH_FOR, worked, stretchCount, byId, settings.equipment).map(take)
    const stretches: Block = { items: stretchItems, sets: 1, rest: STRETCH_REST, section: 'stretch' }

    // Ramp-up: an easier variation of each exercise in the first heavy superset, so it starts primed.
    const main = mainBlocks(mainItems)
    const rampUpItems =
      spec.type === 'strength'
        ? main[0].items.flatMap((i) => easierThan(settings, i.exercise, dayIds, random) ?? []).map(take)
        : []
    const rampUp: Block = { items: rampUpItems, sets: 1, rest: RAMP_UP_REST, section: 'rampUp' }
    const accessories: Block = { items: accessoryItems, sets: ACCESSORY_SETS, rest: ACCESSORY_REST, section: 'accessory' }
    return [warmup, ...(skillBlock ? [skillBlock] : []), rampUp, ...main, accessories, core, stretches].filter((b) => b.items.length > 0)
  }
  const overLimit = (blocks: Block[]) => blocks.reduce((s, b) => s + blockSeconds(b), 0) > settings.minutes * 60
  let blocks = sessionBlocks()
  while (overLimit(blocks) && (stretchCount > 1 || accessoryItems.length > 0 || mainItems.length > 2)) {
    if (stretchCount > 1) stretchCount -= 1
    else if (accessoryItems.length > 0) accessoryItems.pop()
    else dropOne()
    blocks = sessionBlocks()
  }

  return {
    id: newId(),
    name: `${FOCUS_NAMES[spec.focus]} · ${DAY_NAMES[spec.type]}`,
    entries: toEntries(blocks, settings.sessions),
    weekdays: [],
    dayType: spec.type,
  }
}

/**
 * Up to `size` warm-ups or stretches for the given working patterns: round by round, each pattern
 * (once, in session order) adds its most useful available exercise not already chosen.
 */
function routineFor<P extends Trained>(
  map: Record<P, string[]>,
  patterns: P[],
  size: number,
  byId: Map<string, Exercise>,
  equipment: Equipment[],
): Exercise[] {
  const unique = [...new Set(patterns)]
  const chosen: Exercise[] = []
  const options = unique.map((p) =>
    map[p].map((id) => {
      const e = byId.get(id)
      if (!e) throw new Error(`Unknown exercise ${id}`)
      return e
    }).filter((e) => isAvailable(e, equipment)),
  )
  while (chosen.length < size) {
    const before = chosen.length
    for (const list of options) {
      const next = list.find((e) => !chosen.includes(e))
      if (next && chosen.length < size) chosen.push(next)
    }
    if (chosen.length === before) break // nothing left to add
  }
  return chosen
}

/**
 * Minimal style: a pull and a push as a superset, then legs. Workout A is vertical (pull-up, dip/pike
 * family) with a squat or lunge; B is horizontal (row, push-up family) with a hip hinge, so A and B
 * together cover the whole body. Muscle-building sets, a short warm-up and stretches, a ramp-up set.
 */
const MINIMAL: Record<'A' | 'B', { pair: MainPattern[]; legs: MainPattern[] }> = {
  A: { pair: ['vpull', 'vpush'], legs: ['lunge', 'squat'] },
  B: { pair: ['hpull', 'hpush'], legs: ['hinge'] },
}
const MINIMAL_ROUTINE_SIZE = 3 // warm-up drills and stretches: scaled down to the shorter session

function generateMinimalDay(settings: GeneratorSettings, workout: 'A' | 'B', weekIds: Set<string>, random: () => number): Plan {
  const type: DayType = 'muscle'
  const byId = new Map(settings.exercises.map((e) => [e.id, e]))
  const dayIds = new Set<string>()
  const take = (e: Exercise) => {
    dayIds.add(e.id)
    return { exercise: e, amount: amountFor(e, type) }
  }
  const levelFor = levelsFor(settings, byId)
  const choose = (pattern: MainPattern) => pick(settings, pattern, clampLevel(levelFor(pattern)), dayIds, weekIds, random)
  const { pair, legs } = MINIMAL[workout]
  const pairItems = pair.flatMap((p) => choose(p) ?? []).map(take)
  const leg = legs.map(choose).find((e) => e !== null)
  const legItems = leg ? [take(leg)] : []
  if (pairItems.length + legItems.length === 0) throw new Error('No exercises match your equipment for this session')

  const worked = [...pairItems, ...legItems].map((i) => i.exercise.pattern).filter((p): p is Warmed => p !== null && p in WARMUP_FOR)
  const scheme = SCHEME[type]
  const all: Block[] = [
    { items: routineFor(WARMUP_FOR, worked, MINIMAL_ROUTINE_SIZE, byId, settings.equipment).map(take), sets: 1, rest: WARMUP_REST, section: 'warmup' },
    { items: pairItems.flatMap((i) => easierThan(settings, i.exercise, dayIds, random) ?? []).map(take), sets: 1, rest: RAMP_UP_REST, section: 'rampUp' },
    { items: pairItems, sets: scheme.sets, rest: scheme.rest, section: null },
    { items: legItems, sets: scheme.sets, rest: scheme.rest, section: null },
    { items: routineFor(STRETCH_FOR, worked, MINIMAL_ROUTINE_SIZE, byId, settings.equipment).map(take), sets: 1, rest: STRETCH_REST, section: 'stretch' },
  ]
  const blocks = all.filter((b) => b.items.length > 0)
  return { id: newId(), name: `Minimal ${workout}`, entries: toEntries(blocks, settings.sessions), weekdays: [], dayType: type }
}

/** Estimated session length in minutes, using the same timing rules as the generator. */
export function estimateMinutes(plan: Plan, exercises: Map<string, Exercise>): number {
  let seconds = 0
  plan.entries.forEach((entry, i) => {
    const exercise = exercises.get(entry.exerciseId)
    if (!exercise) throw new Error(`Unknown exercise ${entry.exerciseId}`)
    const work = entry.sets.reduce((s, set) => s + setSeconds(exercise, set.reps), 0)
    const endsGroup = !plan.entries[i + 1]?.supersetWithPrevious
    seconds += work + SETUP_SECONDS + (endsGroup ? entry.sets.length * (entry.rest ?? DEFAULT_REST) : 0)
  })
  return Math.round(seconds / 60)
}

/** A full week: one session per chosen weekday, varying exercises across days where possible. */
export function generateProgramme(settings: GeneratorSettings, weekdays: number[], random: () => number, style: Style = 'full'): GeneratedDay[] {
  if (style === 'minimal') return minimalProgramme(settings, weekdays, random)
  const specs = splitFor(weekdays.length)
  const weekIds = new Set<string>()
  const done: Plan[] = []
  return specs.map((spec, i) => {
    const plan = generateDay(settings, spec, weekIds, done, random)
    done.push(plan)
    plan.entries.forEach((e) => weekIds.add(e.exerciseId))
    plan.weekdays = [weekdays[i]]
    return { spec, plan }
  })
}

/**
 * The minimal style's week: workouts A and B alternate through your training days (A, B, A for three
 * days), each a weekly-repeating plan on its days.
 */
function minimalProgramme(settings: GeneratorSettings, weekdays: number[], random: () => number): GeneratedDay[] {
  if (weekdays.length < 2 || weekdays.length > 4) throw new Error(`A programme has 2 to 4 training days, not ${weekdays.length}`)
  const weekIds = new Set<string>()
  return (['A', 'B'] as const).map((workout, k) => {
    const days = weekdays.filter((_, i) => i % 2 === k)
    const spec: DaySpec = { type: 'muscle', focus: 'full', frequency: days.length, minimal: workout }
    const plan = generateDay(settings, spec, weekIds, [], random)
    plan.entries.forEach((e) => weekIds.add(e.exerciseId))
    plan.weekdays = days
    return { spec, plan }
  })
}

/**
 * A new session for day `i` of a week. Exercises already in the week, this day's included, are
 * avoided where possible, so the new session differs from the one it replaces.
 */
export function regenerateDay(settings: GeneratorSettings, week: GeneratedDay[], i: number, random: () => number): GeneratedDay {
  const used = new Set(week.flatMap((d) => d.plan.entries.map((e) => e.exerciseId)))
  const others = week.filter((_, j) => j !== i).map((d) => d.plan)
  const plan = generateDay(settings, week[i].spec, used, others, random)
  plan.weekdays = week[i].plan.weekdays
  return { spec: week[i].spec, plan }
}

/**
 * The next exercise to swap in: same pattern, within one difficulty step, available and not already
 * in the session. Repeated taps cycle through all of them (ordered by difficulty, then name).
 */
export function alternative(settings: GeneratorSettings, current: Exercise, dayIds: Set<string>): Exercise | null {
  const options = settings.exercises
    .filter(
      (e) =>
        e.pattern === current.pattern &&
        Math.abs(e.level - current.level) <= 1 &&
        usable(settings, e) &&
        (e.id === current.id || !dayIds.has(e.id)),
    )
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
  if (options.length < 2) return null
  return options[(options.findIndex((e) => e.id === current.id) + 1) % options.length]
}
