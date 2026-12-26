import { GB, type ParsedResult, type Parser } from 'chrono-node/en'
import { addDays, clockOf, minutesOf, toClock, toDay, weekdayOf } from '@shared/time'
import type { Clock, Day, Ms, Priority, Project, Repeat, TaskInput } from '@shared/types'

const WEEKDAY = '(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|mon|tues?|weds?|thu(?:rs?)?|fri|sat|sun)'
const PART = '(?:morning|afternoon|evening|night)'
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** "Tomorrow morning" names no exact time, so it gets a sensible one. */
const PART_CLOCK: Record<string, Clock> = { morning: '09:00', afternoon: '14:00', evening: '18:00', night: '20:00' }

/** Repeats Buddy can keep. A day named after "every" is left for the date reader. */
const REPEATS: [RegExp, Repeat][] = [
  [/\b(?:every|each) day\b/i, 'daily'],
  [/\b(?:every|each) (?:week ?day|work(?:ing)? ?day)\b/i, 'weekdays'],
  [/\b(?:every|each) week\b/i, 'weekly'],
  [/\b(?:of )?(?:every|each) month\b/i, 'monthly'],
  [new RegExp(`\\b(?:every|each) (?=${WEEKDAY}\\b)`, 'i'), 'weekly'],
  [/\b(?:every|each) (?=\d{1,2}(?:st|nd|rd|th)\b)/i, 'monthly'],
  [new RegExp(`\\b(?:every|each) (?=${PART}\\b)`, 'i'), 'daily'],
]
/** The same said in one word, which can also describe the task: "write weekly report". */
const REPEAT_WORDS: [RegExp, Repeat][] = [
  [/\b(?:daily|everyday)\b/i, 'daily'],
  [/\b(?:weekdays|mon(?:day)?[-–]fri(?:day)?)\b/i, 'weekdays'],
  [/\bweekly\b/i, 'weekly'],
  [/\bmonthly\b/i, 'monthly'],
]
const EVERY_WEEKDAYS = new RegExp(`\\b${WEEKDAY}(?<=day)(?=s\\b)`, 'i')
/** "Every 2 weeks", "every mon and thu": Buddy cannot repeat like that, so the words stay in the title. */
const ODD_REPEAT = new RegExp(
  `\\b(?:(?:every|each) (?:(?:other|second|third|few|\\d+) \\w+|weekend|hour|quarter|year)|(?:(?:every|each) )?${WEEKDAY}s?(?:(?: ?[,&/] ?| )(?:and )?${WEEKDAY}s?)+)\\b`,
  'i',
)

const ESTIMATE =
  /(?<![\w.,:/#-])~?(?:(\d{1,2}(?:\.\d+)?) ?(?:h|hrs?|hours?)(?:(\d{2})m?| (\d{1,2}) ?(?:m|mins?|minutes?))?|(\d{1,3}) ?(?:m|mins?|minutes?)|(half an hour)|an hour)(?![\w/-])/gi

const toParts = (day: Day) => {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
  return { year, month, day: date }
}

/** What chrono does not know, or reads the American way. */
const extra: Parser[] = [
  { pattern: () => /\b(?:the )?day after tomorrow\b/i, extract: ({ refDate }) => toParts(addDays(toDay(refDate), 2)) },
  { pattern: () => /\b(?:eod|end of (?:the )?day)\b/i, extract: ({ refDate }) => toParts(toDay(refDate)) },
  {
    pattern: () => /\b(?:by|before|until|till) (\d{1,2})(?=\s*(?:[,.;)]|$))/i,
    extract: (_, match) => (Number(match[1]) < 24 ? { hour: Number(match[1]), minute: 0 } : null),
  },
  {
    pattern: () => new RegExp(`\\b(${MONTHS.join('|')})[a-z]*\\.? (\\d{1,2})\\b(?! ?(?:am|pm|:))`, 'i'),
    extract: (_, match) => ({ month: MONTHS.indexOf(match[1]!.toLowerCase()) + 1, day: Number(match[2]) }),
  },
  {
    pattern: () => /\b(?:the )?(\d{1,2})(?:st|nd|rd|th)(?=\s*(?:at\b|[,.;)]|$))/i,
    extract: ({ refDate }, match) => {
      const wanted = Number(match[1])
      if (wanted < 1 || wanted > 31) return null
      let day = toDay(refDate)
      while (Number(day.slice(8)) !== wanted) day = addDays(day, 1)
      return toParts(day)
    },
  },
]
const chrono = GB.clone()
chrono.parsers.unshift(...extra)

