import { join } from 'node:path'
import sherpa from 'sherpa-onnx-node'
import { RATE, type Senses } from './ears'
import { atPace } from './wav'

/** Quieter than this is an empty room, where his name cannot be. Most of the day this saves all of the work. */
const ROOM = 0.0012
const QUIET_CHUNKS = 10

/**
 * The sounds that call him, in the pieces the model knows. After ":" a push in favour of the phrase, after "#" how sure the
 * model must be. Measured on spoken phrases of many voices and on two hours of other people reading aloud. His bare name
 * is left out: it was found one time in three, and "nobody" and the like set it off several times in those two hours.
 * The odd spellings are how the model writes down other accents. In an echoing room they raised Hindi speakers of English
 * from 12 to 25 of 32, at the price of two false alarms in those two hours, both from "hey body".
 */
const KEYWORDS = [
  '▁HE Y ▁BU D D Y', '▁HI ▁BU D D Y', '▁OKAY ▁BU D D Y',
  '▁HE Y ▁BO D Y', '▁HE Y ▁BA D Y', '▁HE Y ▁BU D Y', '▁HA Y ▁BU D D Y', '▁HE Y ▁BU T T Y', '▁HE Y ▁BA D D Y',
]
const HEY_BODY = '▁HE Y ▁BO D Y'
const keywords = (sureOfBody: number) =>
  KEYWORDS.map((sounds, index) => `${sounds} :3 #${sounds === HEY_BODY ? sureOfBody : 0.05} @${index}`).join('\n')

/**
 * He listens to everything twice, as it is and a tenth slower, because each finds names that the other misses. Of 196 calls in
 * 49 Indian voices, this raised those he hears in an echoing room from 163 to 170, and in noise from 178 to 180.
 */
const PACES = [
  { pace: 1, sureOfBody: 0.05 },
  // Slowed down, "hey body" was behind every further false alarm in 93 minutes of other people talking.
  { pace: 0.9, sureOfBody: 0.2 },
]

/** `folder` is models/ears. */
export function createSenses(folder: string): Senses {
  const file = (name: string) => join(folder, name)
  const createSpotter = (words: string) =>
    new sherpa.KeywordSpotter({
      featConfig: { sampleRate: RATE, featureDim: 80 },
      modelConfig: {
        transducer: { encoder: file('encoder.onnx'), decoder: file('decoder.onnx'), joiner: file('joiner.onnx') },
        tokens: file('tokens.txt'),
        numThreads: 1,
        provider: 'cpu',
      },
      maxActivePaths: 10,
      numTrailingBlanks: 1,
      keywordsBuf: words,
      keywordsBufSize: Buffer.byteLength(words),
    })
  const spotters = PACES.map(({ pace, sureOfBody }) => ({ pace, spotter: createSpotter(keywords(sureOfBody)) }))
  const vad = new sherpa.Vad(
    {
      sileroVad: { model: file('vad.onnx'), threshold: 0.5, minSilenceDuration: 0.1, minSpeechDuration: 0.1, windowSize: 512, maxSpeechDuration: 60 },
      sampleRate: RATE,
      numThreads: 1,
      provider: 'cpu',
    },
    65,
  )
  /** One for each pace, or none while the room is empty. */
  let listeners: ReturnType<typeof listener>[] = []
  let quiet = 0
  /** The chunk before the room became loud: his name may have begun in it. */
  let previous: Float32Array | null = null

  function listener({ pace, spotter }: (typeof spotters)[number]) {
    const stream = spotter.createStream()
    const change = atPace(pace)
    let fed = 0
    return (samples: Float32Array) => {
      const changed = change(samples)
      stream.acceptWaveform({ samples: changed, sampleRate: RATE })
      fed += changed.length
      while (spotter.isReady(stream)) {
        spotter.decode(stream)
        const { keyword, start_time, timestamps } = spotter.getResult(stream)
        if (!keyword) continue
        const ago = (time = 0) => Math.max(0, fed / RATE - start_time - time) * pace * 1000
        return { began: ago(timestamps[0]), ended: ago(timestamps.at(-1)) }
      }
      return null
    }
  }

  return {
    findName: (samples) => {
      const loudness = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length)
      quiet = loudness < ROOM ? quiet + 1 : 0
      if (quiet > QUIET_CHUNKS) {
        listeners = []
        previous = samples
        return null
      }
      if (listeners.length === 0) {
        listeners = spotters.map(listener)
        if (previous) for (const hear of listeners) hear(previous)
      }
      for (const hear of listeners) {
        const name = hear(samples)
        if (name) return name
      }
      return null
    },
    forget: () => {
      listeners = []
      previous = null
      vad.reset()
      while (!vad.isEmpty()) vad.pop()
    },
    isSpeech: (samples) => {
      vad.acceptWaveform(samples)
      while (!vad.isEmpty()) vad.pop()
      return vad.isDetected()
    },
  }
}
