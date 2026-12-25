import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Note, NoteInput } from '@shared/types'
import { createNoteSaver, type NoteText } from '../src/renderer/src/components/notes/noteSaver'

let notes: Map<number, Note>
let clock: number
let calls: string[]
/** Set to hold back answers, as a slow disk would. */
let hold: Promise<void> | null
let failWith: string | null

const add = (id: number, fields: NoteInput = {}): Note => {
  const note: Note = {
    id, title: '', blocks: '', markdown: '', preview: '', projectId: null, pinned: false, createdAt: clock, updatedAt: clock,
    ...fields,
  }
  notes.set(id, note)
  return note
}

/** What the main process does. Writes take effect at once; only the answer can be slow. */
async function answer(name: string, id: number, patch: NoteInput = {}) {
  calls.push(`${name} ${id}`)
  if (failWith) throw new Error(failWith)
  const note = notes.get(id)
  if (!note) throw new Error('That note no longer exists.')
  if (name === 'notes.remove') notes.delete(id)
  if (name === 'notes.save') notes.set(id, { ...note, ...patch, updatedAt: ++clock } as Note)
  const result = notes.get(id)
  await hold
  return result
}

const text = (words: string): (() => NoteText) => () => ({ blocks: `["${words}"]`, markdown: words })
const listener = () => ({ saved: vi.fn(), failed: vi.fn(), changedElsewhere: vi.fn(), gone: vi.fn() })
const pause = () => vi.advanceTimersByTimeAsync(600)

beforeEach(() => {
  vi.useFakeTimers()
  notes = new Map()
  clock = 1000
  calls = []
  hold = null
  failWith = null
  vi.stubGlobal('window', {
    buddy: {
      call: (name: string, args: [number, NoteInput?]) =>
        answer(name, ...args).then(
          (value) => ({ ok: true, value }),
          (error: Error) => ({ ok: false, error: error.message }),
        ),
    },
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('typing is saved once, after it pauses', async () => {
  const saver = createNoteSaver(add(1), listener())
  for (const words of ['h', 'he', 'hey']) {
    saver.changeText(text(words))
    await vi.advanceTimersByTimeAsync(300)
  }
  expect(calls).toEqual([])
  await pause()
  expect(calls).toEqual(['notes.save 1'])
  expect(notes.get(1)).toMatchObject({ markdown: 'hey', blocks: '["hey"]' })
})

test('switching between notes while typing keeps every text in its own note', async () => {
  let open = createNoteSaver(add(1), listener())
  add(2)
  for (const id of [1, 2, 1, 2, 2, 1]) {
    void open.close()
    open = createNoteSaver(notes.get(id) ?? add(id), listener())
    open.changeText(text(`text of ${id}`))
    await vi.advanceTimersByTimeAsync(40)
  }
  await open.close()
  await pause()
  expect(notes.get(1)!.markdown).toBe('text of 1')
  expect(notes.get(2)!.markdown).toBe('text of 2')
})

test('what is typed while a save is under way is saved after it', async () => {
  let arrive = () => {}
  hold = new Promise((resolve) => (arrive = resolve))
  const saver = createNoteSaver(add(1), listener())
  saver.changeText(text('first'))
  await pause()
  saver.changeText(text('first and second'))
  arrive()
  await pause()
  expect(notes.get(1)!.markdown).toBe('first and second')
})

test('a failed save is reported, kept and tried again', async () => {
  const tell = listener()
  const saver = createNoteSaver(add(1), tell)
  saver.change({ title: 'Plan' })
  saver.changeText(text('important'))
  failWith = 'The disk is full.'
  await pause()
  expect(tell.failed).toHaveBeenCalledWith('The disk is full.')
  failWith = null
  await saver.flush()
  expect(notes.get(1)).toMatchObject({ title: 'Plan', markdown: 'important' })
})

test("the app's own saves are not mistaken for changes from elsewhere", async () => {
  const tell = listener()
  const saver = createNoteSaver(add(1), tell)
  saver.changeText(text('mine'))
  await pause()
  await saver.refresh()
  expect(tell.changedElsewhere).not.toHaveBeenCalled()
})

test('a change from elsewhere is passed on, also when it arrives during a save', async () => {
  const tell = listener()
  const saver = createNoteSaver(add(1), tell)
  let arrive = () => {}
  hold = new Promise((resolve) => (arrive = resolve))
  saver.change({ pinned: true })
  await pause()
  notes.set(1, { ...notes.get(1)!, markdown: 'from the assistant', updatedAt: ++clock })
  void saver.refresh()
  arrive()
  await vi.advanceTimersByTimeAsync(0)
  expect(tell.changedElsewhere).toHaveBeenCalledTimes(1)
  expect(tell.changedElsewhere.mock.calls[0]![0]).toMatchObject({ markdown: 'from the assistant', pinned: true })
})

test('an empty note is removed on leaving, but never one whose first words are still being saved', async () => {
  await createNoteSaver(add(1), listener()).close()
  expect(notes.has(1)).toBe(false)

  let arrive = () => {}
  hold = new Promise((resolve) => (arrive = resolve))
  const saver = createNoteSaver(add(2), listener())
  saver.change({ title: 'Kept' })
  await pause()
  const closing = saver.close()
  arrive()
  await closing
  expect(notes.get(2)!.title).toBe('Kept')
})

test('nothing is written to a deleted note', async () => {
  const tell = listener()
  const saver = createNoteSaver(add(1), tell)
  saver.changeText(text('late'))
  saver.abandon()
  notes.delete(1)
  await pause()
  await saver.refresh()
  await saver.close()
  expect(calls).toEqual([])
  expect(tell.gone).not.toHaveBeenCalled()
})
