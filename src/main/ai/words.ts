import { addDays, clockOf, dayLabel, duration, minutesOf, toDay, toMs } from '@shared/time'
import type { Clock, Day, Ms, Project, ProjectOverview, Task, TaskInput } from '@shared/types'

// How tasks, projects and days are written for the model, and how its answers are read back.

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short' })
const datedDay = (day: Day) => `${weekday.format(toMs(day))} ${day}`

/** "today", "tomorrow" or "Tue 2026-12-29". */
const plainDay = (day: Day, today: Day): string =>
  day === today ? 'today' : day === addDays(today, 1) ? 'tomorrow' : datedDay(day)

/** The next days with their dates, because models are bad at counting them. */
export const calendar = (today: Day, days: number): string =>
  Array.from({ length: days }, (_, i) => datedDay(addDays(today, i + 1))).join(', ')

/** For people: "today", "tomorrow 10:00", "Tuesday". */
export function spokenDay(day: Day, time: Clock | null, today: Day): string {
  const label = dayLabel(day, today).replace(/^(?:Today|Tomorrow|Yesterday)$/, (word) => word.toLowerCase())
  return time ? `${label} ${time}` : label
}

const EVERY = { daily: 'every day', weekdays: 'every weekday', weekly: 'every week', monthly: 'every month' }

export function describeTask(task: Task, today: Day, projects: Pick<Project, 'id' | 'name'>[], planned?: string): string {
  const project = projects.find(({ id }) => id === task.projectId)
  const facts: string[] = []
  if (task.status === 'doing') facts.push('in progress')
  if (task.status === 'done' || task.status === 'dropped') facts.push(task.status)
  if (task.kind === 'event') {
    const end = task.dueTime && clockOf(minutesOf(task.dueTime) + (task.estimateMin ?? 60))
    facts.push(`event ${plainDay(task.dueDate!, today)}${end ? ` ${task.dueTime}-${end}` : ''}`)
  } else if (task.dueDate) {
    const late = task.dueDate < today && task.status !== 'done' ? 'LATE, was due' : 'due'
    facts.push(`${late} ${plainDay(task.dueDate, today)}${task.dueTime ? ` ${task.dueTime}` : ''}`)
  }
  if (task.kind === 'task' && task.estimateMin) facts.push(`${task.estimateMin} min`)
  if (task.priority !== 'normal') facts.push(`${task.priority} priority`)
  if (task.repeat) facts.push(EVERY[task.repeat])
  if (planned) facts.push(`planned ${planned}`)
  return `[${task.id}] ${task.title}${project ? ` (${project.name})` : ''}${facts.length ? `: ${facts.join(', ')}` : ''}`
}

export function describeProject(project: ProjectOverview, today: Day): string {
  const facts = [`${project.tasksDone} of ${project.tasksTotal} tasks done`]
  if (project.status !== 'active') facts.unshift(project.status)
  if (project.tasksLate) facts.push(`${project.tasksLate} late`)
  if (project.minutesLeft) facts.push(`${duration(project.minutesLeft)} of work left`)
  if (project.deadline) facts.push(`deadline ${plainDay(project.deadline, today)}`)
  if (project.quietDays > 1) facts.push(`untouched for ${project.quietDays} days`)
  if (project.git?.uncommitted) facts.push(`${project.git.uncommitted} uncommitted files`)
  return `${project.name}: ${facts.join(', ')}`
}

export const isDay = (text: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(text) && toDay(toMs(text)) === text
export const isClock = (text: string): boolean => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text)
export const isMoment = (text: string): boolean => text[10] === 'T' && isDay(text.slice(0, 10)) && isClock(text.slice(11))
export const momentToMs = (text: string): Ms => toMs(text.slice(0, 10), text.slice(11))

/** Letters with their vowel signs and digits only, so "Ledger line" and "ledgerline" are the same name. */
export const squash = (text: string): string => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '')

/** An open task that already says this. "Gym" on Monday and "Gym" on Friday are two things, though. */
export function alreadyOpen(input: TaskInput, open: Task[]): Task | undefined {
  const name = (title: string) => squash(title) || title.trim()
  const onADay = input.dueDate && (input.kind === 'event' || input.repeat)
  return open.find((task) => name(task.title) === name(input.title) && (!onADay || task.dueDate === input.dueDate))
}

export const sameProject = <P extends { name: string }>(name: string, projects: P[]): P | undefined =>
  projects.find((project) => squash(project.name) === squash(name))

/** The project a name clearly refers to, even when it is shortened or has extra words around it. */
export function closestProject<P extends { name: string }>(name: string, projects: P[]): P | undefined {
  const wanted = squash(name)
  const close = projects.filter((project) => {
    const own = squash(project.name)
    return wanted.length > 2 && own.length > 2 && (own.includes(wanted) || wanted.includes(own))
  })
  return sameProject(name, projects) ?? (close.length === 1 ? close[0] : undefined)
}

/** Whether the user named this site themselves: "open github" allows github.com, not github.evil.com. */
export function namedByUser({ hostname }: URL, said: string): boolean {
  const host = hostname.replace(/^www\./, '')
  if (new RegExp(`(?<![\\w.-])(?:www\\.)?${host.replace(/[.[\]]/g, '\\$&')}(?![\\w-]|\\.\\w)`, 'i').test(said)) return true
  const spoken = said.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  // "hacker news" also counts as "hackernews".
  const names = new Set(spoken.flatMap((word, i) => [word, word + (spoken[i + 1] ?? '')]))
  const labels = host.match(/^(.+)\.(?:com|org)$/)?.[1]?.split('.')
  return labels?.every((label) => names.has(label)) ?? false
}
