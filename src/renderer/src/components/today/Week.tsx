import type { ReactNode } from 'react'
import { addDays, dayLabel } from '@shared/time'
import type { Project, TodayView, UpcomingItem } from '@shared/types'
import { navigate } from '../../lib/nav'
import { openTask } from '../TaskDialog'
import { ProjectTag, Section } from '../ui'

type Projects = Map<number, Project>

const Group = ({ label, children }: { label: string; children: ReactNode }) => (
  <li className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 border-b border-line py-2.5 last:border-0">
    <span className="font-semibold">{label}</span>
    <ul className="space-y-1.5">{children}</ul>
  </li>
)

export function UpcomingLine({ item, view, projects }: { item: UpcomingItem; view: TodayView; projects: Projects }) {
  const project = projects.get(item.projectId ?? -1)
  return (
    <li>
      <button type="button" className="block w-full text-left hover:underline" onClick={() => openTask(view.tasks[item.taskId]!)}>
        <span className="line-clamp-2 break-words">
          {item.dueTime && <span className="mr-1.5 text-ink-2">{item.dueTime}</span>}
          {item.title}
        </span>
      </button>
      {project && (
        <span className="flex text-sm text-ink-3">
          <ProjectTag project={project} />
        </span>
      )}
    </li>
  )
}

/** The next seven days. What happens every day is said once, so it does not bury the rest. */
export function Week({ view, projects, from = addDays(view.day, 1) }: { view: TodayView; projects: Projects; from?: string }) {
  const routine = { daily: new Map<number, UpcomingItem>(), weekdays: new Map<number, UpcomingItem>() }
  const days = view.upcoming
    .map(({ day, items }) => ({
      day,
      items: items.filter((item) => {
        if (item.repeat !== 'daily' && item.repeat !== 'weekdays') return true
        routine[item.repeat].set(item.taskId, item)
        return false
      }),
    }))
    .filter(({ day, items }) => day >= from && items.length > 0)
  const line = (item: UpcomingItem) => <UpcomingLine key={item.taskId} item={item} view={view} projects={projects} />
  return (
    <Section title="Next seven days">
      <ul>
        {days.map(({ day, items }) => (
          <Group key={day} label={dayLabel(day, view.day)}>
            {items.map(line)}
          </Group>
        ))}
        {routine.daily.size > 0 && <Group label="Every day">{[...routine.daily.values()].map(line)}</Group>}
        {routine.weekdays.size > 0 && <Group label="Weekdays">{[...routine.weekdays.values()].map(line)}</Group>}
        {days.length + routine.daily.size + routine.weekdays.size === 0 && (
          <li className="py-2 text-ink-3">Nothing has a date yet. Give a task a day and it shows up here.</li>
        )}
      </ul>
    </Section>
  )
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Active projects nobody has touched for a while. */
export function Quiet({ view, projects }: { view: TodayView; projects: Projects }) {
  const quiet = view.quiet.filter(({ projectId }) => projects.has(projectId))
  if (quiet.length === 0) return null
  return (
    <Section title="Gone quiet">
      <ul>
        {quiet.map(({ projectId, quietDays, tasksOpen, uncommitted }) => (
          <li key={projectId} className="border-b border-line last:border-0">
            <button type="button" onClick={() => navigate('projects', projectId)} className="group/quiet block w-full py-2.5 text-left">
              <span className="flex items-baseline justify-between gap-3">
                <span className="flex min-w-0 font-semibold group-hover/quiet:underline">
                  <ProjectTag project={projects.get(projectId)!} />
                </span>
                <span className="shrink-0">{count(quietDays, 'day')}</span>
              </span>
              <span className="block pl-4.5 text-sm text-ink-3">
                {[tasksOpen > 0 ? count(tasksOpen, 'open task') : 'No open tasks', uncommitted > 0 && count(uncommitted, 'uncommitted file')]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}
