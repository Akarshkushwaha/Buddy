// Without Electron, because the preview and the lab run what uses this in plain Node.

const running = new Set<NodeJS.Timeout>()

/** Repeats work until `stopAll`. */
export function every(ms: number, work: () => void): void {
  running.add(setInterval(work, ms))
}

/** For when Buddy quits: then there is no database and no window left to work with. */
export function stopAll(): void {
  for (const timer of running) clearInterval(timer)
  running.clear()
}
