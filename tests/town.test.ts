import { describe, expect, it } from 'vitest'
import type { ProjectOverview } from '@shared/types'
import { splitName } from '../src/renderer/src/town/house'
import { placeOf } from '../src/renderer/src/town/layout'
import { floorsFor, plotOf } from '../src/renderer/src/town/plot'

const project = (more: Partial<ProjectOverview>): ProjectOverview => ({
  id: 1, name: 'Ledgerline', goal: '', status: 'active', deadline: null, repoPath: null, color: 0, createdAt: 0, updatedAt: 0,
  tasksTotal: 6, tasksDone: 3, tasksOpen: 3, tasksLate: 0, minutesLeft: 0, nextTask: null, git: null, quietDays: 0, ...more,
})

describe('the building of a project', () => {
  it('has one floor for each task, and stays a sensible size with many', () => {
    expect([1, 3, 6].map(floorsFor)).toEqual([1, 3, 6])
    expect(floorsFor(200)).toBeLessThanOrEqual(7)
    expect(plotOf(project({}), null)).toMatchObject({ floors: 6, built: 3 })
  })

  it('never looks finished while work is open, nor untouched once something is done', () => {
    const nearly = plotOf(project({ tasksTotal: 48, tasksDone: 47 }), null)
    expect(nearly.built).toBe(nearly.floors - 1)
    expect(plotOf(project({ tasksTotal: 48, tasksDone: 1 }), null).built).toBe(1)
    expect(plotOf(project({ tasksTotal: 1, tasksDone: 0 }), null).built).toBe(0)
  })

  it('grows ivy after a quiet week, more with every week, but only on active projects', () => {
    const ivy = (quietDays: number, status: ProjectOverview['status'] = 'active') => plotOf(project({ quietDays, status }), null).ivy
    expect(ivy(6)).toBe(0)
    expect(ivy(7)).toBeGreaterThan(0)
    expect(ivy(21)).toBeGreaterThan(ivy(7))
    expect(ivy(500)).toBe(1)
    expect(ivy(30, 'paused')).toBe(0)
  })

  it('stands on a place of its own, however many there are', () => {
    const places = Array.from({ length: 30 }, (_, i) => placeOf(i)).map(({ x, z }) => `${x.toFixed(2)},${z.toFixed(2)}`)
    expect(new Set(places).size).toBe(30)
  })

  it('breaks a long name over two lines and cuts only what cannot fit', () => {
    const fits = (text: string) => text.length <= 14
    expect(splitName('Thesis', fits)).toEqual(['Thesis'])
    expect(splitName('Client: Marlowe & Sons', fits)).toEqual(['Client:', 'Marlowe & Sons'])
    expect(splitName('Supercalifragilistic', fits)).toEqual(['Supercalifrag…'])
  })
})
