import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toMs } from '@shared/time'
import type { DayAnswer } from '../src/main/ai'
import { openDb } from '../src/main/db'
import { createProject, updateProject } from '../src/main/db/projects'
import { saveSettings } from '../src/main/db/settings'
import { createTask, getTask, updateTask } from '../src/main/db/tasks'
import { doLater, makePlan } from '../src/main/planner'
import { todayView } from '../src/main/today'

const ai = vi.hoisted(() => ({ answer: null as unknown }))
vi.mock('../src/main/ai', () => ({ chooseDay: async () => ai.answer }))
const aiSays = (answer: DayAnswer | null) => (ai.answer = answer)

const TODAY = '2026-12-25' // a Friday
const at = (clock: string, day = TODAY) => toMs(day, clock)
const NOW = at('10:00')

const add = (title: string, input: Parameters<typeof createTask>[0] | object = {}) =>
  createTask({ title, ...input }, NOW)

/** The plan as 'start-end title' lines. */
const lines = (view = todayView(NOW)) =>
  view.plan!.blocks.map((block) => `${block.start}-${block.end} ${view.tasks[block.taskId]!.title}`)

beforeEach(() => {
  openDb(':memory:')
  aiSays(null)
  saveSettings({ dayStart: '09:00', dayEnd: '18:00' })
})

describe('planning by rules', () => {
  it('puts late work first, then today, then what is due soon', async () => {
    add('someday')
    add('tomorrow', { dueDate: '2026-12-26' })
    add('today', { dueDate: TODAY })
    add('late', { dueDate: '2026-12-22' })
    await makePlan(undefined, NOW)
    expect(lines()).toEqual(['10:00-10:30 late', '10:35-11:05 today', '11:10-11:40 tomorrow', '11:45-12:15 someday'])
  })

  it('works around commitments and fills the gap before them with something that fits', async () => {
    add('Call', { kind: 'event', dueTime: '11:00', estimateMin: 30 })
    add('big', { dueDate: TODAY, estimateMin: 90, priority: 'high' })
    add('small', { dueDate: TODAY, estimateMin: 45 })
    await makePlan(undefined, NOW)
    expect(lines()).toEqual(['10:00-10:45 small', '11:00-11:30 Call', '11:30-13:00 big'])
  })

  it('finishes a timed task by its time', async () => {
    add('Submit report', { dueTime: '17:00', estimateMin: 60 })
    await makePlan(undefined, NOW)
    expect(lines()).toEqual(['16:00-17:00 Submit report'])
  })

  it('caps one sitting at two hours and the day at six hours of focus', async () => {
    for (const title of ['a', 'b', 'c', 'd']) add(title, { dueDate: TODAY, estimateMin: 240 })
    const plan = await makePlan(undefined, NOW)
    expect(lines()).toEqual(['10:00-12:00 a', '12:10-14:10 b', '14:20-16:20 c'])
    expect(plan.notToday).toMatchObject([{ reason: 'No room left today' }])
  })

  it('starts in the morning when planned in the middle of the night', async () => {
    add('today', { dueDate: TODAY })
    await makePlan(undefined, at('01:30'))
    expect(lines(todayView(at('01:30')))).toEqual(['09:00-09:30 today'])
  })

  it('leaves out paused projects and work that is weeks away', async () => {
    const paused = createProject({ name: 'Paused' }, NOW)
    add('paused', { projectId: paused.id, dueDate: TODAY })
    updateProject(paused.id, { status: 'paused' }, NOW)
    add('far away', { dueDate: '2027-02-01' })
    await makePlan(undefined, NOW)
    expect(lines()).toEqual([])
  })

  it('explains a project deadline', async () => {
    const project = createProject({ name: 'Ledgerline', deadline: '2026-12-28' }, NOW)
    const task = add('Ship it', { projectId: project.id })
    await makePlan(undefined, NOW)
    expect(todayView(NOW).current).toMatchObject({ taskId: task.id, reason: 'Ledgerline is due Monday' })
  })
})

describe('planning with AI', () => {
  it('keeps the AI order but works out the times itself', async () => {
    const a = add('a', { dueDate: TODAY })
    const b = add('b')
    const c = add('c', { priority: 'high' })
    aiSays({
      headline: 'Quick win first.',
      picks: [
        { taskId: b.id, minutes: 20, reason: 'Quick win' },
        { taskId: 999, minutes: 60, reason: 'does not exist' },
        { taskId: b.id, minutes: 20, reason: 'twice' },
        { taskId: a.id, minutes: null, reason: 'Due today' },
      ],
      skips: [{ taskId: c.id, reason: 'Needs a full day' }],
    })
    const plan = await makePlan(undefined, NOW)
    expect(plan).toMatchObject({ source: 'ai', headline: 'Quick win first.' })
    expect(lines()).toEqual(['10:00-10:20 b', '10:25-10:55 a'])
    expect(plan.notToday).toEqual([{ taskId: c.id, reason: 'Needs a full day' }])
  })

  it('still plans urgent work the AI forgot', async () => {
    const a = add('a')
    add('forgotten', { dueDate: TODAY })
    aiSays({ headline: '', picks: [{ taskId: a.id, minutes: 30, reason: 'x' }], skips: [] })
    await makePlan(undefined, NOW)
    expect(lines()).toEqual(['10:00-10:30 a', '10:35-11:05 forgotten'])
  })
})

