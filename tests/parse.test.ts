import { describe, expect, it } from 'vitest'
import { toMs } from '@shared/time'
import type { Project } from '@shared/types'
import { parseLine } from '../src/main/parse'

const NOW = toMs('2026-12-25', '10:00') // a Friday
const projects = [
  { id: 1, name: 'Ledgerline' },
  { id: 2, name: 'Campus Connect' },
] as Project[]
const parse = (line: string, now = NOW) => parseLine(line, projects, now)

describe('parseLine', () => {
  it('leaves a plain line alone', () => {
    expect(parse('Call the bank')).toEqual({ title: 'Call the bank' })
  })

  it.each([
    ['Send invoice tomorrow', { title: 'Send invoice', dueDate: '2026-12-26' }],
    ['Send invoice on Monday', { title: 'Send invoice', dueDate: '2026-12-28' }],
    ['Standup tomorrow at 9:30', { title: 'Standup', dueDate: '2026-12-26', dueTime: '09:30' }],
    ['Pay rent 1 Jan', { title: 'Pay rent', dueDate: '2027-01-01' }],
    ['Ship it by 6', { title: 'Ship it', dueDate: '2026-12-25', dueTime: '18:00' }],
  ])('reads the date in "%s"', (line, expected) => {
    expect(parse(line)).toMatchObject(expected)
  })

  it('moves a time that has passed to the next day', () => {
    expect(parse('Take a walk at 9am')).toMatchObject({ dueDate: '2026-12-26', dueTime: '09:00' })
  })

  it('reads length, priority and project together', () => {
    expect(parse('Fix login !high 45m #ledgerline')).toEqual({
      title: 'Fix login',
      priority: 'high',
      estimateMin: 45,
      projectId: 1,
    })
    expect(parse('Club page #campus')).toMatchObject({ title: 'Club page', projectId: 2 })
  })

  it('keeps a tag that is not a project', () => {
    expect(parse('Look at #142')).toEqual({ title: 'Look at #142' })
  })

  it('makes a time range an event', () => {
    expect(parse('Thesis meeting Monday 3pm to 4:30pm')).toMatchObject({
      title: 'Thesis meeting',
      kind: 'event',
      dueDate: '2026-12-28',
      dueTime: '15:00',
      estimateMin: 90,
    })
  })

  it('starts something repeating on its next day', () => {
    expect(parse('Gym every Monday at 7am')).toMatchObject({
      title: 'Gym',
      repeat: 'weekly',
      dueDate: '2026-12-28',
      dueTime: '07:00',
    })
  })

  it('never returns an empty title', () => {
    expect(parse('tomorrow').title).not.toBe('')
  })
})
