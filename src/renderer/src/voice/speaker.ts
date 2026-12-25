import type { VoiceClip } from '@shared/types'
import { call } from '../lib/api'
import { windowsVoice } from '../lib/speech'

/** Loudness at which his mouth is wide open. */
const LOUD = 0.2

/** Plays his sentences one after the other and knows how far his mouth is open. */
export function createSpeaker() {
  let output: { context: AudioContext; analyser: AnalyserNode } | null = null
  const samples = new Float32Array(1024)
  let source: AudioBufferSourceNode | null = null
  let windowsSpeaks = false
  /** Counts up with every hush, so that whatever was under way knows it is over. */
  let round = 0
  let queue: Promise<void> = Promise.resolve()
  let open = 0

  function openOutput() {
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = samples.length
    analyser.connect(context.destination)
    return { context, analyser }
  }

  async function playWav(wav: Uint8Array, mine: number): Promise<void> {
    const { context, analyser } = (output ??= openOutput())
    if (context.state === 'suspended') await context.resume()
    const buffer = await context.decodeAudioData(wav.slice().buffer)
    if (mine !== round) return
    await new Promise<void>((resolve) => {
      const now = (source = context.createBufferSource())
      now.buffer = buffer
      now.connect(analyser)
      now.onended = () => {
        if (source === now) source = null
        resolve()
      }
      now.start()
    })
  }

  async function playWindows(text: string, mine: number): Promise<void> {
    const voice = await windowsVoice()
    if (mine !== round) return
    await new Promise<void>((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.voice = voice
      utterance.lang = voice?.lang ?? 'en-GB'
      utterance.onend = utterance.onerror = () => {
        windowsSpeaks = false
        resolve()
      }
      windowsSpeaks = true
      speechSynthesis.speak(utterance)
    })
  }

  async function playClip({ turn, wav, text, last }: VoiceClip, mine: number): Promise<void> {
    if (mine !== round) return
    if (wav) await playWav(wav, mine).catch(() => playWindows(text, mine))
    else await playWindows(text, mine)
    if (last && mine === round) await call('voice.played', turn).catch(() => {})
  }

  return {
    play: (clip: VoiceClip): void => {
      const mine = round
      queue = queue.then(() => playClip(clip, mine))
    },
    hush: (): void => {
      round++
      queue = Promise.resolve()
      source?.stop()
      source = null
      if (windowsSpeaks) speechSynthesis.cancel()
      windowsSpeaks = false
    },
    /** 0 closed, 1 wide open. Read once a frame. */
    mouth: (): number => {
      let wanted = 0
      if (windowsSpeaks) {
        // The Windows voice cannot be measured, so the mouth moves at the pace of syllables.
        const t = performance.now() / 1000
        wanted = Math.max(0, 0.4 + 0.35 * Math.sin(t * 27) + 0.25 * Math.sin(t * 11.3))
      } else if (output && source) {
        output.analyser.getFloatTimeDomainData(samples)
        const level = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length)
        wanted = Math.min(1, Math.max(0, level - 0.01) / LOUD) ** 0.7
      }
      // It opens at once and closes a little slower, as mouths do.
      open += (wanted - open) * (wanted > open ? 0.7 : 0.35)
      return open < 0.01 ? 0 : open
    },
  }
}
