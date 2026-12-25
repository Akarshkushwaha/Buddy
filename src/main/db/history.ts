import { addDays, toMs } from '@shared/time'
import type {
  ActivityDay,
  ActivitySpan,
  ChatAction,
  ChatMessage,
  Day,
  DayPlan,
  Dictation,
  Ms,
} from '@shared/types'
import { changed } from '../bus'
import { all, insert, one, run } from './index'

// ── Chat ─────────────────────────────────────────────────────────────────

/** The latest messages, oldest first. */
export const listMessages = (limit = 200): ChatMessage[] =>
  all<Omit<ChatMessage, 'actions'> & { actions: string }>(
    'SELECT id, role, text, actions, createdAt FROM messages ORDER BY id DESC LIMIT ?',
    limit,
  )
    .reverse()
    .map((row) => ({ ...row, actions: JSON.parse(row.actions) as ChatAction[] }))

export function addMessage(
  role: ChatMessage['role'],
  text: string,
  actions: ChatAction[] = [],
  now: Ms = Date.now(),
): ChatMessage {
  const id = insert('messages', { role, text, actions: JSON.stringify(actions), createdAt: now })
  changed('chat')
  return { id, role, text, actions, createdAt: now }
}

export function clearMessages(): void {
  run('DELETE FROM messages')
  changed('chat')
}

// ── Plans ────────────────────────────────────────────────────────────────

export function getPlan(day: Day): DayPlan | null {
  const row = one<{ data: string }>('SELECT data FROM plans WHERE day = ?', day)
  return row ? (JSON.parse(row.data) as DayPlan) : null
}

export function savePlan(plan: DayPlan): DayPlan {
  run('INSERT OR REPLACE INTO plans (day, data) VALUES (?, ?)', plan.day, JSON.stringify(plan))
  changed('plan')
  return plan
}

// ── Dictation ────────────────────────────────────────────────────────────

export const listDictations = (limit = 100): Dictation[] =>
  all<Dictation>('SELECT id, raw, text, app, seconds, createdAt FROM dictations ORDER BY id DESC LIMIT ?', limit)

export function addDictation(entry: Omit<Dictation, 'id'>): Dictation {
  const id = insert('dictations', { ...entry })
  changed('dictation')
  return { id, ...entry }
}

export function removeDictation(id: number): void {
  run('DELETE FROM dictations WHERE id = ?', id)
  changed('dictation')
}

// ── Activity ─────────────────────────────────────────────────────────────

export interface Sample {
  app: string
  title: string
  projectId: number | null
}

/**
 * Records what is in front right now. The time since the previous sample belongs to what was in
 * front then, unless the gap is longer than maxGap (the computer slept, or the user was away).
 */
export function recordSample(sample: Sample, at: Ms, maxGap: Ms): void {
  const last = one<Sample & { id: number; endedAt: Ms }>(
    'SELECT id, app, title, projectId, endedAt FROM spans ORDER BY id DESC LIMIT 1',
  )
  if (last && at >= last.endedAt && at - last.endedAt <= maxGap) {
    run('UPDATE spans SET endedAt = ? WHERE id = ?', at, last.id)
    if (last.app === sample.app && last.title === sample.title && last.projectId === sample.projectId) return
  }
  insert('spans', { ...sample, startedAt: at, endedAt: at })
}

export function activityDay(day: Day): ActivityDay {
  const from = toMs(day)
  const to = toMs(addDays(day, 1))
  const rows = all<ActivitySpan>(
    'SELECT app, projectId, startedAt, endedAt FROM spans WHERE endedAt > ? AND startedAt < ? AND endedAt > startedAt ORDER BY startedAt',
    from,
    to,
  )
  const spans: ActivitySpan[] = []
  const apps = new Map<string, number>()
  const projects = new Map<number | null, number>()
  let total = 0
  for (const row of rows) {
    const span = { ...row, startedAt: Math.max(row.startedAt, from), endedAt: Math.min(row.endedAt, to) }
    const length = span.endedAt - span.startedAt
    total += length
    apps.set(span.app, (apps.get(span.app) ?? 0) + length)
    projects.set(span.projectId, (projects.get(span.projectId) ?? 0) + length)
    const last = spans.at(-1)
    const joins = last && last.app === span.app && last.projectId === span.projectId
    if (joins && span.startedAt - last.endedAt <= 60_000) last.endedAt = span.endedAt
    else spans.push(span)
  }
  const minutes = (ms: number) => Math.round(ms / 60_000)
  const largest = <K>(totals: Map<K, number>) =>
    [...totals].filter(([, ms]) => ms >= 30_000).sort((a, b) => b[1] - a[1])
  return {
    day,
    spans,
    totalMin: minutes(total),
    byProject: largest(projects).map(([projectId, ms]) => ({ projectId, minutes: minutes(ms) })),
    byApp: largest(apps).map(([app, ms]) => ({ app, minutes: minutes(ms) })),
  }
}

export function clearActivity(before?: Ms): void {
  if (before === undefined) run('DELETE FROM spans')
  else run('DELETE FROM spans WHERE endedAt < ?', before)
  changed('activity')
}

// ── Notifications ────────────────────────────────────────────────────────

/** True the first time a key is seen, so each notification goes out once even across restarts. */
export const firstTime = (key: string, now: Ms = Date.now()): boolean =>
  run('INSERT OR IGNORE INTO sent (key, at) VALUES (?, ?)', key, now) === 1
