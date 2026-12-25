import { addDays, dayLabel, minutesOf, nextRepeat, toClock, toDay, toMs } from '@shared/time'
import type { Day, Ms, PlanBlock, Task, TodayView, UpcomingItem } from '@shared/types'
import { getPlan } from './db/history'
import { listOverviews } from './db/projects'
import { getSettings } from './db/settings'
import { closePastEvents, getTask, listFinished, listTasks, movedAway } from './db/tasks'
import { fixedBlock, rank } from './planner'

const QUIET_AFTER_DAYS = 7
/** A fixed block takes over this long before it starts. */
const HEADS_UP_MIN = 5

/** The next seven days, with repeating tasks shown on every day they will fall on. */
function upcoming(open: Task[], today: Day): TodayView['upcoming'] {
  const last = addDays(today, 7)
  const days = new Map<Day, UpcomingItem[]>()
  for (const task of open) {
    for (let day = task.dueDate; day && day <= last; day = task.repeat ? nextRepeat(day, task.repeat, day) : null) {
      if (day <= today) continue
      const { id: taskId, kind, title, dueTime, estimateMin, projectId, repeat } = task
      days.set(day, [...(days.get(day) ?? []), { taskId, kind, title, dueTime, estimateMin, projectId, repeat }])
    }
  }
  const byTime = (a: UpcomingItem, b: UpcomingItem) => (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99')
  return [...days]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, items]) => ({ day, items: items.sort(byTime) }))
}

/** What to do now: a commitment that is on, then work in progress, then the next open block. */
function pickCurrent(blocks: PlanBlock[], open: Map<number, Task>, minute: number): PlanBlock | undefined {
  const live = blocks.filter((block) => open.has(block.taskId))
  return (
    live.find((block) => block.fixed && minutesOf(block.start) - HEADS_UP_MIN <= minute && minute < minutesOf(block.end)) ??
    live.find((block) => open.get(block.taskId)!.status === 'doing') ??
    // A timed task whose moment has passed is still open work.
    live.find((block) => !block.fixed || minutesOf(block.end) <= minute)
  )
}

export function todayView(now: Ms = Date.now()): TodayView {
  closePastEvents(now)
  const day = toDay(now)
  const minute = minutesOf(toClock(now))
  const { dayEnd } = getSettings()
  const moved = movedAway(day)
  const openTasks = listTasks()
  const open = new Map(openTasks.map((task) => [task.id, task]))
  const saved = getPlan(day)
  const plan = saved && {
    ...saved,
    blocks: saved.blocks
      .filter((block) => !moved.has(block.taskId))
      // A commitment moved within the day is shown at its new time.
      .map((block) => {
        const task = open.get(block.taskId)
        return block.fixed && task?.dueTime ? fixedBlock(task) : block
      })
      .sort((a, b) => a.start.localeCompare(b.start)),
    notToday: [
      ...saved.notToday.filter((skip) => !moved.has(skip.taskId)),
      ...[...moved].map((taskId) => {
        const { dueDate } = open.get(taskId)!
        const when = dueDate && dayLabel(dueDate, day).replace(/^T(?=o)/, 't')
        return { taskId, reason: when ? `Moved to ${when}` : 'Taken off today' }
      }),
    ],
  }
  const projects = listOverviews(now)
  const work = openTasks.filter((task) => task.kind === 'task')
  const finished = listFinished(toMs(day), toMs(addDays(day, 1)))
  const late = work.filter((task) => task.dueDate !== null && task.dueDate < day)

  const block = pickCurrent(plan?.blocks ?? [], open, minute)
  const doing = work.find((task) => task.status === 'doing')
  let current: TodayView['current'] = null
  if (doing && !block?.fixed && block?.taskId !== doing.id) {
    current = { taskId: doing.id, reason: 'You already started it', start: null, end: null }
  } else if (block) {
    current = { taskId: block.taskId, reason: block.reason, start: block.start, end: block.end }
  } else if (!plan) {
    const best = rank(work.filter((task) => !moved.has(task.id)), projects, day)[0]
    if (best) current = { taskId: best.task.id, reason: best.reason, start: null, end: null }
  }

  const planned = new Set([...(plan?.blocks ?? []), ...(plan?.notToday ?? [])].map((entry) => entry.taskId))
  const tasks: Record<number, Task> = Object.fromEntries([...open, ...finished.map((task) => [task.id, task] as const)])
  for (const id of planned) {
    // Finished on another day, dropped or deleted since the plan was made.
    if (!tasks[id]) {
      try {
        tasks[id] = getTask(id)
      } catch {
        planned.delete(id)
      }
    }
  }

  return {
    day,
    now,
    plan: plan && {
      ...plan,
      blocks: plan.blocks.filter((entry) => tasks[entry.taskId] && tasks[entry.taskId]!.status !== 'dropped'),
      notToday: plan.notToday.filter((entry) => open.has(entry.taskId)),
    },
    tasks,
    current,
    behindMin: current?.end && !block?.fixed ? Math.max(0, minute - minutesOf(current.end)) : 0,
    unplanned: openTasks
      .filter((task) => task.dueDate !== null && task.dueDate <= day && !planned.has(task.id))
      .map((task) => task.id),
    late: late.map((task) => task.id),
    doneToday: finished.map((task) => task.id),
    upcoming: upcoming(openTasks, day),
    quiet: projects
      .filter((project) => project.status === 'active' && project.quietDays >= QUIET_AFTER_DAYS)
      .sort((a, b) => b.quietDays - a.quietDays)
      .map(({ id, quietDays, tasksOpen, git }) => ({
        projectId: id,
        quietDays,
        tasksOpen,
        uncommitted: git?.uncommitted ?? 0,
      })),
    dayOver: minute >= minutesOf(dayEnd),
  }
}
