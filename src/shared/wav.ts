export interface Sound {
  samples: Float32Array
  rate: number
}

const HEADER = 44

/** 16-bit mono WAV. */
export function toWav(samples: Float32Array, rate: number): Uint8Array {
  const wav = new Uint8Array(HEADER + samples.length * 2)
  const view = new DataView(wav.buffer)
  const name = (at: number, text: string) => wav.set(new TextEncoder().encode(text), at)
  name(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  name(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  name(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((sample, i) => view.setInt16(HEADER + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true))
  return wav
}

/** Reads a 16-bit mono WAV. Null when it is something else. */
export function fromWav(wav: Uint8Array): Sound | null {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  const name = (at: number) => String.fromCharCode(...wav.subarray(at, at + 4))
  if (wav.length < HEADER || name(0) !== 'RIFF' || name(8) !== 'WAVE') return null
  let rate = 0
  for (let at = 12; at + 8 <= wav.length; ) {
    const size = view.getUint32(at + 4, true)
    const start = at + 8
    if (name(at) === 'fmt ') {
      if (view.getUint16(start, true) !== 1 || view.getUint16(start + 2, true) !== 1 || view.getUint16(start + 14, true) !== 16) return null
      rate = view.getUint32(start + 4, true)
    }
    if (name(at) === 'data') {
      if (!rate) return null
      // The length may be missing or too large when the sound was sent while it was being made.
      const length = Math.floor(Math.min(size, wav.length - start) / 2)
      return { rate, samples: Float32Array.from({ length }, (_, i) => view.getInt16(start + i * 2, true) / 32768) }
    }
    at = start + size + (size % 2)
  }
  return null
}

/** Cuts a long recording into pieces of at most `seconds`, each at the quietest moment of its last quarter. */
export function wavPieces(wav: Uint8Array, seconds: number): Uint8Array[] {
  const sound = fromWav(wav)
  if (!sound) return [wav]
  const { samples, rate } = sound
  const longest = Math.floor(seconds * rate)
  if (samples.length <= longest) return [wav]
  const step = Math.max(1, Math.round(rate / 10))
  const pieces: Uint8Array[] = []
  let from = 0
  while (samples.length - from > longest) {
    let cut = from + longest
    let quietest = Infinity
    for (let at = from + Math.floor(longest * 0.75); at + step <= from + longest; at += step) {
      const loudness = samples.subarray(at, at + step).reduce((sum, sample) => sum + sample * sample, 0)
      if (loudness >= quietest) continue
      quietest = loudness
      cut = at + (step >> 1)
    }
    pieces.push(toWav(samples.subarray(from, cut), rate))
    from = cut
  }
  return [...pieces, toWav(samples.subarray(from), rate)]
}
