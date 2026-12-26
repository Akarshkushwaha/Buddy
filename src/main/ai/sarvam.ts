import { languageOf } from '@shared/languages'
import { fromWav, toWav, wavPieces } from '@shared/wav'
import { getSettings } from '../db/settings'
import { polish } from '../voice/wav'
import { explain, openAiClient, unusable } from './providers'

// Sarvam's ears (Saaras), its dictation (Dictate) and its voice (Bulbul). Its language model is one of the providers.

const LISTEN = 'saaras:v4'
const DICTATE = 'dictate-v1'
const SPEAK = 'bulbul:v4-flash'

/** One request may hold 30 seconds of sound. */
const LONGEST = 29
/** Later than this, his voice on this computer would have been quicker. */
const SPEAK_TIMEOUT = 8000
const LONGEST_NAME = 64

/** A young, friendly man's voice in every language he speaks. */
const SPEAKER: Record<string, string> = {
  en: 'shubh_enhi_companion',
  hi: 'shubh_enhi_companion',
  bn: 'arnab_bn_conversation',
  gu: 'bhavik_gu_conversation',
  kn: 'chetan_kn_conversation',
  ml: 'midhun_ml_companion',
  mr: 'nilesh_mr_conversation',
  od: 'niranjan_or_companion',
  pa: 'anand_pa_conversation',
  ta: 'vijay_ta_narration',
  te: 'charan_te_companion',
}

async function post<T>(model: string, path: string, body: FormData | object, timeout?: number): Promise<T> {
  try {
    return (await openAiClient('sarvam', timeout).post<T>(`https://api.sarvam.ai${path}`, { body })) as T
  } catch (error) {
    throw explain(error, { provider: 'sarvam', name: model })
  }
}

const file = (wav: Uint8Array) => new File([wav as BlobPart], 'clip.wav', { type: 'audio/wav' })

/** The names as they fit into a request. */
const fitting = (names: string[], most: number) => names.filter((name) => name && name.length <= LONGEST_NAME).slice(0, most)

/** Turns a recording into text: every language in its own letters, and English words in English ones. */
export async function hear(audio: Uint8Array, names: string[]): Promise<string> {
  const { speechLanguage } = getSettings()
  const texts = wavPieces(audio, LONGEST).map(async (wav) => {
    const form = new FormData()
    form.set('file', file(wav))
    form.set('model', LISTEN)
    form.set('mode', 'codemix')
    form.set('language_code', speechLanguage ? `${speechLanguage}-IN` : 'unknown')
    form.set('keyterms', JSON.stringify(fitting(names, 50)))
    const { transcript } = await post<{ transcript?: string }>(LISTEN, '/speech-to-text', form)
    return transcript?.trim() ?? ''
  })
  return (await Promise.all(texts)).filter(Boolean).join(' ')
}

/** Turns a recording into what was said and what was meant: without fillers, and with only the corrected words. */
export async function dictate(audio: Uint8Array, names: string[]): Promise<{ raw: string; text: string }> {
  const { speechLanguage } = getSettings()
  const vocabulary = fitting(names, 1000).map((word) => ({ word }))
  const parts = await Promise.all(
    wavPieces(audio, LONGEST).map((wav) => {
      const form = new FormData()
      form.set('file', file(wav))
      form.set('model', DICTATE)
      form.set('mode', 'codemix')
      // Here Odia has its other code.
      form.set('language_code', speechLanguage ? `${speechLanguage === 'od' ? 'or' : speechLanguage}-IN` : 'auto')
      if (vocabulary.length > 0) form.set('vocabulary', JSON.stringify(vocabulary))
      return post<{ transcript: string; text: string }>(DICTATE, '/v2/dictate', form)
    }),
  )
  const all = (key: 'transcript' | 'text') => parts.map((part) => part[key]?.trim()).filter(Boolean).join(' ')
  return { raw: all('transcript'), text: all('text') }
}

/** Says one or two sentences. */
export async function say(text: string): Promise<Uint8Array> {
  const language = languageOf(text, getSettings().speechLanguage)
  const { audios } = await post<{ audios?: string[] }>(
    SPEAK,
    '/text-to-speech',
    {
      text,
      language_code: `${language}-IN`,
      model: SPEAK,
      speaker: SPEAKER[language],
      speech_sample_rate: 24_000,
      output_audio_codec: 'wav',
      // Reads numbers, dates and English words the way people say them.
      enable_preprocessing: true,
    },
    SPEAK_TIMEOUT,
  )
  const sound = audios?.[0] && fromWav(new Uint8Array(Buffer.from(audios[0], 'base64')))
  const samples = sound && polish(sound.samples, sound.rate)
  if (!samples || samples.length === 0) throw unusable('sarvam')
  return toWav(samples, sound.rate)
}
