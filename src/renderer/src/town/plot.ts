import { daysBetween } from '@shared/time'
import type { Day, ProjectOverview, TodayView } from '@shared/types'

/** What the building of a project has to show. */
export interface Plot {
  id: number
  name: string
  color: number
  /** Floors above the ground floor once everything is done. */
  floors: number
  /** How many of them are finished. */
  built: number
  state: 'active' | 'paused' | 'done'
  /** 0: looked after. Up to 1: ivy all over it. */
  ivy: number
  late: number
  deadline: { day: Day; soon: boolean } | null
  /** The task to do now belongs to this project. */
  busy: boolean
}

const MOST_FLOORS = 7

/** One floor for each task. Beyond six, floors stand for more than one task and the building grows ever slower. */
export function floorsFor(tasks: number): number {
  return tasks <= 6 ? tasks : Math.min(MOST_FLOORS, Math.round(6 + Math.log2(tasks / 6) * 0.7))
}

export function plotOf(project: ProjectOverview, today: TodayView | null): Plot {
  const { id, name, color, status, tasksTotal, tasksDone, quietDays, deadline } = project
  const done = status === 'done'
  const floors = done ? Math.max(2, floorsFor(tasksTotal)) : floorsFor(tasksTotal)
  const share = tasksTotal > 0 ? tasksDone / tasksTotal : 0
  // Never round to "finished" while work is open, nor to "nothing" once something is done.
  const built = done || share === 1 ? floors : Math.max(tasksDone > 0 ? 1 : 0, Math.min(floors - 1, Math.floor(share * floors)))
  const current = today?.current ? today.tasks[today.current.taskId] : undefined
  const untilDeadline = deadline && today ? daysBetween(today.day, deadline) : null
  return {
    id,
    name,
    color,
    floors,
    built: Math.max(0, built),
    state: status,
    ivy: status === 'active' && quietDays >= 7 ? Math.min(1, 0.3 + ((quietDays - 7) / 7) * 0.14) : 0,
    late: done ? 0 : project.tasksLate,
    deadline: deadline && !done ? { day: deadline, soon: untilDeadline !== null && untilDeadline <= 4 } : null,
    busy: current?.projectId === id && status === 'active',
  }
}
