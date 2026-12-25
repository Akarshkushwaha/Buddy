import { speechClips, spokenText } from '@shared/speech'
import { call } from './api'

export interface Speech {
  /** Settles when all of it has been read out, or at once when it is stopped. */
  done: Promise<void>
  stop: () => void
}

const accents = ['en-IN', 'en-GB', 'en-US', 'en']

export async function windowsVoice(): Promise<SpeechSynthesisVoice | null> {
  if (speechSynthesis.getVoices().length === 0) {
    // Asking for the list is what makes it load.
    await new Promise<unknown>((resolve) => {
      speechSynthesis.addEventListener('voiceschanged', resolve, { once: true })
      setTimeout(resolve, 2000)
    })
  }
  const voices = speechSynthesis.getVoices()
  return accents.flatMap((accent) => voices.filter(({ lang }) => lang.startsWith(accent)))[0] ?? null
}

/** Reads text aloud: in his own voice when that is on, otherwise in the Windows voice. */
export function speak(markdown: string): Speech {
  const clips = speechClips(spokenText(markdown))
  let stopped = false
  let silence = () => {}
  let halt = () => {}
  const halted = new Promise<void>((resolve) => (halt = resolve))

  const play = (wav: Uint8Array) =>
    new Promise<void>((resolve, reject) => {
      const url = URL.createObjectURL(new Blob([wav as BlobPart], { type: 'audio/wav' }))
      const audio = new Audio(url)
      const end = (settle: () => void) => () => {
        audio.pause()
        URL.revokeObjectURL(url)
        settle()
      }
      silence = end(resolve)
      audio.onended = end(resolve)
      audio.onerror = end(reject)
      audio.play().catch(end(reject))
    })

  const say = async (text: string) => {
    const voice = await windowsVoice()
    if (stopped) return
    await new Promise<unknown>((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.voice = voice
      utterance.lang = voice?.lang ?? 'en-GB'
      utterance.onend = resolve
      utterance.onerror = resolve
      silence = () => speechSynthesis.cancel()
      speechSynthesis.speak(utterance)
    })
  }

  const run = async () => {
    // A clip that cannot be made or played is null: the Windows voice then reads the rest as well,
    // rather than going silent or changing back and forth.
    const make = (text: string | undefined) => (text ? call('speech.speak', text).catch(() => null) : null)
    let next: ReturnType<typeof make> = make(clips[0])
    for (const [index, text] of clips.entries()) {
      const wav = await next
      if (stopped) return
      next = wav && make(clips[index + 1])
      const played = wav !== null && (await play(wav).then(() => true, () => false))
      if (stopped) return
      if (!played) {
        next = null
        await say(text)
      }
      if (stopped) return
    }
  }

  return {
    done: Promise.race([run(), halted]),
    stop: () => {
      stopped = true
      silence()
      halt()
    },
  }
}
