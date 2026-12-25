import { Pin } from 'lucide-react'
import { type KeyboardEvent, useDeferredValue, useEffect, useRef, useState } from 'react'
import type { NoteSummary, Project } from '@shared/types'
import { EditedAt, NotePage } from '../components/notes/NotePage'
import { CloseSheet, Page } from '../components/sheet/Sheet'
import { Button, cx, Empty, ProjectTag, TextInput } from '../components/ui'
import { call, useAction, useQuery } from '../lib/api'
import { navigate } from '../lib/nav'

/** The note to come back to after looking at something else. */
let lastOpen: number | undefined

function NoteRow({ note, project, open }: { note: NoteSummary; project?: Project; open: boolean }) {
  return (
    <li>
      <button
        type="button"
        data-note={note.id}
        aria-current={open || undefined}
        onClick={() => navigate('notes', note.id)}
        className={cx('handcut block w-full px-3 py-2.5 text-left', open ? 'bg-wash' : 'hover:bg-wash/60')}
      >
        <span className="flex items-baseline gap-2">
          <span className={cx('min-w-0 flex-1 truncate font-semibold', !note.title && 'text-ink-2')}>
            {note.title || 'Untitled'}
          </span>
          {note.pinned && <Pin size={12} aria-label="Pinned" className="shrink-0 self-center text-ink-3" />}
          <span className="shrink-0 text-sm text-ink-3">
            <EditedAt at={note.updatedAt} />
          </span>
        </span>
        {note.preview && <span className="line-clamp-2 text-sm text-ink-2">{note.preview}</span>}
        {project && (
          <span className="mt-0.5 flex text-sm text-ink-3">
            <ProjectTag project={project} />
          </span>
        )}
      </button>
    </li>
  )
}

/** The notebook: every note on the left, the open one on the right. */
export function NotesView({ id }: { id?: number }) {
  const [search, setSearch] = useState('')
  const wanted = useDeferredValue(search.trim())
  const { data: notes, error } = useQuery('notes.list', [wanted], ['notes'])
  const projects = useQuery('projects.list', [], ['projects']).data
  const [create, creating] = useAction(async () => {
    setSearch('')
    navigate('notes', (await call('notes.create')).id)
  })

  // The list still has a deleted note for a moment. It must not be opened again.
  const gone = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (id) {
      lastOpen = id
      return
    }
    const left = notes?.filter((note) => note.id !== gone.current)
    if (left?.length) navigate('notes', (left.find((note) => note.id === lastOpen) ?? left[0]!).id)
  }, [id, notes])

  if (error) return <Page title="Notes">{<p className="text-late">{error}</p>}</Page>
  if (!notes || !projects) return null

  const showNext = () => {
    const at = notes.findIndex((note) => note.id === id)
    gone.current = id
    navigate('notes', (notes[at + 1] ?? notes[at - 1])?.id)
  }

  const onArrow = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const rows = [...document.querySelectorAll<HTMLElement>('[data-note]')]
    const at = rows.indexOf(document.activeElement as HTMLElement)
    // From the search box, down goes to the first note.
    rows[at < 0 ? 0 : at + step]?.focus()
  }

  if (notes.length === 0 && !wanted && !id) {
    return (
      <Page title="Notes">
        <Empty
          title="All pages are blank"
          action={
            <Button look="solid" busy={creating} onClick={() => void create()}>
              New note
            </Button>
          }
        >
          Write down what you do not want to carry in your head. A note can be turned into tasks, and Buddy finds it again when
          you ask.
        </Empty>
      </Page>
    )
  }

  return (
    <div className="flex h-full">
      <div className="flex w-70 shrink-0 flex-col pl-8" onKeyDown={onArrow}>
        <div className="drag h-9 shrink-0" />
        <div className="flex items-center justify-between pr-3 pb-3 pl-3">
          <h2 className="voice text-2xl">Notes</h2>
          <Button disabled={creating} onClick={() => void create()}>
            New note
          </Button>
        </div>
        <div className="mr-3 mb-2 ml-2">
          <TextInput
            type="search"
            aria-label="Search notes"
            placeholder="Search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {notes.length > 0 ? (
          <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-3 pb-4">
            {notes.map((note) => (
              <NoteRow
                key={note.id}
                note={note}
                project={projects.find((project) => project.id === note.projectId)}
                open={note.id === id}
              />
            ))}
          </ul>
        ) : (
          <p className="px-3 py-2 text-ink-2">{wanted ? `No note contains "${wanted}".` : 'No notes yet.'}</p>
        )}
      </div>
      <div className="relative flex min-w-0 flex-1 flex-col border-l border-line">
        <div className="drag h-9 shrink-0" />
        <span className="absolute top-10 right-5 z-10">
          <CloseSheet />
        </span>
        <div className="min-h-0 flex-1">{id && <NotePage key={id} id={id} projects={projects} onGone={showNext} />}</div>
      </div>
    </div>
  )
}
