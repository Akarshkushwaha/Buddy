import { addDays, clockOf, daysBetween, dayLabel, minutesOf, toClock, toDay } from '@shared/time'
import type { Day, DayPlan, Ms, PlanBlock, ProjectOverview, Task } from '@shared/types'
import { chooseDay } from './ai'
import { getPlan, savePlan } from './db/history'
import { listOverviews } from './db/projects'
import { getSettings } from './db/settings'
import { closePastEvents, listTasks, movedAway } from './db/tasks'

/** Work without an estimate is planned as half an hour. */
const DEFAULT_MIN = 30
/** Longer work is planned as one sitting; the rest stays open for another day. */
const LONGEST_SITTING = 120
/** More focused work than this in one day is a wish, not a plan. */
const MOST_FOCUS = 6 * 60

export interface Candidate {
  task: Task
  project: ProjectOverview | null
  score: number
  /** Why the rules rank it here, in a few words. */
  reason: string
}

/** What to do in which order. Times are worked out afterwards, by pack(). */
export interface Choice {
  taskId: number
  /** Planned length; null uses the task's own estimate. */
  minutes: number | null
  reason: string
}

/** Scores open work by urgency: late, due soon, important, or in a project that needs attention. */
export function rank(tasks: Task[], projects: ProjectOverview[], today: Day): Candidate[] {
  const byId = new Map(projects.map((project) => [project.id, project]))
  return tasks
    .filter((task) => task.kind === 'task' && byId.get(task.projectId ?? -1)?.status !== 'paused')
    .map((task) => {
      const project = byId.get(task.projectId ?? -1) ?? null
      const signals: [points: number, reason: string][] = []
      if (task.status === 'doing') signals.push([1000, 'You already started it'])
      if (task.dueDate) {
        const days = daysBetween(today, task.dueDate)
        const when = dayLabel(task.dueDate, today)
        if (days < 0) signals.push([500 + Math.min(-days * 10, 100), days === -1 ? 'Was due yesterday' : `${-days} days late`])
        else if (days === 0) signals.push([400, 'Due today'])
        else if (days <= 7) signals.push([days === 1 ? 200 : 150 - days * 15, `Due ${days === 1 ? 'tomorrow' : when}`])
        else signals.push([-50, `Not due until ${when}`])
      }
      if (task.priority === 'high') signals.push([150, 'High priority'])
      if (task.priority === 'low') signals.push([-100, 'Low priority'])
      if (project?.deadline) {
        const days = daysBetween(today, project.deadline)
        if (days < 0) signals.push([170, `${project.name} is past its deadline`])
        else if (days <= 7) {
          signals.push([(8 - days) * 20, `${project.name} is due ${dayLabel(project.deadline, today).replace(/^T(?=o)/, 't')}`])
        }
      }
      if (project && project.quietDays >= 7) signals.push([30, `${project.name} has been quiet for ${project.quietDays} days`])
      const score = signals.reduce((sum, [points]) => sum + points, 0)
      const [strongest] = signals.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]))
      return { task, project, score, reason: strongest?.[1] ?? 'Fits today' }
    })
    .sort((a, b) => b.score - a.score || a.task.id - b.task.id)
}

/** A commitment with a set time: an event, or a task that must be finished by a clock time today. */
export function fixedBlock(task: Task): PlanBlock {
  const at = minutesOf(task.dueTime!)
  const [start, end] =
    task.kind === 'event'
      ? [at, at + (task.estimateMin ?? 60)]
      : task.estimateMin
        ? [at - task.estimateMin, at]
        : [at, at + 15]
  return {
    taskId: task.id,
    start: clockOf(start),
    end: clockOf(end),
    reason: task.kind === 'event' ? 'Set time' : `Due at ${task.dueTime}`,
    fixed: true,
  }
}

/**
 * Lays the choices out between the fixed blocks, in order, with short breaks. When the next choice
 * does not fit before a fixed block, a later one that does fit takes the gap.
 */
export function pack(
  choices: Choice[],
  fixed: PlanBlock[],
  tasks: Map<number, Task>,
  from: number,
  until: number,
): { blocks: PlanBlock[]; left: Choice[] } {
  const blocks: PlanBlock[] = []
  const left = [...choices]
  const walls = fixed
    .map((block) => ({ start: minutesOf(block.start), end: minutesOf(block.end) }))
    .filter((wall) => wall.end > from)
    .sort((a, b) => a.start - b.start)
  let cursor = Math.ceil(from / 5) * 5
  let focus = 0
  for (const wall of [...walls, { start: until, end: until }]) {
    const gapEnd = Math.min(wall.start, until)
    for (;;) {
      const lengthOf = (choice: Choice) => {
        const wanted = choice.minutes ?? tasks.get(choice.taskId)?.estimateMin ?? DEFAULT_MIN
        return Math.max(5, Math.min(wanted, LONGEST_SITTING))
      }
      const index = left.findIndex((choice) => cursor + lengthOf(choice) <= gapEnd && focus + lengthOf(choice) <= MOST_FOCUS)
      if (index === -1) break
      const [choice] = left.splice(index, 1) as [Choice]
      const length = lengthOf(choice)
      blocks.push({
        taskId: choice.taskId,
        start: clockOf(cursor),
        end: clockOf(cursor + length),
        reason: choice.reason,
        fixed: false,
      })
      focus += length
      cursor += length + (length >= 45 ? 10 : 5)
    }
    cursor = Math.max(cursor, Math.ceil(wall.end / 5) * 5)
  }
  return { blocks: [...blocks, ...fixed].sort((a, b) => a.start.localeCompare(b.start)), left }
}

