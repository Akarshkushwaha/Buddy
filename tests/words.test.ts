import { describe, expect, it } from 'vitest'
import { ago, dueWords, outlook } from '@/components/projects/words'

const today = '2026-12-25'
const at = (text: string) => new Date(text).getTime()

describe('ago', () => {
  const now = at('2026-12-25T01:10')
  it.each([
    ['2026-12-25T01:09:40', 'just now'],
    ['2026-12-25T00:30', '40 min ago'],
    ['2026-12-24T23:00', '2 hours ago'],
    ['2026-12-24T18:00', 'yesterday'],
    ['2026-10-15T09:00', '71 days ago'],
    ['2026-06-01T09:00', '7 months ago'],
    ['2024-01-10T09:00', '2 years ago'],
  ])('%s is %s', (then, words) => expect(ago(at(then), now)).toBe(words))
})

describe('dueWords', () => {
  it.each([
    ['2026-12-25', 'Due today'],
    ['2026-12-29', 'Due Tuesday'],
    ['2027-01-18', 'Due 18 Jan 2027'],
    ['2026-12-20', 'Was due 20 Dec'],
  ])('%s: %s', (deadline, words) => expect(dueWords(deadline, today)).toBe(words))
})

describe('outlook', () => {
  const work = (tasksOpen: number, minutesLeft: number) => ({ tasksTotal: tasksOpen + 2, tasksOpen, minutesLeft })

  it('states the pace when there is time', () => {
    expect(outlook(work(3, 195), 0, '2026-12-29', today)).toEqual({ tone: 'fine', text: '4 days left, 50 min a day' })
  })
  it('leaves out a pace too small to matter', () => {
    expect(outlook(work(2, 120), 0, '2027-01-18', today)).toEqual({ tone: 'fine', text: '24 days left' })
  })
  it('warns when a project needs more than half a working day, every day', () => {
    expect(outlook(work(6, 600), 0, '2026-12-28', today)).toEqual({ tone: 'risk', text: 'At risk: 3 h 20 min a day needed' })
    expect(outlook(work(6, 240), 0, today, today)).toEqual({ tone: 'risk', text: 'At risk: 4 h still to do' })
  })
  it('counts work nobody estimated', () => {
    expect(outlook(work(14, 0), 14, '2026-12-27', today).tone).toBe('risk')
  })
  it('knows late from finished', () => {
    expect(outlook(work(1, 30), 0, '2026-12-22', today)).toEqual({ tone: 'late', text: '3 days late' })
    expect(outlook(work(0, 0), 0, '2026-12-22', today)).toEqual({ tone: 'fine', text: 'All tasks done' })
  })
  it('does not call an empty project on track', () => {
    expect(outlook({ tasksTotal: 0, tasksOpen: 0, minutesLeft: 0 }, 0, '2026-12-26', today).text).toBe('1 day left, no tasks yet')
  })
})
