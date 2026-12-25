import type { Topic } from '@shared/api'

type Listener = (topics: Topic[]) => void

const listeners = new Set<Listener>()
const pending = new Set<Topic>()

/** Tells every window that data changed. Calls made in the same tick go out together. */
export function changed(...topics: Topic[]): void {
  if (pending.size === 0) {
    setImmediate(() => {
      const batch = [...pending]
      pending.clear()
      for (const listener of listeners) listener(batch)
    })
  }
  for (const topic of topics) pending.add(topic)
}

export function onChanged(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
