import { ChevronLeft, ChevronRight } from 'lucide-react'
import { type KeyboardEvent, useState } from 'react'
import { addDays, clockOf, duration, longDay, minutesOf, toDay } from '@shared/time'
import type { ActivityDay, Day, Project } from '@shared/types'
import { minuteOf, toRuns } from '../components/today/day'
import { RunTip } from '../components/today/RunTip'
import { useEveryMinute } from '../components/today/useEveryMinute'
import { Page } from '../components/sheet/Sheet'
import { Button, cx, Empty, IconButton, projectColor, ProjectTag, Section, TextButton } from '../components/ui'
import { settingsPage } from '../components/settings/pages'
import { useQuery } from '../lib/api'
import { navigate } from '../lib/nav'

type Projects = Map<number, Project>

const MOST_APPS = 8

/** One lane per project over the hours of the day, longest first, with its total above it. */
function Lanes({ activity, projects }: { activity: ActivityDay; projects: Projects }) {
  const runs = toRuns(activity.spans, activity.day)
  const first = Math.floor(minuteOf(activity.spans[0]!.startedAt, activity.day) / 60)
  const last = Math.max(first + 2, Math.ceil(minuteOf(activity.spans.at(-1)!.endedAt, activity.day) / 60))
  const place = (minute: number) => ((minute - first * 60) / ((last - first) * 60)) * 100
  const every = Math.ceil((last - first) / 8)
  const hours = Array.from({ length: Math.floor((last - first) / every) + 1 }, (_, n) => first + n * every)

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const marks = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-run]')].sort(
      (a, b) => Number(a.dataset.run) - Number(b.dataset.run),
    )
    marks[marks.indexOf(document.activeElement as HTMLElement) + step]?.focus()
  }

  return (
    <div className="relative px-1.5" onKeyDown={onKeyDown}>
      <ul className="space-y-3">
        {activity.byProject.map(({ projectId, minutes }) => {
          const project = projects.get(projectId ?? -1)
          return (
            <li key={projectId}>
              <p className="flex items-baseline justify-between gap-4">
                <span className="flex min-w-0 font-semibold">{project ? <ProjectTag project={project} /> : 'No project'}</span>
                <span className="shrink-0">{duration(minutes)}</span>
              </p>
              <div className="relative mt-1 h-6 rounded-md bg-wash">
                {runs.map(
                  (run, index) =>
                    run.projectId === projectId && (
                      <span
                        key={run.from}
                        role="img"
                        data-run={index}
                        tabIndex={index === 0 ? 0 : -1}
                        aria-label={`${project?.name ?? 'No project'}, ${clockOf(Math.round(run.from))} to ${clockOf(Math.round(run.to))}`}
                        className="group/run absolute inset-y-0"
                        style={{ left: `${place(run.from)}%`, width: `${place(run.to) - place(run.from)}%` }}
                      >
                        <span
                          className={cx(
                            'absolute inset-y-1 right-px left-0 min-w-0.5 rounded-[3px] group-hover/run:opacity-75',
                            !project && 'bg-ink-3/50',
                          )}
                          style={{ background: project && projectColor(project.color) }}
                        />
                        <RunTip
                          run={run}
                          project={project}
                          className={cx('bottom-full mb-1', place(run.from) > 45 ? 'right-0' : 'left-0')}
                        />
                      </span>
                    ),
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <div className="relative mt-1.5 h-5 text-sm text-ink-3">
        {hours.map((hour) => (
          <span key={hour} className="absolute -translate-x-1/2" style={{ left: `${place(hour * 60)}%` }}>
            {hour}
          </span>
        ))}
      </div>
    </div>
  )
}

/** Horizontal strokes, longest first, with the time written at the end of each. */
function Apps({ rows }: { rows: { app: string; minutes: number }[] }) {
  const most = Math.max(...rows.map((row) => row.minutes))
  return (
    <ul className="space-y-2.5">
      {rows.map(({ app, minutes }) => (
        <li key={app} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] items-center gap-3">
          <span className="truncate" title={app}>
            {app}
          </span>
          <span className="flex items-center gap-2.5">
            <span
              aria-hidden
              className="h-3 min-w-1 rounded-[3px_7px_4px_6px] bg-accent/70"
              style={{ width: `calc((100% - 5.5rem) * ${minutes / most})` }}
            />
            <span className="text-sm whitespace-nowrap text-ink-2">{duration(minutes)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Compares the day with its plan. Only today's plan can be read, so other days count what was finished. */
function Comparison({ day, activity }: { day: Day; activity: ActivityDay }) {
  const today = useQuery('today.get', [], ['tasks', 'plan']).data
  const done = useQuery('tasks.list', [{ status: 'done' }], ['tasks']).data
  if (!today || !done) return null
  const real = activity.byProject.reduce((sum, { projectId, minutes }) => sum + (projectId === null ? 0 : minutes), 0)
  const finished = done.filter((task) => task.kind === 'task' && task.completedAt && toDay(task.completedAt) === day).length
  const result = `${duration(real)} went into your projects`
  if (day !== today.day) {
    return `${result}, and you finished ${finished === 1 ? 'one task' : `${finished || 'no'} tasks`}.`
  }
  if (!today.plan) return `${result} so far. There is no plan for today to compare it with.`
  const planned = today.plan.blocks
    .filter((block) => today.tasks[block.taskId]!.kind === 'task')
    .reduce((sum, block) => sum + minutesOf(block.end) - minutesOf(block.start), 0)
  return `Today's plan holds ${duration(planned)} of work. So far ${result}.`
}

export function ActivityView() {
  const today = toDay(Date.now())
  const [day, setDay] = useState(today)
  const { data: activity, reload } = useQuery('activity.day', [day], ['activity', 'projects'])
  const overviews = useQuery('projects.list', [], ['projects']).data
  const settings = useQuery('settings.get', [], ['settings']).data
  useEveryMinute(reload)
  if (!activity || !overviews || !settings) return null

  const projects: Projects = new Map(overviews.map((project) => [project.id, project]))
  const others = activity.byApp.slice(MOST_APPS)
  const openSettings = (
    <Button
      onClick={() => {
        settingsPage.set('privacy')
        navigate('settings')
      }}
    >
      Open settings
    </Button>
  )

  return (
    <Page
      title="Your time"
      aside={
        <div className="-ml-2 flex items-center gap-1">
          <IconButton icon={ChevronLeft} label="Previous day" onClick={() => setDay(addDays(day, -1))} />
          <span aria-live="polite" className="font-semibold">
            {day === today ? `Today, ${longDay(day).replace(/^\w+ /, '')}` : longDay(day)}
          </span>
          <IconButton icon={ChevronRight} label="Next day" disabled={day >= today} onClick={() => setDay(addDays(day, 1))} />
          {day !== today && (
            <TextButton className="ml-2 text-sm" onClick={() => setDay(today)}>
              Back to today
            </TextButton>
          )}
        </div>
      }
    >
      {activity.spans.length > 0 ? (
        <>
          <p className="voice text-xl">{duration(activity.totalMin)} at the computer</p>
          <p className="mt-1 mb-6 text-ink-2">
            <Comparison day={day} activity={activity} />
          </p>
          <Lanes activity={activity} projects={projects} />
          <Section title="In which apps">
            <Apps
              rows={[
                ...activity.byApp.slice(0, MOST_APPS),
                ...(others.length > 0
                  ? [{ app: `${others.length} more`, minutes: others.reduce((sum, { minutes }) => sum + minutes, 0) }]
                  : []),
              ]}
            />
          </Section>
        </>
      ) : !settings.watchActivity ? (
        <Empty title="I am not keeping track" action={openSettings}>
          Turn it on in settings, and this page shows where your days really go.
        </Empty>
      ) : (
        <Empty title={day === today ? 'Nothing written down yet today' : 'Nothing written down that day'} action={openSettings}>
          {day === today
            ? 'While you work, Buddy notes which app is in front, and this page fills in by itself.'
            : 'The computer was off, or time tracking was.'}
        </Empty>
      )}
      <p className="mt-9 text-sm text-ink-3">
        This stays on your computer. The only exception: when you ask Buddy about your time, the AI is given the totals.
        {activity.spans.length > 0 && !settings.watchActivity && ' Time tracking is off, so nothing new is added.'}
      </p>
    </Page>
  )
}
