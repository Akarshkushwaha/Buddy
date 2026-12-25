import { describe, expect, it } from 'vitest'
import { minutesOf, toMs } from '@shared/time'
import type { ActivitySpan, PlanBlock } from '@shared/types'
import { toRuns, toStretches } from '../src/renderer/src/components/today/day'

const DAY = '2026-12-25'

describe('the ruler', () => {
  const block = (taskId: number, start: string, end: string): PlanBlock => ({ taskId, start, end, reason: '', fixed: false })
  const lay = (blocks: PlanBlock[], now: string) =>
    toStretches(blocks, minutesOf('09:00'), minutesOf('12:00'), minutesOf(now)).map(({ from, to, block }) => [
      from - minutesOf('09:00'),
      to - minutesOf('09:00'),
      block?.taskId ?? null,
    ])

  it('fills the time around the blocks and splits the current gap at now', () => {
    expect(lay([block(1, '09:30', '10:00')], '11:00')).toEqual([
      [0, 30, null],
      [30, 60, 1],
      [60, 120, null],
      [120, 180, null],
    ])
  })

  it('gives every minute one place when blocks overlap or come in the wrong order', () => {
    // 2 runs past the start of 3, and 4 lies completely inside 2.
    expect(lay([block(3, '11:00', '11:30'), block(2, '10:00', '11:10'), block(4, '10:20', '10:40')], '09:00')).toEqual([
      [0, 60, null],
      [60, 130, 2],
      [130, 130, 4],
      [130, 150, 3],
      [150, 180, null],
    ])
  })

  it('keeps blocks that end after the day does', () => {
    expect(lay([block(1, '11:30', '13:00')], '12:30')).toEqual([
      [0, 150, null],
      [150, 240, 1],
    ])
  })
})

describe('runs of real work', () => {
  const span = (app: string, projectId: number | null, start: string, end: string): ActivitySpan => ({
    app,
    projectId,
    startedAt: toMs(DAY, start),
    endedAt: toMs(DAY, end),
  })

  it('folds a quick look elsewhere into the work around it', () => {
    const runs = toRuns(
      [span('Code', 1, '09:02', '09:21'), span('Slack', null, '09:21', '09:22'), span('Chrome', 1, '09:22', '09:40')],
      DAY,
    )
    expect(runs).toEqual([
      {
        projectId: 1,
        from: minutesOf('09:02'),
        to: minutesOf('09:40'),
        apps: [
          { app: 'Code', minutes: 19 },
          { app: 'Chrome', minutes: 18 },
        ],
      },
    ])
  })

  it('separates projects and time away', () => {
    const runs = toRuns(
      [span('Code', 1, '09:00', '09:30'), span('Word', 2, '09:30', '10:00'), span('Word', 2, '11:00', '11:30')],
      DAY,
    )
    expect(runs.map(({ projectId, from, to }) => [projectId, from, to])).toEqual([
      [1, 540, 570],
      [2, 570, 600],
      [2, 660, 690],
    ])
  })

  it('ends a run that lasts until midnight at the end of the day', () => {
    const runs = toRuns([{ app: 'Code', projectId: 1, startedAt: toMs(DAY, '23:30'), endedAt: toMs('2026-12-26') }], DAY)
    expect(runs).toMatchObject([{ from: 1410, to: 1440 }])
  })
})
