import { useEffect, useState } from 'react'
import { duration, toDay } from '@shared/time'
import type { Day, Project, ProjectInput, ProjectOverview, ProjectStatus, Task } from '@shared/types'
import { call, useAction, useNow, useQuery } from '../../lib/api'
import { navigate } from '../../lib/nav'
import { SettingRow } from '../settings/SettingRow'
import { Page } from '../sheet/Sheet'
import { TaskRow } from '../TaskRow'
import { Button, cx, Section, Select, TextButton, TextInput } from '../ui'
import { AddTasks } from './AddTasks'
import { InlineText } from './InlineText'
import { RemoveProject } from './RemoveProject'
import { Ground, Storey, Top } from './Storey'
import { ago, dueWords, outlook, plural } from './words'

type Update = (patch: Partial<ProjectInput>) => Promise<Project | undefined>

export function ProjectDetail({ project }: { project: ProjectOverview }) {
  const open = useQuery('tasks.list', [{ projectId: project.id }], ['tasks']).data
  const finished = useQuery('tasks.list', [{ projectId: project.id, status: 'done' }], ['tasks']).data
  const [update] = useAction((patch: Partial<ProjectInput>) => call('projects.update', project.id, patch))
  const [removing, setRemoving] = useState(false)
  if (!open || !finished) return null
  const unestimated = open.filter((task) => task.kind === 'task' && !task.estimateMin).length
  const done = finished.filter((task) => task.kind === 'task')
  return (
    <Page
      title={<InlineText label="Name" value={project.name} onSave={(name) => update({ name })} className="-ml-2 w-full" />}
      back={{ label: 'All projects', go: () => navigate('projects') }}
    >
      <InlineText
        label="Goal"
        value={project.goal}
        placeholder="What does finished look like?"
        onSave={(goal) => update({ goal })}
        className="-mt-2 -ml-2 w-full text-ink-2"
      />
      <Standing project={project} unestimated={unestimated} />
      <div className="mt-5 mb-6">
        <AddTasks project={project} />
      </div>
      <House project={project} open={open} done={done} onFinish={() => void update({ status: 'done' })} />
      <Section title="The facts">
        <SettingRow label="Deadline">
          {(id) => <DeadlineInput id={id} deadline={project.deadline} onSave={(day) => void update({ deadline: day })} />}
        </SettingRow>
        <SettingRow label="Status">
          {(id) => (
            <Select id={id} value={project.status} onChange={(event) => void update({ status: event.target.value as ProjectStatus })}>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="done">Finished</option>
            </Select>
          )}
        </SettingRow>
      </Section>
      <Folder project={project} update={update} />
      <Notes projectId={project.id} />
      <Button look="danger" className="mt-9 -ml-2" onClick={() => setRemoving(true)}>
        Remove project
      </Button>
      <RemoveProject
        project={project}
        open={removing}
        onClose={() => setRemoving(false)}
        onPause={() => update({ status: 'paused' })}
      />
    </Page>
  )
}

/** How far it is, by when it has to be there, and whether that fits. */
function Standing({ project, unestimated }: { project: ProjectOverview; unestimated: number }) {
  const today = toDay(useNow())
  const { deadline, status, tasksDone, tasksOpen, tasksTotal, tasksLate, minutesLeft } = project
  const look = deadline && status === 'active' ? outlook(project, unestimated, deadline, today) : null
  const words =
    status === 'paused'
      ? 'Resting for now'
      : tasksTotal === 0
        ? 'An empty plot'
        : tasksOpen === 0
          ? 'Every floor stands'
          : tasksDone === 0
            ? `${plural(tasksOpen, 'floor')} to build`
            : `${tasksDone} built, ${tasksOpen} to go`
  return (
    <div className="mt-4">
      <p className="voice text-xl">{words}</p>
      <p className="mt-0.5 text-ink-2">
        {minutesLeft > 0 && <>{duration(minutesLeft)} of work left. </>}
        {deadline && status !== 'done' && (
          <>
            {dueWords(deadline, today)}
            {look && look.text !== 'All tasks done' && (
              <span className={cx(look.tone !== 'fine' && 'font-semibold text-late')}>
                {': '}
                {look.text.charAt(0).toLowerCase() + look.text.slice(1)}
              </span>
            )}
            {'. '}
          </>
        )}
        {tasksLate > 0 && <span className="font-semibold text-late">{plural(tasksLate, 'task')} late.</span>}
      </p>
      {unestimated > 0 && look && (
        <p className="text-sm text-ink-3">
          {unestimated === 1 ? '1 task has no estimate and counts' : `${unestimated} tasks have no estimate and count`} as half an
          hour.
        </p>
      )}
    </div>
  )
}

const FLOORS_SHOWN = 6

