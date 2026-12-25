import { addDays, duration } from '@shared/time'
import type { Project, Task, TodayView } from '@shared/types'
import { call, useAction } from '../../lib/api'
import { toast } from '../../lib/toast'
import { openTask } from '../TaskDialog'
import { DueLabel, TaskCheck } from '../TaskRow'
import { Button, cx, ProjectTag, Section } from '../ui'
import { sayNow } from '../world/say'
import { undo } from './actions'
import { UpcomingLine } from './Week'

type Projects = Map<number, Project>

function Line({ task, view, projects }: { task: Task; view: TodayView; projects: Projects }) {
  const project = projects.get(task.projectId ?? -1)
  const late = task.status !== 'done' && task.dueDate !== null && task.dueDate < view.day
  return (
    <li className="flex gap-3 py-1.5">
      <span className="flex h-[1.4rem] items-center">
        <TaskCheck task={task} />
      </span>
      <span className="min-w-0">
        <button type="button" onClick={() => openTask(task)} className="block text-left hover:underline">
          <span className={cx('line-clamp-2 break-words', task.status === 'doing' && 'highlight')}>{task.title}</span>
        </button>
        <span className="flex flex-wrap gap-x-3 text-sm text-ink-3">
          {project && (
            <span className="flex min-w-0">
              <ProjectTag project={project} />
            </span>
          )}
          {late && <DueLabel task={task} today={view.day} />}
        </span>
      </span>
    </li>
  )
}

/** The end of the day: what got done, what is left, and what tomorrow brings. */
export function Evening({ view, projects }: { view: TodayView; projects: Projects }) {
  const done = view.doneToday.map((id) => view.tasks[id]!)
  // The same tasks tasks.moveUnfinished moves.
  const left = Object.values(view.tasks).filter(
    (task) => task.kind === 'task' && ['todo', 'doing'].includes(task.status) && task.dueDate !== null && task.dueDate <= view.day,
  )
  // Not due yet, so it is not left over, but someone is still on it.
  const running = Object.values(view.tasks).find((task) => task.status === 'doing' && !left.includes(task))
  const tomorrow = view.upcoming.find(({ day }) => day === addDays(view.day, 1))?.items ?? []
  const work = tomorrow.reduce((sum, item) => sum + (item.kind === 'task' ? (item.estimateMin ?? 0) : 0), 0)

  const [moveAll, moving] = useAction(async () => {
    const moved = await call('tasks.moveUnfinished', addDays(view.day, 1))
    toast(`Moved ${moved === 1 ? 'one task' : `${moved} tasks`} to tomorrow`, {
      action: undo(() => Promise.all(left.map(({ id, dueDate }) => call('tasks.update', id, { dueDate })))),
    })
  })

  const { words, more } = sayNow(view, projects)
  return (
    <>
      <p className="voice text-2xl text-balance">{words}</p>
      <p className="mt-1.5 text-ink-2">{more}</p>
      {left.length > 0 && (
        <Button look="solid" busy={moving} className="mt-4 h-10.5" onClick={() => void moveAll()}>
          {left.length === 1 ? 'Move it to tomorrow' : `Move all ${left.length} to tomorrow`}
        </Button>
      )}
      {running && (
        <ul className="mt-5">
          <Line task={running} view={view} projects={projects} />
        </ul>
      )}
      {left.length > 0 && (
        <Section title="Left over">
          <ul>
            {left.map((task) => (
              <Line key={task.id} task={task} view={view} projects={projects} />
            ))}
          </ul>
        </Section>
      )}
      <Section title="Done">
        <ul>
          {done.map((task) => (
            <Line key={task.id} task={task} view={view} projects={projects} />
          ))}
        </ul>
        {done.length === 0 && <p className="text-ink-2">Nothing was ticked off today. That happens.</p>}
      </Section>
      <Section title="Tomorrow" aside={work > 0 && `${duration(work)} of work`}>
        <ul className="space-y-2">
          {tomorrow.map((item) => (
            <UpcomingLine key={item.taskId} item={item} view={view} projects={projects} />
          ))}
        </ul>
        {tomorrow.length === 0 && <p className="text-ink-2">Nothing yet. A free day, or one to fill.</p>}
      </Section>
    </>
  )
}
