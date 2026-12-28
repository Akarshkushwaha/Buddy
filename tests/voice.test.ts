import type { BuddyState, VoiceClip } from '@shared/types'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { quickCommand, unfinished, withoutName, yesOrNo } from '../src/main/voice/answers'
import { createEars, type Senses } from '../src/main/voice/ears'
import type { Heard, Listening } from '../src/main/voice/engine'
import { createSpeaker } from '../src/main/voice/speaker'
import { atPace } from '../src/main/voice/wav'
import { type ChatOptions, type ConversationTools, createConversation, inHisWords } from '../src/main/voice'

vi.mock('electron', () => ({ app: {}, utilityProcess: {} }))
vi.mock('../src/main/voice/worker?modulePath', () => ({ default: '' }))

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const settle = () => vi.advanceTimersByTimeAsync(0)

function buddy(overrides: Partial<ConversationTools> = {}) {
  const states: BuddyState[] = []
  const clips: VoiceClip[] = []
  const log: string[] = []
  const chats: { text: string; options: ChatOptions; reply: (text: string) => void; fail: (error: Error) => void }[] = []
  const world = { words: '', escape: null as (() => void) | null, mic: false, listening: null as Listening | null }
  const settings = { wakeWord: true }
  let tell: (heard: Heard) => void = () => {}
  const talk = createConversation({
    engine: {
      able: () => true,
      hear: () => {},
      awaitName: (on) => void log.push(`name ${on}`),
      listen: (how) => void (world.listening = how),
      finish: () => tell({ kind: 'words', wav: new Uint8Array(1), seconds: 2 }),
      forget: () => void (world.listening = null),
      speak: async () => new Uint8Array(1),
      onHeard: (listener) => void (tell = listener),
    },
    speak: async () => new Uint8Array(1),
    show: (state) => void states.push(state),
    send: (event, payload) => {
      if (event === 'voiceClip') clips.push(payload as VoiceClip)
      if (event === 'voiceHush') log.push('hush')
      if (event === 'voiceMic') world.mic = payload as boolean
    },
    onEscape: (cancel) => void (world.escape = cancel),
    unavailable: () => null,
    settings: () => settings,
    transcribe: async () => world.words,
    chat: (text, options) =>
      new Promise((resolve, reject) => {
        chats.push({ text, options, reply: (text) => resolve({ text, actions: [] }), fail: reject })
      }),
    sleep: () => void log.push('sleep'),
    hide: () => void log.push('hide'),
    dictation: {
      foreground: () => null,
      isKeyDown: () => false,
      takeDown: async () => ({ raw: world.words, text: world.words }),
      save: () => {},
      paste: async () => {},
      copy: async (text) => void log.push(`copy ${text}`),
    },
    ...overrides,
  })
  const name = async () => {
    tell({ kind: 'name' })
    await settle()
  }
  /** Someone says this and stops talking. */
  const words = async (text: string) => {
    world.words = text
    tell({ kind: 'words', wav: new Uint8Array(1), seconds: 2 })
    await settle()
  }
  const silence = async () => {
    tell({ kind: 'nothing' })
    await settle()
  }
  const reply = async (text: string) => {
    chats.at(-1)!.reply(text)
    await settle()
  }
  const played = async () => {
    talk.played(talk.state().turn)
    await settle()
  }
  talk.refresh()
  return { talk, states, clips, log, chats, world, name, words, silence, reply, played, doing: () => talk.state().activity }
}

