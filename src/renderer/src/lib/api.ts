import { useCallback, useEffect, useRef, useState } from 'react'
import type { Api, Bridge, Events, Topic } from '@shared/api'
import { toast } from './toast'

declare global {
  interface Window {
    buddy: Bridge
  }
}

/** Calls the main process. Rejects with an Error whose message can be shown to the user. */
export async function call<K extends keyof Api>(
  name: K,
  ...args: Parameters<Api[K]>
): Promise<ReturnType<Api[K]>> {
  const result = await window.buddy.call(name, args)
  if (!result.ok) throw new Error(result.error)
  return result.value as ReturnType<Api[K]>
}

export const on = <E extends keyof Events>(event: E, listener: (payload: Events[E]) => void) =>
  window.buddy.on(event, listener)

export function useEvent<E extends keyof Events>(event: E, listener: (payload: Events[E]) => void): void {
  const latest = useRef(listener)
  latest.current = listener
  useEffect(() => on(event, (payload) => latest.current(payload)), [event])
}

/**
 * Reads data and reads it again whenever one of the topics changes.
 * `data` keeps its last value while a newer one loads, so lists do not flicker.
 */
export function useQuery<K extends keyof Api>(
  name: K,
  args: Parameters<Api[K]>,
  topics: Topic[],
): { data: ReturnType<Api[K]> | undefined; error: string | null; reload: () => void } {
  const [data, setData] = useState<ReturnType<Api[K]>>()
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(0)
  const key = JSON.stringify(args)

  const reload = useCallback(() => {
    const request = ++latest.current
    call(name, ...(JSON.parse(key) as Parameters<Api[K]>)).then(
      (value) => {
        if (request !== latest.current) return
        setData(value)
        setError(null)
      },
      (reason: Error) => request === latest.current && setError(reason.message),
    )
  }, [name, key])

  useEffect(() => {
    reload()
    return () => void latest.current++
  }, [reload])
  useEvent('changed', (changed) => changed.some((topic) => topics.includes(topic)) && reload())

  return { data, error, reload }
}

/** Wraps something the user triggers: `busy` while it runs, and a message if it fails. */
export function useAction<A extends unknown[], R>(
  work: (...args: A) => Promise<R>,
): [run: (...args: A) => Promise<R | undefined>, busy: boolean] {
  const [busy, setBusy] = useState(false)
  const latest = useRef(work)
  latest.current = work
  const run = useCallback(async (...args: A) => {
    setBusy(true)
    try {
      return await latest.current(...args)
    } catch (error) {
      toast((error as Error).message, { tone: 'error' })
      return undefined
    } finally {
      setBusy(false)
    }
  }, [])
  return [run, busy]
}

/** The current time, refreshed every `every` milliseconds. */
export function useNow(every = 30_000): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(timer)
  }, [every])
  return now
}
