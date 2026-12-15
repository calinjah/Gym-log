import { appData, entry, expect, NOW, openApp, planOf, saved, tab, test, TODAY } from './helpers'

const myPlans = [
  planOf('pl', 'Push & Legs', [entry('lib-push-up', [{ reps: 10, done: false }])], [2]),
  planOf('fb', 'Full Body', [entry('lib-push-up', [{ reps: 10, done: false }])], [3]),
]

test.describe('weekly programme generator', () => {
  test('generates a balanced week that fits the time', async ({ page }) => {
    await openApp(page, appData({ plans: myPlans }))
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    await expect(page.locator('.gen-day h3')).toHaveText(['Mon · Full Body · Strength', 'Wed · Full Body · Muscle', 'Fri · Full Body · Endurance'])
    for (const text of await page.locator('.gen-day > p:first-of-type').allTextContents()) {
      const minutes = Number(text.match(/\d+/)![0])
      expect(minutes).toBeLessThanOrEqual(60)
      expect(minutes).toBeGreaterThanOrEqual(40)
    }
    const strength = page.locator('.gen-day').first()
    await expect(strength.locator('.gen-item').first()).toContainText('Warm-up')
    await expect(strength.locator('.gen-item').last()).toContainText('Stretch')
    await expect(strength.locator('.gen-item.skill')).toHaveCount(1)
    await expect(strength).toContainText('Effort: stop each set with 2–3 good reps left in the tank.')
    await expect(strength.locator('.gen-item.ramp-up')).not.toHaveCount(0) // easier set before the first heavy superset
    await expect(page.locator('.gen-day').nth(1).locator('.gen-item.ramp-up')).toHaveCount(0)
    await expect(page.getByText('Every 5th week is a lighter deload week: same exercises, about half the sets.')).toBeVisible()
    await expect(page.locator('.gen-day').nth(1).locator('.gen-item.skill')).toHaveCount(0)
    // 60-minute sessions end with direct work for side shoulders and calves before core.
    await expect(strength.locator('.gen-item.accessories')).not.toHaveCount(0)
    await expect(strength.locator('.gen-item.accessories').first()).toContainText(/Lateral Raise|Calf Raise/)
  })

  test('swapping, regenerating a day, and only allowing 2–4 days', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    const item = page.locator('.gen-day').first().locator('.gen-item').nth(6)
    const before = await item.locator('.gen-name').innerText()
    await item.getByRole('button').click()
    await expect(item.locator('.gen-name')).not.toHaveText(before)

    const secondDay = page.locator('.gen-day').nth(1)
    const dayBefore = await secondDay.locator('.gen-name').allInnerTexts()
    await secondDay.getByRole('button', { name: /^New / }).click()
    await expect.poll(() => secondDay.locator('.gen-name').allInnerTexts()).not.toEqual(dayBefore)

    for (const day of ['Wed', 'Fri']) await page.locator('.chips button', { hasText: day }).first().click()
    await expect(page.getByRole('button', { name: 'Generate again' })).toBeDisabled() // only Monday left
  })

  test('only uses the equipment you have', async ({ page }) => {
    await openApp(page, appData({ equipment: [] }))
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    const names = await page.locator('.gen-name').allInnerTexts()
    expect(names.join(' ')).not.toMatch(/Ring|Pull-up|Band|Dip Bar|Hanging|Parallel Bar/)
  })

  test('saving schedules it alongside your plans and warns about days it takes', async ({ page }) => {
    await openApp(page, appData({ plans: myPlans }))
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    await expect(page.getByText('Push & Legs moves off Wed')).toBeVisible()
    await page.getByRole('button', { name: 'Save programme' }).click()

    let d = await saved(page)
    const summary = (ps: { name: string; weekdays: number[]; dayType: string | null }[]) => ps.map((p) => [p.name, p.weekdays, p.dayType])
    expect(summary(d.plans)).toEqual([
      ['Push & Legs', [], null],
      ['Full Body', [3], null],
      ['Full Body · Strength', [0], 'strength'],
      ['Full Body · Muscle', [2], 'muscle'],
      ['Full Body · Endurance', [4], 'endurance'],
    ])
    await expect(page.locator('.plan .tag')).toHaveCount(3)
    await expect(page.locator('.today-plan')).toContainText('Full Body · Endurance') // today is Friday

    // Regenerating replaces only the generated plans.
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    await expect(page.getByText('replaces your previous generated programme (3 plans)')).toBeVisible()
    await page.getByRole('button', { name: 'Save programme' }).click()
    d = await saved(page)
    expect(d.plans.filter((p: { dayType: string | null }) => p.dayType !== null)).toHaveLength(3)
    expect(d.plans).toHaveLength(5)
  })

  test('saving without the calendar leaves your schedule alone', async ({ page }) => {
    await openApp(page, appData({ plans: myPlans }))
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    await page.getByLabel(/Put on the calendar/).uncheck()
    await page.getByRole('button', { name: 'Save programme' }).click()
    const d = await saved(page)
    expect(d.plans.map((p: { weekdays: number[] }) => p.weekdays)).toEqual([[2], [3], [], [], []])
  })

  test('a generated plan can be started and logged like any other', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    await page.getByRole('button', { name: 'Save programme' }).click()
    await page.locator('.today-plan').getByRole('button', { name: 'Start' }).click()
    await expect(page.locator('.superset-label').first()).toHaveText('A1') // warm-up circuit
    await expect(page.getByText('Effort: keep a steady pace and stop 1–2 reps short of failure.')).toBeVisible() // Friday: endurance
    await page.getByRole('button', { name: 'Finish & save' }).click()
    await page.getByRole('button', { name: 'Yes, save them as done' }).click()
    await expect(page.locator('.today-plan')).toContainText('✓ Completed')
  })

  test('a gym programme: gym lifts, a hint for the first weights, and the plan keeps the weight you lift', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await page.getByLabel('Training type').selectOption('gym')
    await expect(page.getByText('Barbell, dumbbell, cable and machine lifts for the main work')).toBeVisible()
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    await expect(page.locator('.gen-item.skill')).toHaveCount(0)
    await expect(page.locator('.gen-name').filter({ hasText: /Barbell|Dumbbell|Machine|Pulldown|Leg Press|Cable|Deadlift/ })).not.toHaveCount(0)
    await page.getByRole('button', { name: 'Save programme' }).click()
    await page.locator('.today-plan').getByRole('button', { name: 'Start' }).click()

    const lift = page.locator('.entry', { hasText: 'Pick a weight you could lift for these reps with about 2 to spare.' }).first()
    const name = await lift.locator('h3').innerText()
    const card = page.locator('.entry', { has: page.locator('h3', { hasText: name }) })
    await expect(card.locator('th').nth(1)).toHaveText('kg') // the whole weight, not added weight
    const weights = card.getByLabel(/^Set \d+ weight$/)
    for (let i = 0; i < (await weights.count()); i++) await weights.nth(i).fill('20')
    await expect(card).not.toContainText('Pick a weight')
    await page.getByRole('button', { name: 'Finish & save' }).click()
    await page.getByRole('button', { name: 'Yes, save them as done' }).click()
    type Entry = { sets: { weight: number }[] }
    const plans: { entries: Entry[] }[] = (await saved(page)).plans
    const lifted = plans.flatMap((p) => p.entries).filter((e) => e.sets.some((s) => s.weight > 0))
    expect(lifted).toHaveLength(1)
    expect(lifted[0].sets.every((s) => s.weight === 20)).toBe(true)
  })
})

