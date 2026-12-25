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

/** Sends the microphone's sound to the main process for as long as it is open. */
export function createMicrophone() {
  let release: (() => void) | null = null

  async function start(isWanted: () => boolean, onEnded: () => void): Promise<() => void> {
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
      node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (isWanted()) call('voice.hear', data).catch(() => {})
      }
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
    const letGo = () => {
      wanted = false
      stop()
    }
    release = letGo
    const failed = (message: string) => {
      if (!wanted) return
      letGo()
      release = null
      void call('voice.micFailed', message)
    }
    start(() => wanted, () => failed('The microphone is gone.')).then(
      (ready) => {
        stop = ready
        // It may have been closed again while Windows was still opening it.
        if (!wanted) stop()
      },
      ({ name, message }: Error) => failed(reasons[name] ?? `The microphone does not start: ${message}`),
    )
  }

  function close(): void {
    release?.()
    release = null
  }

  return { open, close }
}
