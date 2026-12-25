/** Runs on the audio thread, where it only gathers samples into chunks. */
class Hear extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.chunk = new Float32Array(processorOptions.chunk)
    this.filled = 0
  }

  process([[channel]]) {
    for (const sample of channel ?? []) {
      this.chunk[this.filled++] = sample
      if (this.filled < this.chunk.length) continue
      this.port.postMessage(this.chunk)
      this.filled = 0
    }
    return true
  }
}

registerProcessor('hear', Hear)