describe('a conversation', () => {
  test('goes from his name to the answer, a follow-up, and back to rest', async () => {
    const b = buddy()
    await b.name()
    expect(b.doing()).toBe('listening')
    await b.words("Hey Buddy, what's next?")
    expect(b.talk.state()).toMatchObject({ activity: 'thinking', heard: "What's next?" })
    b.chats[0]!.options.onStep!('Looking at the plan', { x: 1, y: 2 })
    expect(b.talk.state()).toMatchObject({ activity: 'working', step: 'Looking at the plan', at: { x: 1, y: 2 } })
    await b.reply('The refund bug. It takes an hour.')
    expect(b.talk.state()).toMatchObject({ activity: 'talking', says: 'The refund bug. It takes an hour.', step: null, at: null })
    expect(b.clips.at(-1)!.last).toBe(true)
    await b.played()
    expect(b.talk.state()).toMatchObject({ activity: 'listening', heard: null, says: 'The refund bug. It takes an hour.' })
    await b.words('And after that?')
    expect(b.chats[1]!.text).toBe('And after that?')
    await b.reply('Lunch.')
    await b.played()
    await b.silence()
    expect(b.doing()).toBe('idle')
    expect(b.world.escape).toBeNull()
  })

  test('goes on listening when only his name was heard', async () => {
    const b = buddy()
    await b.name()
    await b.words('Hey Buddy!')
    expect(b.doing()).toBe('listening')
    await b.words('Open Spotify')
    expect(b.chats[0]!.text).toBe('Open Spotify')
    await b.reply('Done.')
    await b.played()
    await b.words('Hey, buddy.')
    expect(b.doing()).toBe('listening')
    await b.words('Close it')
    expect(b.chats[1]!.text).toBe('Close it')
  })

  test('waits for the rest of an unfinished sentence', async () => {
    const b = buddy()
    b.talk.listen()
    await b.words('Remind me to call Priya and')
    expect(b.doing()).toBe('listening')
    expect(b.chats).toHaveLength(0)
    await b.words('book the room.')
    expect(b.chats[0]!.text).toBe('Remind me to call Priya and book the room.')
  })

  test('the shortcut ends listening early', async () => {
    const b = buddy()
    b.world.words = 'Open Spotify'
    b.talk.listen()
    expect(b.world.listening).toEqual({ until: 'pause', patience: 6000 })
    b.talk.listen()
    await settle()
    expect(b.chats[0]!.text).toBe('Open Spotify')
  })

  test.each(['Stop.', 'Never mind', 'Hey Buddy, stop it please'])('"%s" needs no AI', async (words) => {
    const b = buddy()
    await b.name()
    await b.words(words)
    expect(b.chats).toHaveLength(0)
    expect(b.doing()).toBe('idle')
  })

  test('hides when told to, spoken or typed, without asking the AI', async () => {
    const b = buddy()
    await b.name()
    await b.words('Buddy, go away.')
    b.talk.tell('hide')
    await vi.waitFor(() => expect(b.log.filter((entry) => entry === 'hide')).toHaveLength(2))
    expect(b.chats).toHaveLength(0)
    expect(b.doing()).toBe('idle')
  })

  test('goes to sleep when told to', async () => {
    const b = buddy()
    await b.name()
    await b.words('Buddy, go to sleep.')
    expect(b.log).toContain('sleep')
    expect(b.doing()).toBe('idle')
  })

  test('says what went wrong in one short sentence', async () => {
    const b = buddy()
    b.talk.tell('What now?')
    b.chats[0]!.fail(new TypeError('fetch failed'))
    await settle()
    expect(b.talk.state()).toMatchObject({ activity: 'sorry', says: "I can't reach the internet." })
    await b.played()
    expect(b.doing()).toBe('idle')
  })

  test('comes back to rest when the window never reports that it has played', async () => {
    const b = buddy()
    b.talk.tell('Hi there')
    await b.reply('Hello.')
    await vi.advanceTimersByTimeAsync(10_000)
    await b.silence()
    expect(b.doing()).toBe('idle')
  })
})

