import { beforeEach, describe, expect, it } from 'vitest'
import { toMs } from '@shared/time'
import { openDb } from '../src/main/db'
import { activityDay, firstTime, recordSample } from '../src/main/db/history'
import { appendToNote, createNote, getNote, listNotes, removeNote, saveNote } from '../src/main/db/notes'
import { createProject, getOverview, listProjects, removeProject, saveGitState } from '../src/main/db/projects'
import { getKey, getSettings, saveSettings, setKey, useCipher } from '../src/main/db/settings'
import {
  closePastEvents,
  createTask,
  dueReminders,
  getTask,
  listTasks,
  markReminded,
  moveUnfinished,
  updateTask,
} from '../src/main/db/tasks'

const NOW = toMs('2026-12-25', '10:00') // a Friday
const MIN = 60_000

beforeEach(() => openDb(':memory:'))

describe('tasks', () => {
  it('needs a title', () => {
    expect(() => createTask({ title: '   ' }, NOW)).toThrow('title')
  })

  it('reminds ten minutes ahead of a timed task, or on time when it is closer', () => {
    expect(createTask({ title: 'Call', dueTime: '17:00' }, NOW)).toMatchObject({
      dueDate: '2026-12-25',
      remindAt: toMs('2026-12-25', '16:50'),
    })
    expect(createTask({ title: 'Call', dueTime: '10:05' }, NOW).remindAt).toBe(toMs('2026-12-25', '10:05'))
    expect(createTask({ title: 'Call', dueTime: '09:00' }, NOW).remindAt).toBeNull()
  })

  it('moves an automatic reminder with the task and leaves a custom one alone', () => {
    const auto = createTask({ title: 'A', dueTime: '17:00' }, NOW)
    expect(updateTask(auto.id, { dueDate: '2026-12-26' }, NOW).remindAt).toBe(toMs('2026-12-26', '16:50'))
    const custom = createTask({ title: 'B', dueTime: '17:00', remindAt: toMs('2026-12-25', '12:00') }, NOW)
    expect(updateTask(custom.id, { dueDate: '2026-12-26' }, NOW).remindAt).toBe(toMs('2026-12-25', '12:00'))
  })

  it('reminds again after the reminder changes', () => {
    const task = createTask({ title: 'A', remindAt: NOW }, NOW)
    markReminded(task.id, NOW)
    expect(dueReminders(NOW)).toHaveLength(0)
    updateTask(task.id, { remindAt: NOW + MIN }, NOW)
    expect(dueReminders(NOW + MIN).map((t) => t.id)).toEqual([task.id])
  })

  it('works on one task at a time', () => {
    const a = createTask({ title: 'A' }, NOW)
    const b = createTask({ title: 'B' }, NOW)
    updateTask(a.id, { status: 'doing' }, NOW)
    updateTask(b.id, { status: 'doing' }, NOW)
    expect(getTask(a.id).status).toBe('todo')
    expect(getTask(b.id)).toMatchObject({ status: 'doing', startedAt: NOW })
  })

  it('creates the next round of a repeating task, and takes it back when undone', () => {
    const task = createTask({ title: 'Stand-up', dueDate: '2026-12-23', repeat: 'weekdays' }, NOW)
    updateTask(task.id, { status: 'done' }, NOW)
    expect(listTasks()).toMatchObject([{ title: 'Stand-up', dueDate: '2026-12-28', repeat: 'weekdays' }])
    updateTask(task.id, { status: 'todo' }, NOW)
    expect(listTasks().map((t) => t.id)).toEqual([task.id])
  })

  it('drops the time and the repeat when the date is removed', () => {
    const task = createTask({ title: 'A', dueTime: '17:00', repeat: 'daily' }, NOW)
    expect(updateTask(task.id, { dueDate: null }, NOW)).toMatchObject({ dueTime: null, repeat: null, remindAt: null })
  })

  it('lists the soonest first, then by priority', () => {
    createTask({ title: 'someday' }, NOW)
    createTask({ title: 'today low', dueDate: '2026-12-25', priority: 'low' }, NOW)
    createTask({ title: 'today high', dueDate: '2026-12-25', priority: 'high' }, NOW)
    createTask({ title: 'late', dueDate: '2026-12-20' }, NOW)
    expect(listTasks().map((t) => t.title)).toEqual(['late', 'today high', 'today low', 'someday'])
  })

  it('moves unfinished tasks but not events', () => {
    createTask({ title: 'late', dueDate: '2026-12-20' }, NOW)
    createTask({ title: 'class', kind: 'event', dueTime: '14:00', estimateMin: 60 }, NOW)
    createTask({ title: 'later', dueDate: '2026-12-30' }, NOW)
    expect(moveUnfinished('2026-12-26', NOW)).toBe(1)
    expect(listTasks().map((t) => [t.title, t.dueDate])).toEqual([
      ['class', '2026-12-25'],
      ['late', '2026-12-26'],
      ['later', '2026-12-30'],
    ])
  })
})

