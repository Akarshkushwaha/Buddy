import { minutesOf, toDay } from '@shared/time'
import type { ActivitySpan, Day, Ms, PlanBlock } from '@shared/types'

/** A stretch of the day on the ruler: a planned block, or the time between two of them. */
export interface Stretch {
  /** Minutes after midnight. Stretches never overlap, so every minute has one place on the ruler. */
  from: number
  to: number
  block: PlanBlock | null
}

/** Lines the blocks up in time and fills in the time between them. A gap that is going on now is split at now. */
export function toStretches(blocks: PlanBlock[], from: number, until: number, now: number): Stretch[] {
  const stretches: Stretch[] = []
  let cursor = from
  const fillTo = (end: number) => {
    for (const to of cursor < now && now < end ? [now, end] : [end]) {
      if (to > cursor) stretches.push({ from: cursor, to, block: null })
      cursor = Math.max(cursor, to)
    }
  }
  for (const block of [...blocks].sort((a, b) => a.start.localeCompare(b.start))) {
    fillTo(minutesOf(block.start))
    // A block that starts before the last one ends only gets the time that is left.
    const to = Math.max(cursor, minutesOf(block.end))
    stretches.push({ from: cursor, to, block })
    cursor = to
  }
  fillTo(until)
  return stretches
}

/** Minutes after midnight on the clock, so the day of a clock change still lines up with the plan. */
export function minuteOf(at: Ms, day: Day): number {
  if (toDay(at) > day) return 24 * 60
  const date = new Date(at)
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60
}

/** Time really spent on one project without a longer interruption. */
export interface Run {
  projectId: number | null
  /** Minutes after midnight. */
  from: number
  to: number
  /** Longest first. */
  apps: { app: string; minutes: number }[]
}

const SLICE = 5

/**
 * Turns hundreds of app switches into runs that can be seen and pointed at: every five minutes
 * belong to the project that had most of them. Time away from the computer is left out.
 */
export function toRuns(spans: ActivitySpan[], day: Day): Run[] {
  const slices = new Map<number, { from: number; to: number; projectId: number | null; app: string }[]>()
  for (const span of spans) {
    const start = minuteOf(span.startedAt, day)
    const end = minuteOf(span.endedAt, day)
    for (let index = Math.floor(start / SLICE); index * SLICE < end; index++) {
      const from = Math.max(start, index * SLICE)
      const to = Math.min(end, (index + 1) * SLICE)
      slices.set(index, [...(slices.get(index) ?? []), { from, to, projectId: span.projectId, app: span.app }])
    }
  }

  const runs: (Run & { lastSlice: number; perApp: Map<string, number> })[] = []
  for (const [index, parts] of [...slices].sort(([a], [b]) => a - b)) {
    const perProject = new Map<number | null, number>()
    for (const { projectId, from, to } of parts) perProject.set(projectId, (perProject.get(projectId) ?? 0) + to - from)
    const [projectId] = [...perProject].reduce((most, entry) => (entry[1] > most[1] ? entry : most))
    let run = runs.at(-1)
    if (!run || run.projectId !== projectId || run.lastSlice !== index - 1) {
      run = { projectId, from: parts[0]!.from, to: 0, apps: [], lastSlice: index, perApp: new Map() }
      runs.push(run)
    }
    run.lastSlice = index
    run.to = parts.at(-1)!.to
    for (const { app, from, to, ...part } of parts) {
      if (part.projectId === projectId) run.perApp.set(app, (run.perApp.get(app) ?? 0) + to - from)
    }
  }
  return runs.map(({ projectId, from, to, perApp }) => ({
    projectId,
    from,
    to,
    apps: [...perApp].map(([app, minutes]) => ({ app, minutes })).sort((a, b) => b.minutes - a.minutes),
  }))
}
