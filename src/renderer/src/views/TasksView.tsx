import { type KeyboardEvent, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { addDays, dayLabel, daysBetween, duration, longDay, toDay } from '@shared/time'
import type { Day, Project, Task } from '@shared/types'
import { Page } from '../components/sheet/Sheet'
import { openTask } from '../components/TaskDialog'
import { DueLabel, finishTask, TaskRow } from '../components/TaskRow'
import { undo } from '../components/today/actions'
import { Button, cx, Empty, Select, TextButton, TextInput } from '../components/ui'
import { call, useAction, useQuery } from '../lib/api'
import { navigate } from '../lib/nav'
import { toast } from '../lib/toast'

interface Group {
  title: string
  tasks: Task[]
  /** One day: the rows leave out the date and the heading adds up the work. */
  day?: Day
}

function openGroups(tasks: Task[], today: Day): Group[] {
  const groups: Group[] = [
    { title: 'Late', tasks: [] },
    ...Array.from({ length: 7 }, (_, n) => addDays(today, n)).map((day) => ({ title: dayLabel(day, today), day, tasks: [] })),
    { title: 'Later', tasks: [] },
    { title: 'No date', tasks: [] },
  ]
  for (const task of tasks) {
    const days = task.dueDate ? daysBetween(today, task.dueDate) : null
    groups[days === null ? 9 : days < 0 ? 0 : days < 7 ? days + 1 : 8]!.tasks.push(task)
  }
  return groups.filter((group) => group.tasks.length > 0)
}

function doneGroups(tasks: Task[], today: Day): Group[] {
  const days = new Map<Day, Task[]>()
  for (const task of tasks) {
    const day = toDay(task.completedAt ?? task.updatedAt)
    days.set(day, [...(days.get(day) ?? []), task])
  }
  return [...days].map(([day, done]) => ({ title: day >= addDays(today, -1) ? dayLabel(day, today) : longDay(day), tasks: done }))
}

const titles = () => [...document.querySelectorAll<HTMLElement>('[data-list] [data-title]')]

/** Adds one task per line of typing and says what was understood. */
function AddTask({ projectId, projects, today }: { projectId: number | null; projects: Map<number, Project>; today: Day }) {
  const field = useRef<HTMLInputElement>(null)
  const [line, setLine] = useState('')
  const [added, setAdded] = useState<Task | null>(null)
  const [add] = useAction(async () => {
    if (!line.trim()) return
    setLine('')
    try {
      setAdded(await call('tasks.quickAdd', line, projectId ? { projectId } : undefined))
    } catch (error) {
      // Nothing typed is lost, unless the next line is already being written.
      setLine((next) => next || line)
      throw error
    }
  })
  const [takeBack] = useAction(async (task: Task) => {
    await call('tasks.remove', task.id)
    setAdded(null)
    field.current?.focus()
  })

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const typing = (event.target as HTMLElement).closest?.('input, textarea, select, [contenteditable=true], dialog[open]')
      if (event.key !== 'n' || event.ctrlKey || event.altKey || event.metaKey || typing) return
      event.preventDefault()
      field.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const project = projects.get(added?.projectId ?? -1)
  return (
    <form
      className="mb-6"
      onSubmit={(event) => {
        event.preventDefault()
        void add()
      }}
    >
      <div className="flex items-center gap-2">
        <TextInput
          ref={field}
          data-add
          aria-label="Add a task"
          placeholder="Pay rent tomorrow 5pm !high #Ledgerline"
          value={line}
          onChange={(event) => setLine(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown') return
            event.preventDefault()
            titles()[0]?.focus()
          }}
        />
        <Button type="submit">Add</Button>
      </div>
      <div role="status" className="mt-2 flex min-h-5 flex-wrap items-baseline gap-x-3 text-sm text-ink-3">
        {added ? (
          <>
            <span className="max-w-full truncate text-ink">Added: {added.title}</span>
            {added.dueDate ? <DueLabel task={added} today={today} /> : <span>No date</span>}
            {added.priority !== 'normal' && <span>{added.priority === 'high' ? 'High' : 'Low'} priority</span>}
            {project && <span>{project.name}</span>}
            <TextButton onClick={() => openTask(added)}>Change</TextButton>
            <TextButton onClick={() => void takeBack(added)}>Undo</TextButton>
          </>
        ) : (
          <>
            <span>A day, a time, !high and #project are understood.</span>
            <TextButton onClick={() => openTask(null, projectId ? { projectId } : {})}>Fill in a form</TextButton>
          </>
        )}
      </div>
    </form>
  )
}

/** Every task there is. `id` is one to open at once, from a clicked reminder. */
export function TasksView({ id: asked }: { id?: number }) {
  const today = toDay(Date.now())
  const [showDone, setShowDone] = useState(false)
  const [search, setSearch] = useState('')
  const [only, setOnly] = useState('all')
  const tasks = useQuery('tasks.list', [{ status: showDone ? 'done' : 'open' }], ['tasks']).data
  const overviews = useQuery('projects.list', [], ['projects']).data
  const projects = useMemo(() => new Map(overviews?.map((project) => [project.id, project])), [overviews])
  const wanted = useDeferredValue(search.trim().toLowerCase())

  useEffect(() => {
    if (!asked || !tasks) return
    navigate('tasks')
    const task = tasks.find(({ id }) => id === asked)
    if (task) openTask(task)
  }, [asked, tasks])

  const groups = useMemo(() => {
    const matching = (tasks ?? []).filter(
      (task) =>
        // For a moment after switching, the other list is still here. Closed events were never work.
        (task.status === 'done') === showDone &&
        !(showDone && task.kind === 'event') &&
        (only === 'all' || String(task.projectId ?? 'none') === only) &&
        `${task.title} ${task.notes} ${projects.get(task.projectId ?? -1)?.name ?? ''}`.toLowerCase().includes(wanted),
    )
    return showDone ? doneGroups(matching, today) : openGroups(matching, today)
  }, [tasks, projects, wanted, only, showDone, today])

  const [toggle] = useAction(async (task: Task) => {
    if (task.status === 'done') await call('tasks.update', task.id, { status: 'todo' })
    else await finishTask(task)
  })
  const [bringForward] = useAction(async (late: Task[]) => {
    await Promise.all(late.map(({ id }) => call('tasks.update', id, { dueDate: today })))
    toast(`Moved ${late.length === 1 ? 'one task' : `${late.length} tasks`} to today`, {
      action: undo(() => Promise.all(late.map(({ id, dueDate }) => call('tasks.update', id, { dueDate })))),
    })
  })

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    const row = target.closest<HTMLElement>('[data-task]')
    if (!row || event.ctrlKey || event.altKey || event.metaKey) return
    const all = titles()
    const index = all.findIndex((title) => row.contains(title))
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const next = all[index + (event.key === 'ArrowDown' ? 1 : -1)]
      if (next) next.focus()
      else if (event.key === 'ArrowUp') document.querySelector<HTMLElement>('[data-add]')?.focus()
    } else if (event.key === 'x' || (event.key === ' ' && target === all[index])) {
      event.preventDefault()
      const task = tasks?.find(({ id }) => String(id) === row.dataset.task)
      if (!task || task.kind === 'event') return
      // The row is about to leave the list, so move on before the focus is lost with it.
      ;(all[index + 1] ?? all[index - 1])?.focus()
      void toggle(task)
    }
  }

  if (!tasks || !overviews) return null
  const filtered = wanted !== '' || only !== 'all'
  return (
    <Page
      title={showDone ? 'What you finished' : 'All tasks'}
      aside={
        <>
          {!showDone && <AddTask projectId={Number(only) || null} projects={projects} today={today} />}
          <div className="flex items-center gap-2">
            <TextInput
              type="search"
              aria-label="Search tasks"
              placeholder="Search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="min-w-0 flex-1"
            />
            <Select aria-label="Project" value={only} onChange={(event) => setOnly(event.target.value)} className="w-36">
              <option value="all">All projects</option>
              {overviews.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
              <option value="none">No project</option>
            </Select>
            <Button look="ghost" onClick={() => setShowDone(!showDone)}>
              {showDone ? 'Open ones' : 'Done ones'}
            </Button>
          </div>
        </>
      }
    >
      <div data-list className="pt-3" onKeyDown={onKeyDown}>
        {groups.map(({ title, day, tasks: rows }) => {
          const work = day ? rows.reduce((sum, task) => sum + (task.estimateMin ?? 0), 0) : 0
          return (
            <section key={title} className="mb-7">
              <div className="sticky top-0 z-10 flex min-h-9 items-baseline gap-3 bg-sheet pb-0.5">
                <h3 className={cx('voice text-xl', title === 'Late' && 'text-late')}>{title}</h3>
                {title === 'Late' ? (
                  <Button look="ghost" className="ml-auto h-7!" onClick={() => void bringForward(rows)}>
                    {rows.length === 1 ? 'Move it to today' : `Move all ${rows.length} to today`}
                  </Button>
                ) : (
                  <span className="ml-auto text-sm text-ink-3">
                    {[rows.length > 3 && `${rows.length} things`, work > 0 && duration(work)].filter(Boolean).join(', ')}
                  </span>
                )}
              </div>
              {rows.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  project={projects.get(task.projectId ?? -1)}
                  hideDue={showDone || day !== undefined}
                />
              ))}
            </section>
          )
        })}
      </div>
      {groups.length === 0 &&
        (filtered ? (
          <Empty
            title="No task matches."
            action={
              <Button
                onClick={() => {
                  setSearch('')
                  setOnly('all')
                }}
              >
                Show all tasks
              </Button>
            }
          />
        ) : showDone ? (
          <Empty title="Nothing finished yet">Tick a task and it moves here, sorted by day.</Empty>
        ) : (
          <Empty title="Nothing to do. Really.">Write the first task above, or say “Hey Buddy, I have to…”.</Empty>
        ))}
    </Page>
  )
}