describe('changing the day', () => {
  it('moves a task to the end and closes the gap', async () => {
    const a = add('a', { dueDate: '2026-12-20' })
    add('b', { dueDate: TODAY })
    add('c', { dueDate: '2026-12-26' })
    await makePlan(undefined, NOW)
    doLater(a.id, NOW)
    expect(lines()).toEqual(['10:00-10:30 b', '10:35-11:05 c', '11:10-11:40 a'])
  })

  it('keeps finished work in the plan when planning again', async () => {
    const a = add('a', { dueDate: '2026-12-20' })
    add('b', { dueDate: TODAY })
    await makePlan(undefined, NOW)
    updateTask(a.id, { status: 'done' }, at('10:20'))
    await makePlan(undefined, at('12:00'))
    expect(lines(todayView(at('12:00')))).toEqual(['10:00-10:30 a', '12:00-12:30 b'])
  })

  it('leaves out work that was moved to another day, even after planning again', async () => {
    const a = add('a', { dueDate: '2026-12-22' })
    add('b', { dueDate: TODAY })
    await makePlan(undefined, NOW)
    updateTask(a.id, { dueDate: '2026-12-26' }, NOW)
    expect(lines()).toEqual(['10:35-11:05 b'])
    expect(todayView(NOW).current?.taskId).not.toBe(a.id)
    expect(todayView(NOW).plan!.notToday).toEqual([{ taskId: a.id, reason: 'Moved to tomorrow' }])
    await makePlan(undefined, NOW)
    expect(lines()).toEqual(['10:00-10:30 b'])
    // The next day it is ordinary work again.
    await makePlan(undefined, at('10:00', '2026-12-26'))
    expect(lines(todayView(at('10:00', '2026-12-26')))).toContain('10:35-11:05 a')
  })

  it('puts a task back in its place when the move is undone', async () => {
    const a = add('a', { dueDate: TODAY })
    await makePlan(undefined, NOW)
    updateTask(a.id, { dueDate: '2026-12-26' }, NOW)
    updateTask(a.id, { dueDate: TODAY }, NOW)
    expect(lines()).toEqual(['10:00-10:30 a'])
    expect(todayView(NOW).plan!.notToday).toEqual([])
  })

  it('takes a planned task without a date off today too', async () => {
    const a = add('a')
    await makePlan(undefined, NOW)
    updateTask(a.id, { dueDate: '2026-12-26' }, NOW)
    expect(lines()).toEqual([])
  })

  it('shows a commitment at its new time when it moves within the day', async () => {
    const call = add('Call', { kind: 'event', dueTime: '11:00', estimateMin: 30 })
    await makePlan(undefined, NOW)
    updateTask(call.id, { dueTime: '15:00' }, NOW)
    expect(lines()).toEqual(['15:00-15:30 Call'])
  })
})

describe('what to do now', () => {
  it('follows the plan and says how far behind it is', async () => {
    const a = add('a', { dueDate: '2026-12-20' })
    const b = add('b', { dueDate: TODAY })
    await makePlan(undefined, NOW)
    expect(todayView(at('11:10'))).toMatchObject({ current: { taskId: a.id }, behindMin: 40 })
    updateTask(a.id, { status: 'done' }, at('11:10'))
    expect(todayView(at('11:10'))).toMatchObject({ current: { taskId: b.id }, behindMin: 5, doneToday: [a.id] })
  })

  it('switches to a commitment when it is about to start, and back afterwards', async () => {
    const work = add('work', { dueDate: TODAY, estimateMin: 120 })
    const call = add('Call', { kind: 'event', dueTime: '14:00', estimateMin: 30 })
    await makePlan(undefined, NOW)
    updateTask(work.id, { status: 'doing' }, NOW)
    expect(todayView(at('13:50')).current?.taskId).toBe(work.id)
    expect(todayView(at('13:56'))).toMatchObject({ current: { taskId: call.id }, behindMin: 0 })
    expect(todayView(at('14:31')).current?.taskId).toBe(work.id)
    expect(getTask(call.id).status).toBe('done')
  })

  it('prefers what was started by hand over the plan', async () => {
    add('planned', { dueDate: TODAY })
    await makePlan(undefined, NOW)
    const other = add('something else')
    updateTask(other.id, { status: 'doing' }, NOW)
    expect(todayView(NOW).current).toMatchObject({ taskId: other.id, start: null })
  })

  it('suggests the most urgent task before there is a plan, and nothing when there is no work', () => {
    expect(todayView(NOW)).toMatchObject({ plan: null, current: null })
    add('someday')
    const urgent = add('late', { dueDate: '2026-12-20' })
    expect(todayView(NOW)).toMatchObject({ current: { taskId: urgent.id, reason: '5 days late' }, unplanned: [urgent.id] })
  })

  it('survives a planned task being deleted or dropped', async () => {
    const a = add('a', { dueDate: TODAY })
    add('b', { dueDate: TODAY })
    await makePlan(undefined, NOW)
    updateTask(a.id, { status: 'dropped' }, NOW)
    expect(lines()).toEqual(['10:35-11:05 b'])
  })
})

describe('coming up', () => {
  it('shows repeats on every day they fall on', () => {
    add('Stand-up', { dueDate: TODAY, dueTime: '09:30', repeat: 'weekdays' })
    add('Dentist', { dueDate: '2026-12-29', dueTime: '08:00', kind: 'event' })
    expect(todayView(NOW).upcoming.map((d) => `${d.day} ${d.items.map((i) => i.title).join(', ')}`)).toEqual([
      '2026-12-28 Stand-up',
      '2026-12-29 Dentist, Stand-up',
      '2026-12-30 Stand-up',
      '2026-12-31 Stand-up',
      '2027-01-01 Stand-up',
    ])
  })
})
