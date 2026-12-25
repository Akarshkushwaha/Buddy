import type { Heard, Listening } from './engine'

export const RATE = 16_000
/** All times here are milliseconds of sound. */
const ms = (samples: number) => Math.round((samples / RATE) * 1000)

/** So much sound from before is remembered: enough for his name and what was said in the same breath. */
const MEMORY = 2500
/** Kept from before the first sound of speech, which the detector notices a little late. */
const LEAD = 500
/** After his name, the end of the name itself still counts as speech for this long. */
const NAME_ECHO = 200
/** Less speech than this is a click or a cough. */
const SHORTEST = 200
/** Silence that ends a sentence. Someone who has only said a word or two is probably still thinking. */
const PAUSE = 700
const PAUSE_AFTER_LITTLE = 900
const LITTLE = 700
const LONGEST = 45_000
const LONGEST_DICTATION = 5 * 60_000 + 5000
const AFTER_NAME = 6000

export interface Senses {
  /** Listens for his name. Gives how many milliseconds ago it began and ended, once; it is noticed a little late. */
  findName: (samples: Float32Array) => { began: number; ended: number } | null
  /** Starts afresh, for both senses. */
  forget: () => void
  /** Whether someone is speaking. */
  isSpeech: (samples: Float32Array) => boolean
}

function join(chunks: Float32Array[]): Float32Array {
  const all = new Float32Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0))
  let at = 0
  for (const chunk of chunks) {
    all.set(chunk, at)
    at += chunk.length
  }
  return all
}

/** Decides what of the microphone's sound is meant for him. Time is counted in sound, not by a clock. */
export function createEars(senses: Senses, tell: (heard: Exclude<Heard, { kind: 'words' }> | { kind: 'sound'; samples: Float32Array }) => void) {
  let wantsName = false
  let how: Listening | null = null
  let kept: Float32Array[] = []
  let keptLength = 0
  let waited = 0
  let spoken = 0
  let silent = 0
  let began = false
  let lead = LEAD

  /** Drops the oldest sound, but `atLeast` milliseconds always remain. */
  function trim(atLeast: number): void {
    while (kept.length > 1 && ms(keptLength - kept[0]!.length) >= atLeast) keptLength -= kept.shift()!.length
  }

  function keep(samples: Float32Array, atLeast: number): void {
    kept.push(samples)
    keptLength += samples.length
    trim(atLeast)
  }

  function reset(next: Listening | null): void {
    how = next
    waited = spoken = silent = 0
    began = false
    lead = LEAD
    senses.forget()
  }

  function forget(): void {
    reset(null)
    kept = []
    keptLength = 0
  }

  function end(): void {
    const samples = join(kept)
    const heard = began || spoken >= SHORTEST
    forget()
    tell(heard ? { kind: 'sound', samples } : { kind: 'nothing' })
  }

  function count(samples: Float32Array, ignore = false): void {
    const length = ms(samples.length)
    if (senses.isSpeech(samples) && !ignore) {
      spoken += length
      silent = 0
    } else silent += length
  }

  function listenOn(samples: Float32Array, now: Listening): void {
    count(samples)

    if (now.until === 'finish') return keep(samples, LONGEST_DICTATION)
    keep(samples, spoken > 0 ? LONGEST : lead)
    if (!began && spoken >= SHORTEST) {
      began = true
      tell({ kind: 'speech' })
    }
    if (began) {
      if (silent >= (spoken < LITTLE ? PAUSE_AFTER_LITTLE : PAUSE) || ms(keptLength) >= LONGEST) end()
      return
    }
    if (silent >= PAUSE) spoken = 0
    waited += ms(samples.length)
    if (waited >= now.patience && silent > 0) end()
  }

  return {
    awaitName: (on: boolean) => {
      wantsName = on
      if (!how) forget()
    },
    listen: (next: Listening) => {
      forget()
      reset(next)
    },
    finish: () => {
      if (how) end()
    },
    forget,
    hear: (samples: Float32Array) => {
      if (how) return listenOn(samples, how)
      if (!wantsName) return
      keep(samples, MEMORY)
      const name = senses.findName(samples)
      if (!name) return
      trim(name.began + 200)
      reset({ until: 'pause', patience: AFTER_NAME })
      // Words in the same breath come out better with the name in front of them.
      lead = name.began + LEAD
      // A short "what's next?" can be half over by now, so what followed the name is counted afterwards.
      let ago = ms(keptLength)
      for (const chunk of kept) {
        count(chunk, ago > name.ended - NAME_ECHO)
        ago -= ms(chunk.length)
      }
      silent = Math.min(silent, name.ended)
      tell({ kind: 'name' })
    },
  }
}
