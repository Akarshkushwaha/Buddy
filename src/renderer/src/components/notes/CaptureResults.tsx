import type { ReactNode } from 'react'
import { duration, toDay } from '@shared/time'
import type { CaptureResult } from '@shared/types'
import { call, useQuery } from '../../lib/api'
import { DueLabel } from '../TaskRow'
import { ProjectTag } from '../ui'

export const hasAny = ({ tasks, projects, notes, memories }: CaptureResult) =>
  tasks.length + projects.length + notes.length + memories.length > 0

/** Takes back everything one capture made. */
export const undoCapture = ({ tasks, projects, notes, memories }: CaptureResult) =>
  call('capture.undo', {
    tasks: tasks.map(({ id }) => id),
    projects: projects.map(({ id }) => id),
    notes: notes.map(({ id }) => id),
    memories: memories.map(({ id }) => id),
  })

const list = new Intl.ListFormat('en')
const count = (n: number, one: string, many: string) => (n === 0 ? [] : [n === 1 ? `1 ${one}` : `${n} ${many}`])

/** 'Added 2 tasks and 1 note'. */
export function captureSummary({ tasks, projects, notes, memories }: CaptureResult): string {
  const events = tasks.filter(({ kind }) => kind === 'event').length
  const parts = [
    ...count(tasks.length - events, 'task', 'tasks'),
    ...count(events, 'event', 'events'),
    ...count(projects.length, 'project', 'projects'),
    ...count(notes.length, 'note', 'notes'),
    ...count(memories.length, 'thing to remember', 'things to remember'),
  ]
  return parts.length > 0 ? `Added ${list.format(parts)}` : 'Nothing to add was found'
}

interface RowProps {
  label: string
  text: string
  children?: ReactNode
}

const Row = ({ label, text, children }: RowProps) => (
  <li className="border-b border-line py-2 last:border-0">
    <span className="line-clamp-2 leading-snug wrap-anywhere" title={text}>
      {text}
    </span>
    <span className="flex flex-wrap gap-x-3 text-sm text-ink-3">
      <span>{label}</span>
      {children}
    </span>
  </li>
)

/** What a capture turned the text into, one line each. */
export function CaptureResults({ result }: { result: CaptureResult }) {
  const known = useQuery('projects.list', [], ['projects']).data
  const today = toDay(Date.now())
  const projectOf = (id: number | null) => [...result.projects, ...(known ?? [])].find((project) => project.id === id)
  return (
    <>
      <ul>
        {result.projects.map((project) => (
          <Row key={`project-${project.id}`} label="Project" text={project.name}>
            {project.deadline && (
              <DueLabel task={{ kind: 'event', status: 'todo', dueDate: project.deadline, dueTime: null }} today={today} />
            )}
          </Row>
        ))}
        {result.tasks.map((task) => {
          const project = projectOf(task.projectId)
          return (
            <Row
              key={`task-${task.id}`}
              label={task.kind === 'event' ? 'Event' : 'Task'}
              text={task.title}
            >
              {project && (
                <span className="flex max-w-48 min-w-0">
                  <ProjectTag project={project} />
                </span>
              )}
              {task.estimateMin && <span className="whitespace-nowrap">{duration(task.estimateMin)}</span>}
              {task.dueDate ? <DueLabel task={task} today={today} /> : <span className="whitespace-nowrap">No date</span>}
            </Row>
          )
        })}
        {result.notes.map((note) => (
          <Row key={`note-${note.id}`} label="Note" text={note.title || note.preview} />
        ))}
        {result.memories.map((memory) => (
          <Row key={`memory-${memory.id}`} label="Remembered" text={memory.text} />
        ))}
      </ul>
      {!result.usedAi && (
        <p className="mt-2 text-sm text-ink-2">No AI was reachable, so only simple dates and times were read. Please check them.</p>
      )}
    </>
  )
}
