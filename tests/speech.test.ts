import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { speak } from '../src/renderer/src/lib/speech'
import { speechClips, spokenText } from '../src/shared/speech'

const wav = new Uint8Array([1])
const reply =
  'You have three things left on Ledgerline before the launch on Tuesday afternoon. ' +
  'Fix the rounding first, because the demo video depends on it. ' +
  'After that, record the demo and send it to the first customers, so they have the weekend to try it out. ' +
  'The terms page can wait until Monday, since nobody can pay before the launch anyway.'
const clips = speechClips(reply)

/** Everything that made a sound or was asked for, in order. */
let log: string[]
let speechAnswer: (text: string) => Promise<Uint8Array | null>
let playing: { onended?: () => void; paused: boolean } | null
let saying: { text: string; lang: string; onend?: () => void; onerror?: () => void } | null
let voices: { name: string; lang: string }[]
let voicesReady: (() => void) | null

beforeEach(() => {
  log = []
  playing = null
  saying = null
  voices = [
    { name: 'David', lang: 'en-US' },
    { name: 'Heera', lang: 'en-IN' },
  ]
  voicesReady = null
  speechAnswer = async () => wav
  vi.stubGlobal('window', {
    buddy: {
      call: async (_name: string, [text]: [string]) => {
        log.push(`make ${clips.indexOf(text)}`)
        try {
          return { ok: true, value: await speechAnswer(text) }
        } catch (error) {
          return { ok: false, error: (error as Error).message }
        }
      },
    },
  })
  vi.stubGlobal(
    'Audio',
    class {
      paused = true
      onended?: () => void
      async play() {
        this.paused = false
        playing = this
        log.push('play')
      }
      pause() {
        this.paused = true
      }
    },
  )
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} })
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => voices,
    addEventListener: (_: string, ready: () => void) => (voicesReady = ready),
    speak: (utterance: NonNullable<typeof saying>) => {
      saying = utterance
      log.push(`say ${clips.indexOf(utterance.text)} ${utterance.lang}`)
    },
    cancel: () => {
      log.push('cancel')
      saying?.onerror?.()
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test('Markdown is read as plain sentences', () => {
  expect(
    spokenText(
      '## Left on **Ledgerline**\n\n1. *Fix* rounding, ~45 min\n- [ ] Update `refund_tests`\n\n' +
        'See [the pull request](https://github.com/a/b/pull/3) or https://www.example.com/x?y=1.\n\n' +
        '```ts\nconst a = 1\n```\n| Task | Due |\n| --- | --- |\n| Demo | Friday |\nDone! 🎉',
    ),
  ).toBe(
    'Left on Ledgerline. Fix rounding, about 45 min. Update refund_tests. See the pull request or example.com. ' +
      'Task, Due. Demo, Friday. Done!',
  )
})

test('no clip is longer than the voice model takes, and no word is lost', () => {
  const long = `${'really '.repeat(60)}long. Short one. ${'x'.repeat(450)}`
  for (const text of [reply, long, 'One word']) {
    const parts = speechClips(text)
    expect(parts.every((part) => part.length > 0 && part.length <= 200)).toBe(true)
    expect(parts.join('').replaceAll(' ', '')).toBe(text.replaceAll(' ', ''))
  }
  expect(speechClips('')).toEqual([])
})

test('the next clip is made while the current one plays', async () => {
  const speech = speak(reply)
  await settle()
  expect(log).toEqual(['make 0', 'make 1', 'play'])
  playing!.onended!()
  await settle()
  expect(log.slice(3)).toEqual(['make 2', 'play'])
  for (const _ of clips.slice(1)) {
    playing!.onended!()
    await settle()
  }
  await speech.done
  expect(log.filter((entry) => entry === 'play')).toHaveLength(clips.length)
})

test('the Windows voice takes over for the rest when a clip fails', async () => {
  speechAnswer = async (text) => {
    if (text === clips[1]) throw new Error('Too many requests')
    return wav
  }
  const speech = speak(reply)
  await settle()
  playing!.onended!()
  await settle()
  for (const index of clips.keys()) {
    if (index === 0) continue
    expect(log.at(-1)).toBe(`say ${index} en-IN`)
    saying!.onend!()
    await settle()
  }
  await speech.done
  expect(log).not.toContain('make 2')
})

test('the Windows voice waits until its voices have loaded', async () => {
  speechAnswer = async () => null
  const loaded = voices
  voices = []
  speak(reply)
  await settle()
  expect(saying).toBeNull()
  voices = loaded
  voicesReady!()
  await settle()
  expect(saying).toMatchObject({ text: clips[0], lang: 'en-IN' })
})

test('stopping is immediate while a clip plays and starts nothing new', async () => {
  const speech = speak(reply)
  await settle()
  const before = log.length
  speech.stop()
  await speech.done
  expect(playing!.paused).toBe(true)
  await settle()
  expect(log).toHaveLength(before)
})

test('stopping in the gap between two sentences keeps the next one from starting', async () => {
  let deliver = (_: Uint8Array) => {}
  speechAnswer = (text) => (text === clips[1] ? new Promise((resolve) => (deliver = resolve)) : Promise.resolve(wav))
  const speech = speak(reply)
  await settle()
  playing!.onended!()
  await settle()
  speech.stop()
  await speech.done
  deliver(wav)
  await settle()
  expect(log.filter((entry) => entry === 'play')).toHaveLength(1)
})

test('stopping silences the Windows voice', async () => {
  speechAnswer = async () => null
  const speech = speak(reply)
  await settle()
  speech.stop()
  await speech.done
  await settle()
  expect(log.filter((entry) => entry.startsWith('say'))).toHaveLength(1)
  expect(log.at(-1)).toBe('cancel')
})
