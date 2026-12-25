/** 16-bit mono WAV. */
export function toWav(samples: Float32Array, rate: number): Uint8Array {
  const wav = Buffer.alloc(44 + samples.length * 2)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + samples.length * 2, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(samples.length * 2, 40)
  samples.forEach((sample, i) => wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), 44 + i * 2))
  return new Uint8Array(wav)
}

/** Quieter than this is the silence the model leaves around a sentence. */
const SILENCE = 0.008
const LOUDNESS = 0.1
const HIGHEST_PEAK = 0.89

/** Cuts the silence off both ends and brings every sentence to the same loudness. */
export function polish(samples: Float32Array, rate: number): Float32Array {
  const isSound = (sample: number) => Math.abs(sample) > SILENCE
  const first = samples.findIndex(isSound)
  if (first < 0) return new Float32Array(0)
  const cut = samples.slice(Math.max(0, first - Math.round(rate * 0.03)), samples.findLastIndex(isSound) + Math.round(rate * 0.22))
  const loudness = Math.sqrt(cut.reduce((sum, sample) => sum + sample * sample, 0) / cut.length)
  const peak = cut.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0)
  const gain = Math.min(LOUDNESS / loudness, HIGHEST_PEAK / peak)
  return cut.map((sample) => sample * gain)
}
