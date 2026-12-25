import { useEffect, useRef } from 'react'

/** Runs the work on every new minute of the clock, and as soon as the window is looked at again. */
export function useEveryMinute(work: () => void): void {
  const latest = useRef(work)
  latest.current = work
  useEffect(() => {
    let timer = 0
    const wait = () => {
      timer = window.setTimeout(() => {
        latest.current()
        wait()
      }, 60_050 - (Date.now() % 60_000))
    }
    const look = () => document.visibilityState === 'visible' && latest.current()
    wait()
    document.addEventListener('visibilitychange', look)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', look)
    }
  }, [])
}
