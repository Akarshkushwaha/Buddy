import { useCallback, useEffect, useRef, useState } from 'react'
import { toWav } from '@shared/wav'

export interface Recording {
  audio: Uint8Array
  mime: string
  seconds: number
  /** Nothing was said, so it must not be transcribed: the speech model invents words for silence. */
  silent: boolean
}

/**
 * The loudest moment of a silent take stays below this (RMS, where full volume is 1; about -54 dB). With automatic
 * gain on, even soft speech is lifted to roughly 0.01 or more, while noise suppression leaves an empty room well under
 * 0.001. The limit sits low between the two, because losing quiet words is worse than sending a silent take.
 */
const SILENCE = 0.002
const LISTEN_EVERY_MS = 50

const MIME = 'audio/webm;codecs=opus'
/** What speech models work with. */
const RATE = 16_000

/** Speech models take a WAV of any length, because it can be cut into pieces. */
async function asWav(recording: Blob): Promise<Uint8Array> {
  const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await recording.arrayBuffer())
  return toWav(sound.getChannelData(0), RATE)
}

const reasons: Record<string, string> = {
  NotAllowedError:
    'Windows is not letting Buddy use the microphone. Allow it in Windows Settings > Privacy & security > Microphone.',
  NotFoundError: 'No microphone found. Plug one in or turn it on in the Windows sound settings, then try again.',
  NotReadableError: 'The microphone is not responding. Close other apps that use it, then try again.',
}

interface Take {
  analyser: AnalyserNode
  finish: () => Promise<Recording>
  release: () => void
}

/** Opens the microphone and records until `finish` or `release`. Nothing stays open when it fails halfway. */
async function openTake(): Promise<Take> {
  const stream = await navigator.mediaDevices
    .getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    .catch(({ name, message }: Error) => {
      throw new Error(reasons[name] ?? `The microphone could not be started: ${message}`)
    })
  let context: AudioContext | undefined
  let listening: ReturnType<typeof setInterval> | undefined
  const release = () => {
    clearInterval(listening)
    for (const track of stream.getTracks()) track.stop()
    void context?.close()
  }
  try {
    const sound = (context = new AudioContext())
    const analyser = context.createAnalyser()
    analyser.fftSize = 2048
    sound.createMediaStreamSource(stream).connect(analyser)

    // On a timer, because a window that is not being drawn gets no animation frames.
    const samples = new Float32Array(analyser.fftSize)
    let loudest = 0
    let looks = 0
    listening = setInterval(() => {
      if (sound.state !== 'running') return
      analyser.getFloatTimeDomainData(samples)
      loudest = Math.max(loudest, Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length))
      looks++
    }, LISTEN_EVERY_MS)

    // Plenty for speech.
    const recorder = new MediaRecorder(stream, { mimeType: MIME, audioBitsPerSecond: 32_000 })
    const chunks: Blob[] = []
    recorder.addEventListener('dataavailable', (event) => chunks.push(event.data))
    recorder.start()
    const startedAt = performance.now()

    const finish = async () => {
      const seconds = (performance.now() - startedAt) / 1000
      // Only sure when it was really listened to: the timer may have been slowed down.
      const silent = loudest < SILENCE && looks * LISTEN_EVERY_MS > seconds * 500
      // Already inactive when the microphone was unplugged; what was said until then is still there.
      if (recorder.state !== 'inactive') {
        const stopped = new Promise((resolve) => recorder.addEventListener('stop', resolve, { once: true }))
        recorder.stop()
        await stopped
      }
      release()
      return { audio: silent ? new Uint8Array() : await asWav(new Blob(chunks)), mime: 'audio/wav', seconds, silent }
    }
    return { analyser, finish, release }
  } catch (error) {
    release()
    throw error
  }
}

/** Records one take at a time. `analyser` is set while recording; give it to <Waveform> to show live levels. */
export function useRecorder() {
  const current = useRef<Promise<Take> | null>(null)
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null)

  /** Drops the recording. A microphone that is still opening is closed again as soon as it has. */
  const cancel = useCallback(() => {
    current.current?.then((take) => take.release()).catch(() => {})
    current.current = null
    setAnalyser(null)
  }, [])

  /** Rejects with a message for the user when the microphone cannot be used. */
  const start = useCallback(async () => {
    cancel()
    const opening = openTake()
    current.current = opening
    try {
      const take = await opening
      if (current.current === opening) setAnalyser(take.analyser)
    } catch (error) {
      if (current.current !== opening) return
      current.current = null
      throw error
    }
  }, [cancel])

  /** Waits for `start` when it has not finished yet. Null when nothing was recorded. */
  const stop = useCallback(async (): Promise<Recording | null> => {
    const opening = current.current
    // A microphone that did not open is reported by `start`.
    const take = await opening?.catch(() => null)
    if (!take || current.current !== opening) return null
    current.current = null
    setAnalyser(null)
    return take.finish()
  }, [])

  useEffect(() => cancel, [cancel])

  return { start, stop, cancel, analyser }
}