test.describe('minimal style', () => {
  test('two three-exercise workouts alternate through the week, and save as repeating plans', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await page.getByLabel('Programme style').selectOption('minimal')
    await expect(page.getByLabel('Session length')).toHaveCount(0) // minimal sessions are short by design
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    await expect(page.locator('.gen-day h3')).toHaveText(['Mon, Fri · Minimal A', 'Wed · Minimal B'])
    for (const day of await page.locator('.gen-day').all()) {
      await expect(day.locator('.gen-item:not(.warm-up):not(.ramp-up):not(.stretch)')).toHaveCount(3)
      const minutes = Number((await day.locator('p').first().innerText()).match(/\d+/)![0])
      expect(minutes).toBeLessThanOrEqual(35)
    }
    await page.getByRole('button', { name: 'Save programme' }).click()
    const plans = (await saved(page)).plans
    expect(plans.map((p: { name: string; weekdays: number[]; dayType: string }) => [p.name, p.weekdays, p.dayType])).toEqual([
      ['Minimal A', [0, 4], 'muscle'],
      ['Minimal B', [2], 'muscle'],
    ])
    await expect(page.locator('.today-plan')).toContainText('Minimal A') // today is a Friday
  })

  test('prefer rings is offered with rings ticked, and remembered', async ({ page }) => {
    await openApp(page, appData({ equipment: ['bar', 'dip'] }))
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await expect(page.getByLabel(/Prefer rings/)).toHaveCount(0)
    await page.getByRole('button', { name: 'Rings' }).click()
    await page.getByLabel(/Prefer rings/).check()
    expect((await saved(page)).preferRings).toBe(true)
  })
})

