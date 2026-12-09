import { addExercise, expect, openApp, tab, test } from './helpers'
import type { Page } from '@playwright/test'

type LockWindow = {
  locks: { released: boolean }[] // every lock the app was given, in order
  refuse: boolean // refuse the next requests, as a phone may (e.g. in Low Power Mode)
  systemRelease: () => void // the phone drops the lock, as it does when you leave the app
}

/** Stands in for the phone's screen wake lock, recording what the app asks for. */
async function fakeWakeLock(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as LockWindow
    w.locks = []
    w.refuse = false
    const lock = () => {
      const sentinel = { released: false, release: async () => void (sentinel.released = true) }
      w.locks.push(sentinel)
      return sentinel
    }
    const request = async () => {
      if (w.refuse) throw new DOMException('Wake lock refused', 'NotAllowedError')
      return lock()
    }
    Object.defineProperty(Navigator.prototype, 'wakeLock', { configurable: true, get: () => ({ request }) })
    w.systemRelease = () => w.locks.forEach((l) => (l.released = true))
  })
}

const locks = (page: Page) => page.evaluate(() => (window as unknown as LockWindow).locks.map((l) => l.released))

test.describe('keeping the screen awake', () => {
  test('a workout keeps the screen on, on every tab, until it ends', async ({ page }) => {
    await fakeWakeLock(page)
    await openApp(page)
    expect(await locks(page)).toEqual([]) // nothing to keep awake without a workout
    await page.getByRole('button', { name: 'Start empty workout' }).click()
    await expect.poll(() => locks(page)).toEqual([false])

    await tab(page, 'History')
    await tab(page, 'Workout')
    expect(await locks(page)).toEqual([false]) // still the same lock

    await addExercise(page, 'Push-up')
    await page.getByLabel('Set 1 done').click()
    await page.getByRole('button', { name: 'Finish & save' }).click()
    await expect.poll(() => locks(page)).toEqual([true])
  })

  test('coming back to the app asks again after the phone dropped the lock', async ({ page }) => {
    await fakeWakeLock(page)
    await openApp(page)
    await page.getByRole('button', { name: 'Start empty workout' }).click()
    await expect.poll(() => locks(page)).toEqual([false])
    await page.evaluate(() => {
      ;(window as unknown as LockWindow).systemRelease()
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect.poll(() => locks(page)).toEqual([true, false])
  })

  test('a workout already running when the app opens keeps the screen on too', async ({ page }) => {
    await fakeWakeLock(page)
    await openApp(page)
    await page.getByRole('button', { name: 'Start empty workout' }).click()
    await page.reload()
    await expect(page.locator('.workout-bar')).toBeVisible()
    await expect.poll(() => locks(page)).toEqual([false])
  })

  test('a refused lock says so, and the next tap tries again', async ({ page }) => {
    await fakeWakeLock(page)
    await openApp(page)
    await page.evaluate(() => void ((window as unknown as LockWindow).refuse = true))
    await page.getByRole('button', { name: 'Start empty workout' }).click()
    const note = page.getByText('The screen may lock: Wake lock refused')
    await expect(note).toBeVisible()

    await page.evaluate(() => void ((window as unknown as LockWindow).refuse = false))
    await page.locator('.workout-bar').click()
    await expect(note).toBeHidden()
    expect(await locks(page)).toEqual([false])
  })

  test('a browser that can’t keep the screen on says so', async ({ page }) => {
    await page.addInitScript(() => delete (Navigator.prototype as { wakeLock?: unknown }).wakeLock)
    await openApp(page)
    await page.getByRole('button', { name: 'Start empty workout' }).click()
    await expect(page.getByText('The screen may lock: this browser can’t keep it on.')).toBeVisible()
  })
})
