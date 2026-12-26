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