test.describe('starting test', () => {
  test('taking the test saves your results and shows the level each one gives', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await page.getByRole('button', { name: 'Take the starting test' }).click()
    const save = page.getByRole('button', { name: 'Save results' })
    await expect(save).toBeDisabled() // nothing entered yet
    await page.getByLabel('Pull-up result').fill('8')
    await page.getByLabel('Push-up result').fill('x')
    await expect(save).toBeDisabled() // not a number
    await page.getByLabel('Push-up result').fill('25')
    await page.getByLabel('Hollow Body Hold result').fill('45')
    await save.click()

    const d = await saved(page)
    expect(d.fitnessTest.results).toEqual({ 'lib-pull-up': 8, 'lib-push-up': 25, 'lib-hollow-body-hold': 45 })
    expect(d.fitnessTest.takenAt.slice(0, 10)).toBe(NOW.toISOString().slice(0, 10))
    await expect(page.locator('.test-results li')).toHaveText(['Pull-up: 8 reps → level 3', 'Push-up: 25 reps → level 4', 'Hollow Body Hold: 45 s → level 3'])
    await expect(page.getByRole('button', { name: 'Retake the starting test' })).toBeVisible()
  })

  test('only offers tests for equipment you have', async ({ page }) => {
    await openApp(page, appData({ equipment: ['band'] }))
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await page.getByRole('button', { name: 'Take the starting test' }).click()
    await expect(page.getByLabel('Pull-up result')).toHaveCount(0)
    await expect(page.getByLabel('Parallel Bar Dip result')).toHaveCount(0)
    await expect(page.getByLabel('Push-up result')).toBeVisible()
  })
})

