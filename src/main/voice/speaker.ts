/** After Sarvam failed, he uses the voice on this computer for so long. It also keeps one voice for a whole answer. */
const REST = 60_000

export interface SpeakerTools {
  voice: () => 'sarvam' | 'buddy' | 'windows'
  sarvam: (text: string) => Promise<Uint8Array>
  /** The voice made on this computer. */
  own: (text: string) => Promise<Uint8Array | null>
}

/** Makes the sound of a sentence. Null leaves it to the Windows voice. */
export function createSpeaker({ voice, sarvam, own }: SpeakerTools) {
  let restUntil = 0
  return async (text: string): Promise<Uint8Array | null> => {
    const chosen = voice()
    if (chosen === 'windows') return null
    if (chosen === 'sarvam' && Date.now() >= restUntil) {
      try {
        return await sarvam(text)
      } catch (error) {
        restUntil = Date.now() + REST
        console.warn('[voice] using the voice on this computer:', (error as Error).message)
      }
    }
    return own(text).catch(() => null)
  }
}
