/** The part of sherpa-onnx-node that Buddy uses. The package comes without types. */
declare module 'sherpa-onnx-node' {
  interface Sound {
    samples: Float32Array
    sampleRate: number
  }
  interface Stream {
    acceptWaveform(sound: Sound): void
  }
  class KeywordSpotter {
    constructor(config: object)
    createStream(): Stream
    isReady(stream: Stream): boolean
    decode(stream: Stream): void
    getResult(stream: Stream): { keyword: string; start_time: number; timestamps: number[] }
  }
  class Vad {
    constructor(config: object, bufferSizeInSeconds: number)
    acceptWaveform(samples: Float32Array): void
    isDetected(): boolean
    isEmpty(): boolean
    pop(): void
    reset(): void
  }
  class OfflineTts {
    static createAsync(config: object): Promise<OfflineTts>
    generateAsync(request: object): Promise<Sound>
  }
  const sherpa: { KeywordSpotter: typeof KeywordSpotter; Vad: typeof Vad; OfflineTts: typeof OfflineTts }
  export default sherpa
}
