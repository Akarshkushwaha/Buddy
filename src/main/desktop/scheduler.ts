import { addDays, dayLabel, daysBetween, duration, toClock, toMs } from '@shared/time'
import type { Events } from '@shared/api'
import type { Day, Ms, ProjectOverview, Settings, Task, TodayView } from '@shared/types'
import { all } from '../db'
import { firstTime } from '../db/history'
import { listOverviews } from '../db/projects'
import { getSettings } from '../db/settings'
import { closePastEvents, dueReminders, markReminded } from '../db/tasks'
import { scanAll } from '../git'
import { makePlan } from '../planner'
import { todayView } from '../today'
import { every } from './every'

const MINUTE = 60_000
const TICK = 20_000
const SCAN_EVERY = 10 * MINUTE
/** A check-in keeps this distance from anything else he said by himself. */
const APART = 20 * MINUTE
/** After this the evening is over and a review would only disturb. */
const REVIEW_FOR = 120 * MINUTE

export interface Notice {
  title: string
  body: string
  /** The same in Buddy's own words, for when he says it himself. */
  says: string
  /** Where a click leads. */
  open: Events['navigate']
}

export interface Moment {
  now: Ms
  settings: Settings
  /** Someone is at the computer. */
  present: boolean
  /** He is listening, working or talking already. */
  busy: boolean
  reminders: Task[]
  view: TodayView
  projects: ProjectOverview[]
  /** What went out today, by key. */
  sent: { key: string; at: Ms }[]
}

/** What to send now. The key makes sure it goes out once. */
export type Decision = { key: string; notice: Notice } | { key: string; makePlan: true } | null

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function decide(moment: Moment): Decision {
  const { now, settings, present, busy, reminders, view, sent } = moment
  const { day } = view
  if (!settings.onboarded) return null
  // The user chose this time, so a reminder goes out even at night or while the computer is idle.
  if (reminders.length > 0) return { key: `reminder:${now}`, notice: remind(moment) }
  if (!present || busy) return null

  const wasSent = (key: string) => sent.some((entry) => entry.key === key)
  const from = toMs(day, settings.dayStart)
  const until = toMs(day, settings.dayEnd)
  if (now >= until) {
    const key = `review:${day}`
    const notice = now < until + REVIEW_FOR && !wasSent(key) ? review(view) : null
    return notice && { key, notice }
  }
  if (now < from) return null

  const planKey = `plan:${day}`
  if (!wasSent(planKey)) {
    if (!view.plan) return { key: planKey, makePlan: true }
    // Someone who planned the day themselves this morning does not need to hear about it.
    if (view.plan.createdAt < from) return { key: planKey, notice: planned(view.plan.headline) }
  }

  if (settings.checkInMin === 0) return null
  const checkIns = sent.filter((entry) => entry.key.startsWith(`checkin:${day}:`))
  const since = Math.max(from, view.plan?.createdAt ?? 0, ...checkIns.map((entry) => entry.at))
  if (now - since < settings.checkInMin * MINUTE || sent.some((entry) => now - entry.at < APART)) return null
  if (inEvent(view, now)) return null
  const notice =
    checkIns.length % 2 === 1
      ? (atRisk(moment, checkIns.length) ?? next(view))
      : (next(view) ?? atRisk(moment, checkIns.length))
  return notice && { key: `checkin:${day}:${checkIns.length}`, notice }
}

function remind({ reminders, projects, view }: Moment): Notice {
  if (reminders.length > 1) {
    const titles = reminders.map((task) => (task.dueTime ? `${task.dueTime} ${task.title}` : task.title))
    return {
      title: plural(reminders.length, 'reminder'),
      body: titles.join('\n'),
      says: `Hey, ${reminders.length} things are up: ${reminders.map((task) => task.title).join(', ')}.`,
      open: { view: 'tasks' },
    }
  }
  const task = reminders[0]!
  const project = projects.find(({ id }) => id === task.projectId)?.name
  const when = task.dueDate && dayLabel(task.dueDate, view.day) + (task.dueTime ? ` at ${task.dueTime}` : '')
  const body = [when, project].filter(Boolean).join(', ')
  return {
    title: task.title,
    body: body || 'You asked to be reminded.',
    says: `Hey, don't forget: ${task.title}${task.dueTime ? `, at ${task.dueTime}` : ''}.`,
    open: { view: 'tasks', id: task.id },
  }
}

const planned = (headline: string): Notice => ({
  title: 'Your day is planned',
  body: headline,
  says: `I've planned your day. ${headline}`,
  open: { view: 'today' },
})

