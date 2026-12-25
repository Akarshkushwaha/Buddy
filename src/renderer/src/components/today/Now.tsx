import { duration, minutesOf } from '@shared/time'
import type { Project, TodayView } from '@shared/types'
import { call, useAction } from '../../lib/api'
import { toast } from '../../lib/toast'
import { openTask } from '../TaskDialog'
import { finishTask } from '../TaskRow'
import { Button, cx, ProjectTag } from '../ui'
import { sayNow } from '../world/say'
import { doLater, moveToTomorrow, start, stop, undo } from './actions'
import { minuteOf } from './day'

/** The answer to "what do I do now?". */
export function Now({ view, projects }: { view: TodayView; projects: Map<number, Project> }) {
  const [act, busy] = useAction((work: () => Promise<unknown>) => work())
  // Ignored rather than disabled while busy: a disabled button would lose the keyboard focus.
  const run = (work: () => Promise<unknown>) => void (busy || act(work))
  if (!view.current) {
    const { words, more } = sayNow(view, projects)
    return (
      <>
        <p className="voice text-2xl text-balance">{words}</p>
        {more && <p className="mt-1.5 text-ink-2">{more}</p>}
      </>
    )
  }

  const { taskId, start: from, end: to, reason } = view.current
  const task = view.tasks[taskId]!
  const project = projects.get(task.projectId ?? -1)
  const running = task.status === 'doing'
  const event = task.kind === 'event'
  const startsIn = from ? minutesOf(from) - Math.floor(minuteOf(view.now, view.day)) : 0
  const ran = Math.floor((view.now - (task.startedAt ?? view.now)) / 60_000)
  const others = view.plan?.blocks.filter(
    (block) => !block.fixed && block.taskId !== taskId && ['todo', 'doing'].includes(view.tasks[block.taskId]!.status),
  )
  const movable = others?.length && view.plan?.blocks.some((block) => block.taskId === taskId && !block.fixed)

  const skip = async () => {
    // Closing it, not deleting it, keeps the next rounds of a repeating event.
    await call('tasks.update', taskId, { status: 'done' })
    toast(`Skipped: ${task.title}`, { action: undo(() => call('tasks.update', taskId, { status: 'todo' })) })
  }

  return (
    <>
      <button
        type="button"
        onClick={() => openTask(task)}
        className={cx('voice block text-left text-pretty wrap-anywhere', task.title.length > 70 ? 'text-xl' : 'text-2xl leading-[1.25]!')}
      >
        <span className={cx((running || (event && startsIn <= 0)) && 'highlight')}>{task.title}</span>
      </button>
      <p className="mt-2.5 text-ink-2">{event ? (startsIn > 0 ? `Starts in ${duration(startsIn)}` : `On now, until ${to}`) : reason}</p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-4 text-sm text-ink-3">
        {project && (
          <span className="flex min-w-0">
            <ProjectTag project={project} />
          </span>
        )}
        {from && to && (
          <span>
            {from} to {to}
          </span>
        )}
        {running && <span className="font-semibold text-ink">{ran < 1 ? 'Just started' : `Running for ${duration(ran)}`}</span>}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1">
        {event ? (
          <Button onClick={() => run(skip)}>Skip it</Button>
        ) : (
          <>
            <Button
              look="solid"
              className="h-10.5 px-6!"
              // The second half of a double click on Start must not finish the task.
              onClick={(click) => click.detail < 2 && run(() => (running ? finishTask(task) : start(task)))}
            >
              {running ? 'Done' : 'Start'}
            </Button>
            <Button className="h-10.5" onClick={() => run(() => (running ? stop(task) : finishTask(task)))}>
              {running ? 'Stop' : 'Done'}
            </Button>
            {movable && (
              <Button look="ghost" onClick={() => run(() => doLater(task))}>
                Later today
              </Button>
            )}
            <Button look="ghost" onClick={() => run(() => moveToTomorrow(task, view.day))}>
              Not today
            </Button>
          </>
        )}
      </div>
    </>
  )
}
