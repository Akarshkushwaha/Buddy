import type { BuddyActivity } from '@shared/types'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { openDb } from '../src/main/db'
import { createProject } from '../src/main/db/projects'
import { saveSettings } from '../src/main/db/settings'
import { createTask, updateTask } from '../src/main/db/tasks'
import { closeMatches, matchApp } from '../src/main/desktop/apps'
import { createDictation } from '../src/main/desktop/dictation'
import { virtualKey } from '../src/main/desktop/keys'
import { type Notice, tick } from '../src/main/desktop/scheduler'
import { isPrivate, projectFor } from '../src/main/desktop/watcher'

const D = virtualKey('Ctrl+Alt+D')
const SPOKEN = { audio: new Uint8Array([1]), mime: 'audio/wav', seconds: 2 }

function voice(overrides: Partial<Parameters<typeof createDictation>[0]> = {}) {
  const log: string[] = []
  const shown: [BuddyActivity, string | null][] = []
  const world = { front: 1n, keyDown: false, give: null as ((recording: typeof SPOKEN | null) => void) | null }
  const control = createDictation({
    foreground: () => ({ handle: world.front, app: 'Word' }),
    isKeyDown: () => world.keyDown,
    unavailable: () => null,
    begin: () => {},
    record: (give) => void (world.give = give),
    finish: () => void log.push('stop'),
    forget: () => void log.push('drop'),
    show: (activity, says) => void shown.push([activity, says]),
    takeDown: async () => ({ raw: 'um hello', text: 'Hello.' }),
    save: ({ text, app }) => void log.push(`save ${text} ${app}`),
    paste: async (text) => void log.push(`paste ${text}`),
    copy: async (text) => void log.push(`copy ${text}`),
    ...overrides,
  })
  /** Presses the key for a while; Windows repeats the shortcut the whole time. */
  const hold = async (ms: number) => {
    world.keyDown = true
    for (let t = 0; t < ms; t += 50) {
      control.press(D)
      await vi.advanceTimersByTimeAsync(50)
    }
    world.keyDown = false
    await vi.advanceTimersByTimeAsync(50)
  }
  const give = async (recording: typeof SPOKEN | null = SPOKEN) => {
    world.give!(recording)
    await vi.advanceTimersByTimeAsync(0)
  }
  return { control, log, shown, world, hold, give, last: () => shown.at(-1) }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('dictation', () => {
  test('holding the key records until it is let go', async () => {
    const { log, shown, hold } = voice()
    await hold(1500)
    expect(shown).toEqual([['listening', null]])
    expect(log).toEqual(['stop'])
  })

  test('a short press records until the next press', async () => {
    const { log, hold } = voice()
    await hold(100)
    await vi.advanceTimersByTimeAsync(3000)
    expect(log).toEqual([])
    // Holding the second press on must not start a new recording.
    await hold(900)
    expect(log).toEqual(['stop'])
  })

  test('types the cleaned words once, into the window that was in front', async () => {
    const { control, log, last, give } = voice()
    control.toggle()
    control.toggle()
    await give()
    expect(log).toEqual(['stop', 'save Hello. Word', 'paste Hello.'])
    expect(last()).toEqual(['talking', 'Typed.'])
    await vi.advanceTimersByTimeAsync(1300)
    expect(last()).toEqual(['idle', null])
  })

  test('leaves the words on the clipboard when another window came to the front', async () => {
    const { control, log, last, world, give } = voice()
    control.toggle()
    world.front = 2n
    await give()
    expect(log).toEqual(['save Hello. null', 'copy Hello.'])
    expect(last()).toEqual(['talking', 'Copied. Press Ctrl+V.'])
  })

  test('cancelling drops the words, also while they are being written down', async () => {
    let answer = (_: { raw: string; text: string }) => {}
    const { control, log, give } = voice({ takeDown: () => new Promise((resolve) => (answer = resolve)) })
    control.toggle()
    await give()
    control.cancel()
    answer({ raw: 'hello', text: 'hello' })
    await vi.advanceTimersByTimeAsync(0)
    expect(log).toEqual(['drop'])
    expect(control.isActive()).toBe(false)
  })

  test.each([
    ['no sound', null, 'um hello'],
    ['a slip of the finger', { ...SPOKEN, seconds: 0.2 }, 'um hello'],
    ['no words', SPOKEN, ' '],
  ])('says so when there was %s', async (_, recording, words) => {
    const { control, last, give } = voice({ takeDown: async () => ({ raw: words, text: words }) })
    control.toggle()
    await give(recording)
    expect(last()).toEqual(['sorry', 'I heard nothing.'])
    await vi.advanceTimersByTimeAsync(4100)
    expect(last()).toEqual(['idle', null])
  })

  test('gives up when the recording never arrives, and ignores it later', async () => {
    const { control, log, last, give } = voice()
    control.toggle()
    control.toggle()
    await vi.advanceTimersByTimeAsync(5100)
    expect(last()?.[0]).toBe('sorry')
    await give()
    expect(log).toEqual(['stop'])
  })

  test('stops by itself after five minutes', async () => {
    const { control, log } = voice()
    control.toggle()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(log).toEqual(['stop'])
  })

  test('does not record when nothing can be transcribed', () => {
    const { control, last } = voice({ unavailable: () => 'Add a key.' })
    control.toggle()
    expect(last()).toEqual(['sorry', 'Add a key.'])
    expect(control.isActive()).toBe(false)
  })
})

test('finds the key a shortcut ends with', () => {
  const codes = ['Ctrl+Alt+D', 'Ctrl+5', 'Alt+F12', 'Super+num3', 'Ctrl+Space', 'Ctrl+;', 'Ctrl+Plus', 'Ctrl+Nonsense']
  expect(codes.map(virtualKey)).toEqual([0x44, 0x35, 0x7b, 0x63, 0x20, 0xba, 0xbb, 0])
})

describe('notifications', () => {
  const DAY = '2026-03-10'
  const at = (clock: string) => new Date(`${DAY}T${clock}:00`).getTime()
  let sent: Notice[]
  let world: { present: boolean; busy: boolean }

  const run = async (clock: string) => {
    sent = []
    await tick(
      { notify: (notice) => sent.push(notice), present: () => world.present, busy: () => world.busy },
      at(clock),
    )
    return sent.map(({ title, body }) => `${title} | ${body}`)
  }

  beforeEach(() => {
    openDb(':memory:')
    world = { present: true, busy: false }
    saveSettings({ onboarded: true, dayStart: '09:00', dayEnd: '18:00', checkInMin: 60 })
  })

  test('nothing is sent before the welcome screens are done', async () => {
    saveSettings({ onboarded: false })
    createTask({ title: 'Call', remindAt: at('08:00') }, at('07:00'))
    expect(await run('10:00')).toEqual([])
  })

  test('a reminder names its time and project, goes out once, and does not wait for anything', async () => {
    const { id: projectId } = createProject({ name: 'Ledgerline' }, at('01:00'))
    const task = createTask({ title: 'Call the bank', dueDate: DAY, dueTime: '05:10', projectId }, at('04:00'))
    world = { present: false, busy: true }
    expect(await run('04:59')).toEqual([])
    expect(await run('05:00')).toEqual(['Call the bank | Today at 05:10, Ledgerline'])
    expect(sent[0]!.open).toEqual({ view: 'tasks', id: task.id })
    expect(await run('05:01')).toEqual([])
  })

  test('reminders that pile up arrive as one', async () => {
    createTask({ title: 'One', remindAt: at('08:00') }, at('07:00'))
    createTask({ title: 'Two', remindAt: at('08:05') }, at('07:00'))
    expect(await run('08:30')).toEqual(['2 reminders | One\nTwo'])
  })

  test('plans the day once, when someone is there', async () => {
    createTask({ title: 'Write report', dueDate: DAY }, at('07:00'))
    expect(await run('08:59')).toEqual([])
    world.present = false
    expect(await run('09:30')).toEqual([])
    world.present = true
    expect(await run('10:15')).toEqual(['Your day is planned | One thing today. Start with Write report.'])
    expect(await run('10:16')).toEqual([])
  })

  test('checks in at the chosen distance, every other time about a project at risk', async () => {
    const { id: projectId } = createProject({ name: 'Campus Connect', deadline: '2026-03-16' }, at('01:00') - 9 * 86_400_000)
    createTask({ title: 'Write report', dueDate: DAY, estimateMin: 30, priority: 'high' }, at('07:00'))
    const done = createTask({ title: 'Set up', projectId }, at('07:00') - 9 * 86_400_000)
    updateTask(done.id, { status: 'done' }, at('07:00') - 9 * 86_400_000)
    createTask({ title: 'Login', projectId }, at('07:00'))
    await run('09:00')
    expect(await run('09:59')).toEqual([])
    expect(await run('10:00')).toEqual(['Now: Write report | 2 left today, 30 min behind the plan.'])
    expect(await run('10:59')).toEqual([])
    world.busy = true
    expect(await run('11:00')).toEqual([])
    world.busy = false
    expect(await run('11:01')).toEqual(['Campus Connect | 1 of 2 done, due in 6 days, quiet for 9 days.'])
    expect((await run('12:01'))[0]).toContain('Now: Write report')
  })

  test('a check-in waits 20 minutes after a reminder and until a meeting is over', async () => {
    createTask({ title: 'Write report', dueDate: DAY, estimateMin: 240 }, at('07:00'))
    createTask({ title: 'Stretch', remindAt: at('09:55') }, at('07:00'))
    createTask({ title: 'Lecture', kind: 'event', dueDate: DAY, dueTime: '10:20', estimateMin: 40, remindAt: null }, at('07:00'))
    await run('09:00')
    expect(await run('09:55')).toEqual(['Stretch | You asked to be reminded.'])
    expect(await run('10:10')).toEqual([])
    expect(await run('10:30')).toEqual([])
    expect(await run('11:00')).toHaveLength(1)
  })

  test('the evening review counts the day, once, and not in the middle of the night', async () => {
    createTask({ title: 'A', dueDate: DAY }, at('07:00'))
    createTask({ title: 'B', dueDate: DAY }, at('07:00'))
    const done = createTask({ title: 'C', dueDate: DAY }, at('07:00'))
    updateTask(done.id, { status: 'done' }, at('12:00'))
    expect(await run('23:00')).toEqual([])
    expect(await run('18:00')).toEqual(['That was today | 1 done today, 2 left. Move them to tomorrow?'])
    expect(await run('18:01')).toEqual([])
  })
})

describe('activity', () => {
  const projects = [
    { id: 1, name: 'Buddy', repoPath: null },
    { id: 2, name: 'Campus Connect', repoPath: 'C:\\code\\campus-connect' },
    { id: 3, name: 'Campus', repoPath: null },
    { id: 4, name: 'C++ (lab)', repoPath: null },
  ]

  test('a window belongs to the project its title names', () => {
    const cases: [string, number | null][] = [
      ['index.ts - buddy - Visual Studio Code', 1],
      ['Reconnecting...', null],
      ['my-buddy - Visual Studio Code', null],
      ['main.py - campus-connect', 2],
      ['Campus Connect: board', 2],
      ['Campus map', 3],
      ['notes on C++ (lab).txt', 4],
    ]
    for (const [title, id] of cases) expect([title, projectFor(title, projects)]).toEqual([title, id])
  })

  test('private windows are recognised', () => {
    expect(isPrivate('Search - Google Chrome (Incognito)')).toBe(true)
    expect(isPrivate('New tab - [InPrivate] - Microsoft Edge')).toBe(true)
    expect(isPrivate('Mozilla Firefox Private Browsing')).toBe(true)
    expect(isPrivate('Private notes - Word')).toBe(false)
  })
})

describe('finding an app by name', () => {
  const apps = [
    'Visual Studio Code', 'Visual Studio 2022', 'Visual Studio Installer', 'Google Chrome', 'Spotify', 'Word',
    'WordPad', 'OBS Studio', 'Notepad++', 'Notepad', 'Windows Media Player',
  ].map((name) => ({ name }))

  test.each([
    ['spotify', 'Spotify'],
    ['note pad', 'Notepad'],
    ['WORD', 'Word'],
    ['chrome', 'Google Chrome'],
    ['obs', 'OBS Studio'],
    ['visual studio', 'Visual Studio 2022'],
    ['vs code', 'Visual Studio Code'],
    ['media player', 'Windows Media Player'],
    ['photoshop', undefined],
    ['&& calc', undefined],
    ['', undefined],
  ])('%s', (spoken, name) => expect(matchApp(spoken, apps)?.name).toBe(name))

  test('suggests names that start alike', () => {
    expect(closeMatches('spotfy', apps)).toEqual(['Spotify'])
    expect(closeMatches('visuals tool', apps)).toHaveLength(3)
  })
})