/** Words that always tie a time to the task, and words that may just as well start a description: "work on friday slides". */
const FIRM_LINK = /(?:^|\s)(?:(?:due )?(?:by|at|before|until|till)|due(?: on)?|starting(?: on| from)?|@)\s*$/i
const SOFT_LINK = /(?:^|\s)(?:on|for)\s*$/i
/** After one of these a date belongs to the title: "call after 6pm", "email from friday", "black friday". */
const BLOCK = /(?:^|\s)(?:after|since|from|to|of|about|the|an?|and|or|than|between|with|per|last|past|re|not|black|good|cyber)\s*$/i
/** A date followed by punctuation, another date or one of these words stands on its own. */
const CARRIES_ON = new RegExp(
  `^(?:[,;:.)–—-]|\\d|(?:about|to|with|for|and|at|in|on|by|from|re|because|before|after|if|then|so|via|or|until|till|every|each|daily|today|tonight|tomorrow|tmr|next|this|${PART}|${WEEKDAY})(?!\\w))`,
  'i',
)
/** Never part of a name, so they count wherever they stand. */
const PLAIN = /^(?:today|tonight|tomorrow|tmr|tmrw|(?:the )?day after)/i

/**
 * Whether the words between start and end are about the task or part of its title. 'opening' is unclear: "Friday report"
 * may be a name. `from` is where to cut, including a word such as "by" that would be left hanging.
 */
