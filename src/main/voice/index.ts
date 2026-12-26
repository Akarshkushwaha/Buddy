import type { Events } from '@shared/api'
import { speechClips, spokenText } from '@shared/speech'
import type { BuddyState, ChatMessage } from '@shared/types'
import { quickCommand, saysHisName, unfinished, withoutName, yesOrNo } from './answers'
import { createDictation, type DictationTools } from '../desktop/dictation'
import type { Engine, Heard } from './engine'

export { type Engine, startEngine } from './engine'

/** How long he waits for the first word: when called, after an answer, and after a question. */
const CALLED = 6000
const FOLLOW_UP = 5000
const QUESTION = 9000
/** An unfinished sentence may go on for so long. */
const GO_ON = 2500
/** Nobody answered his question, so the answer is no. */
const NO_ANSWER = 60_000
/** Only in case the window never reports that it has played everything. */
const slowestReading = (text: string) => 6000 + text.length * 130

export interface ChatOptions {
  spoken?: boolean
  onStep?: (step: string, at?: { x: number; y: number } | null) => void
  confirm?: (question: string) => Promise<boolean>
  signal?: AbortSignal
}

type VoiceEvent = 'voiceMic' | 'voiceClip' | 'voiceHush'

export interface ConversationTools {
  engine: Engine
  /** The sound of a sentence, or null when the page should read it with the Windows voice. */
  speak: (text: string) => Promise<Uint8Array | null>
  /** Every change of what he is doing. */
  show: (state: BuddyState) => void
  /** To the one window that has the microphone and the speaker. */
  send: <E extends VoiceEvent>(event: E, payload: Events[E]) => void
  /** While set, Escape belongs to Buddy and calls this. */
  onEscape: (cancel: (() => void) | null) => void
  /** Why nothing can be understood right now, in his words, or null when it can. */
  unavailable: () => string | null
  settings: () => { wakeWord: boolean }
  transcribe: (audio: Uint8Array, mime: string) => Promise<string>
  chat: (text: string, options: ChatOptions) => Promise<Pick<ChatMessage, 'text' | 'actions'>>
  /** The user told him to go to sleep. */
  sleep: () => void
  /** The user sent him off the screen. */
  hide: () => void
  /** What typing into the app in front needs. */
  dictation: DictationTools
}

export type Conversation = ReturnType<typeof createConversation>

class Stopped extends Error {}

const WAV = 'audio/wav'
const calm = { heard: null, says: null, step: null, actions: [], at: null }

/** What he says when something went wrong: one short sentence, and nothing only a programmer understands. */
export function inHisWords(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/fetch failed|ENOTFOUND|ECONN|EAI_AGAIN|network|connection error|internet/i.test(message)) return "I can't reach the internet."
  if (/\b429\b|rate limit|too many requests/i.test(message)) return 'I need a minute, I have asked too much at once.'
  const [first = ''] = message.split(/(?<=[.!?])\s|\n/)
  return first && first.length <= 160 && !/[{}<>]|\bat \w+\.|^\w*Error\b/.test(first) ? first : 'Something went wrong. Try that again.'
}