describe('events', () => {
  it('close once they are over', () => {
    const event = createTask({ title: 'Call', kind: 'event', dueTime: '10:30', estimateMin: 30 }, NOW)
    closePastEvents(NOW + 59 * MIN)
    expect(getTask(event.id).status).toBe('todo')
    closePastEvents(NOW + 60 * MIN)
    expect(getTask(event.id).status).toBe('done')
  })

  it("keep today's round after the computer was off for days", () => {
    createTask({ title: 'College', kind: 'event', dueDate: '2026-12-22', dueTime: '14:00', estimateMin: 60, repeat: 'weekdays' }, NOW)
    closePastEvents(NOW)
    expect(listTasks().map((t) => t.dueDate)).toEqual(['2026-12-25'])
  })
})

describe('projects', () => {
  it('gives each project its own colour and refuses duplicate names', () => {
    expect(createProject({ name: 'Verto' }).color).toBe(0)
    expect(createProject({ name: 'HRONE' }).color).toBe(1)
    expect(() => createProject({ name: ' hrone ' })).toThrow('already have')
  })

  it('counts progress without dropped tasks or events', () => {
    const { id } = createProject({ name: 'HRONE' }, NOW)
    const done = createTask({ title: 'a', projectId: id }, NOW)
    updateTask(done.id, { status: 'done' }, NOW)
    createTask({ title: 'b', projectId: id, estimateMin: 90, dueDate: '2026-12-20' }, NOW)
    updateTask(createTask({ title: 'c', projectId: id }, NOW).id, { status: 'dropped' }, NOW)
    createTask({ title: 'demo', kind: 'event', projectId: id, dueTime: '15:00' }, NOW)
    expect(getOverview(id, NOW)).toMatchObject({
      tasksTotal: 2,
      tasksDone: 1,
      tasksOpen: 1,
      tasksLate: 1,
      minutesLeft: 90,
      nextTask: { title: 'b' },
      quietDays: 0,
    })
  })

  it('counts quiet days from the last commit, not from when it was added', () => {
    const { id } = createProject({ name: 'HRONE' }, NOW)
    const lastCommitAt = toMs('2026-10-14', '18:00')
    saveGitState(id, { branch: 'main', lastCommitAt, lastCommitMessage: 'x', commits7d: 0, uncommitted: 1, scannedAt: NOW, error: null })
    expect(getOverview(id, NOW)).toMatchObject({ quietDays: 72, git: { uncommitted: 1 } })
  })

  it('keeps the tasks of a removed project', () => {
    const { id } = createProject({ name: 'Old' })
    const task = createTask({ title: 'a', projectId: id })
    removeProject(id)
    expect(listProjects()).toEqual([])
    expect(getTask(task.id).projectId).toBeNull()
  })
})

