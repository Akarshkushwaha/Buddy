import { join } from 'node:path'
import sherpa from 'sherpa-onnx-node'
import { languageOf } from '@shared/languages'
import { toWav } from '@shared/wav'
import { polish } from './wav'

/**
 * Which of the model's ten voices he has. 0 to 4 are higher, 5 to 9 lower. 1 is the brightest and has a lively melody.
 * Change the number to give him another voice.
 */
const SPEAKER = 1
/** A little quicker than the model reads by itself. */
const SPEED = 1.12
/** More steps sound cleaner and take longer. */
const STEPS = 5

/** `folder` is models/voice. */
export async function createMouth(folder: string, speaker = SPEAKER): Promise<(text: string) => Promise<Uint8Array | null>> {
  const file = (name: string) => join(folder, name)
  const tts = await sherpa.OfflineTts.createAsync({
    model: {
      supertonic: {
        durationPredictor: file('duration_predictor.int8.onnx'),
        textEncoder: file('text_encoder.int8.onnx'),
        vectorEstimator: file('vector_estimator.int8.onnx'),
        vocoder: file('vocoder.int8.onnx'),
        ttsJson: file('tts.json'),
        unicodeIndexer: file('unicode_indexer.bin'),
        voiceStyle: file('voice.bin'),
      },
      // More threads were slower on a laptop with fast and slow cores.
      numThreads: 2,
      provider: 'cpu',
    },
  })
  return async (text) => {
    const { samples, sampleRate } = await tts.generateAsync({
      text,
      enableExternalBuffer: false,
      generationConfig: { sid: speaker, speed: SPEED, numSteps: STEPS, extra: { lang: languageOf(text) === 'hi' ? 'hi' : 'en' } },
    })
    const sound = polish(samples, sampleRate)
    return sound.length > 0 ? toWav(sound, sampleRate) : null
  }
}