/** Everything a plan starts from, read once. */
function gather(now: Ms) {
  closePastEvents(now)
  const today = toDay(now)
  const { dayStart, dayEnd } = getSettings()
  const moved = movedAway(today)
  const open = listTasks().filter((task) => !moved.has(task.id))
  const fixed = open.filter((task) => task.dueDate === today && task.dueTime)
  const flexible = open.filter((task) => !fixed.includes(task))
  return {
    today,
    fixed: fixed.map(fixedBlock),
    candidates: rank(flexible, listOverviews(now), today),
    tasks: new Map(open.map((task) => [task.id, task])),
    // Someone up at 1 am wants tomorrow's plan to start in the morning, not at 1:05.
    from: Math.max(minutesOf(toClock(now)), minutesOf(dayStart)),
    until: minutesOf(dayEnd),
  }
}

/** Blocks of work already finished today stay in the plan as a record. */
const finishedBlocks = (plan: DayPlan | null, open: Map<number, Task>) =>
  plan?.blocks.filter((block) => !open.has(block.taskId)) ?? []

/** Plans the rest of the day. AI picks and explains the order when it can; the rules do it otherwise. */
export async function makePlan(note?: string, now: Ms = Date.now()): Promise<DayPlan> {
  const { today, fixed, candidates, tasks, from, until } = gather(now)
  const booked = fixed.reduce((sum, block) => sum + minutesOf(block.end) - minutesOf(block.start), 0)
  const freeMinutes = Math.max(0, Math.min(until - from - booked, MOST_FOCUS))
  const choice = candidates.length > 0 ? await chooseDay({ candidates, fixed, freeMinutes, note, now }) : null

  const known = new Map(candidates.map((candidate) => [candidate.task.id, candidate]))
  const skips = new Map(choice?.skips.map((skip) => [skip.taskId, skip.reason]))
  const picked = (choice?.picks ?? []).filter(
    (pick, index, all) => known.has(pick.taskId) && all.findIndex((other) => other.taskId === pick.taskId) === index,
  )
  // Whatever the AI left out without a reason still goes in after its picks if there is room.
  const rest = candidates.filter(
    ({ task, score }) => !picked.some((pick) => pick.taskId === task.id) && !skips.has(task.id) && score >= 0,
  )
  const order: Choice[] = [
    ...picked,
    ...rest.map(({ task, reason }) => ({ taskId: task.id, minutes: null, reason })),
  ]
  const { blocks, left } = pack(order, fixed, tasks, from, until)
  // Only explain leaving out what someone would expect to see today.
  const expected = ({ task }: Candidate) => task.priority === 'high' || (task.dueDate !== null && task.dueDate <= addDays(today, 1))
  const notToday = candidates
    .filter((candidate) => expected(candidate) && !blocks.some((block) => block.taskId === candidate.task.id))
    .map(({ task }) => ({
      taskId: task.id,
      reason: skips.get(task.id) ?? (left.some((choice) => choice.taskId === task.id) ? 'No room left today' : 'Can wait'),
    }))

  const first = blocks.find((block) => !block.fixed) ?? blocks[0]
  const headline = first
    ? `${blocks.length === 1 ? 'One thing' : `${blocks.length} things`} today. Start with ${tasks.get(first.taskId)!.title}.`
    : 'Nothing planned. Enjoy the free time, or add something.'
  return savePlan({
    day: today,
    headline: choice?.headline || headline,
    blocks: [...finishedBlocks(getPlan(today), tasks), ...blocks],
    notToday,
    source: choice ? 'ai' : 'rules',
    createdAt: now,
  })
}

/** Pushes one task behind the rest of today's work and closes the gap it leaves. */
export function doLater(taskId: number, now: Ms = Date.now()): void {
  const { today, fixed, tasks, from, until } = gather(now)
  const plan = getPlan(today)
  if (!plan) return
  const open = plan.blocks.filter((block) => !block.fixed && tasks.has(block.taskId))
  const target = open.find((block) => block.taskId === taskId)
  if (!target) return
  const order = [...open.filter((block) => block !== target), target].map((block) => ({
    taskId: block.taskId,
    minutes: minutesOf(block.end) - minutesOf(block.start),
    reason: block.reason,
  }))
  const { blocks, left } = pack(order, fixed, tasks, from, until)
  savePlan({
    ...plan,
    blocks: [...finishedBlocks(plan, tasks), ...blocks],
    notToday: [
      ...plan.notToday.filter((skip) => !blocks.some((block) => block.taskId === skip.taskId)),
      ...left.map((choice) => ({ taskId: choice.taskId, reason: 'No room left today' })),
    ],
  })
}