function place(text: string, start: number, end: number): { where: 'about' | 'opening' | 'title'; from: number } {
  const before = text.slice(0, start)
  const after = text.slice(end)
  const attached = /[^\s("'“‘,;:–—]$/.test(before) || /^(?:['’]|[-./@_]\w)/.test(after)
  if (attached || BLOCK.test(before)) return { where: 'title', from: start }
  const firm = before.match(FIRM_LINK)
  if (firm) return { where: 'about', from: firm.index! }
  const soft = before.match(SOFT_LINK)
  const next = after.match(/^\s*(\S+)/)?.[1]
  if (!next || CARRIES_ON.test(next)) {
    return { where: 'about', from: (soft ?? before.match(/\s*[-–—,:;]+\s*$/))?.index ?? start }
  }
  if (soft && !before.slice(0, soft.index).trim()) return { where: 'about', from: soft.index! }
  if (PLAIN.test(text.slice(start, end))) return { where: 'about', from: start }
  return { where: before.trim() ? 'title' : 'opening', from: start }
}

/** The day a date phrase means, always today or later. Null when it names no day. */
function dayOf({ start, text }: ParsedResult, today: Day, laterToday: boolean): Day | null {
  let day: Day | null = null
  if (/\bnext week$/i.test(text) && !start.isCertain('weekday')) {
    day = addDays(today, 8 - (weekdayOf(today) || 7))
  } else if (start.isCertain('day')) {
    day = toDay(start.date())
    if (!start.isCertain('year')) {
      const thisYear = today.slice(0, 4) + day.slice(4)
      day = thisYear < today ? Number(today.slice(0, 4)) + 1 + day.slice(4) : thisYear
    }
  } else if (start.isCertain('weekday')) {
    day = toDay(start.date())
    if (!/\b(?:next|last|past)\b/i.test(text)) {
      const ahead = (start.get('weekday')! - weekdayOf(today) + 7) % 7
      // On a Friday "friday" means the next one, but "this friday" or "friday 5pm" can still be today.
      day = addDays(today, ahead || (laterToday || /\bthis\b/i.test(text) ? 0 : 7))
    }
  }
  return day && day >= today ? day : null
}

function clockIn({ start, text }: ParsedResult): Clock | null {
  const part = text.match(new RegExp(PART, 'i'))?.[0].toLowerCase()
  if (!start.isCertain('hour')) return part ? PART_CLOCK[part]! : null
  // Midnight is the end of the day it is said about, not its first minute.
  if (/\bmidnight\b/i.test(text)) return '23:59'
  const minutes = minutesOf(toClock(start.date()))
  // "At 5" and "3:30" mean the afternoon. "05:00" and "5am" say otherwise.
  const afternoon = !start.isCertain('meridiem') && minutes >= 60 && minutes < 7 * 60 && part !== 'morning' && !/\b0\d/.test(text)
  return clockOf(afternoon ? minutes + 12 * 60 : minutes)
}

/** Finds "#ledgerline", "#campus connect" or a clear start of a name such as "#ledger". */
function findTag(text: string, projects: Project[]): { start: number; end: number; projectId: number } | null {
  const squash = (words: string) => words.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '')
  const longestFirst = [...projects].sort((a, b) => b.name.length - a.name.length)
  for (const { index: start } of text.matchAll(/(?<!\S)#(?=[\p{L}\p{M}\p{N}])/gu)) {
    const rest = text.slice(start + 1)
    for (const { id, name } of longestFirst) {
      const letters = [...squash(name)].join('[^\\p{L}\\p{M}\\p{N}]{0,3}')
      const whole = letters && rest.match(new RegExp(`^${letters}(?![\\p{L}\\p{M}\\p{N}])`, 'iu'))
      if (whole) return { start, end: start + 1 + whole[0].length, projectId: id }
    }
    const word = rest.match(/^[\p{L}\p{M}\p{N}_-]+/u)![0]
    const matches = projects.filter(({ name }) => squash(name).startsWith(squash(word)))
    if (word.length >= 3 && matches.length === 1) return { start, end: start + 1 + word.length, projectId: matches[0]!.id }
  }
  return null
}

/** Reads one typed line without AI. What it is not sure about stays in the title. */
export function parseLine(line: string, projects: Project[], now: Ms = Date.now()): TaskInput {
  const source = line.trim().replace(/\s+/g, ' ')
  const today = toDay(now)
  const nowClock = toClock(now)
  const task: TaskInput = { title: '' }
  // Both keep the length of the source. Understood words become spaces in both; words that must stay but
  // would confuse the date reader are hidden only in `text`.
  let title = source
  let text = source
  const blank = (from: string, start: number, end: number, by: string) =>
    from.slice(0, start) + by.repeat(end - start) + from.slice(end)
  const take = (start: number, end: number) => {
    title = blank(title, start, end, ' ')
    text = blank(text, start, end, ' ')
  }

  const flag = /(?<!\S)!(high|low)\b/i.exec(text)
  if (flag) {
    task.priority = flag[1]!.toLowerCase() as Priority
    take(flag.index, flag.index + flag[0].length)
  }

  const tag = findTag(text, projects)
  if (tag) {
    task.projectId = tag.projectId
    take(tag.start, tag.end)
  }

  const odd = ODD_REPEAT.exec(text)
  if (odd) text = blank(text, odd.index, odd.index + odd[0].length, '\u0001')
  /** Where a day named by the repeat starts: "every |monday". */
  let repeatedDay = -1
  for (const [pattern, repeat] of [...REPEATS, ...REPEAT_WORDS]) {
    const match = task.repeat ? null : pattern.exec(text)
    if (!match) continue
    const end = match.index + match[0].length
    const { where, from } = place(text, match.index, end)
    const certain = /^(?:of |every |each )/i.test(match[0])
    if (where === 'title' && !certain) continue
    task.repeat = repeat
    if (certain) repeatedDay = end
    if (certain || where === 'about') take(from, end)
  }
  const plural = task.repeat ? null : EVERY_WEEKDAYS.exec(text)
  if (plural) {
    task.repeat = 'weekly'
    repeatedDay = plural.index
    take(plural.index + plural[0].length, plural.index + plural[0].length + 1)
  }

  let lasts = false
  for (const match of [...text.matchAll(ESTIMATE)].reverse()) {
    const [words, hours, tail, minutes, only, half] = match
    const end = match.index + words.length
    // "In 45 min" is a moment and "every 2 hours" a rhythm; neither says how long the work takes.
    if (/\b(?:in|within|after|next|past|last|every|each|by|at|than|under)\s*$/i.test(text.slice(0, match.index))) continue
    const total = only ? Number(only) : half ? 30 : Math.round(Number(hours ?? 1) * 60) + Number(tail ?? minutes ?? 0)
    const { where, from } = place(text, match.index, end)
    // "500m" is a distance.
    if (where === 'title' || total < 1 || total > 12 * 60 || (/\dm$/i.test(words) && !hours && total > 120)) continue
    task.estimateMin = total
    lasts = /\bfor\s*$/i.test(text.slice(0, match.index))
    if (where === 'about') take(from, end)
    break
  }

  const readings = chrono.parse(text, new Date(now)).flatMap((result) => {
    const words = result.text.replace(/^[\s,(]+(?:on\s+)?|^on\s+|[\s,)]+$/gi, '')
    const start = result.index + result.text.indexOf(words)
    const end = start + words.length
    const before = text.slice(0, start)
    const exact = result.start.isCertain('hour')
    const named = (['day', 'weekday', 'month'] as const).some((unit) => result.start.isCertain(unit))
    const clock = clockIn(result)
    const day = dayOf(result, today, start === repeatedDay || (clock !== null && clock > nowClock))
    if ((named && !day) || (!named && !clock)) return []
    // "For 2 days" is a length and "now" is not a plan.
    if (/^(?:for\b|now$)/i.test(words)) return []
    // "Part 1/3" and "24/7" are not dates; "25/12" and "on 1/3" are.
    const slash = words.match(/^(\d{1,2})\/(\d{1,2})$/)
    const unclear = slash && (words === '24/7' || Number(slash[1]) <= Number(slash[2]))
    if (unclear && !FIRM_LINK.test(before) && !SOFT_LINK.test(before)) return []

    let { where, from } = place(text, start, end)
    if (!named && !exact) {
      // "Evening" alone is any word; "this evening", "in the evening" and "every evening" say when.
      const link = before.match(/\s*\b(?:in the|at)\s*$/i)
      if (link) from = link.index!
      where = link || start === repeatedDay || /^this/i.test(words) ? 'about' : 'title'
    }
    // A time at the start of the line is a plan ("9:30 standup"), a lone day may be a name ("friday report").
    if (start === repeatedDay || (where === 'opening' && exact)) where = 'about'
    if (where === 'title') return []

    const last = result.end && exact && result.end.isCertain('hour') ? result.end.date().getTime() : null
    const length = last && (last - result.start.date().getTime() + 86_400_000) % 86_400_000
    return [
      {
        from,
        end,
        day,
        clock,
        exact,
        // "At 8" is said of both halves of the day.
        spoken: exact && !result.start.isCertain('meridiem') && !/[:.]/.test(words),
        minutes: length ? Math.round(length / 60_000) : null,
        deadline: /\b(?:by|due|before|until|till)\s*$/i.test(before) || /^(?:by|before|until|till)\b/i.test(words),
        // The end of "3-5 jan" has no field of its own, so the words stay.
        keep: where === 'opening' || Boolean(result.end && !length),
      },
    ]
  })

  const dated = readings.filter((reading) => reading.day)
  const date = dated.find((reading) => reading.deadline) ?? dated[0]
  const loose = readings.filter((reading) => !reading.day)
  const time = date?.exact ? date : (loose.find((reading) => reading.exact) ?? (date?.clock ? date : loose[0]))
  let day = date?.day ?? null
  let clock = time?.clock ?? null
  if (time && clock) {
    const later = clockOf(minutesOf(clock) + 12 * 60)
    const saidEvening = time !== date && date?.clock && date.clock >= '12:00'
    const nextEvening = time.spoken && (!day || day === today) && clock <= nowClock && later > nowClock
    if (clock < '12:00' && (saidEvening || nextEvening)) clock = later
    const past = clock <= nowClock
    day ??= past && (time.exact || task.repeat) ? addDays(today, 1) : today
    // "This morning" said in the afternoon still means today, just at no particular time.
    if (time.exact || day !== today || !past) task.dueTime = clock
    // A start with a length, "3-4pm" or "at 3 for an hour", is a commitment.
    if (time.minutes || (lasts && time.exact && !time.deadline)) task.kind = 'event'
    if (time.minutes) task.estimateMin ??= time.minutes
  }
  if (day) task.dueDate = day
  for (const reading of new Set([date, time])) if (reading && !reading.keep) take(reading.from, reading.end)

  const clean = title
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+([,.;:!?)])/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '')
  task.title = clean || source
  return task
}