describe('notes', () => {
  it('shows a preview without Markdown marks', () => {
    createNote({ title: 'Launch', markdown: '# Plan\n- [x] Terms page\n- [ ] Pre-launch **mail**\n1. Go' })
    expect(listNotes()[0]!.preview).toBe('Plan Terms page Pre-launch mail Go')
  })

  it('never gives the id of a deleted note to a new one', () => {
    const { id } = createNote({ title: 'Old' })
    removeNote(id)
    expect(createNote({ title: 'New' }).id).not.toBe(id)
  })

  it('finds notes that contain every word', () => {
    createNote({ title: 'HRONE demo', markdown: 'Bring the **laptop**' })
    createNote({ title: 'Groceries', markdown: 'milk' })
    expect(listNotes('demo laptop').map((n) => n.title)).toEqual(['HRONE demo'])
    expect(listNotes('demo laptop')[0]!.preview).toBe('Bring the laptop')
  })

  it('appends to a note that was written in the editor', () => {
    const { id } = createNote({ title: 'A', markdown: 'one', blocks: '[{"type":"paragraph","content":"one"}]' })
    appendToNote(id, 'two\n- three')
    expect(JSON.parse(getNote(id).blocks)).toEqual([
      { type: 'paragraph', content: 'one' },
      { type: 'paragraph', content: 'two' },
      { type: 'bulletListItem', content: 'three' },
    ])
    expect(getNote(id).markdown).toBe('one\n\ntwo\n- three')
  })

  it('forgets the old document when only the Markdown is replaced', () => {
    const { id } = createNote({ markdown: 'one', blocks: '[]' })
    expect(saveNote(id, { markdown: 'two' }).blocks).toBe('')
    expect(saveNote(id, { title: 'Renamed' }).markdown).toBe('two')
  })
})

describe('activity', () => {
  const vscode = { app: 'Code', title: 'a.ts', projectId: null }
  const chrome = { app: 'Chrome', title: 'docs', projectId: null }

  it('adds up time per app and leaves out the time away', () => {
    recordSample(vscode, NOW, 15_000)
    for (let s = 5; s <= 600; s += 5) recordSample(vscode, NOW + s * 1000, 15_000)
    recordSample(chrome, NOW + 605_000, 15_000)
    for (let s = 5; s <= 120; s += 5) recordSample(chrome, NOW + 605_000 + s * 1000, 15_000)
    recordSample(vscode, NOW + 3_600_000, 15_000) // back after a long break
    const day = activityDay('2026-12-25')
    expect(day.totalMin).toBe(12)
    expect(day.byApp).toEqual([
      { app: 'Code', minutes: 10 },
      { app: 'Chrome', minutes: 2 },
    ])
    expect(day.spans).toHaveLength(2)
  })

  it('splits a span at midnight', () => {
    const late = toMs('2026-12-25', '23:59')
    recordSample(vscode, late, 10 * MIN)
    recordSample(vscode, late + 5 * MIN, 10 * MIN)
    expect(activityDay('2026-12-25').totalMin).toBe(1)
    expect(activityDay('2026-12-26').totalMin).toBe(4)
  })
})

describe('settings', () => {
  it('fills in defaults and ignores unknown keys', () => {
    saveSettings({ name: 'Sam', models: { ...getSettings().models, groq: 'x' }, bogus: 1 } as never)
    expect(getSettings()).toMatchObject({ name: 'Sam', dayStart: '09:00', models: { groq: 'x' } })
    expect(getSettings()).not.toHaveProperty('bogus')
  })

  it('stores keys encrypted and treats an unreadable one as missing', () => {
    useCipher({ encrypt: (t) => [...t].reverse().join(''), decrypt: (t) => [...t].reverse().join('') })
    setKey('groq', ' secret ')
    expect(getKey('groq')).toBe('secret')
    useCipher({ encrypt: String, decrypt: () => { throw new Error('wrong account') } })
    expect(getKey('groq')).toBeNull()
  })

  it('sends each notification once', () => {
    expect(firstTime('plan:2026-12-25')).toBe(true)
    expect(firstTime('plan:2026-12-25')).toBe(false)
  })
})
