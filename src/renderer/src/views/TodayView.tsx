import { addDays, duration, longDay, toClock, toDay } from '@shared/time'
import { Page } from '../components/sheet/Sheet'
import { openTask } from '../components/TaskDialog'
import { TaskRow } from '../components/TaskRow'
import { Evening } from '../components/today/Evening'
import { Now } from '../components/today/Now'
import { PlanBar } from '../components/today/PlanBar'
import { Ruler } from '../components/today/Ruler'
import { useEveryMinute } from '../components/today/useEveryMinute'
import { Quiet, Week } from '../components/today/Week'
import { ProjectTag, Section } from '../components/ui'
import { BrainDump } from '../components/world/BrainDump'
import { useQuery } from '../lib/api'

export function TodayView() {
  const today = useQuery('today.get', [], ['tasks', 'plan', 'projects', 'settings'])
  const overviews = useQuery('projects.list', [], ['projects']).data
  const settings = useQuery('settings.get', [], ['settings']).data
  const activity = useQuery('activity.day', [today.data?.day ?? toDay(Date.now())], ['activity', 'projects'])
  useEveryMinute(() => {
    today.reload()
    activity.reload()
  })

  const view = today.data
  if (!view || !overviews || !settings) return null
  const projects = new Map(overviews.map((project) => [project.id, project]))
  const spent = activity.data

  if (Object.keys(view.tasks).length === 0) {
    return (
      <Page title="What is on your mind?">
        <p className="mb-4 text-ink-2">
          Work, exams, bills, calls, half-finished projects. In any order, typed or spoken. It becomes tasks, projects and notes, and
          from those your day gets planned.
        </p>
        <BrainDump />
      </Page>
    )
  }

  return (
    <Page quiet title={longDay(view.day)}>
      {view.dayOver ? <Evening view={view} projects={projects} /> : <Now view={view} projects={projects} />}
      <Section
        title={view.dayOver ? 'How the day went' : 'Your day'}
        aside={view.plan && `Planned at ${toClock(view.plan.createdAt)}${view.plan.source === 'rules' ? ', without AI' : ''}`}
      >
        {!view.dayOver && <PlanBar view={view} />}
        {view.plan ? (
          <Ruler view={view} projects={projects} spans={spent?.spans ?? []} dayEnd={settings.dayEnd} />
        ) : (
          view.unplanned.map((id) => {
            const task = view.tasks[id]!
            return <TaskRow key={id} task={task} project={projects.get(task.projectId ?? -1)} />
          })
        )}
        {spent && spent.totalMin > 0 && (
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-3">
            <span>So far:</span>
            {spent.byProject.map(({ projectId, minutes }) => {
              const project = projects.get(projectId ?? -1)
              return (
                <span key={projectId} className="inline-flex max-w-full gap-1.5">
                  {project ? <ProjectTag project={project} /> : 'No project'}
                  <span className="whitespace-nowrap text-ink">{duration(minutes)}</span>
                </span>
              )
            })}
          </p>
        )}
      </Section>
      {view.plan && view.plan.notToday.length > 0 && !view.dayOver && (
        <Section title="Not today">
          <ul>
            {view.plan.notToday.map(({ taskId, reason }) => (
              <li key={taskId} className="border-b border-line py-2 last:border-0">
                <button
                  type="button"
                  onClick={() => openTask(view.tasks[taskId]!)}
                  title={view.tasks[taskId]!.title}
                  className="text-left underline-offset-3 hover:underline"
                >
                  <span className="line-clamp-2 leading-snug wrap-anywhere">{view.tasks[taskId]!.title}</span>
                </button>
                <span className="block text-sm text-ink-3">{reason}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Week view={view} projects={projects} from={view.dayOver ? addDays(view.day, 2) : undefined} />
      <Quiet view={view} projects={projects} />
    </Page>
  )
}
