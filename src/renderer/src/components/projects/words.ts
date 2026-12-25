import { dayLabel, daysBetween, duration, toDay } from '@shared/time'
import type { Day, Ms, ProjectOverview } from '@shared/types'

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** 'just now', '3 hours ago', 'yesterday', '71 days ago', '4 months ago'. */
export function ago(at: Ms, now: Ms): string {
  const minutes = Math.floor((now - at) / 60_000)
  const hours = Math.round(minutes / 60)
  const days = daysBetween(toDay(at), toDay(now))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  // At 1 in the morning, 11 in the evening was 'two hours ago', not 'yesterday'.
  if (days === 0 || hours < 6) return `${plural(hours, 'hour')} ago`
  if (days === 1) return 'yesterday'
  if (days < 100) return `${days} days ago`
  return days < 700 ? `${Math.round(days / 30.4)} months ago` : `${plural(Math.floor(days / 365), 'year')} ago`
}

/** 'Due today', 'Due Tuesday', 'Was due 20 Dec'. */
export function dueWords(deadline: Day, today: Day): string {
  const label = dayLabel(deadline, today).replace(/^(Today|Tomorrow|Yesterday)$/, (word) => word.toLowerCase())
  return `${deadline < today ? 'Was due' : 'Due'} ${label}`
}

/** An open task without an estimate counts as this long, as it does in the day plan. */
const UNKNOWN_MIN = 30
/** A project that needs more than this every day leaves no room for the others. */
const MOST_PER_DAY = 3 * 60

export interface Outlook {
  tone: 'late' | 'risk' | 'fine'
  text: string
}

/** Compares the work left with the days left until the deadline. */
export function outlook(
  { tasksTotal, tasksOpen, minutesLeft }: Pick<ProjectOverview, 'tasksTotal' | 'tasksOpen' | 'minutesLeft'>,
  unestimated: number,
  deadline: Day,
  today: Day,
): Outlook {
  const days = daysBetween(today, deadline)
  if (tasksTotal > 0 && tasksOpen === 0) return { tone: 'fine', text: 'All tasks done' }
  if (days < 0) return { tone: 'late', text: `${plural(-days, 'day')} late` }
  const left = days === 0 ? 'Last day' : `${plural(days, 'day')} left`
  if (tasksTotal === 0) return { tone: 'fine', text: `${left}, no tasks yet` }
  const perDay = Math.ceil((minutesLeft + unestimated * UNKNOWN_MIN) / Math.max(days, 1) / 10) * 10
  if (perDay > MOST_PER_DAY) {
    return { tone: 'risk', text: `At risk: ${duration(perDay)} ${days <= 1 ? 'still to do' : 'a day needed'}` }
  }
  return { tone: 'fine', text: perDay < 30 ? left : `${left}, ${duration(perDay)} a day` }
}
