import type { Note, NoteInput } from '@shared/types'
import { call } from '../../lib/api'

const PAUSE_MS = 600

export type NoteText = Pick<Note, 'blocks' | 'markdown'>

interface Listener {
  saved: (note: Note) => void
  failed: (reason: string) => void
  /** Somebody else changed the note, such as the assistant. `before` is the version this window knew. */
  changedElsewhere: (now: Note, before: Note, unsaved: boolean) => void
  /** The note cannot be read any more. */
  gone: (reason: string) => void
}

/**
 * Keeps one open note and the database in step. Every open note has its own saver, which knows only that
 * note's id, so text cannot end up in another note however quickly the user switches.
 */
export function createNoteSaver(opened: Note, tell: Listener) {
  const { id } = opened
  let known = opened
  let pending: NoteInput = {}
  let readText: (() => NoteText) | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const sending = new Set<Promise<void>>()
  let lookAgain = false
  let closed = false

  const unsaved = () => readText !== null || Object.keys(pending).length > 0

  async function send(fields: NoteInput, read: typeof readText): Promise<void> {
    try {
      const note = await call('notes.save', id, { ...fields, ...read?.() })
      if (note.updatedAt >= known.updatedAt) known = note
      tell.saved(known)
    } catch (error) {
      // Kept for the next attempt, under anything typed since.
      pending = { ...fields, ...pending }
      readText ??= read
      tell.failed((error as Error).message)
    }
  }

  /** Saves now instead of when the typing pauses, and waits until everything has arrived. */
  async function flush(): Promise<void> {
    clearTimeout(timer)
    if (!closed && unsaved()) {
      const save = send(pending, readText)
      pending = {}
      readText = null
      sending.add(save)
      void save.then(() => {
        sending.delete(save)
        if (lookAgain) void refresh()
      })
    }
    await Promise.all(sending)
  }

  /** Looks whether the note was changed elsewhere. The app's own saves are recognised and ignored. */
  async function refresh(): Promise<void> {
    lookAgain = sending.size > 0
    if (closed || lookAgain) return
    try {
      const now = await call('notes.get', id)
      if (closed || now.updatedAt <= known.updatedAt) return
      const before = known
      known = now
      tell.changedElsewhere(now, before, unsaved())
    } catch (error) {
      if (!closed) tell.gone((error as Error).message)
    }
  }

  function saveSoon() {
    clearTimeout(timer)
    timer = setTimeout(() => void flush(), PAUSE_MS)
  }

  return {
    flush,
    refresh,
    known: () => known,
    /** Title, project or pin. */
    change(fields: NoteInput) {
      pending = { ...pending, ...fields }
      saveSoon()
    },
    /** The text is only read when it is saved, because turning a long note into Markdown takes a while. */
    changeText(read: () => NoteText) {
      readText = read
      saveSoon()
    },
    /** Saves what is left, or removes the note when there is nothing in it. */
    async close(): Promise<void> {
      await flush()
      if (closed || unsaved()) return
      closed = true
      if (!known.title && !known.markdown.trim()) await call('notes.remove', id)
    },
    /** The note is about to be deleted, so nothing may be written any more. */
    abandon() {
      clearTimeout(timer)
      closed = true
    },
  }
}

export type NoteSaver = ReturnType<typeof createNoteSaver>
