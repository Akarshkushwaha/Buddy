import { addDays, nextRepeat, toDay, toMs, weekdayOf } from '@shared/time'
import type { Clock, Day, Ms, Task, TaskFilter, TaskInput, TaskPatch } from '@shared/types'
import { changed } from '../bus'
import { getPlan } from './history'
import { all, insert, one, run, transaction, update } from './index'

const FIELDS =
  'id, kind, title, notes, status, priority, dueDate, dueTime, estimateMin, projectId, remindAt, repeat, startedAt, completedAt, createdAt, updatedAt'

const SOONEST_FIRST = `
  dueDate IS NULL, dueDate, dueTime IS NULL, dueTime,
  CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, id`

const REMIND_AHEAD = 10 * 60_000

/** Ten minutes ahead, or at the time itself when it is closer than that. Nothing for the past. */
function defaultReminder(day: Day | null, clock: Clock | null, now: Ms): Ms | null {
  if (!day || !clock) return null
  const at = toMs(day, clock)
  if (at <= now) return null
  return at - REMIND_AHEAD > now ? at - REMIND_AHEAD : at
}

function hasDefaultReminder(task: Task): boolean {
  if (!task.dueDate || !task.dueTime) return task.remindAt === null
  const at = toMs(task.dueDate, task.dueTime)
  return task.remindAt === at || task.remindAt === at - REMIND_AHEAD
}

function cleanTitle(title: string): string {
  const clean = title.trim()
  if (!clean) throw new Error('Give it a title first.')
  return clean
}

export function getTask(id: number): Task {
  const task = one<Task>(`SELECT ${FIELDS} FROM tasks WHERE id = ?`, id)
  if (!task) throw new Error('That task no longer exists.')
  return task
}

export function listTasks(filter: TaskFilter = {}): Task[] {
  const where: string[] = []
  const params: (string | number)[] = []
  const status = filter.status ?? 'open'
  if (status === 'open') where.push(`status IN ('todo', 'doing')`)
  else if (status !== 'all') {
    where.push('status = ?')
    params.push(status)
  }
  if (filter.projectId !== undefined) {
    where.push('projectId = ?')
    params.push(filter.projectId)
  }
  if (filter.dueBy) {
    where.push('dueDate <= ?')
    params.push(filter.dueBy)
  }
  if (filter.search?.trim()) {
    where.push(`(title || ' ' || notes) LIKE ?`)
    params.push(`%${filter.search.trim()}%`)
  }
  const order = status === 'done' ? 'completedAt DESC' : SOONEST_FIRST
  return all<Task>(
    `SELECT ${FIELDS} FROM tasks ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${order} LIMIT ?`,
    ...params,
    filter.limit ?? 1000,
  )
}

/** Open tasks that were taken off this day, by moving them to a later one or clearing their date. */
export const movedAway = (day: Day): Set<number> =>
  new Set(all<{ id: number }>(`SELECT id FROM tasks WHERE notOn = ? AND status = 'todo'`, day).map(({ id }) => id))

/** Tasks (not events) finished in the given stretch of time, latest first. */
export const listFinished = (from: Ms, to: Ms): Task[] =>
  all<Task>(
    `SELECT ${FIELDS} FROM tasks WHERE status = 'done' AND kind = 'task' AND completedAt >= ? AND completedAt < ? ORDER BY completedAt DESC`,
    from,
    to,
  )

export function createTask(input: TaskInput, now: Ms = Date.now()): Task {
  const dueTime = input.dueTime ?? null
  // A time or a repeat only makes sense on a day, so it starts today unless told otherwise.
  let dueDate = input.dueDate ?? (dueTime || input.repeat ? toDay(now) : null)
  if (input.repeat === 'weekdays') while (dueDate && weekdayOf(dueDate) % 6 === 0) dueDate = addDays(dueDate, 1)
  const id = insert('tasks', {
    kind: input.kind ?? 'task',
    title: cleanTitle(input.title),
    notes: input.notes ?? '',
    status: 'todo',
    priority: input.priority ?? 'normal',
    dueDate,
    dueTime,
    estimateMin: input.estimateMin ?? null,
    projectId: input.projectId ?? null,
    remindAt: input.remindAt === undefined ? defaultReminder(dueDate, dueTime, now) : input.remindAt,
    repeat: input.repeat ?? null,
    createdAt: now,
    updatedAt: now,
  })
  changed('tasks', 'projects')
  return getTask(id)
}

