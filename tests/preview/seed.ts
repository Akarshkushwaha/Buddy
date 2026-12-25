import { addDays, toClock, toDay, toMs } from '@shared/time'
import { addDictation, addMessage, recordSample } from '../../src/main/db/history'
import { addMemory, createNote } from '../../src/main/db/notes'
import { createProject, saveGitState } from '../../src/main/db/projects'
import { saveSettings } from '../../src/main/db/settings'
import { createTask, updateTask } from '../../src/main/db/tasks'
import { makePlan } from '../../src/main/planner'

const MIN = 60_000
const DAY = 24 * 60 * MIN

/** A believable busy week for a made-up developer. Set BUDDY_EMPTY=1 to start with nothing. */
export async function seed(): Promise<void> {
  if (process.env.BUDDY_EMPTY) return
  const now = Date.now()
  const today = toDay(now)
  const day = (n: number) => addDays(today, n)
  saveSettings({ name: 'Sam', onboarded: true, projectsRoot: 'C:\\Code', dayStart: '08:00', dayEnd: '23:55' })

  const ledger = createProject({ name: 'Ledgerline', goal: 'Invoicing app for freelancers. First ten paying users.', deadline: day(4), repoPath: 'C:\\Code\\ledgerline' })
  const campus = createProject({ name: 'Campus Connect', goal: 'Final-year project: events and clubs in one place.', deadline: day(24), repoPath: 'C:\\Code\\campus-connect' })
  const site = createProject({ name: 'Portfolio site', repoPath: 'C:\\Code\\portfolio' })
  const thesis = createProject({ name: 'Thesis', goal: 'Draft to supervisor before the break.', deadline: day(12) })
  createProject({ name: 'Old weather app', status: 'done' })
  const git = { branch: 'main', scannedAt: now, error: null }
  saveGitState(ledger.id, { ...git, branch: 'feat/refunds', lastCommitAt: now - 3 * 60 * MIN, lastCommitMessage: 'Add partial refunds to the invoice page', commits7d: 14, uncommitted: 3 })
  saveGitState(campus.id, { ...git, lastCommitAt: now - 9 * DAY, lastCommitMessage: 'Club search by category', commits7d: 0, uncommitted: 6 })
  saveGitState(site.id, { ...git, lastCommitAt: now - 71 * DAY, lastCommitMessage: 'Update resume link', commits7d: 0, uncommitted: 1 })

  const add = createTask
  const done = (task: { id: number }, at: number) => updateTask(task.id, { status: 'done' }, at)
  done(add({ title: 'Set up the payment provider account', projectId: ledger.id, estimateMin: 45 }, now - 6 * DAY), now - 5 * DAY)
  done(add({ title: 'Invoice PDF layout', projectId: ledger.id, estimateMin: 120 }, now - 6 * DAY), now - 2 * DAY)
  done(add({ title: 'Reply to the hosting support ticket', projectId: ledger.id }, now - DAY), now - 40 * MIN)
  done(add({ title: 'Club search by category', projectId: campus.id }, now - 12 * DAY), now - 9 * DAY)
  add({ title: 'Fix rounding on partial refunds', projectId: ledger.id, dueDate: today, priority: 'high', estimateMin: 60 })
  add({ title: 'Write refund tests', projectId: ledger.id, dueDate: today, estimateMin: 45 })
  add({ title: 'Record the demo video', projectId: ledger.id, dueDate: day(3), estimateMin: 90 })
  add({ title: 'Event reminders by email', projectId: campus.id, dueDate: day(-2), estimateMin: 120 })
  add({ title: 'Ask two clubs to try the beta', projectId: campus.id, priority: 'low' })
  add({ title: 'Commit or drop the leftover resume change', projectId: site.id, estimateMin: 15 })
  add({ title: 'Related work section', projectId: thesis.id, dueDate: day(1), estimateMin: 150, priority: 'high' })
  add({ title: 'Send draft to supervisor', projectId: thesis.id, dueDate: day(12) })
  add({ title: 'Pay the electricity bill', dueDate: day(1), dueTime: '18:00', estimateMin: 10 })
  add({ title: 'Buy a new laptop charger', priority: 'low' })
  add({ title: 'Gym', dueDate: day(1), dueTime: '07:00', estimateMin: 60, repeat: 'daily', kind: 'event' })
  add({ title: 'Compilers lecture', kind: 'event', dueDate: day(1), dueTime: '11:00', estimateMin: 90, repeat: 'weekdays' })
  add({ title: 'Call with Priya about onboarding', kind: 'event', dueTime: toClock(now + 95 * MIN), dueDate: toDay(now + 95 * MIN), estimateMin: 30, projectId: ledger.id })

  createNote({ title: 'Ledgerline launch checklist', projectId: ledger.id, pinned: true, markdown: '## Before launch\n\n- [x] Refund flow\n- [ ] Terms page\n- [ ] Demo video\n\n## Ideas\n\nOffer the first ten users a **yearly discount**.' })
  createNote({ title: 'Thesis feedback, second round', projectId: thesis.id, markdown: 'Shorten chapter 2. Move the survey table to the appendix.\n\n> "The method is fine, the motivation is not."' })
  createNote({ title: 'Gift ideas', markdown: '- Headphones\n- That cookbook' })
  addMemory('Works best before lunch.')
  addMemory('Has lectures on weekday mornings until 12:30.')

  addMessage('user', 'What is most urgent for Ledgerline?')
  addMessage('assistant', 'The refund rounding bug. It is due today and blocks the demo video.\n\n1. **Fix rounding on partial refunds**, about an hour\n2. Write refund tests, 45 min\n\nThe demo video can wait until both are done.')
  addMessage('user', 'ok add a reminder to email the first customer tomorrow at 10')
  addMessage('assistant', 'Added for tomorrow at 10:00. I will remind you ten minutes before.', [{ kind: 'task', label: 'Added "Email the first customer" for tomorrow 10:00', id: 5 }])

  addDictation({ raw: 'um hey can you review the refund branch today no tomorrow morning is fine', text: 'Hey, can you review the refund branch? Tomorrow morning is fine.', app: 'Slack', seconds: 6.2, createdAt: now - 50 * MIN })
  addDictation({ raw: 'fix rounding on partial refunds and add a test', text: 'Fix rounding on partial refunds and add a test.', app: 'Code', seconds: 3.4, createdAt: now - 3 * 60 * MIN })

  // A morning of work, in five-minute samples: [app, project, minutes].
  const morning: [string, number | null, number][] = [
    ['Code', ledger.id, 55], ['Chrome', null, 15], ['Code', ledger.id, 40], ['Slack', null, 10],
    ['Word', thesis.id, 45], ['Chrome', null, 20], ['Code', campus.id, 25], ['Spotify', null, 5],
  ]
  let at = Math.max(toMs(today), now - 235 * MIN)
  for (const [app, projectId, minutes] of morning) {
    for (let m = 0; m <= minutes && at < now; m += 5, at += 5 * MIN) recordSample({ app, title: '', projectId }, at, 6 * MIN)
  }
  await makePlan()
}
