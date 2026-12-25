import { clockOf, daysBetween, duration, minutesOf } from '@shared/time'
import type { Project, Task, TodayView } from '@shared/types'
import { minuteOf } from '../today/day'

/** Being a few minutes behind is a normal day, not news. */
export const WORTH_SAYING_MIN = 10

export interface Saying {
  /** Said a little softer in front of the words, such as 'Now:'. */
  lead?: string
  words: string
  /** One more thing that matters, or nothing. */
  more: string | null
}

const quoted = (task: Pick<Task, 'title'>) => `“${task.title.length > 56 ? `${task.title.slice(0, 54).trimEnd()}…` : task.title}”`
const things = (n: number) => (n === 1 ? 'one thing' : `${n} things`)
const days = (n: number) => (n === 1 ? 'one day' : `${n} days`)

/** The most pressing thing besides the task at hand. */
function alsoMatters(view: TodayView, projects: Map<number, Pick<Project, 'name'>>): string | null {
  const { day, tasks, current, late, behindMin } = view
  const waiting = late.filter((id) => id !== current?.taskId).map((id) => tasks[id]!)
  if (waiting.length > 0) {
    const oldest = waiting.reduce((a, b) => (a.dueDate! <= b.dueDate! ? a : b))
    const by = days(daysBetween(oldest.dueDate!, day))
    return waiting.length === 1 ? `${quoted(oldest)} is ${by} late.` : `${waiting.length} things are late, the oldest by ${by}.`
  }
  if (behindMin >= WORTH_SAYING_MIN) return `You are ${duration(behindMin)} behind.`
  const now = clockOf(minuteOf(view.now, day))
  const next = view.plan?.blocks.find((block) => block.fixed && block.start > now && block.taskId !== current?.taskId)
  if (next) return `${quoted(tasks[next.taskId]!)} is at ${next.start}.`
  const quiet = view.quiet.find(({ projectId }) => projects.has(projectId))
  return quiet ? `Nobody has been at ${projects.get(quiet.projectId)!.name} for ${days(quiet.quietDays)}.` : null
}

/** What stands in the sky: the one thing to do now, and one more fact that matters. */
export function sayNow(view: TodayView, projects: Map<number, Pick<Project, 'name'>>): Saying {
  const { current, tasks, plan, doneToday, day } = view
  if (Object.keys(tasks).length === 0) {
    return { words: 'What is on your mind?', more: 'Tell me all of it. I turn it into a plan.' }
  }
  if (view.dayOver) {
    const left = Object.values(tasks).filter(
      ({ kind, status, dueDate }) => kind === 'task' && (status === 'todo' || status === 'doing') && dueDate && dueDate <= day,
    ).length
    return {
      words: doneToday.length > 0 ? `You finished ${things(doneToday.length)} today` : 'The day is over',
      more: left > 0 ? `${left === 1 ? 'One is' : `${left} are`} left over. Tomorrow is fine.` : 'Nothing is left over. Enjoy the evening.',
    }
  }
  const more = alsoMatters(view, projects)
  const now = minuteOf(view.now, day)
  if (!current) {
    const next = plan?.blocks.find((block) => minutesOf(block.start) > now && tasks[block.taskId]!.status === 'todo')
    if (next) return { words: `Free until ${next.start}`, more: `Then ${quoted(tasks[next.taskId]!)}.` }
    return { words: plan ? 'That was everything for today' : 'Nothing to do right now', more }
  }
  const { title, kind } = tasks[current.taskId]!
  const ahead = kind === 'event' && current.start && minutesOf(current.start) > now
  return { lead: ahead ? `At ${current.start}:` : 'Now:', words: title, more }
}
