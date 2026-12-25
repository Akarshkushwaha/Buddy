import '@fontsource-variable/shantell-sans'
import { useEffect, useMemo, useRef, useState } from 'react'
import { dayLabel, minutesOf } from '@shared/time'
import type { ProjectOverview, Task, TodayView } from '@shared/types'
import { plotOf } from './plot'
import { createWorld, type Hit, type Quality, type Scene, type World } from './world'

export interface TownProps {
  projects: ProjectOverview[]
  tasks: Task[]
  today: TodayView | null
  /** The time of day, 0 to 24. It sets the light. */
  hour: number
  /** The project to fly to, or null for the wide view. */
  focus: number | null
  /** CSS pixels at the right that a panel covers. */
  inset?: number
  /** False while a large Buddy is shown elsewhere. */
  buddy?: boolean
  quality?: Quality
  onOpenProject(id: number): void
  onOpenTask(id: number): void
  onBackground(): void
}

const FONT = "'Shantell Sans Variable', 'Segoe UI', sans-serif"
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function describe(project: ProjectOverview, today: TodayView | null): string {
  const { status, tasksTotal, tasksDone, tasksLate, quietDays, deadline } = project
  if (status === 'done') return 'finished'
  const parts = [tasksTotal ? `${tasksDone} of ${tasksTotal} done` : 'nothing planned yet']
  if (status === 'paused') parts.push('paused')
  if (tasksLate) parts.push(`${tasksLate} late`)
  if (deadline && today) parts.push(`due ${dayLabel(deadline, today.day).replace(/^To/, 'to')}`)
  if (status === 'active' && quietDays >= 7) parts.push(`quiet for ${plural(quietDays, 'day')}`)
  return parts.join(', ')
}

