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

/** Plays sound at another pace, chunk by chunk without a seam. */
export function atPace(pace: number): (samples: Float32Array) => Float32Array {
  if (pace === 1) return (samples) => samples
  let last = 0
  /** Where the next sample is, counted from the start of the chunk. -1 is the last one of the chunk before. */
  let at = 0
  return (samples) => {
    const slowed = new Float32Array(Math.max(0, Math.ceil((samples.length - 1 - at) / pace)))
    for (let i = 0; i < slowed.length; i++, at += pace) {
      const before = Math.floor(at)
      const from = before < 0 ? last : samples[before]!
      slowed[i] = from + (at - before) * (samples[before + 1]! - from)
    }
    at -= samples.length
    last = samples.at(-1) ?? last
    return slowed
  }
}
