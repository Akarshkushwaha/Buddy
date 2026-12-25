import type { BuddyActivity, Dictation } from '@shared/types'

const HOLD = 400
const POLL = 30
const LIMIT = 5 * 60_000
const HANDOVER = 5000
const SHOW_DONE = 1200
const SHOW_ERROR = 4000
/** Shorter than this was a slip of the finger. */
const SHORTEST_SECONDS = 0.4

interface Target {
  handle: bigint
  app: string | null
}

export interface Recording {
  audio: Uint8Array
  mime: string
  seconds: number
}

export interface DictationTools {
  foreground: () => Target | null
  isKeyDown: (vk: number) => boolean
  /** Gives the words back as they are when they cannot be improved. */
  cleanUp: (raw: string) => Promise<string>
  save: (entry: Omit<Dictation, 'id'>) => void
  paste: (text: string) => Promise<void>
  copy: (text: string) => Promise<void>
}

/** What the conversation, which has the ears and the face, does for dictation. */
export interface DictationHost {
  /** Why nothing can be transcribed right now, or null when it can. */
  unavailable: () => string | null
  /** Ends whatever else he was doing. */
  begin: () => void
  /** Records until `finish` or `forget`. Gives null when nobody spoke. */
  record: (give: (recording: Recording | null) => void) => void
  finish: () => void
  forget: () => void
  show: (activity: BuddyActivity, says: string | null) => void
  transcribe: (audio: Uint8Array, mime: string) => Promise<string>
}

/** From the shortcut to the finished text. */
interface Session {
  phase: 'recording' | 'handover' | 'writing'
  /** What was in front when recording began, and so where the words belong. */
  target: Target | null
}

/** Types what the user says into the app in front. Every await is followed by a check that its session is still the current one. */
export function createDictation(tools: DictationTools & DictationHost) {
  let session: Session | null = null
  let timer: NodeJS.Timeout | undefined
  let heldKey: NodeJS.Timeout | undefined

  const after = (ms: number, work: () => void) => {
    clearTimeout(timer)
    timer = setTimeout(work, ms)
  }

  /** Ends the session but leaves its last message there for a moment. */
  function finish(activity: BuddyActivity, says: string, visibleFor: number): void {
    session = null
    tools.show(activity, says)
    after(visibleFor, () => tools.show('idle', null))
  }

  function start(): void {
    tools.begin()
    clearTimeout(timer)
    const problem = tools.unavailable()
    if (problem) return finish('sorry', problem, SHOW_ERROR)
    const mine: Session = { phase: 'recording', target: tools.foreground() }
    session = mine
    tools.record((recording) => {
      if (session === mine) void write(mine, recording)
    })
    tools.show('listening', null)
    after(LIMIT, stop)
  }

  function stop(): void {
    if (session?.phase !== 'recording') return
    session.phase = 'handover'
    after(HANDOVER, () => fail('I lost the recording. Try again.'))
    tools.finish()
  }

  /** Something else begins, or the user pressed Escape. */
  function cancel(): void {
    clearTimeout(timer)
    if (!session) return
    session = null
    tools.forget()
  }

  function fail(message: string): void {
    if (session) finish('sorry', message, SHOW_ERROR)
  }

  function toggle(): void {
    if (!session) start()
    else if (session.phase === 'recording') stop()
    // Words that are already on their way still arrive.
  }

  /** The shortcut was pressed. Windows repeats it while the key is held, so nothing more counts until it is let go. */
  function press(vk: number): void {
    if (heldKey) return
    const pressedAt = Date.now()
    toggle()
    const started = session?.phase === 'recording' ? session : null
    heldKey = setInterval(() => {
      if (tools.isKeyDown(vk)) return
      clearInterval(heldKey)
      heldKey = undefined
      if (started && started === session && Date.now() - pressedAt >= HOLD) stop()
    }, POLL)
  }

  async function write(mine: Session, recording: Recording | null): Promise<void> {
    mine.phase = 'writing'
    clearTimeout(timer)
    if (!recording || recording.seconds < SHORTEST_SECONDS) return fail('I heard nothing.')
    tools.show('working', null)
    try {
      const raw = (await tools.transcribe(recording.audio, recording.mime)).trim()
      if (session !== mine) return
      if (!raw) return fail('I heard nothing.')
      const text = await tools.cleanUp(raw)
      if (session !== mine) return
      const inFront = mine.target !== null && tools.foreground()?.handle === mine.target.handle
      tools.save({ raw, text, app: inFront ? mine.target!.app : null, seconds: recording.seconds, createdAt: Date.now() })
      const typed = inFront && (await paste(text))
      if (!typed) await tools.copy(text)
      if (session === mine) finish('talking', typed ? 'Typed.' : 'Copied. Press Ctrl+V.', SHOW_DONE)
    } catch (error) {
      console.error('Dictation failed:', error)
      if (session === mine) fail(error instanceof Error ? error.message : String(error))
    }
  }

  async function paste(text: string): Promise<boolean> {
    try {
      await tools.paste(text)
      return true
    } catch (error) {
      console.error('Pasting failed:', error)
      return false
    }
  }

  return { press, toggle, cancel, isActive: () => session !== null }
}