export function Town(props: TownProps) {
  const { projects, tasks, today, hour, focus, inset = focus === null ? 0 : 420, buddy = true, quality = 'normal' } = props
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const label = useRef<HTMLDivElement>(null)
  const world = useRef<World | null>(null)
  const handlers = useRef(props)
  handlers.current = props
  const [hit, setHit] = useState<Hit>(null)
  const pointed = useRef<Hit>(null)
  const [failed, setFailed] = useState(false)

  const blocks = today?.plan?.blocks ?? []
  const taskOf = (id: number) => today?.tasks[id] ?? tasks.find((task) => task.id === id)

  const scene = useMemo<Scene>(() => {
    const plan = today?.plan?.blocks ?? []
    const minute = hour * 60
    const next = plan.find(({ taskId, start }) => today?.tasks[taskId]?.kind === 'event' && minutesOf(start) >= minute)
    return {
      plots: projects.map((project) => plotOf(project, today)),
      stops: plan.map(({ taskId }) => ({
        taskId,
        done: today?.tasks[taskId]?.status === 'done',
        current: today?.current?.taskId === taskId,
      })),
      boat: next ? { taskId: next.taskId, minutes: Math.round(minutesOf(next.start) - minute) } : null,
      hour,
      buddy,
    }
  }, [projects, today, hour, buddy])
  const latest = useRef(scene)
  latest.current = scene

  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let made: World
    try {
      made = createWorld(canvas.current!, () => motion.matches, quality)
    } catch {
      setFailed(true)
      return
    }
    world.current = made
    // The observer may call once more after React has already emptied the ref.
    const frame = box.current!
    const measure = () => made.resize(Math.max(1, frame.clientWidth), Math.max(1, frame.clientHeight))
    measure()
    let request = 0
    let last = 0
    let gone = false
    const tick = (now: number) => {
      request = requestAnimationFrame(tick)
      // Slow drifting needs only every other picture; that leaves the laptop cool.
      if (now - last < (made.lively || now < busyUntil.current ? 12 : 28)) return
      made.frame(Math.min(0.1, (now - last) / 1000))
      last = now
      const spot = made.spotOf(pointed.current)
      if (spot && label.current) label.current.style.transform = `translate(${spot.x}px, ${Math.max(64, spot.y)}px) translate(-50%, -100%)`
    }
    // Signs are painted once, so the lettering has to be there first.
    void document.fonts.load("700 40px 'Shantell Sans Variable'").finally(() => {
      if (gone) return
      made.show(latest.current)
      rest()
      document.addEventListener('visibilitychange', rest)
    })
    const rest = () => {
      cancelAnimationFrame(request)
      if (!document.hidden) request = requestAnimationFrame(tick)
    }
    const watch = new ResizeObserver(measure)
    watch.observe(frame)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', rest)
      cancelAnimationFrame(request)
      watch.disconnect()
      made.dispose()
      world.current = null
    }
  }, [quality])

  const busyUntil = useRef(0)
  const stir = () => (busyUntil.current = performance.now() + 2500)
  const ready = useRef(false)
  useEffect(() => {
    if (ready.current) world.current?.show(scene)
    ready.current = true
  }, [scene])
  useEffect(() => world.current?.focus(focus, inset), [focus, inset])

  const point = (next: Hit) => {
    if (next?.kind === pointed.current?.kind && next?.id === pointed.current?.id) return
    pointed.current = next
    world.current?.hover(next)
    stir()
    setHit(next)
  }
  const open = (target: Hit) => {
    if (target?.kind === 'project') handlers.current.onOpenProject(target.id)
    else if (target?.kind === 'task') handlers.current.onOpenTask(target.id)
    else handlers.current.onBackground()
  }

  const drag = useRef<{ x: number; y: number; far: number } | null>(null)
  const spot = (event: React.PointerEvent) => {
    const bounds = box.current!.getBoundingClientRect()
    return [event.clientX - bounds.left, event.clientY - bounds.top] as const
  }

  // React listens to the wheel passively, which would let the page scroll along.
  useEffect(() => {
    const element = canvas.current!
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      stir()
      world.current?.zoom(event.deltaY)
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [])

  const project = hit?.kind === 'project' ? projects.find(({ id }) => id === hit.id) : undefined
  const task = hit?.kind === 'task' ? taskOf(hit.id) : undefined
  const block = task && blocks.find(({ taskId }) => taskId === task.id)

  return (
    <div ref={box} style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#27336f' }}>
      <canvas
        ref={canvas}
        aria-hidden
        style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: hit ? 'pointer' : 'grab' }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { x: event.clientX, y: event.clientY, far: 0 }
        }}
        onPointerMove={(event) => {
          const held = drag.current
          if (!held) return point(world.current?.pick(...spot(event)) ?? null)
          const [dx, dy] = [event.clientX - held.x, event.clientY - held.y]
          drag.current = { x: event.clientX, y: event.clientY, far: held.far + Math.hypot(dx, dy) }
          if (held.far > 5) {
            point(null)
            stir()
            world.current?.orbit(dx, dy)
          }
        }}
        onPointerUp={(event) => {
          if (drag.current && drag.current.far <= 5) open(world.current?.pick(...spot(event)) ?? null)
          drag.current = null
        }}
        onPointerCancel={() => (drag.current = null)}
        onPointerLeave={() => point(null)}
      />
      {failed && <p style={{ position: 'absolute', inset: 'auto 0 40% 0', textAlign: 'center', color: '#fff1d6', fontFamily: FONT }}>I can't draw the town on this computer.</p>}
      <div ref={label} aria-hidden style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', willChange: 'transform' }}>
        {(project || task) && (
          <div
            style={{
              background: '#fff1d6', color: '#3b2440', borderRadius: 9, padding: '5px 13px 7px', fontFamily: FONT, textAlign: 'center',
              boxShadow: '0 3px 0 #c9a77c, 0 10px 22px rgb(30 12 50 / 0.35)', whiteSpace: 'nowrap',
            }}
          >
            <div style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.25 }}>{project?.name ?? task?.title}</div>
            <div style={{ fontSize: 13, fontWeight: 500, lineHeight: 1.3 }}>
              {project ? describe(project, today) : [task?.status === 'done' ? 'done' : null, block && `${block.start} to ${block.end}`].filter(Boolean).join(', ')}
            </div>
          </div>
        )}
      </div>
      <ul
        aria-label="Projects in the town"
        style={{ position: 'absolute', width: 1, height: 1, margin: -1, padding: 0, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }}
      >
        {projects.map((each) => (
          <li key={`p${each.id}`}>
            <button
              type="button"
              onFocus={() => point({ kind: 'project', id: each.id })}
              onBlur={() => point(null)}
              onClick={() => props.onOpenProject(each.id)}
            >
              {each.name}, {describe(each, today)}
            </button>
          </li>
        ))}
        {blocks.map(({ taskId, start }) => (
          <li key={`t${taskId}`}>
            <button type="button" onFocus={() => point({ kind: 'task', id: taskId })} onBlur={() => point(null)} onClick={() => props.onOpenTask(taskId)}>
              {start} {taskOf(taskId)?.title}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
