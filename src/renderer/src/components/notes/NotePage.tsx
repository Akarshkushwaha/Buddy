import { ChevronDown, Pin, PinOff, Trash2, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { dayLabel, toClock, toDay } from '@shared/time'
import type { CaptureResult, Note, NoteInput, ProjectOverview } from '@shared/types'
import { call, useAction, useEvent, useNow } from '../../lib/api'
import { navigate } from '../../lib/nav'
import { toast } from '../../lib/toast'
import { undo } from '../today/actions'
import { Button, IconButton, ProjectTag } from '../ui'
import { CaptureResults, captureSummary, hasAny, undoCapture } from './CaptureResults'
import type { NoteEditorHandle } from './NoteEditor'
import { createNoteSaver } from './noteSaver'

// The editor is by far the largest part of the app, so it is only loaded when a note is opened.
const NoteEditor = lazy(() => import('./NoteEditor'))

/** '14:05' today, otherwise the day. */
export function EditedAt({ at }: { at: number }) {
  const today = toDay(useNow(60_000))
  const day = toDay(at)
  return day === today ? <>{toClock(at)}</> : <>{dayLabel(day, today)}</>
}

function ProjectChoice({
  projects,
  value,
  onChange,
}: {
  projects: ProjectOverview[]
  value: number | null
  onChange: (id: number | null) => void
}) {
  const chosen = projects.find(({ id }) => id === value)
  return (
    <label className="relative flex h-8 min-w-0 items-center gap-1.5 rounded-md px-2 text-sm text-ink-2 hover:bg-wash hover:text-ink has-focus-visible:outline-2 has-focus-visible:outline-accent">
      {chosen ? <ProjectTag project={chosen} /> : 'No project'}
      <ChevronDown size={14} aria-hidden className="shrink-0 text-ink-3" />
      <select
        aria-label="Project"
        className="absolute inset-0 w-full bg-sheet text-ink opacity-0"
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}
      >
        <option value="">No project</option>
        {projects
          .filter(({ id, status }) => status !== 'done' || id === value)
          .map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
      </select>
    </label>
  )
}

interface Props {
  projects: ProjectOverview[]
  /** The note is gone, so another one should be shown. */
  onGone: () => void
}

function OpenNote({ opened, projects, onGone }: Props & { opened: Note }) {
  const { id } = opened
  const [note, setNote] = useState(opened)
  // The editor reads its text once; a new edition makes it start again from another version.
  const [shown, setShown] = useState({ note: opened, edition: 0 })
  const [problem, setProblem] = useState<string | null>(null)
  const [found, setFound] = useState<CaptureResult | null>(null)
  const editor = useRef<NoteEditorHandle>(null)
  const title = useRef<HTMLTextAreaElement>(null)
  const onScreen = useRef(true)

  const [saver] = useState(() =>
    createNoteSaver(opened, {
      saved: ({ updatedAt }) => {
        setProblem(null)
        setNote((current) => ({ ...current, updatedAt }))
      },
      failed: (reason) => {
        if (onScreen.current) return setProblem(reason)
        toast(`A note could not be saved: ${reason}`, {
          tone: 'error',
          action: { label: 'Try again', run: () => void saver.close() },
        })
      },
      changedElsewhere: (now, before, unsaved) => {
        setNote((current) => ({
          ...current,
          title: now.title === before.title ? current.title : now.title,
          projectId: now.projectId,
          pinned: now.pinned,
          updatedAt: now.updatedAt,
        }))
        if (now.blocks === before.blocks && now.markdown === before.markdown) return
        if (editor.current?.append(now, before) || unsaved) return
        setShown(({ edition }) => ({ note: now, edition: edition + 1 }))
      },
      gone: (reason) => {
        saver.abandon()
        toast(reason)
        onGone()
      },
    }),
  )
  useEvent('changed', (topics) => void (topics.includes('notes') && saver.refresh()))

  useEffect(() => {
    onScreen.current = true
    const onHide = () => void (document.hidden && saver.flush())
    const leave = () => void saver.close().catch((error: Error) => toast(error.message, { tone: 'error' }))
    document.addEventListener('visibilitychange', onHide)
    addEventListener('pagehide', leave)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      removeEventListener('pagehide', leave)
      onScreen.current = false
      leave()
    }
  }, [saver])

  useEffect(() => {
    if (!opened.title && !opened.markdown) title.current?.focus()
  }, [opened])

  const change = (fields: NoteInput) => {
    setNote((current) => ({ ...current, ...fields }))
    saver.change(fields)
  }

  const [remove, removing] = useAction(async () => {
    await saver.flush()
    await call('notes.remove', id)
    saver.abandon()
    const { title, blocks, markdown, projectId, pinned } = saver.known()
    onGone()
    toast(`Deleted: ${title || 'Untitled'}`, {
      action: undo(async () => navigate('notes', (await call('notes.create', { title, blocks, markdown, projectId, pinned })).id)),
    })
  })

  const [findTasks, finding] = useAction(async () => {
    await saver.flush()
    const { title, markdown, projectId } = saver.known()
    // What is already ticked off is not work any more.
    const text = markdown.replace(/^[ \t]*[-*] \[x\].*\n?/gim, '').trim()
    if (!text && !title) return toast('Write something first, then turn it into tasks.')
    const result = await call('capture.run', [title, text].filter(Boolean).join('\n\n'))
    if (projectId) {
      result.tasks = await Promise.all(
        result.tasks.map((task) => (task.projectId ? task : call('tasks.update', task.id, { projectId }))),
      )
    }
    if (onScreen.current) setFound(result)
    else toast(captureSummary(result), { action: undo(() => undoCapture(result)) })
  })
  const [takeBack, takingBack] = useAction(async (result: CaptureResult) => {
    await undoCapture(result)
    setFound(null)
  })

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="flex min-h-11 items-center gap-1 pr-15 pb-2 pl-11">
        <ProjectChoice projects={projects} value={note.projectId} onChange={(projectId) => change({ projectId })} />
        <span className="truncate px-2 text-sm text-ink-3">
          Edited <EditedAt at={note.updatedAt} />
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <Button look="ghost" busy={finding} onClick={() => void findTasks()}>
            {finding ? 'Finding tasks' : 'Turn into tasks'}
          </Button>
          <IconButton
            icon={note.pinned ? PinOff : Pin}
            label={note.pinned ? 'Unpin' : 'Pin to the top of the list'}
            onClick={() => change({ pinned: !note.pinned })}
          />
          <IconButton icon={Trash2} label="Delete note" disabled={removing} onClick={() => void remove()} />
        </span>
      </div>
      {problem && (
        <div role="alert" className="flex max-w-3xl items-center gap-3 pr-6 pb-3 pl-[54px] text-sm">
          <p className="text-late">Your last changes are not saved yet. {problem}</p>
          <Button className="h-8!" onClick={() => void saver.flush()}>
            Try again
          </Button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="max-w-3xl">
          {found && (
            <section aria-label="Tasks from this note" className="handcut mr-6 mb-5 ml-[46px] bg-wash px-4 py-3">
              <div className="flex items-center gap-1">
                <h3 role="status" className="voice mr-auto text-lg">
                  {captureSummary(found)}
                </h3>
                {hasAny(found) && (
                  <Button look="ghost" busy={takingBack} onClick={() => void takeBack(found)}>
                    Undo
                  </Button>
                )}
                <IconButton icon={X} label="Close" onClick={() => setFound(null)} />
              </div>
              <CaptureResults result={found} />
            </section>
          )}
          <textarea
            ref={title}
            rows={1}
            aria-label="Title"
            placeholder="Untitled"
            spellCheck={false}
            value={note.title}
            onChange={(event) => change({ title: event.target.value.replace(/\s*\n\s*/g, ' ') })}
            onKeyDown={(event) => {
              const down = event.key === 'ArrowDown' && event.currentTarget.selectionStart === note.title.length
              if ((event.key !== 'Enter' && !down) || event.nativeEvent.isComposing) return
              event.preventDefault()
              editor.current?.focus()
            }}
            className="block field-sizing-content w-full voice resize-none bg-transparent pr-6 pb-3 pl-[54px] text-2xl outline-none"
          />
          <Suspense>
            <NoteEditor key={shown.edition} ref={editor} note={shown.note} onChange={saver.changeText} />
          </Suspense>
        </div>
      </div>
    </div>
  )
}

/** One note, open for writing. Give it a key, so every note starts with its own state. */
export function NotePage({ id, ...rest }: Props & { id: number }) {
  const [opened, setOpened] = useState<Note | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    call('notes.get', id).then(setOpened, (error: Error) => setProblem(error.message))
  }, [id])
  if (problem) return <p className="px-[54px] pt-2 text-ink-2">{problem}</p>
  return opened && <OpenNote opened={opened} {...rest} />
}