export function updateTask(id: number, patch: TaskPatch, now: Ms = Date.now()): Task {
  return transaction(() => {
    const before = getTask(id)
    const next: Task = { ...before, updatedAt: now }
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined && key in before) Object.assign(next, { [key]: value })
    }
    next.title = cleanTitle(next.title)
    if (!next.dueDate) {
      next.dueTime = null
      next.repeat = null
    }

    const moved = next.dueDate !== before.dueDate || next.dueTime !== before.dueTime
    // A reminder nobody customised follows the task to its new time.
    if (moved && patch.remindAt === undefined && hasDefaultReminder(before)) {
      next.remindAt = defaultReminder(next.dueDate, next.dueTime, now)
    }
    if (next.dueDate !== before.dueDate) {
      const today = toDay(now)
      const wasForToday =
        (before.dueDate !== null && before.dueDate <= today) || getPlan(today)?.blocks.some((block) => block.taskId === id)
      const leavesToday = wasForToday && (next.dueDate === null || next.dueDate > today)
      run('UPDATE tasks SET notOn = ? WHERE id = ?', leavesToday ? today : null, id)
    }
    if (next.remindAt !== before.remindAt) run('UPDATE tasks SET remindedAt = NULL WHERE id = ?', id)

    if (next.status !== before.status) {
      if (before.status === 'done') {
        next.completedAt = null
        run(`DELETE FROM tasks WHERE spawnedFrom = ? AND status = 'todo'`, id)
      }
      if (next.status === 'doing') {
        next.startedAt = now
        run(`UPDATE tasks SET status = 'todo' WHERE status = 'doing'`)
      }
      if (next.status === 'done') {
        next.completedAt = now
        const today = toDay(now)
        spawnNext(before, before.dueDate && before.dueDate > today ? before.dueDate : today, now)
      }
    }

    const { id: _, ...fields } = next
    update('tasks', id, fields)
    changed('tasks', 'projects')
    return getTask(id)
  })
}

/** Creates the next round of a repeating task, on its first day after `after`. */
function spawnNext(task: Task, after: Day, now: Ms): void {
  if (!task.repeat || !task.dueDate) return
  const { title, kind, notes, priority, dueTime, estimateMin, projectId, repeat } = task
  const dueDate = nextRepeat(task.dueDate, task.repeat, after)
  const next = createTask({ title, kind, notes, priority, dueDate, dueTime, estimateMin, projectId, repeat }, now)
  update('tasks', next.id, { spawnedFrom: task.id })
}

export function removeTask(id: number): void {
  run('DELETE FROM tasks WHERE id = ?', id)
  changed('tasks', 'projects')
}

export function moveUnfinished(to: Day, now: Ms = Date.now()): number {
  const left = listTasks({ dueBy: toDay(now) }).filter((task) => task.kind === 'task')
  transaction(() => left.forEach((task) => updateTask(task.id, { dueDate: to }, now)))
  return left.length
}

/** Closes events whose end time has passed and sets up their next repeat. */
export function closePastEvents(now: Ms = Date.now()): void {
  const today = toDay(now)
  const open = listTasks({ dueBy: today }).filter((task) => task.kind === 'event')
  for (const event of open) {
    // An event without a time lasts all day.
    const end = event.dueTime
      ? toMs(event.dueDate!, event.dueTime) + (event.estimateMin ?? 60) * 60_000
      : toMs(addDays(event.dueDate!, 1))
    if (end > now) continue
    transaction(() => {
      update('tasks', event.id, { status: 'done', completedAt: end, updatedAt: now })
      const yesterday = addDays(today, -1)
      // Counting from yesterday keeps today's round when the computer was off for a few days.
      spawnNext(event, event.dueDate! > yesterday ? event.dueDate! : yesterday, now)
    })
    changed('tasks')
  }
}

export const dueReminders = (now: Ms): Task[] =>
  all<Task>(
    `SELECT ${FIELDS} FROM tasks WHERE status IN ('todo', 'doing') AND remindedAt IS NULL AND remindAt <= ? ORDER BY remindAt`,
    now,
  )

export const markReminded = (id: number, now: Ms): void =>
  void run('UPDATE tasks SET remindedAt = ? WHERE id = ?', now, id)
