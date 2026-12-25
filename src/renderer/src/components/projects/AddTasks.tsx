import { type FormEvent, useState } from 'react'
import type { Priority, Project, TaskDraft } from '@shared/types'
import { call, useAction } from '../../lib/api'
import { toast } from '../../lib/toast'
import { Button, cx, Select, TextButton, TextInput } from '../ui'
import { InlineText } from './InlineText'
import { plural } from './words'

type Suggestion = TaskDraft & { wanted: boolean }

type Suggesting =
  | { phase: 'idle' | 'working' }
  | { phase: 'failed'; message: string }
  | { phase: 'ready'; drafts: Suggestion[] }

/** Two ways to fill a project: type a task, or have some suggested. */
export function AddTasks({ project }: { project: Project }) {
  const [line, setLine] = useState('')
  const [add] = useAction(async (text: string) => {
    // Cleared first, so the next task can be typed while this one is saved.
    setLine('')
    try {
      await call('tasks.quickAdd', text, { projectId: project.id })
    } catch (error) {
      setLine(text)
      throw error
    }
  })
  const [suggesting, setSuggesting] = useState<Suggesting>({ phase: 'idle' })
  const suggest = async () => {
    setSuggesting({ phase: 'working' })
    try {
      const drafts = await call('projects.draftTasks', project.id)
      setSuggesting({ phase: 'ready', drafts: drafts.map((draft) => ({ ...draft, wanted: true })) })
    } catch (error) {
      setSuggesting({ phase: 'failed', message: (error as Error).message })
    }
  }
  return (
    <>
      <form
        className="flex gap-2"
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          if (line.trim()) void add(line)
        }}
      >
        <TextInput
          aria-label="Add a task"
          placeholder="Write the release notes Friday 2h"
          value={line}
          onChange={(event) => setLine(event.target.value)}
        />
        <Button type="submit" disabled={!line.trim()}>
          Add
        </Button>
      </form>
      {(suggesting.phase === 'idle' || suggesting.phase === 'failed') && (
        <p className="mt-2 text-sm">
          <TextButton onClick={() => void suggest()}>Suggest tasks</TextButton>
          <span className="text-ink-3"> from its README and latest commits</span>
        </p>
      )}
      {suggesting.phase === 'working' && (
        <p role="status" className="mt-2 text-sm text-ink-2">
          Reading what {project.name} is about and what changed lately. This can take up to 20 seconds.
        </p>
      )}
      {suggesting.phase === 'failed' && (
        <p role="alert" className="py-2 text-sm text-late">
          No suggestions this time. {suggesting.message}
        </p>
      )}
      {suggesting.phase === 'ready' && (
        <Suggestions
          projectId={project.id}
          drafts={suggesting.drafts}
          onChange={(drafts) => setSuggesting({ phase: 'ready', drafts })}
          onClose={() => setSuggesting({ phase: 'idle' })}
        />
      )}
    </>
  )
}

function Suggestions({
  projectId,
  drafts,
  onChange,
  onClose,
}: {
  projectId: number
  drafts: Suggestion[]
  onChange: (drafts: Suggestion[]) => void
  onClose: () => void
}) {
  const wanted = drafts.filter((draft) => draft.wanted && draft.title.trim())
  const edit = (index: number, patch: Partial<Suggestion>) =>
    onChange(drafts.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)))
  const [add, adding] = useAction(async () => {
    const tasks = await Promise.all(
      wanted.map(({ title, priority, estimateMin }) => call('tasks.create', { title, priority, estimateMin, projectId })),
    )
    onClose()
    toast(`Added ${plural(tasks.length, 'task')}`, {
      action: { label: 'Undo', run: () => tasks.forEach((task) => void call('tasks.remove', task.id)) },
    })
  })
  if (drafts.length === 0) {
    return <p className="py-2 text-sm text-ink-2">Nothing to suggest: the project looks complete, or says too little about itself.</p>
  }
  return (
    <div className="handcut mt-3 mb-2 bg-wash px-4 py-3.5">
      <p className="voice text-lg">What about these?</p>
      <p className="mb-1 text-sm text-ink-2">Untick what you do not need and change the rest. Nothing is saved until you add it.</p>
      <ul className="divide-y divide-line">
        {drafts.map((draft, index) => (
          <li key={index} className="flex items-start gap-2.5 py-2.5">
            <input
              type="checkbox"
              aria-label={`Add "${draft.title}"`}
              checked={draft.wanted}
              onChange={(event) => edit(index, { wanted: event.target.checked })}
              className="mt-1.5 size-4.5 shrink-0 accent-accent"
            />
            <div className={cx('flex min-w-0 flex-1 flex-wrap items-center gap-2', !draft.wanted && 'opacity-55')}>
              <InlineText
                label="Task"
                value={draft.title}
                onSave={async (title) => {
                  edit(index, { title })
                  return true
                }}
                className="w-full"
              />
              <Select
                aria-label="Priority"
                value={draft.priority}
                onChange={(event) => edit(index, { priority: event.target.value as Priority })}
                className="ml-2 w-28 shrink-0"
              >
                <option value="high">High</option>
                <option value="normal">Normal</option>
                <option value="low">Low</option>
              </Select>
              <span className="relative w-24 shrink-0">
                <TextInput
                  aria-label="Minutes it takes"
                  type="number"
                  min={5}
                  step={5}
                  value={draft.estimateMin ?? ''}
                  onChange={(event) => edit(index, { estimateMin: Number(event.target.value) || null })}
                />
                <span className="pointer-events-none absolute top-2 right-2.5 text-sm text-ink-3">min</span>
              </span>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <Button look="solid" busy={adding} disabled={wanted.length === 0} onClick={() => void add()}>
          Add {plural(wanted.length, 'task')}
        </Button>
        <Button look="ghost" onClick={onClose}>
          Discard
        </Button>
      </div>
    </div>
  )
}