test.describe('deload week', () => {
  const programmeDay = planOf('gen', 'Full Body · Strength', [entry('lib-pull-up', [1, 2, 3, 4].map(() => ({ reps: 5, done: false })))], [4], 'strength')

  test('saving a programme starts its week count today', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: /Generate a weekly programme/ }).click()
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    await page.getByRole('button', { name: 'Save programme' }).click()
    expect((await saved(page)).programmeStart).toBe(TODAY)
  })

  test('in the 5th week a programme day starts with half the sets and an easier effort target', async ({ page }) => {
    await openApp(page, appData({ plans: [programmeDay], programmeStart: '2026-09-10' })) // 4 weeks before this week
    await expect(page.locator('.today-plan')).toContainText('deload week')
    await page.locator('.today-plan').getByRole('button', { name: 'Start' }).click()
    await expect(page.getByLabel(/Set \d+ done/)).toHaveCount(2)
    await expect(page.getByText(/^Deload week: about half the sets/)).toBeVisible()
    expect((await saved(page)).plans[0].entries[0].sets).toHaveLength(4) // the plan keeps all its sets

    // Afterwards, History shows it was a deload, on the list and on the calendar's week.
    await page.getByRole('button', { name: 'Finish & save' }).click()
    await page.getByRole('button', { name: 'Yes, save them as done' }).click()
    await tab(page, 'History')
    await expect(page.locator('.list-item').first()).toContainText('deload')
    await expect(page.locator('.calendar-day.deload:not(.outside)')).toHaveCount(7) // Mon 5 – Sun 11 Oct
    await expect(page.locator('.calendar-legend')).toContainText('Deload week')
    await page.locator('.list-item').first().click()
    await expect(page.getByText('Deload week workout: about half the sets, to recover.')).toBeVisible()
  })

  test('on a narrow phone the deload tag sits on its own line and Start stays on one line', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await openApp(page, appData({ plans: [programmeDay], programmeStart: '2026-09-10' }))
    const card = page.locator('.today-plan')
    const lines = (selector: string) => card.locator(selector).evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size
    })
    expect(await lines('button'), 'Start wraps').toBe(1)
    expect(await lines('.tag'), 'deload week wraps').toBe(1)
    const name = (await card.locator('strong').boundingBox())!
    const tag = (await card.locator('.tag').boundingBox())!
    expect(tag.y, 'deload week is not below the plan name').toBeGreaterThanOrEqual(name.y + name.height)
    const text = (await card.locator('> span').first().boundingBox())!
    expect(tag.x, 'deload week is not at the start of its line').toBe(text.x)
  })

  test('History’s calendar shows the programme’s upcoming deload week', async ({ page }) => {
    await openApp(page, appData({ plans: [programmeDay], programmeStart: '2026-10-08' })) // week 5 is Mon 2 – Sun 8 Nov
    await tab(page, 'History')
    await expect(page.locator('.calendar-day.deload:not(.outside)')).toHaveCount(0) // none in October itself
    await page.getByRole('button', { name: 'Next month' }).click()
    await expect(page.locator('.calendar-day.deload:not(.outside)')).toHaveCount(7)
    await expect(page.locator('.calendar-legend')).toBeVisible()
  })

  test('other weeks start the full session', async ({ page }) => {
    await openApp(page, appData({ plans: [programmeDay], programmeStart: '2026-09-17' }))
    await expect(page.locator('.today-plan')).not.toContainText('deload week')
    await page.locator('.today-plan').getByRole('button', { name: 'Start' }).click()
    await expect(page.getByLabel(/Set \d+ done/)).toHaveCount(4)
  })
})

test.describe('automatic progression', () => {
  const generated = planOf(
    'gen',
    'Full Body · Strength',
    [
      entry('lib-band-pull-apart', [{ reps: 12, done: false }], { section: 'warmup' }),
      entry('lib-pull-up', [{ reps: 5, done: false }, { reps: 5, done: false }]),
      entry('lib-push-up', [{ reps: 8, done: false }, { reps: 8, done: false }]),
    ],
    [4], // today
    'strength',
  )

  test('hitting every target raises next time’s targets and says so', async ({ page }) => {
    await openApp(page, appData({ plans: [generated] }))
    await page.locator('.today-plan').getByRole('button', { name: 'Start' }).click()
    await page.getByRole('button', { name: 'Finish & save' }).click()
    await page.getByRole('button', { name: 'Yes, save them as done' }).click()

    const card = page.locator('.next-time')
    await expect(card).toContainText('Pull-up: 2×5 → 2×6')
    await expect(card).toContainText('Push-up → Decline Push-up (2×5)') // at the strength ceiling of 8
    await expect(card).not.toContainText('Band')
    const entries = (await saved(page)).plans[0].entries
    expect(entries.map((e: { exerciseId: string; sets: { reps: number }[] }) => [e.exerciseId, e.sets[0].reps])).toEqual([
      ['lib-band-pull-apart', 12],
      ['lib-pull-up', 6],
      ['lib-decline-push-up', 5],
    ])

    await card.getByLabel('Dismiss').click()
    await expect(card).toHaveCount(0)
    await page.reload()
    await expect(page.locator('.next-time')).toHaveCount(0)
  })

  test('missing a target keeps that exercise the same', async ({ page }) => {
    await openApp(page, appData({ plans: [generated] }))
    await page.locator('.today-plan').getByRole('button', { name: 'Start' }).click()
    await page.locator('.entry').nth(0).getByLabel('Set 2 reps').fill('4') // Pull-up: the warm-up before it is a one-line row
    await page.getByRole('button', { name: 'Finish & save' }).click()
    await page.getByRole('button', { name: 'Yes, save them as done' }).click()
    await expect(page.locator('.next-time')).not.toContainText('Pull-up:')
    expect((await saved(page)).plans[0].entries[1].sets[0].reps).toBe(5)
  })
})
