import { type UtilityProcess, utilityProcess } from 'electron'
import { findModels } from './models'
import workerPath from './worker?modulePath'

/** What the ears have to say. */
export type Heard =
  /** His name. The sound after it is already being kept. */
  | { kind: 'name' }
  /** Someone started to speak while he was listening. */
  | { kind: 'speech' }
  /** Someone has finished speaking. */
  | { kind: 'words'; wav: Uint8Array; seconds: number }
  /** Nobody said anything. */
  | { kind: 'nothing' }

export type Listening =
  /** One thing somebody says, found by the silence after it. Without speech it gives up after `patience`. */
  | { until: 'pause'; patience: number }
  /** Everything, until `finish`. */
  | { until: 'finish' }

export interface Engine {
  /** False when the model files are not there. */
  able: () => boolean
  /** 16 kHz mono. */
  hear: (samples: Float32Array) => void
  /** Whether his name wakes him while nothing else is being listened to. */
  awaitName: (on: boolean) => void
  listen: (how: Listening) => void
  /** Ends listening and hands over what there is. */
  finish: () => void
  /** Ends listening and forgets it. */
  forget: () => void
  /** One sentence as WAV in his own voice, or null when that is not possible. */
  speak: (text: string) => Promise<Uint8Array | null>
  onHeard: (listener: (heard: Heard) => void) => void
}

export type ToWorker =
  | { do: 'start'; models: string }
  | { do: 'hear'; samples: Float32Array }
  | { do: 'awaitName'; on: boolean }
  | { do: 'listen'; how: Listening }
  | { do: 'finish' }
  | { do: 'forget' }
  | { do: 'speak'; id: number; text: string }

export type FromWorker = { heard: Heard } | { spoken: number; wav: Uint8Array | null }

/** A sentence that takes longer than this is read by the Windows voice. */
const TOO_LONG = 12_000
const RESTART_AFTER = 2000

/**
 * Hearing and speaking happen in a process of their own, because the models keep a processor core busy for up to a second.
 * It is started when it is first needed and again when it crashes.
 */
export function startEngine(): Engine {
  let worker: UtilityProcess | null = null
  let listener: (heard: Heard) => void = () => {}
  let nameWanted = false
  let crashes = 0
  let lastId = 0
  const waiting = new Map<number, (wav: Uint8Array | null) => void>()

  function start(): UtilityProcess | null {
    if (worker) return worker
    const models = findModels()
    if (!models || crashes > 3) return null
    const child = utilityProcess.fork(workerPath, [], { serviceName: 'Buddy voice' })
    worker = child
    child.on('message', (message: FromWorker) => {
      if ('heard' in message) return listener(message.heard)
      waiting.get(message.spoken)?.(message.wav)
      waiting.delete(message.spoken)
    })
    child.on('exit', (code) => {
      worker = null
      for (const settle of waiting.values()) settle(null)
      waiting.clear()
      if (code === 0) return
      crashes++
      console.error(`The voice process stopped (${code}).`)
      listener({ kind: 'nothing' })
      setTimeout(() => nameWanted && awaitName(true), RESTART_AFTER)
    })
    child.postMessage({ do: 'start', models } satisfies ToWorker)
    return child
  }
  const tell = (message: ToWorker) => start()?.postMessage(message)

  function awaitName(on: boolean): void {
    nameWanted = on
    if (on || worker) tell({ do: 'awaitName', on })
  }

  return {
    able: () => findModels() !== null,
    hear: (samples) => worker?.postMessage({ do: 'hear', samples } satisfies ToWorker),
    awaitName,
    listen: (how) => {
      if (start()) tell({ do: 'listen', how })
      else setImmediate(() => listener({ kind: 'nothing' }))
    },
    finish: () => tell({ do: 'finish' }),
    forget: () => tell({ do: 'forget' }),
    speak: (text) =>
      new Promise((resolve) => {
        const child = start()
        if (!child) return resolve(null)
        const id = ++lastId
        const timer = setTimeout(() => settle(null), TOO_LONG)
        const settle = (wav: Uint8Array | null) => {
          clearTimeout(timer)
          waiting.delete(id)
          resolve(wav)
        }
        waiting.set(id, settle)
        child.postMessage({ do: 'speak', id, text } satisfies ToWorker)
      }),
    onHeard: (next) => {
      listener = next
    },
  }
}
