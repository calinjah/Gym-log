import { useEffect, useState } from 'react'

/**
 * Keep the screen on while `on` (a workout is running). The phone drops the lock whenever the app is hidden,
 * and may refuse a request (e.g. in Low Power Mode), so it is asked for again when the app is visible again and
 * on every tap until it holds. Returns why the screen may still lock, or null.
 */
export function useWakeLock(on: boolean): string | null {
  const [refused, setRefused] = useState<string | null>(null)
  const supported = 'wakeLock' in navigator

  useEffect(() => {
    if (!on || !supported) return
    let lock: WakeLockSentinel | null = null
    let requesting = false
    let stopped = false
    const hold = () => {
      if (stopped || requesting || document.visibilityState !== 'visible' || (lock && !lock.released)) return
      requesting = true
      navigator.wakeLock.request('screen').then(
        (granted) => {
          requesting = false
          if (stopped) return void granted.release()
          lock = granted
          setRefused(null)
        },
        (error: Error) => {
          requesting = false
          if (!stopped) setRefused(error.message)
        },
      )
    }
    hold()
    document.addEventListener('visibilitychange', hold)
    document.addEventListener('pointerdown', hold)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', hold)
      document.removeEventListener('pointerdown', hold)
      void lock?.release()
      setRefused(null)
    }
  }, [on, supported])

  if (!on) return null
  if (!supported) return 'this browser can’t keep it on.'
  return refused
}