function review({ day, tasks, doneToday }: TodayView): Notice | null {
  const done = doneToday.length
  const left = openWork(tasks).filter((task) => task.dueDate !== null && task.dueDate <= day).length
  if (done === 0 && left === 0) return null
  const body =
    left === 0
      ? `${done} done today, nothing left over.`
      : `${done > 0 ? `${done} done today, ${left} left` : `${left} left today`}. Move ${left === 1 ? 'it' : 'them'} to tomorrow?`
  return { title: 'That was today', body, says: `That's it for today. ${body}`, open: { view: 'today' } }
}

const openWork = (tasks: TodayView['tasks']) =>
  Object.values(tasks).filter((task) => task.kind === 'task' && (task.status === 'todo' || task.status === 'doing'))

/** The next thing to do, how much is left today and how far behind the day is. */
function next(view: TodayView): Notice | null {
  const task = view.current && view.tasks[view.current.taskId]
  if (!task) return null
  const today = new Set([...(view.plan?.blocks.map((block) => block.taskId) ?? []), ...view.unplanned, task.id])
  const left = openWork(view.tasks).filter(({ id }) => today.has(id)).length
  const behind = view.behindMin > 0 ? `, ${duration(view.behindMin)} behind the plan` : ''
  const body = `${left} left today${behind}.`
  return { title: `Now: ${task.title}`, body, says: `Next up is ${task.title}. ${body}`, open: { view: 'today' } }
}

/** One project that needs attention, a different one each time. */
function atRisk({ projects, view: { day } }: Moment, turn: number): Notice | null {
  const risky = projects.filter(
    ({ status, deadline, quietDays, tasksOpen, tasksTotal }) =>
      status === 'active' &&
      ((deadline !== null && daysBetween(day, deadline) <= 7) || quietDays >= 7) &&
      (tasksOpen > 0 || (deadline !== null && tasksTotal === 0)),
  )
  const project = risky[Math.floor(turn / 2) % risky.length]
  if (!project) return null
  const facts = [
    project.tasksTotal > 0 ? `${project.tasksDone} of ${project.tasksTotal} done` : 'No tasks yet',
    project.deadline && dueWords(project.deadline, day),
    project.quietDays >= 2 && `quiet for ${project.quietDays} days`,
  ]
  const body = `${facts.filter(Boolean).join(', ')}.`
  return {
    title: project.name,
    body,
    says: `Have a look at ${project.name} soon. ${body}`,
    open: { view: 'projects', id: project.id },
  }
}

function dueWords(due: Day, today: Day): string {
  const days = daysBetween(today, due)
  if (days < 0) return `${plural(-days, 'day')} late`
  if (days === 0) return 'due today'
  return days === 1 ? 'due tomorrow' : `due in ${days} days`
}

function inEvent({ plan, tasks }: TodayView, now: Ms): boolean {
  const clock = toClock(now)
  return (plan?.blocks ?? []).some(
    (block) => tasks[block.taskId]?.kind === 'event' && block.start <= clock && clock < block.end,
  )
}

interface Tools {
  notify: (notice: Notice) => void
  present: () => boolean
  busy: () => boolean
}

export async function tick({ notify, present, busy }: Tools, now: Ms = Date.now()): Promise<void> {
  closePastEvents(now)
  const settings = getSettings()
  if (!settings.onboarded) return
  const view = todayView(now)
  const reminders = dueReminders(now)
  const decision = decide({
    now,
    settings,
    present: present(),
    busy: busy(),
    reminders,
    view,
    projects: listOverviews(now),
    sent: all('SELECT key, at FROM sent WHERE at >= ?', toMs(addDays(view.day, -1))),
  })
  if (!decision || !firstTime(decision.key, now)) return
  if ('notice' in decision) {
    // Marked first: a reminder that fails to show must not come back every 20 seconds.
    for (const task of reminders) markReminded(task.id, now)
    notify(decision.notice)
  } else if (openWork(view.tasks).length > 0) {
    notify(planned((await makePlan(undefined, now)).headline))
  }
}

export function startScheduler(tools: Tools): void {
  let busy = false
  const run = async () => {
    // Making a plan can take longer than one tick.
    if (busy) return
    busy = true
    try {
      await tick(tools)
    } catch (error) {
      console.error('The reminder check failed:', error)
    } finally {
      busy = false
    }
  }
  const scan = () => void scanAll().catch((error: unknown) => console.error('Reading the repositories failed:', error))
  void run()
  scan()
  every(TICK, () => void run())
  every(SCAN_EVERY, scan)
}
