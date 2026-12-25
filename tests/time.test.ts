import { describe, expect, it } from 'vitest'
import { addDays, clockOf, dayLabel, daysBetween, duration, nextRepeat, toClock, toDay, toMs } from '@shared/time'

describe('days and clocks', () => {
  it('round-trips through milliseconds', () => {
    const at = toMs('2026-12-25', '17:45')
    expect(toDay(at)).toBe('2026-12-25')
    expect(toClock(at)).toBe('17:45')
  })

  it('counts days across a year end', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(daysBetween('2026-12-25', '2027-01-01')).toBe(7)
    expect(daysBetween('2026-12-25', '2026-12-24')).toBe(-1)
  })

  it('never runs a clock past midnight', () => {
    expect(clockOf(25 * 60)).toBe('23:59')
    expect(clockOf(545)).toBe('09:05')
  })
})

describe('nextRepeat', () => {
  // 25 December 2026 is a Friday.
  it('moves a daily task to the day after the last one done', () => {
    expect(nextRepeat('2026-12-22', 'daily', '2026-12-25')).toBe('2026-12-26')
    expect(nextRepeat('2026-12-26', 'daily', '2026-12-26')).toBe('2026-12-27')
  })

  it('skips the weekend for weekday tasks', () => {
    expect(nextRepeat('2026-12-25', 'weekdays', '2026-12-25')).toBe('2026-12-28')
  })

  it('keeps the weekday for weekly tasks, even when several weeks late', () => {
    expect(nextRepeat('2026-12-04', 'weekly', '2026-12-25')).toBe('2027-01-01')
    expect(nextRepeat('2026-12-23', 'weekly', '2026-12-25')).toBe('2026-12-30')
  })

  it('uses the last day of a shorter month', () => {
    expect(nextRepeat('2027-01-31', 'monthly', '2027-01-31')).toBe('2027-02-28')
    expect(nextRepeat('2027-01-31', 'monthly', '2027-02-28')).toBe('2027-03-31')
  })
})

describe('labels', () => {
  it('names nearby days and dates the rest', () => {
    const today = '2026-12-25'
    expect(dayLabel('2026-12-25', today)).toBe('Today')
    expect(dayLabel('2026-12-26', today)).toBe('Tomorrow')
    expect(dayLabel('2026-12-29', today)).toBe('Tuesday')
    expect(dayLabel('2026-10-14', today)).toBe('14 Oct')
    expect(dayLabel('2027-01-03', today)).toBe('3 Jan 2027')
  })

  it('writes durations the way people say them', () => {
    expect(duration(45)).toBe('45 min')
    expect(duration(120)).toBe('2 h')
    expect(duration(90)).toBe('1 h 30 min')
  })
})
