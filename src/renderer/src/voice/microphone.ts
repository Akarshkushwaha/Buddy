import { call } from '../lib/api'
// Never inlined: the page may only run scripts that are files of its own.
import hearWorklet from './hear.worklet.js?url&no-inline'

const reasons: Record<string, string> = {
  NotAllowedError: 'Windows does not let me use the microphone. Allow it in Settings, under Privacy and security.',
  NotFoundError: "I can't find a microphone.",
  NotReadableError: 'The microphone does not answer. Maybe another app is using it.',
}

const RATE = 16_000
/** 100 ms. */
const CHUNK = 1600
const TRY_AGAIN = 5000
/** An open microphone that sends nothing for so long is broken, as after the computer slept. */
const TOO_QUIET = 4000
const LOOK_EVERY = 2000

/** The microphone Windows uses now. */
async function chosen(): Promise<string | undefined> {
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices.find(({ kind, deviceId }) => kind === 'audioinput' && deviceId === 'default')?.groupId
}

/**
 * Sends the microphone's sound to the main process for as long as it is open. It is opened again whenever it stops working or
 * the user changes to another one, because he may listen for his name all day.
 */
export function createMicrophone() {
  let release: (() => void) | null = null

  async function start(onSound: (samples: Float32Array) => void, onEnded: () => void): Promise<() => void> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
    // The browser converts to this rate itself.
    const context = new AudioContext({ sampleRate: RATE })
    const stop = () => {
      for (const track of stream.getTracks()) track.stop()
      void context.close()
    }
    try {
      await context.audioWorklet.addModule(hearWorklet)
      const options = { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit', processorOptions: { chunk: CHUNK } } as const
      const node = new AudioWorkletNode(context, 'hear', options)
      node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => onSound(data)
      context.createMediaStreamSource(stream).connect(node)
      stream.getTracks()[0]?.addEventListener('ended', onEnded)
      return stop
    } catch (error) {
      stop()
      throw error
    }
  }

  function open(): void {
    if (release) return
    let wanted = true
    let stop = () => {}
    /** Counts the attempts, so that a late answer from an earlier one is ignored. */
    let attempt = 0
    let working = false
    let lastSound = 0
    let device: string | undefined
    let retry: ReturnType<typeof setTimeout> | undefined

    const begin = () => {
      stop()
      stop = () => {}
      clearTimeout(retry)
      working = false
      const mine = ++attempt
      const isMine = () => wanted && mine === attempt
      const failed = (message: string) => {
        if (!isMine()) return
        attempt++
        working = false
        stop()
        stop = () => {}
        void call('voice.micFailed', message)
        retry = setTimeout(begin, TRY_AGAIN)
      }
      const hear = (samples: Float32Array) => {
        if (!isMine()) return
        lastSound = Date.now()
        call('voice.hear', samples).catch(() => {})
      }
      start(hear, () => failed('The microphone is gone.')).then(
        (ready) => {
          // It may have been closed again while Windows was still opening it.
          if (!isMine()) return ready()
          stop = ready
          working = true
          lastSound = Date.now()
          void chosen().then((now) => (device = now), () => {})
        },
        ({ name, message }: Error) => failed(reasons[name] ?? `The microphone does not start: ${message}`),
      )
    }

    const watch = setInterval(() => {
      if (working && Date.now() - lastSound > TOO_QUIET) begin()
    }, LOOK_EVERY)
    const changed = () =>
      void chosen().then(
        (now) => {
          if (wanted && working && now !== device) begin()
        },
        () => {},
      )
    navigator.mediaDevices.addEventListener('devicechange', changed)

    release = () => {
      wanted = false
      clearInterval(watch)
      clearTimeout(retry)
      navigator.mediaDevices.removeEventListener('devicechange', changed)
      stop()
    }
    begin()
  }

  function close(): void {
    release?.()
    release = null
  }

  return { open, close }
}