describe('interrupting him', () => {
  test('his name silences him at once and he listens', async () => {
    const b = buddy()
    b.talk.tell('Tell me everything')
    await b.reply('It is a long story.')
    b.log.length = 0
    await b.name()
    expect(b.log).toContain('hush')
    expect(b.doing()).toBe('listening')
    await b.words('Only the end')
    expect(b.chats[1]!.text).toBe('Only the end')
  })

  test('he does not answer to his own voice saying his name', async () => {
    const b = buddy()
    b.talk.tell('Who are you?')
    await b.reply('I am Buddy.')
    await b.name()
    expect(b.doing()).toBe('talking')
  })

  test('work goes on when his name was a mistake, and its result waits until the ear is free', async () => {
    const b = buddy()
    b.talk.tell('Plan my day')
    b.chats[0]!.options.onStep!('Planning', null)
    await b.name()
    expect(b.doing()).toBe('listening')
    await b.reply('Done.')
    expect(b.doing()).toBe('listening')
    await b.silence()
    expect(b.talk.state()).toMatchObject({ activity: 'talking', says: 'Done.' })
    expect(b.chats[0]!.options.signal!.aborted).toBe(false)
  })

  test('new words end the work', async () => {
    const b = buddy()
    b.talk.tell('Plan my day')
    await b.name()
    await b.words('Stop!')
    expect(b.chats[0]!.options.signal!.aborted).toBe(true)
    expect(b.doing()).toBe('idle')
    expect(b.chats).toHaveLength(1)
  })

  test('stop ends everything, and what arrives later is ignored', async () => {
    const b = buddy()
    b.talk.tell('Plan my day')
    b.world.escape!()
    expect(b.doing()).toBe('idle')
    expect(b.chats[0]!.options.signal!.aborted).toBe(true)
    b.chats[0]!.options.onStep!('Too late', null)
    await b.reply('Too late')
    expect(b.doing()).toBe('idle')
    expect(b.clips).toHaveLength(0)
  })
})

describe('asking', () => {
  const asked = async () => {
    const b = buddy()
    b.talk.tell('Write to Priya')
    let answer: boolean | undefined
    void b.chats[0]!.options.confirm!('Shall I send it?').then((yes) => (answer = yes), () => {})
    await settle()
    expect(b.talk.state()).toMatchObject({ activity: 'asking', says: 'Shall I send it?' })
    return { ...b, answer: () => answer }
  }

  test.each([
    ['Yeah, go ahead.', true],
    ['No, wait.', false],
    ['Stop.', false],
  ])('hears "%s"', async (words, expected) => {
    const b = await asked()
    await b.played()
    expect(b.doing()).toBe('asking')
    await b.words(words)
    expect(b.answer()).toBe(expected)
    expect(b.doing()).toBe('working')
  })

  test('asks again when the answer is neither, and takes the button', async () => {
    const b = await asked()
    await b.played()
    await b.words('What time is it in Tokyo?')
    expect(b.talk.state().says).toBe('Yes or no? Shall I send it?')
    expect(b.answer()).toBeUndefined()
    b.talk.answer(true)
    await settle()
    expect(b.answer()).toBe(true)
  })

  test('no answer is a no', async () => {
    const b = await asked()
    await vi.advanceTimersByTimeAsync(61_000)
    expect(b.answer()).toBe(false)
  })
})

describe('the microphone', () => {
  test('is open for his name, and closed when he may not listen for it', async () => {
    const b = buddy()
    expect(b.world.mic).toBe(true)
    b.talk.pause(true)
    expect(b.world.mic).toBe(false)
    b.talk.listen()
    expect(b.world.mic).toBe(true)
    await b.silence()
    expect(b.world.mic).toBe(false)
  })

  test('its failure is only reported to someone who is speaking', async () => {
    const b = buddy()
    b.talk.micFailed("I can't find a microphone.")
    expect(b.doing()).toBe('idle')
    b.talk.listen()
    b.talk.micFailed("I can't find a microphone.")
    await settle()
    expect(b.talk.state()).toMatchObject({ activity: 'sorry', says: "I can't find a microphone." })
  })
})

test('what he says unprompted waits for the end of the conversation', async () => {
  const b = buddy()
  b.talk.tell('Hi there')
  b.talk.say('Call the bank.')
  await b.reply('Hello.')
  expect(b.talk.state().says).toBe('Hello.')
  await b.played()
  await b.silence()
  expect(b.talk.state()).toMatchObject({ activity: 'talking', says: 'Call the bank.' })
  await b.played()
  expect(b.doing()).toBe('idle')
})

