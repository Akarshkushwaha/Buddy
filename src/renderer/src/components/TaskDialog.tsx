import { type FormEvent, useEffect, useRef, useState } from 'react'
import { toClock, toDay, toMs } from '@shared/time'
import type { Priority, Repeat, Task, TaskInput, TaskKind } from '@shared/types'
import { call, useAction, useQuery } from '../lib/api'
import { createStore } from '../lib/store'
import { toast } from '../lib/toast'
import { undo } from './today/actions'
import { Button, cx, Dialog, Field, Select, TextArea, TextInput } from './ui'

interface Request {
  task: Task | null
  defaults: Partial<TaskInput>
}

const request = createStore<Request | null>(null)

/** Opens the editor for a task. Pass null and defaults to write a new one. */
export const openTask = (task: Task | null, defaults: Partial<TaskInput> = {}) => request.set({ task, defaults })

interface Draft {
  title: string
  kind: TaskKind
  notes: string
  priority: Priority
  dueDate: string
  dueTime: string
  estimateMin: string
  projectId: string
  repeat: Repeat | ''
  remindOn: string
  remindAt: string
}

function toDraft({ task, defaults }: Request): Draft {
  const from: Partial<TaskInput> = task ?? defaults
  return {
    title: from.title ?? '',
    kind: from.kind ?? 'task',
    notes: from.notes ?? '',
    priority: from.priority ?? 'normal',
    dueDate: from.dueDate ?? '',
    dueTime: from.dueTime ?? '',
    estimateMin: from.estimateMin ? String(from.estimateMin) : '',
    projectId: from.projectId ? String(from.projectId) : '',
    repeat: from.repeat ?? '',
    remindOn: from.remindAt ? toDay(from.remindAt) : '',
    remindAt: from.remindAt ? toClock(from.remindAt) : '',
  }
}

/** Rendered once, in App. Everything else calls openTask(). */
export function TaskDialog() {
  const current = request.use()
  const [draft, setDraft] = useState<Draft>(() => toDraft({ task: null, defaults: {} }))
  const [reminderTouched, setReminderTouched] = useState(false)
  const projects = useQuery('projects.list', [], ['projects']).data ?? []
  const close = () => request.set(null)
  // Filled in while rendering, not in an effect, so the last draft is never on screen for a frame.
  const [filledFor, setFilledFor] = useState<Request | null>(null)
  if (current !== filledFor) {
    setFilledFor(current)
    if (current) {
      setDraft(toDraft(current))
      setReminderTouched(false)
    }
  }

  // Opening a modal dialog puts the focus on its first button, which is Close.
  const title = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (current) title.current?.focus()
  }, [current])

  const set = <K extends keyof Draft>(key: K) => (event: { target: { value: string } }) => {
    if (key === 'remindOn' || key === 'remindAt') setReminderTouched(true)
    setDraft((before) => ({ ...before, [key]: event.target.value }))
  }

  const [save, saving] = useAction(async () => {
    const remindAt = draft.remindOn ? toMs(draft.remindOn, draft.remindAt || '09:00') : null
    const input: TaskInput = {
      title: draft.title,
      kind: draft.kind,
      notes: draft.notes,
      priority: draft.priority,
      dueDate: draft.dueDate || null,
      dueTime: draft.dueTime || null,
      estimateMin: Number(draft.estimateMin) || null,
      projectId: Number(draft.projectId) || null,
      repeat: draft.repeat || null,
      // Left out unless edited, so an automatic reminder keeps following the due time.
      ...(reminderTouched && { remindAt }),
    }
    if (current?.task) await call('tasks.update', current.task.id, input)
    else await call('tasks.create', input)
    close()
  })

  const [remove, removing] = useAction(async () => {
    const task = current?.task
    if (!task) return
    await call('tasks.remove', task.id)
    close()
    const { id: _, status: __, startedAt: ___, completedAt: ____, createdAt: _____, updatedAt: ______, ...input } = task
    toast(`Deleted: ${task.title}`, { action: undo(() => call('tasks.create', input)) })
  })

  const event = draft.kind === 'event'
  return (
    <Dialog
      open={current !== null}
      onClose={close}
      title={current?.task ? (event ? 'Change this event' : 'Change this task') : event ? 'New event' : 'New task'}
      footer={
        <>
          {current?.task && (
            <Button look="danger" className="mr-auto" busy={removing} onClick={() => void remove()}>
              Delete
            </Button>
          )}
          <Button look="ghost" onClick={close}>
            Cancel
          </Button>
          <Button look="solid" type="submit" form="task-form" busy={saving}>
            {current?.task ? 'Save changes' : event ? 'Add event' : 'Add task'}
          </Button>
        </>
      }
    >
      <form
        id="task-form"
        className="space-y-4"
        onSubmit={(submitted: FormEvent) => {
          submitted.preventDefault()
          void save()
        }}
      >
        <Field label="Title">
          {(id) => <TextInput id={id} ref={title} required value={draft.title} onChange={set('title')} />}
        </Field>
        <div role="radiogroup" aria-label="Kind" className="flex gap-1 rounded-md bg-wash p-1">
          {(['task', 'event'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              role="radio"
              aria-checked={draft.kind === kind}
              onClick={() => setDraft((before) => ({ ...before, kind }))}
              className={cx('h-7 flex-1 rounded-sm text-sm', draft.kind === kind ? 'bg-sheet font-medium' : 'text-ink-2')}
            >
              {kind === 'task' ? 'Task: work to finish' : 'Event: happens at a set time'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label={event ? 'Day' : 'Due'}>
            {(id) => <TextInput id={id} type="date" required={event} value={draft.dueDate} onChange={set('dueDate')} />}
          </Field>
          <Field label={event ? 'Starts' : 'Time'}>
            {(id) => <TextInput id={id} type="time" required={event} value={draft.dueTime} onChange={set('dueTime')} />}
          </Field>
          <Field label={event ? 'Length (min)' : 'Takes (min)'}>
            {(id) => (
              <TextInput id={id} type="number" min={1} value={draft.estimateMin} onChange={set('estimateMin')} />
            )}
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Project">
            {(id) => (
              <Select id={id} value={draft.projectId} onChange={set('projectId')}>
                <option value="">None</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Priority">
            {(id) => (
              <Select id={id} value={draft.priority} onChange={set('priority')}>
                <option value="high">High</option>
                <option value="normal">Normal</option>
                <option value="low">Low</option>
              </Select>
            )}
          </Field>
          <Field label="Repeats">
            {(id) => (
              <Select id={id} value={draft.repeat} onChange={set('repeat')}>
                <option value="">Never</option>
                <option value="daily">Every day</option>
                <option value="weekdays">Weekdays</option>
                <option value="weekly">Every week</option>
                <option value="monthly">Every month</option>
              </Select>
            )}
          </Field>
        </div>
        <fieldset className="grid grid-cols-3 gap-3">
          <Field label="Remind me on" className="col-span-2">
            {(id) => <TextInput id={id} type="date" value={draft.remindOn} onChange={set('remindOn')} />}
          </Field>
          <Field label="At">
            {(id) => <TextInput id={id} type="time" value={draft.remindAt} onChange={set('remindAt')} />}
          </Field>
        </fieldset>
        <Field label="Notes">{(id) => <TextArea id={id} value={draft.notes} onChange={set('notes')} />}</Field>
      </form>
    </Dialog>
  )
}