/** Owns what Buddy is doing: he hears, thinks, acts, asks and answers. Everything he needs from outside is in `tools`. */
export function createConversation(tools: ConversationTools) {
  const { engine } = tools
  /** What he is doing apart from listening, which can happen on top of it. */
  let state: BuddyState = { activity: 'idle', ...calm, turn: 0 }
  let listening = false
  let shown = state
  /** Ends the current request or speech. */
  let current: AbortController | null = null
  /** Who gets what is heard next. */
  let hearer: ((heard: Heard) => void) | null = null
  let played: (() => void) | null = null
  /** The clip that is playing contains his name, so he would wake himself up. */
  let sayingHisName = false
  let paused = false
  let micOpen = false
  let escaping = false
  const unprompted: string[] = []

  function update(patch: Partial<BuddyState> = {}): void {
    state = { ...state, ...patch }
    // He keeps his question on his face while he waits for the answer.
    shown = listening && state.activity !== 'asking' ? { ...state, activity: 'listening' } : state
    tools.show(shown)
    const busy = shown.activity !== 'idle' || dictation.isActive()
    if (busy !== escaping) {
      escaping = busy
      tools.onEscape(busy ? stop : null)
    }
    setMic()
    if (shown.activity === 'idle' && !current) sayNext()
  }

  const nameWanted = () => tools.settings().wakeWord && !paused && engine.able()

  function setMic(): void {
    const open = nameWanted() || hearer !== null
    if (open === micOpen) return
    micOpen = open
    tools.send('voiceMic', open)
  }

  /** Settings changed, or the wake word was paused. */
  function refresh(): void {
    engine.awaitName(nameWanted())
    setMic()
  }

  // ── Hearing ────────────────────────────────────────────────────────────

  function closeEar(): void {
    if (hearer) engine.forget()
    hearer = null
    listening = false
  }

  /** What somebody says next as text, '' when nothing was said. `kept` is for sound that is already coming in. */
  async function hearWords(patience: number, signal: AbortSignal, kept = false): Promise<string> {
    let text = ''
    for (let wait = patience, already = kept; ; wait = GO_ON, already = false) {
      const heard = await new Promise<Heard>((resolve, reject) => {
        const give = (heard: Heard) => {
          if (heard.kind === 'words' || heard.kind === 'nothing') resolve(heard)
        }
        signal.addEventListener('abort', () => reject(new Stopped()), { once: true })
        hearer = give
        listening = true
        if (!already) engine.listen({ until: 'pause', patience: wait })
        update()
      })
      hearer = null
      listening = false
      if (heard.kind !== 'words') return text
      if (state.activity !== 'asking') update({ activity: 'thinking' })
      const more = await stoppable(tools.transcribe(heard.wav, WAV), signal)
      text = `${text} ${more.trim()}`.trim()
      if (!more.trim() || !unfinished(text)) return text
      update({ heard: withoutName(text) })
    }
  }

  /** What the user wants, without his name. After only his name, the request is still to come. */
  async function hearRequest(patience: number, signal: AbortSignal, kept = false): Promise<string> {
    const said = await hearWords(patience, signal, kept)
    return withoutName(said) || (said && withoutName(await hearWords(CALLED, signal)))
  }

  function stoppable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new Stopped())
      signal.addEventListener('abort', () => reject(new Stopped()), { once: true })
      work.then(resolve, reject)
    })
  }

  // ── Speaking ───────────────────────────────────────────────────────────

  function hush(): void {
    played?.()
    played = null
    sayingHisName = false
    tools.send('voiceHush', null)
  }

  /** Says it all. The next sentence is made while one plays. The state changes when the first sound is ready. */
  async function speak(says: string, patch: Partial<BuddyState>, signal: AbortSignal): Promise<void> {
    const clips = speechClips(spokenText(says))
    const { turn } = state
    const make = (text: string | undefined) =>
      text ? tools.speak(text).catch(() => null) : Promise.resolve(null)
    let next = make(clips[0])
    if (clips.length === 0) return update({ ...patch, says })
    let mine = () => {}
    const done = new Promise<void>((resolve) => (mine = resolve))
    played = mine
    let timer: NodeJS.Timeout | undefined
    try {
      for (const [index, text] of clips.entries()) {
        const wav = await stoppable(next, signal)
        // One voice for the whole answer: once the Windows voice has begun, it reads the rest as well.
        next = wav ? make(clips[index + 1]) : Promise.resolve(null)
        if (index === 0) update({ ...patch, says })
        sayingHisName ||= saysHisName(text)
        tools.send('voiceClip', { turn, wav, text, last: index === clips.length - 1 })
      }
      const tooLong = new Promise<void>((resolve) => (timer = setTimeout(resolve, slowestReading(says))))
      await stoppable(Promise.race([done, tooLong]), signal)
    } finally {
      clearTimeout(timer)
      if (played === mine) {
        played = null
        sayingHisName = false
      }
    }
  }

  // ── One request ────────────────────────────────────────────────────────

  /** Ends whatever was going on and runs `work` as a new request. Afterwards he is idle, unless something newer began. */
  function begin(work: (signal: AbortSignal) => Promise<void>): void {
    current?.abort()
    dictation.cancel()
    if (played) hush()
    const mine = (current = new AbortController())
    state = { ...state, activity: 'idle', ...calm, turn: state.turn + 1 }
    void work(mine.signal)
      .catch(async (error: unknown) => {
        if (error instanceof Stopped || mine.signal.aborted) return
        console.error('Buddy could not do it:', error)
        await earFree(mine.signal)
        await speak(inHisWords(error), { activity: 'sorry', step: null, at: null }, mine.signal)
      })
      .catch(() => {})
      .finally(() => {
        if (current !== mine) return
        current = null
        closeEar()
        update({ activity: 'idle', step: null, at: null })
      })
  }

  async function answer(text: string, signal: AbortSignal): Promise<void> {
    update({ activity: 'thinking', heard: text, says: null, step: null, actions: [], at: null })
    const reply = await stoppable(
      tools.chat(text, {
        spoken: true,
        signal,
        onStep: (step, at = null) => {
          if (!signal.aborted) update({ activity: 'working', says: null, step, at })
        },
        confirm: (question) => ask(question, signal),
      }),
      signal,
    )
    await earFree(signal)
    await speak(reply.text, { activity: 'talking', step: null, at: null, actions: reply.actions }, signal)
  }

  /** While someone speaks to him in the middle of his work, the result waits. */
  let whenEarFree: (() => void) | null = null
  const earFree = (signal: AbortSignal) =>
    interrupting ? stoppable(new Promise<void>((resolve) => (whenEarFree = resolve)), signal) : Promise.resolve()

  async function talk(signal: AbortSignal, kept: boolean): Promise<void> {
    await goOn(await hearRequest(CALLED, signal, kept), signal)
  }

  /** Does what needs no AI. False when it was something else. */
  function obeyed(text: string): boolean {
    const quick = quickCommand(text)
    if (quick === 'sleep') tools.sleep()
    if (quick === 'hide') tools.hide()
    return quick !== null
  }

  /** Answers, and stays with the user for as long as they go on talking. */
  async function goOn(said: string, signal: AbortSignal): Promise<void> {
    for (let text = said; text; ) {
      if (obeyed(text)) return
      await answer(text, signal)
      state = { ...state, ...calm, says: state.says, actions: state.actions, activity: 'listening', turn: state.turn + 1 }
      text = await hearRequest(FOLLOW_UP, signal)
    }
  }

  // ── Questions ──────────────────────────────────────────────────────────

  let decide: ((yes: boolean) => void) | null = null

  async function ask(question: string, signal: AbortSignal): Promise<boolean> {
    await earFree(signal)
    const { at, step } = state
    const decided = new Promise<boolean>((resolve) => (decide = resolve))
    const timer = setTimeout(() => decide?.(false), NO_ANSWER)
    const asking = new AbortController()
    const both = AbortSignal.any([signal, asking.signal])
    const listenFor = async () => {
      await speak(question, { activity: 'asking', step: null }, both)
      if (tools.unavailable() || !engine.able()) return
      for (let tries = 0; tries < 3; tries++) {
        const said = await hearWords(QUESTION, both)
        const yes = quickCommand(said) === 'stop' ? false : yesOrNo(said)
        if (yes !== null) return decide?.(yes)
        if (said) await speak(`Yes or no? ${question}`, { activity: 'asking', heard: said }, both)
      }
    }
    try {
      listenFor().catch((error: unknown) => {
        // The buttons still work when he cannot hear the answer.
        if (!(error instanceof Stopped)) console.error('He did not hear the answer:', error)
      })
      const yes = await stoppable(decided, signal)
      update({ activity: 'working', says: null, heard: null, step, at })
      return yes
    } finally {
      clearTimeout(timer)
      decide = null
      asking.abort()
      if (played) hush()
      if (!signal.aborted) closeEar()
    }
  }

  // ── What the user does ─────────────────────────────────────────────────

  /** Someone speaks to him while he works. He goes on until there are words, because the name may have been a mistake. */
  let interrupting: AbortController | null = null

  function interrupt(kept: boolean): void {
    const mine = (interrupting = new AbortController())
    const over = () => {
      if (interrupting === mine) interrupting = null
      whenEarFree?.()
      whenEarFree = null
    }
    const work = { ...state }
    hearOnTop(mine.signal, kept).then(
      (text) => {
        over()
        if (!text) return update({ activity: state.activity === 'thinking' ? work.activity : state.activity, heard: work.heard })
        begin((signal) => goOn(text, signal))
      },
      (error: unknown) => {
        over()
        if (!(error instanceof Stopped)) console.error('He could not be interrupted:', error)
        if (current) update()
      },
    )
  }
  const hearOnTop = (signal: AbortSignal, kept: boolean) => hearRequest(CALLED, signal, kept)

  function called(kept: boolean): void {
    const problem = tools.unavailable() ?? (engine.able() ? null : 'My ears are missing. Run npm run models once.')
    if (problem) {
      closeEar()
      return begin((signal) => speak(problem, { activity: 'sorry' }, signal))
    }
    const working = current && !played && (state.activity === 'thinking' || state.activity === 'working')
    if (working) interrupt(kept)
    else begin((signal) => talk(signal, kept))
  }

  /** The shortcut, a click, or the button: starts listening, or ends it early. */
  function listen(): void {
    if (hearer && state.activity !== 'asking') engine.finish()
    else if (state.activity !== 'asking') called(false)
  }

  function stop(): void {
    const mine = current
    current = null
    mine?.abort()
    interrupting?.abort()
    interrupting = null
    whenEarFree = null
    unprompted.length = 0
    dictation.cancel()
    hush()
    closeEar()
    update({ activity: 'idle', ...calm })
  }

  /** He speaks without having been asked. It waits until he and the user have finished. */
  function say(text: string): void {
    unprompted.push(text)
    if (shown.activity === 'idle' && !current) sayNext()
  }

  function sayNext(): void {
    if (dictation.isActive()) return
    const text = unprompted.shift()
    if (text) begin((signal) => speak(text, { activity: 'talking' }, signal))
  }

  engine.onHeard((heard) => {
    if (heard.kind !== 'name') return hearer?.(heard)
    if (sayingHisName || dictation.isActive() || hearer) return hearer ? undefined : engine.forget()
    // While he waits for a yes or no, that ear is the right one.
    if (state.activity === 'asking') return engine.forget()
    called(true)
  })

  const dictation = createDictation({
    ...tools.dictation,
    unavailable: () => tools.unavailable() ?? (engine.able() ? null : 'My ears are missing. Run npm run models once.'),
    record: (give) => {
      hearer = (heard) => {
        if (heard.kind !== 'words' && heard.kind !== 'nothing') return
        hearer = null
        give(heard.kind === 'words' ? { audio: heard.wav, mime: WAV, seconds: heard.seconds } : null)
      }
      engine.listen({ until: 'finish' })
      setMic()
    },
    finish: engine.finish,
    forget: closeEar,
    begin: () => {
      current?.abort()
      current = null
      interrupting?.abort()
      interrupting = null
      if (played) hush()
      closeEar()
      state = { ...state, ...calm, turn: state.turn + 1 }
    },
    show: (activity, says) => update({ activity, says }),
  })

  return {
    state: () => shown,
    /** Whether the window should have the microphone open now, for a window that has just been loaded. */
    micOpen: () => micOpen,
    listen,
    /** The same as saying it. */
    tell: (text: string) => {
      closeEar()
      begin(async (signal) => {
        if (!obeyed(text)) await answer(text, signal)
      })
    },
    say,
    answer: (yes: boolean) => decide?.(yes),
    stop,
    hear: engine.hear,
    played: (turn: number) => {
      if (turn === state.turn) played?.()
    },
    micFailed: (message: string) => {
      console.warn('The microphone does not work:', message)
      // Only someone who is speaking to him right now needs to know.
      if (!hearer) return
      closeEar()
      begin((signal) => speak(message, { activity: 'sorry' }, signal))
    },
    /** While paused he does not listen for his name. */
    pause: (on: boolean) => {
      paused = on
      refresh()
    },
    refresh,
    dictation: { press: dictation.press, toggle: dictation.toggle },
  }
}
