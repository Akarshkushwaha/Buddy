import { type Ref, useEffect, useImperativeHandle, useRef } from 'react'
import { Scene, WebGLRenderer } from 'three'
import { gradeAt } from '@shared/grade'
import type { BuddyState } from '@shared/types'
import { type BuddyActor, createBuddy, type Gait } from './actor'
import { onStage, STAGE, stageCamera } from './frame'
import type { Reaction } from './moves'
import { createShadow } from './shadow'

export interface Stage {
  /** Is this CSS pixel of the page on Buddy? */
  hit: (x: number, y: number) => boolean
  react: (kind: Reaction) => void
}
interface Props {
  ref?: Ref<Stage>
  state: BuddyState
  mouth: () => number
  /** Where he looks, -1 to 1 to the right and down; null: where he likes. */
  look?: { x: number; y: number } | null
  gait?: Gait
  /** Climbing without moving on: one hand holds, the other works. */
  still?: boolean
  facing?: -1 | 0 | 1
  /** Hour of the day, 0 to 24, for the light. */
  hour?: number
  carried?: boolean
  /** Draws nothing at all. */
  paused?: boolean
  onReady?: () => void
}

const LIVELY = 1000 / 30
const CALM = 1000 / 12
/** Joints and how far he reaches around them, in units. */
const body: [string, number][] = [
  ['hair', 0.25], ['chest', 0.16], ['hips', 0.16], ['legL2', 0.1], ['legR2', 0.1], ['legL3', 0.1], ['legR3', 0.1],
  ['armL2', 0.08], ['armR2', 0.08], ['gripL', 0.07], ['gripR', 0.07],
]
const onGround: Gait[] = ['stand', 'walk', 'run']

/** One Buddy on a transparent canvas that fills its container. */
export function BuddyStage(props: Props) {
  const { ref, state, gait = 'stand', facing = 0, still = false, look = null, hour = 13, carried = false, paused = false } = props
  const canvas = useRef<HTMLCanvasElement>(null)
  const actor = useRef<BuddyActor>(null)
  const latest = useRef(props)
  latest.current = props
  const view = useRef<{ setHour: (hour: number) => void; run: (on: boolean) => void }>(null)

  useEffect(() => {
    const element = canvas.current!
    const renderer = new WebGLRenderer({ canvas: element, alpha: true, antialias: true, powerPreference: 'low-power' })
    const buddy = createBuddy({ calm: matchMedia('(prefers-reduced-motion: reduce)').matches })
    const shadow = createShadow()
    const scene = new Scene()
    scene.add(shadow.mesh, buddy.object)
    const camera = stageCamera()
    actor.current = buddy

    let on = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let frame = 0
    let before = 0
    let first = true
    const draw = (now: number) => {
      const seconds = before ? (now - before) / 1000 : 1 / 30
      before = now
      buddy.setMouth(latest.current.mouth())
      buddy.update(seconds)
      const wanted = !latest.current.carried && onGround.includes(latest.current.gait ?? 'stand') ? 1 : 0
      const { left, right, trunk, strength } = shadow.uniforms
      strength.value += (wanted - strength.value) * Math.min(1, seconds * 12)
      for (const [spot, joint, height] of [[left, 'legL3', 0.078], [right, 'legR3', 0.078], [trunk, 'hips', 0.29]] as const) {
        spot.value.copy(buddy.spot(joint))
        spot.value.y = Math.max(0, spot.value.y - height)
      }
      renderer.render(scene, camera)
      if (first) latest.current.onReady?.()
      first = false
    }
    const next = () => {
      if (!on) return
      const started = performance.now()
      frame = requestAnimationFrame((now) => {
        draw(now)
        timer = setTimeout(next, Math.max(0, (buddy.lively ? LIVELY : CALM) - (performance.now() - started) - 4))
      })
    }
    const stop = () => {
      on = false
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
    view.current = {
      setHour: (at) => {
        const grade = gradeAt(at)
        buddy.setGrade(grade)
        shadow.setGrade(grade)
      },
      run: (wanted) => {
        if (wanted === on) return
        stop()
        on = wanted
        before = 0
        next()
      },
    }
    const resize = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = element.parentElement!
      if (!width || !height) return
      renderer.setPixelRatio(Math.min(2, devicePixelRatio))
      renderer.setSize(width, height, false)
      // The whole stage always fits, whatever the shape of the container.
      const scale = Math.min(width / STAGE.width, height / STAGE.height)
      camera.setViewOffset(STAGE.width, STAGE.height, (STAGE.width - width / scale) / 2, (STAGE.height - height / scale) / 2, width / scale, height / scale)
      renderer.render(scene, camera)
    })
    resize.observe(element.parentElement!)
    return () => {
      stop()
      resize.disconnect()
      buddy.dispose()
      shadow.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }, [])

  useEffect(() => view.current?.setHour(hour), [hour])
  useEffect(() => actor.current?.setActivity(state.activity), [state.activity])
  useEffect(() => actor.current?.setGait(carried ? 'carried' : gait, facing), [gait, facing, carried])
  useEffect(() => actor.current?.setStill(still), [still])
  useEffect(() => actor.current?.lookAt(look), [look])
  useEffect(() => view.current?.run(!paused), [paused])

  useImperativeHandle(ref, () => ({
    hit: (x, y) => {
      const box = canvas.current?.getBoundingClientRect()
      const buddy = actor.current
      if (!box || !buddy) return false
      const scale = Math.min(box.width / STAGE.width, box.height / STAGE.height)
      const px = (x - box.left - box.width / 2) / scale + STAGE.width / 2
      const py = (y - box.top - box.height / 2) / scale + STAGE.height / 2
      return body.some(([joint, reach]) => {
        const middle = buddy.spot(joint)
        const at = onStage(middle.x, middle.y, middle.z)
        const edge = onStage(middle.x + reach, middle.y, middle.z)
        return Math.hypot(px - at.x, py - at.y) < edge.x - at.x
      })
    },
    react: (kind) => actor.current?.react(kind),
  }), [])

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <canvas ref={canvas} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
    </div>
  )
}
