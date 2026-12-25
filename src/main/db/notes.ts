import type { Memory, Ms, Note, NoteInput, NoteSummary } from '@shared/types'
import { changed } from '../bus'
import { all, insert, one, run, update } from './index'

const FIELDS = 'id, title, blocks, markdown, projectId, pinned, createdAt, updatedAt'

type NoteRow = Omit<Note, 'pinned' | 'preview'> & { pinned: number }

/** The first readable words of a note, without Markdown marks. */
function preview(markdown: string): string {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[\s>]*(?:[-*+]|\d+\.)\s+(?:\[[ x]\]\s*)?/gim, '')
    .replace(/[#>*`~|]+|-{3,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160)
}

const toNote = (row: NoteRow): Note => ({ ...row, pinned: row.pinned === 1, preview: preview(row.markdown) })

const toSummary = ({ blocks: _, markdown: __, ...summary }: Note): NoteSummary => summary

export function getNote(id: number): Note {
  const row = one<NoteRow>(`SELECT ${FIELDS} FROM notes WHERE id = ?`, id)
  if (!row) throw new Error('That note no longer exists.')
  return toNote(row)
}

export function listNotes(search = ''): NoteSummary[] {
  const words = search.trim().split(/\s+/).filter(Boolean)
  const where = words.map(() => `(title || ' ' || markdown) LIKE ?`).join(' AND ')
  return all<NoteRow>(
    `SELECT ${FIELDS} FROM notes ${where ? `WHERE ${where}` : ''} ORDER BY pinned DESC, updatedAt DESC`,
    ...words.map((word) => `%${word}%`),
  ).map((row) => toSummary(toNote(row)))
}

export function createNote(input: NoteInput = {}, now: Ms = Date.now()): Note {
  const id = insert('notes', {
    title: input.title?.trim() ?? '',
    blocks: input.blocks ?? '',
    markdown: input.markdown ?? '',
    projectId: input.projectId ?? null,
    pinned: input.pinned ? 1 : 0,
    createdAt: now,
    updatedAt: now,
  })
  changed('notes')
  return getNote(id)
}

export function saveNote(id: number, patch: NoteInput, now: Ms = Date.now()): Note {
  update('notes', id, {
    title: patch.title,
    // New Markdown without blocks (from the assistant) must not leave an outdated document behind.
    blocks: patch.blocks ?? (patch.markdown === undefined ? undefined : ''),
    markdown: patch.markdown,
    projectId: patch.projectId,
    pinned: patch.pinned === undefined ? undefined : patch.pinned ? 1 : 0,
    updatedAt: now,
  })
  changed('notes')
  return getNote(id)
}

/** Adds lines to the end of a note without disturbing what the editor saved. */
export function appendToNote(id: number, markdown: string): Note {
  const note = getNote(id)
  const joined = [note.markdown.trimEnd(), markdown.trim()].filter(Boolean).join('\n\n')
  if (!note.blocks) return saveNote(id, { markdown: joined })
  const added = markdown
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      const bullet = line.match(/^\s*[-*]\s+(.*)$/)
      return bullet ? { type: 'bulletListItem', content: bullet[1] } : { type: 'paragraph', content: line }
    })
  const blocks = JSON.stringify([...(JSON.parse(note.blocks) as unknown[]), ...added])
  return saveNote(id, { markdown: joined, blocks })
}

export function removeNote(id: number): void {
  run('DELETE FROM notes WHERE id = ?', id)
  changed('notes')
}

export const listMemories = (): Memory[] => all<Memory>('SELECT id, text, createdAt FROM memories ORDER BY id')

export function addMemory(text: string, now: Ms = Date.now()): Memory {
  const clean = text.trim()
  if (!clean) throw new Error('There is nothing to remember.')
  const existing = one<Memory>('SELECT id, text, createdAt FROM memories WHERE text = ? COLLATE NOCASE', clean)
  if (existing) return existing
  const id = insert('memories', { text: clean, createdAt: now })
  changed('memory')
  return { id, text: clean, createdAt: now }
}

export function removeMemory(id: number): void {
  run('DELETE FROM memories WHERE id = ?', id)
  changed('memory')
}