test('dictation takes over, shows itself, and rests again', async () => {
  const b = buddy()
  b.talk.tell('Plan my day')
  b.talk.dictation.toggle()
  expect(b.chats[0]!.options.signal!.aborted).toBe(true)
  await settle()
  expect(b.doing()).toBe('listening')
  expect(b.world.listening).toEqual({ until: 'finish' })
  await b.name()
  b.world.words = 'Dear Priya'
  b.talk.dictation.toggle()
  await settle()
  expect(b.log).toContain('copy Dear Priya')
  expect(b.talk.state().says).toBe('Copied. Press Ctrl+V.')
  await vi.advanceTimersByTimeAsync(1300)
  expect(b.doing()).toBe('idle')
})

describe('ears', () => {
  const CHUNK = 1600
  /** Each character is 100 ms: s speech, N the end of his name, anything else silence. */
  function hear(sound: string, how?: Listening) {
    const told: string[] = []
    let now = ''
    const senses: Senses = { findName: () => (now === 'N' ? { began: 600, ended: 100 } : null), forget: () => {}, isSpeech: () => now === 's' || now === 'N' }
    const ears = createEars(senses, (heard) =>
      told.push(heard.kind === 'sound' ? `${heard.samples.length / CHUNK} at ${at}` : `${heard.kind} at ${at}`),
    )
    let at = 0
    if (how) ears.listen(how)
    else ears.awaitName(true)
    for (now of sound) {
      ears.hear(new Float32Array(CHUNK))
      at++
    }
    return told
  }
  const quiet = (tenths: number) => '.'.repeat(tenths)
  const speech = (tenths: number) => 's'.repeat(tenths)
  const pause = { until: 'pause', patience: 5000 } as const

  test('keeps his name and what follows in the same breath', () => {
    const told = hear(`${quiet(30)}sssssN${speech(15)}${quiet(10)}`)
    expect(told[0]).toBe('name at 35')
    // Name, speech and the closing silence, with a little room before the name.
    expect(told.at(-1)).toMatch(/^3[0-3] at 57$/)
  })

  test('hears a word or two that were over before the name was noticed', () => {
    const told: string[] = []
    let speech = true
    let found = false
    const ears = createEars(
      { findName: () => (found ? { began: 1100, ended: 600 } : null), forget: () => {}, isSpeech: () => speech },
      ({ kind }) => told.push(kind),
    )
    ears.awaitName(true)
    for (let i = 0; i < 11; i++) {
      found = i === 10
      ears.hear(new Float32Array(CHUNK))
    }
    speech = found = false
    for (let i = 0; i < 12; i++) ears.hear(new Float32Array(CHUNK))
    expect(told).toEqual(['name', 'speech', 'sound'])
  })

  test('waits after his name alone', () => {
    expect(hear(`${quiet(30)}sssssNs${quiet(70)}`)).toEqual(['name at 35', 'nothing at 95'])
  })

  test('is quick after a sentence and patient after a word', () => {
    expect(hear(speech(12) + quiet(20), pause).at(-1)).toMatch(/ at 18$/)
    expect(hear(speech(4) + quiet(20), pause).at(-1)).toMatch(/ at 12$/)
  })

  test('a cough is not speech, and silence ends the wait', () => {
    expect(hear(`${quiet(5)}s${quiet(60)}`, pause)).toEqual(['nothing at 49'])
  })

  test('dictation hears pauses out', () => {
    expect(hear(speech(10) + quiet(80) + speech(10), { until: 'finish' })).toEqual([])
  })
})

test.each([
  ['Hey Buddy, what is next?', 'What is next?'],
  ['hey buddy hey buddy add milk', 'Add milk'],
  ['Buddy.', ''],
  ['Okay, Buddy! Open Word', 'Open Word'],
  ['Tell my buddy Sam', 'Tell my buddy Sam'],
  ['हे बडी, कल क्या है?', 'कल क्या है?'],
  ['Hey Buddy, मेरा plan बताओ', 'मेरा plan बताओ'],
  ['A budget for May', 'A budget for May'],
])('takes his name off "%s"', (said, rest) => expect(withoutName(said)).toBe(rest))

