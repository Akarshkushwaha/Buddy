import type { Clock, Day, Ms, Repeat } from './types'

const pad = (n: number) => String(n).padStart(2, '0')

export function toDay(at: Ms | Date): Day {
  const d = new Date(at)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function toClock(at: Ms | Date): Clock {
  const d = new Date(at)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function toMs(day: Day, clock: Clock = '00:00'): Ms {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  return new Date(y, m - 1, d, 0, minutesOf(clock)).getTime()
}

export function addDays(day: Day, n: number): Day {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  return toDay(new Date(y, m - 1, d + n))
}

/** Whole days from a to b; negative when b is earlier. */
export function daysBetween(a: Day, b: Day): number {
  // Rounding absorbs the 23- and 25-hour days around clock changes.
  return Math.round((toMs(b) - toMs(a)) / 86_400_000)
}

export function minutesOf(clock: Clock): number {
  const [h = 0, m = 0] = clock.split(':').map(Number)
  return h * 60 + m
}

/** Minutes after midnight as a clock time, capped at 23:59. */
export function clockOf(minutes: number): Clock {
  const m = Math.max(0, Math.min(minutes, 24 * 60 - 1))
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
}

/** 0 is Sunday. */
export const weekdayOf = (day: Day): number => new Date(toMs(day)).getDay()

/** The first repeat of `day` that falls after `after`. */
export function nextRepeat(day: Day, repeat: Repeat, after: Day): Day {
  if (repeat === 'monthly') {
    const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
    for (let k = 1; ; k++) {
      const lastOfMonth = new Date(y, m - 1 + k + 1, 0).getDate()
      const next = toDay(new Date(y, m - 1 + k, Math.min(d, lastOfMonth)))
      if (next > after) return next
    }
  }
  const step = repeat === 'weekly' ? 7 : 1
  const behind = daysBetween(day, after)
  let next = addDays(day, behind < 0 ? step : (Math.floor(behind / step) + 1) * step)
  if (repeat === 'weekdays') while (weekdayOf(next) % 6 === 0) next = addDays(next, 1)
  return next
}

const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const shortWithYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const weekdayName = new Intl.DateTimeFormat('en-GB', { weekday: 'long' })
const full = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

/** 'Today', 'Tomorrow', 'Thursday', '14 Oct', '3 Jan 2027'. */
export function dayLabel(day: Day, today: Day): string {
  const diff = daysBetween(today, day)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  if (diff > 1 && diff < 7) return weekdayName.format(toMs(day))
  return (day.slice(0, 4) === today.slice(0, 4) ? short : shortWithYear).format(toMs(day))
}

/** 'Friday 25 December'. */
export const longDay = (day: Day): string => full.format(toMs(day)).replace(',', '')

/** '45 min', '2 h', '1 h 30 min'. */
export function duration(minutes: number): string {
  const total = Math.round(minutes)
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h === 0) return `${m} min`
  return m === 0 ? `${h} h` : `${h} h ${m} min`
}