/** The tasks as the floors of one house: what is left above, what is done below it. */
function House({ project, open, done, onFinish }: { project: ProjectOverview; open: Task[]; done: Task[]; onFinish: () => void }) {
  const [all, setAll] = useState(false)
  if (open.length + done.length === 0) {
    return (
      <p className="text-ink-2">
        Nothing stands here yet. Write the first task above; every task is a floor, and ticking it builds it.
      </p>
    )
  }
  const shown = all ? done : done.slice(0, FLOORS_SHOWN)
  const row = (task: Task) => (
    <TaskRow
      key={task.id}
      task={task}
      hideProject
      hideDue={task.status === 'done'}
      mark={
        task.kind === 'event' ? undefined : <Storey task={task} color={project.color} />
      }
    />
  )
  const events = open.filter((task) => task.kind === 'event')
  return (
    <>
      {events.map(row)}
      <div className="mt-2">
        <Top color={project.color} finished={open.length === events.length} />
        {open.filter((task) => task.kind === 'task').map(row)}
        {shown.map(row)}
        <Ground />
      </div>
      {done.length > shown.length && (
        <Button look="ghost" className="-ml-2" onClick={() => setAll(true)}>
          {done.length - shown.length} more floors below
        </Button>
      )}
      {open.length === 0 && project.status !== 'done' && (
        <div className="mt-3">
          <p className="text-ink-2">Everything on the list is done. Add what is still missing, or call it finished.</p>
          <Button look="solid" className="mt-3" onClick={onFinish}>
            Call it finished
          </Button>
        </div>
      )}
    </>
  )
}

/** Saves each complete date at once. An emptied field counts on leaving it, a half-typed one never. */
function DeadlineInput({ id, deadline, onSave }: { id: string; deadline: Day | null; onSave: (day: Day | null) => void }) {
  const [draft, setDraft] = useState(deadline ?? '')
  useEffect(() => setDraft(deadline ?? ''), [deadline])
  return (
    <TextInput
      id={id}
      type="date"
      value={draft}
      onChange={({ target: { value } }) => {
        setDraft(value)
        // Typing the year 2027 passes through the years 2, 20 and 202.
        if (value >= '2000') onSave(value)
      }}
      onBlur={({ target }) => {
        if (draft === '' && !target.validity.badInput) {
          if (deadline) onSave(null)
        } else if (draft < '2000') setDraft(deadline ?? '')
      }}
    />
  )
}

function Folder({ project, update }: { project: ProjectOverview; update: Update }) {
  const now = useNow()
  const [choose, choosing] = useAction(async () => {
    const repoPath = await call('app.pickFolder')
    if (repoPath) await call('projects.update', project.id, { repoPath })
  })
  const [scan, scanning] = useAction(() => call('projects.scan'))
  const { git, repoPath } = project
  if (!repoPath) {
    return (
      <Section title="Folder">
        <p className="text-ink-2">Choose the folder with its code, and commits and forgotten changes show up here.</p>
        <Button className="mt-3" busy={choosing} onClick={() => void choose()}>
          Choose folder
        </Button>
      </Section>
    )
  }
  return (
    <Section title="Folder">
      {git?.error && <p className="text-late">{git.error}</p>}
      {!git && <p className="text-ink-2">Not read yet.</p>}
      {git && !git.error && (
        <>
          <p>
            {git.lastCommitAt ? `Last commit ${ago(git.lastCommitAt, now)}` : 'No commits yet'}
            {git.branch && ` on ${git.branch}`}
            {git.commits7d > 0 && `, ${git.commits7d} this week`}.
            {git.uncommitted > 0 && <span className="font-semibold"> {plural(git.uncommitted, 'file')} not committed.</span>}
          </p>
          {git.lastCommitMessage && <p className="mt-0.5 wrap-anywhere text-ink-2">“{git.lastCommitMessage}”</p>}
        </>
      )}
      <p className="mt-1 text-sm wrap-anywhere text-ink-3">{repoPath}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <Button onClick={() => void call('projects.openFolder', project.id)}>Open folder</Button>
        <TextButton disabled={scanning} onClick={() => void scan()}>
          {scanning ? 'Reading it' : 'Read it again'}
        </TextButton>
        <TextButton disabled={choosing} onClick={() => void choose()}>
          Change
        </TextButton>
        <TextButton onClick={() => void update({ repoPath: null })}>Unlink</TextButton>
      </div>
    </Section>
  )
}

function Notes({ projectId }: { projectId: number }) {
  const now = useNow()
  const notes = useQuery('notes.list', [], ['notes']).data?.filter((note) => note.projectId === projectId)
  const [write, writing] = useAction(async () => navigate('notes', (await call('notes.create', { projectId })).id))
  if (!notes) return null
  return (
    <Section title="Notes">
      {notes.map((note) => (
        <button
          key={note.id}
          type="button"
          onClick={() => navigate('notes', note.id)}
          className="group/note block w-full border-b border-line py-2.5 text-left"
        >
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate font-semibold underline-offset-3 group-hover/note:underline">{note.title || 'Untitled'}</span>
            <span className="shrink-0 text-sm text-ink-3">{ago(note.updatedAt, now)}</span>
          </span>
          {note.preview && <span className="block truncate text-sm text-ink-3">{note.preview}</span>}
        </button>
      ))}
      {notes.length === 0 && <p className="text-ink-2">Nothing written down yet.</p>}
      <Button className="mt-3" busy={writing} onClick={() => void write()}>
        Write a note
      </Button>
    </Section>
  )
}