test.each([
  ['yes', true], ['Yeah go ahead', true], ['Sure, send it.', true], ['No problem, do it', true], ['Okay', true],
  ['no', false], ['no wait', false], ["Don't", false], ['Yes. No, wait!', false], ['cancel that', false],
  ['हाँ', true], ['Haan, bhej do', true], ['जी, भेज दो।', true], ['ठीक है', true], ['हो', true], ['ஆமாம்', true], ['হ্যাঁ', true], ['అవును', true],
  ['नहीं', false], ['हाँ... नहीं, रुको', false], ['मत भेजो', false], ['வேண்டாம்', false], ['না', false], ['ਨਹੀਂ', false], ['ಬೇಡ', false],
  ['हाँ, लेकिन title बदलो', null], ['ठीक है क्या?', null], ['हो गया क्या', null], ['कल भेजना', null],
  ['Yes, but change the title', null], ['send it after lunch', null], ['hmm', null], ['', null],
])('"%s" as an answer', (said, yes) => expect(yesOrNo(said)).toBe(yes))

test('commands and unfinished sentences', () => {
  expect(quickCommand('Stop the timer for Ledgerline')).toBeNull()
  expect(quickCommand('Okay, stop talking now.')).toBe('stop')
  expect(quickCommand('Hide the refund task')).toBeNull()
  expect(quickCommand('रुको')).toBe('stop')
  expect(quickCommand('बस, अब')).toBe('stop')
  expect(quickCommand('सो जाओ।')).toBe('sleep')
  expect(quickCommand('Buddy, chale jao')).toBe('hide')
  expect(quickCommand('invoice वाला काम बंद करो')).toBeNull()
  expect(unfinished('दूध और')).toBe(true)
  expect(unfinished('दूध जोड़ दो।')).toBe(false)
  expect(unfinished('Add milk and...')).toBe(true)
  expect(unfinished('Add milk.')).toBe(false)
  expect(inHisWords(new Error('Voice needs a Groq key. Add one in Settings.'))).toBe('Voice needs a Groq key.')
  expect(inHisWords(new Error('{"code":1}'))).toBe('Something went wrong. Try that again.')
})

describe('whose voice he has', () => {
  const sound = (name: string) => new TextEncoder().encode(name)
  const setUp = (voice: 'sarvam' | 'buddy' | 'windows') => {
    const sarvam = vi.fn(async (_: string) => sound('sarvam'))
    const own = vi.fn(async (_: string): Promise<Uint8Array | null> => sound('own'))
    const speak = createSpeaker({ voice: () => voice, sarvam, own })
    return { sarvam, own, speak: async (text: string) => new TextDecoder().decode((await speak(text)) ?? sound('windows')) }
  }

  test('the chosen one', async () => {
    expect(await setUp('sarvam').speak('Hi.')).toBe('sarvam')
    expect(await setUp('buddy').speak('Hi.')).toBe('own')
    expect(await setUp('windows').speak('Hi.')).toBe('windows')
  })

  test('without Sarvam the one on this computer goes on, and Sarvam gets another chance later', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { sarvam, own, speak } = setUp('sarvam')
    sarvam.mockRejectedValueOnce(new Error('offline'))
    expect([await speak('One.'), await speak('Two.')]).toEqual(['own', 'own'])
    expect(sarvam).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(61_000)
    expect(await speak('Three.')).toBe('sarvam')
    own.mockRejectedValueOnce(new Error('no model'))
    sarvam.mockRejectedValueOnce(new Error('offline'))
    expect(await speak('Four.')).toBe('windows')
    vi.useRealTimers()
  })
})

test('slowed sound is longer and has no seams between its chunks', () => {
  const wave = (i: number) => Math.sin(i / 20)
  const slow = atPace(0.9)
  const out = Array.from({ length: 10 }, (_, chunk) => [...slow(Float32Array.from({ length: 1600 }, (_, i) => wave(chunk * 1600 + i)))]).flat()
  expect(out.length).toBeCloseTo(16_000 / 0.9, -1)
  expect(Math.max(...out.map((sample, i) => Math.abs(sample - wave(i * 0.9))))).toBeLessThan(0.001)
})
