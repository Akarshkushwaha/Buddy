import { CornerDownRight, Play, Square } from 'lucide-react'
import type { ReactNode } from 'react'
import { dayLabel, duration, toDay } from '@shared/time'
import type { Project, Task } from '@shared/types'
import { call, useAction } from '../lib/api'
import { toast } from '../lib/toast'
import { EventPin, Tick } from './sheet/drawings'
import { openTask } from './TaskDialog'
import { moveToTomorrow, start, stop, undo } from './today/actions'
import { cx, IconButton, ProjectTag } from './ui'

/** Marks a task done, with a way back. */
export async function finishTask(task: Task): Promise<void> {
  await call('tasks.update', task.id, { status: 'done' })
  toast(`Done: ${task.title}`, {
    action: undo(() => call('tasks.update', task.id, { status: task.status })),
  })
}

export function useTick(task: Task): () => void {
  const [toggle, busy] = useAction(async () => {
    if (task.status === 'done') await call('tasks.update', task.id, { status: 'todo' })
    else await finishTask(task)
  })
  // Not disabled while busy, which would lose the keyboard focus.
  return () => void (busy || toggle())
}

export function TaskCheck({ task, size = 22 }: { task: Task; size?: number }) {
  const tick = useTick(task)
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={task.status === 'done'}
      aria-label={`${task.title}: done`}
      onClick={tick}
      className="group/check -m-1 inline-flex shrink-0 rounded-md p-1"
    >
      <Tick done={task.status === 'done'} size={size} />
    </button>
  )
}

/** 'Today 17:00', 'Thursday', '14 Oct'. Late dates say so in words, not only in colour. */
export function DueLabel({ task, today }: { task: Pick<Task, 'dueDate' | 'dueTime' | 'status' | 'kind'>; today: string }) {
  if (!task.dueDate) return null
  const late = task.kind === 'task' && task.status !== 'done' && task.dueDate < today
  return (
    <span className={cx('whitespace-nowrap', late && 'font-semibold text-late')}>
      {late ? `Late, ${dayLabel(task.dueDate, today).replace('Y', 'y')}` : dayLabel(task.dueDate, today)}
      {task.dueTime && ` ${task.dueTime}`}
    </span>
  )
}

const repeats = { daily: 'Every day', weekdays: 'Weekdays', weekly: 'Every week', monthly: 'Every month' }

/**
 * One task or event: tick it, start it, push it to tomorrow, or click to edit.
 * Leave out what the surrounding list already says with `hideDue` and `hideProject`.
 */
export function TaskRow({
  task,
  project,
  hideDue,
  hideProject,
  mark,
}: {
  task: Task
  project?: Project
  hideDue?: boolean
  hideProject?: boolean
  /** Stands where the tick box would be. */
  mark?: ReactNode
}) {
  const today = toDay(Date.now())
  const [run] = useAction((work: () => Promise<unknown>) => work())
  const open = task.status === 'todo' || task.status === 'doing'
  const doing = task.status === 'doing'
  const facts = [
    task.priority === 'high' && open && (
      <span key="high" className="font-semibold text-late">
        Important
      </span>
    ),
    hideDue ? task.dueTime && <span key="due">{task.dueTime}</span> : task.dueDate && <DueLabel key="due" task={task} today={today} />,
    task.estimateMin && <span key="takes">{duration(task.estimateMin)}</span>,
    task.repeat && <span key="repeat">{repeats[task.repeat]}</span>,
    task.remindAt && open && !task.dueTime && <span key="remind">Reminder set</span>,
    !hideProject && project && (
      <span key="project" className="flex max-w-56 min-w-0">
        <ProjectTag project={project} />
      </span>
    ),
  ].filter(Boolean)
  return (
    <div data-task={task.id} className="group relative flex items-stretch gap-3.5">
      {mark ?? <span className="flex w-6 shrink-0 justify-center pt-2.5">{task.kind === 'event' ? <EventPin /> : <TaskCheck task={task} />}</span>}
      <div className="flex min-w-0 flex-1 flex-col justify-center border-b border-line py-2 group-last:border-transparent">
        <button
          type="button"
          data-title
          title={task.title}
          onClick={() => openTask(task)}
          className={cx(
            'w-fit max-w-full scroll-my-12 rounded-sm text-left leading-snug underline-offset-3 hover:underline',
            !open && 'text-ink-2',
            task.status === 'dropped' && 'line-through',
          )}
        >
          <span className={cx('line-clamp-2 wrap-anywhere', doing && 'highlight font-semibold')}>{task.title}</span>
        </button>
        {facts.length > 0 && <span className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-ink-3">{facts}</span>}
      </div>
      {open && task.kind === 'task' && (
        // Laid over the end of the row, so rows do not shift under the pointer.
        <span className="pointer-events-none absolute inset-y-px right-0 flex items-center bg-linear-to-r from-transparent to-sheet to-25% pl-7 opacity-0 transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
          <IconButton
            icon={doing ? Square : Play}
            label={doing ? 'Stop working on this' : 'Start now'}
            onClick={() => void run(() => (doing ? stop(task) : start(task)))}
          />
          <IconButton icon={CornerDownRight} label="Move to tomorrow" onClick={() => void run(() => moveToTomorrow(task, today))} />
        </span>
      )}
    </div>
  )
}
