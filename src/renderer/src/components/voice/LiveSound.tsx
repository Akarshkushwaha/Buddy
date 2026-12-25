import { useEffect, useRef, useState } from 'react'
import { useNow } from '../../lib/api'
import { cx } from '../ui'

const BAR = 3
const STEP = 5
const BAR_EVERY_MS = 55

/** Speech uses little of the full range, so small levels are lifted to where they can be seen. */
function loudness(samples: Float32Array): number {
  let sum = 0
  for (const sample of samples) sum += sample * sample
  return Math.min(1, Math.sqrt(Math.sqrt(sum / samples.length) * 3))
}

/** The last seconds of sound, newest on the right. Drawn to a canvas so React does not render every frame. */
function Waveform({ analyser, className }: { analyser: AnalyserNode | null; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const paint = canvas.getContext('2d')!
    const { clientWidth: width, clientHeight: height } = canvas
    canvas.width = width * devicePixelRatio
    canvas.height = height * devicePixelRatio
    paint.scale(devicePixelRatio, devicePixelRatio)
    paint.fillStyle = getComputedStyle(canvas).color

    const levels: number[] = Array(Math.floor((width + STEP - BAR) / STEP)).fill(0)
    const samples = new Float32Array(analyser?.fftSize ?? 0)
    let frame = 0
    let last = 0
    let peak = 0
    const draw = (time: number) => {
      if (analyser) {
        frame = requestAnimationFrame(draw)
        analyser.getFloatTimeDomainData(samples)
        peak = Math.max(peak, loudness(samples))
      }
      if (time - last < BAR_EVERY_MS) return
      last = time
      levels.push(peak)
      levels.shift()
      peak = 0
      paint.clearRect(0, 0, width, height)
      paint.beginPath()
      levels.forEach((level, i) => {
        const tall = Math.max(BAR, level * height)
        paint.roundRect(i * STEP, (height - tall) / 2, BAR, tall, BAR / 2)
      })
      paint.fill()
    }
    draw(performance.now())
    return () => cancelAnimationFrame(frame)
  }, [analyser])
  return <canvas ref={ref} aria-hidden className={className} />
}

/** Time since it appeared, as 0:07. */
function Elapsed() {
  const [since] = useState(Date.now)
  const seconds = Math.max(0, Math.floor((useNow(250) - since) / 1000))
  return (
    <span className="font-mono text-sm tabular-nums">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  )
}

/** Sound going in and for how long. It turns yellow once the microphone is really on, never before. */
export function LiveSound({ analyser, className }: { analyser: AnalyserNode | null; className?: string }) {
  return (
    <span
      className={cx(
        'handcut inline-flex items-center gap-2 px-2.5',
        analyser ? 'bg-mark text-on-mark' : 'bg-wash text-ink-3',
        className,
      )}
    >
      <Waveform analyser={analyser} className="h-5 min-w-0 flex-1" />
      {analyser ? <Elapsed /> : <span className="font-mono text-sm">0:00</span>}
    </span>
  )
}
