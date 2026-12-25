import type { BuddyGait, BuddyPose } from '@shared/types'

export interface Point {
  x: number
  y: number
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** Another app's window. The number is only there to find it again. */
export interface Neighbour extends Box {
  id: bigint
}

/** His window, in CSS pixels. The points are measured from its upper left corner. */
export const BODY = { width: 200, height: 220, half: 48 }
export const BUBBLE = { width: 340, height: 400, below: 60 }
const SOLES: Point = { x: 100, y: 201 }
/**
 * The point of him that touches the taskbar, the edge or the pointer. These numbers, his mouth, his reach and his speeds
 * belong to his body in src/renderer/src/buddy/frame.ts, which draws in 3D and has no place here. A test compares them.
 */
export const CONTACT: Record<BuddyGait | 'carried', Point> = {
  stand: SOLES,
  walk: SOLES,
  run: SOLES,
  climb: SOLES,
  fall: SOLES,
  sit: { x: 100, y: 172 },
  hang: { x: 100, y: 62 },
  peek: { x: 100, y: 110 },
  carried: { x: 100, y: 109 },
}
const FACE: Point = { x: 100, y: 106 }
export const MOUTH: Record<BuddyGait | 'carried', Point> = {
  stand: FACE,
  walk: FACE,
  run: FACE,
  fall: FACE,
  sit: FACE,
  peek: FACE,
  climb: { x: 100, y: 94 },
  hang: { x: 100, y: 88 },
  carried: { x: 100, y: 97 },
}
/** While he climbs, the edge he holds is this far to his side. */
export const CLIMB_EDGE = 32
/** At these speeds his feet do not slide over the ground. */
export const SPEED = { walk: 94, run: 425 }

const CLIMB = 210
/** However far it is, he is there in about this many seconds. */
const LONGEST_RUN = 2
const GRAVITY = 2600
/** Closer than this he stays where he is and only looks over. */
const NEAR = 28
/** How fast his window slides when another part of him takes over the contact. */
const SLIDE = 14

type Hold = 'top' | 'bottom' | 'left' | 'right'

type Step = {
  /** Which edge of the window he holds. The step then moves along with that window. */
  hold?: Hold
} & (
  | { kind: 'walk' | 'run' | 'climb'; to: Point; facing?: BuddyPose['facing'] }
  | { kind: 'leap'; from?: Point; to: Point; done: number }
  | { kind: 'fall'; floor: number; speed: number }
  /** `grip` is the place on the edge that his hands or his seat take. */
  | { kind: 'rest'; gait: BuddyGait; facing?: BuddyPose['facing']; seconds: number; grip?: Point }
)

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high))
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** Keeps him completely on the screen, feet on the ground. The ground is the part of a screen above the taskbar. */
export const onGround = (x: number, { left, right, bottom }: Box): Point => ({
  x: clamp(x, left + BODY.half + 8, right - BODY.half - 8),
  y: bottom,
})

/** Next to a spot, with the spot at chest height and nothing of it covered, on the side with room for his bubble too. */
export function beside(spot: Point, ground: Box): Point {
  const gap = BODY.half + 26
  const side = spot.x + gap + BODY.half + BUBBLE.width <= ground.right ? 1 : -1
  const y = clamp(spot.y + 60, ground.top + SOLES.y, ground.bottom)
  // A few pixels above the taskbar would look like a mistake.
  return { x: onGround(spot.x + side * gap, ground).x, y: ground.bottom - y < 50 ? ground.bottom : y }
}

/** Upper left corner of the bubble's window. The tail is at his mouth, the rest away from him and from the spot. */
export function bubbleAt(mouth: Point, ground: Box, spot: Point | null): Point & Pick<BuddyPose, 'side' | 'grow'> {
  const roomLeft = mouth.x - BODY.half - BUBBLE.width >= ground.left
  const roomRight = mouth.x + BODY.half + BUBBLE.width <= ground.right
  const rightFirst = spot !== null && spot.x < mouth.x
  const side = rightFirst ? (roomRight || !roomLeft ? 'right' : 'left') : roomLeft || !roomRight ? 'left' : 'right'
  const grow = mouth.y + BUBBLE.below - BUBBLE.height >= ground.top ? 'up' : 'down'
  return {
    x: side === 'left' ? mouth.x - BODY.half - BUBBLE.width : mouth.x + BODY.half,
    y: grow === 'up' ? mouth.y + BUBBLE.below - BUBBLE.height : mouth.y - BUBBLE.below,
    side,
    grow,
  }
}

/** What he can do with the window in front, given where it is. A maximized window has no edge to sit on or to hang from. */
export function chances(window: Box, ground: Box): ('sit' | 'hang' | 'peek' | 'cling')[] {
  const wide = window.right - window.left >= 260
  const above = window.top - ground.top
  const below = ground.bottom - window.bottom
  const beside = Math.max(window.left - ground.left, ground.right - window.right)
  return [
    ...(wide && above >= CONTACT.sit.y - 20 && beside >= 2 * BODY.half ? (['sit'] as const) : []),
    ...(wide && below >= BODY.height - CONTACT.hang.y && below <= 380 ? (['hang'] as const) : []),
    ...(wide && above >= CONTACT.peek.y - 20 && window.bottom - window.top >= 240 ? (['peek'] as const) : []),
    ...(beside < 2 * BODY.half && above < 60 ? (['cling'] as const) : []),
  ]
}

/** Moves him along the ground, up and down windows and over to the spot he works at. Knows nothing about real windows. */
export function createLegs(start: Point) {
  let at = { ...start }
  let steps: Step[] = []
  let held = false
  let facing: BuddyPose['facing'] = 0
  /** What is left of the jump that his window would make when another part of him takes over the contact. */
  let slide: Point = { x: 0, y: 0 }
  let gait: BuddyGait | 'carried' = 'stand'
  let floating = false
  /** The window he holds or is on his way to. */
  let on: Neighbour | null = null
  let behind = false

  const corner = (): Point => ({ x: at.x - CONTACT[gait].x + slide.x, y: at.y - CONTACT[gait].y + slide.y })

  /** Changes how he moves. His body stays where it is, or slides until the new point of contact is at `where`. */
  function become(next: BuddyGait | 'carried', where?: Point): void {
    const { x, y } = corner()
    const contact = CONTACT[next]
    at = where ? { ...where } : { x: x + contact.x, y: y + contact.y }
    slide = { x: x + contact.x - at.x, y: y + contact.y - at.y }
    gait = next
  }

  /** Where his soles are, whatever he is holding on to with the rest. */
  const soles = (): Point => {
    const { x, y } = corner()
    return { x: x + SOLES.x, y: y + SOLES.y }
  }

  function begin(next: Step[], window: Neighbour | null = null, hidden = false): void {
    if (held) return
    steps = next
    on = window
    behind = hidden
    enter()
  }

  /** The first step sets how he moves from here on. */
  function enter(): void {
    const step = steps[0]
    if (!step) {
      on = null
      behind = false
      facing = 0
      become(floating ? 'climb' : 'stand')
      return
    }
    if (step.kind === 'rest') {
      facing = step.facing ?? 0
      become(step.gait, step.grip)
    } else if (step.kind === 'leap' || step.kind === 'fall') {
      floating = false
      become('fall')
      if (step.kind === 'leap') step.from = { ...at }
    } else {
      become(step.kind)
      const way = step.to.x - at.x
      facing = step.facing ?? (Math.abs(way) < 1 ? facing : way < 0 ? -1 : 1)
      floating = step.kind === 'climb'
    }
  }

  const down = (floor: number): Step[] => (soles().y < floor - 1 ? [{ kind: 'fall', floor, speed: 0 }] : [])

  /** Down to the ground if need be, then along it. */
  function go(x: number, floor: number, how: 'walk' | 'run'): void {
    begin([...down(floor), { kind: how, to: { x, y: floor } }])
  }

  /** Over to a spot in an app, where he stays until he is told something else. */
  function workAt(target: Point, spot: Point, ground: Box): void {
    const look: BuddyPose['facing'] = spot.x < target.x ? -1 : 1
    const high = target.y < ground.bottom - 1
    const stay: Step = { kind: 'rest', gait: high ? 'climb' : 'stand', facing: look, seconds: Infinity }
    const grounded = soles().y >= ground.bottom - 1
    if (!high) begin([...down(ground.bottom), { kind: 'run', to: target }, stay])
    else if (grounded) begin([{ kind: 'run', to: { x: target.x, y: ground.bottom } }, { kind: 'climb', to: target, facing: look }, stay])
    else begin([{ kind: 'climb', to: target, facing: look }, stay])
  }

  /** Up the side of a window, over the corner and along its upper edge. Without room for his legs he stands there. */
  function sitOn(window: Neighbour, x: number, legsMayDangle: boolean, ground: Box, seconds: number): void {
    const left = window.left - ground.left >= 2 * BODY.half
    const side = left ? 'left' : 'right'
    const wall = left ? window.left - CLIMB_EDGE : window.right + CLIMB_EDGE
    const look: BuddyPose['facing'] = left ? 1 : -1
    const foot = Math.min(window.bottom, ground.bottom)
    const corner = { x: left ? window.left + 26 : window.right - 26, y: window.top }
    begin(
      [
        ...down(ground.bottom),
        { kind: 'run', to: { x: wall, y: ground.bottom } },
        ...(ground.bottom - foot > 30 ? ([{ kind: 'leap', to: { x: wall, y: foot }, done: 0, hold: side }] as Step[]) : []),
        { kind: 'climb', to: { x: wall, y: window.top + 34 }, facing: look, hold: side },
        { kind: 'leap', to: corner, done: 0, hold: 'top' },
        { kind: 'walk', to: { x, y: window.top }, hold: 'top' },
        { kind: 'rest', gait: 'stand', seconds: 0.7, hold: 'top' },
        { kind: 'rest', gait: legsMayDangle ? 'sit' : 'stand', seconds, hold: 'top', grip: { x, y: window.top } },
        { kind: 'fall', floor: ground.bottom, speed: 0 },
      ],
      window,
    )
  }

  /** Jumps up and swings from the lower edge. */
  function hangFrom(window: Neighbour, x: number, ground: Box, seconds: number): void {
    const reach = SOLES.y - CONTACT.hang.y
    begin(
      [
        ...down(ground.bottom),
        { kind: 'run', to: { x, y: ground.bottom } },
        { kind: 'leap', to: { x, y: window.bottom + reach }, done: 0, hold: 'bottom' },
        { kind: 'rest', gait: 'hang', seconds, hold: 'bottom', grip: { x, y: window.bottom } },
        { kind: 'fall', floor: ground.bottom, speed: 0 },
      ],
      window,
    )
  }

  /** Goes behind a window and looks over its upper edge. */
  function peekOver(window: Neighbour, x: number, ground: Box, seconds: number): void {
    const hidden = window.top + (SOLES.y - CONTACT.peek.y)
    begin(
      [
        ...down(ground.bottom),
        { kind: 'run', to: { x, y: ground.bottom } },
        { kind: 'climb', to: { x, y: hidden + 60 }, facing: 0, hold: 'top' },
        { kind: 'rest', gait: 'climb', seconds: 0.8, hold: 'top' },
        { kind: 'climb', to: { x, y: hidden }, facing: 0, hold: 'top' },
        { kind: 'rest', gait: 'peek', seconds, hold: 'top', grip: { x, y: window.top } },
        { kind: 'climb', to: { x, y: ground.bottom }, facing: 0, hold: 'top' },
      ],
      window,
      true,
    )
  }

  /** Climbs a little way up the right edge of the screen, looks round and jumps down. */
  function climbEdge(ground: Box, seconds: number): void {
    const x = ground.right - CLIMB_EDGE
    const y = ground.bottom - Math.min(240, (ground.bottom - ground.top) * 0.4)
    begin([
      ...down(ground.bottom),
      { kind: 'run', to: { x, y: ground.bottom } },
      { kind: 'climb', to: { x, y }, facing: 1 },
      { kind: 'rest', gait: 'climb', facing: 1, seconds },
      { kind: 'fall', floor: ground.bottom, speed: 0 },
    ])
  }

  /** Stops a walk on the ground. On a window he stays where he is. */
  function halt(): void {
    const step = steps[0]
    if (step && !step.hold && (step.kind === 'walk' || step.kind === 'run')) begin([])
  }

  /** Off the window or out of the air, by the shortest way. */
  function letGo(floor: number): void {
    begin(down(floor))
  }

  function carryTo(pointer: Point): void {
    if (!held) {
      steps = []
      on = null
      behind = false
      floating = false
      facing = 0
      become('carried', pointer)
      held = true
    } else at = { ...pointer }
  }

  /** Lets go of him. He falls to the ground, or onto the edge of a window below him. */
  function drop(floor: number, ledge: { window: Neighbour; sit: boolean; seconds: number } | null): void {
    held = false
    become('fall')
    if (!ledge) {
      at.y = Math.min(at.y, floor)
      return begin([{ kind: 'fall', floor, speed: 0 }])
    }
    const { window, sit, seconds } = ledge
    const grip = { x: at.x, y: window.top }
    begin(
      [
        { kind: 'fall', floor: window.top, speed: 0, hold: 'top' },
        { kind: 'rest', gait: sit ? 'sit' : 'stand', seconds, hold: 'top', grip },
        { kind: 'fall', floor, speed: 0 },
      ],
      window,
    )
  }

  /** Puts him somewhere without any movement. */
  function place(point: Point): void {
    held = false
    steps = []
    on = null
    behind = false
    floating = false
    facing = 0
    gait = 'stand'
    at = { ...point }
    slide = { x: 0, y: 0 }
  }

  /**
   * The window he uses is somewhere else now, or gone (null). He moves along with the edge he holds. Without a hold yet,
   * or when the edge has left the screen, he gives up and comes down.
   */
  function windowMoved(next: Box | null, ground: Box): void {
    if (!on) return
    const last = on
    const hold = steps[0]?.hold
    const same = next && (['left', 'top', 'right', 'bottom'] as const).every((side) => next[side] === last[side])
    if (same) return
    const gone = !next || !hold || next.top < ground.top + (hold === 'top' ? 60 : 0) || next.bottom > ground.bottom + 400
    if (gone) return letGo(ground.bottom)
    const dx = next[hold === 'right' ? 'right' : 'left'] - last[hold === 'right' ? 'right' : 'left']
    const dy = hold === 'bottom' ? next.bottom - last.bottom : next.top - last.top
    at = { x: at.x + dx, y: at.y + dy }
    if (hold === 'top' && (at.x < next.left || at.x > next.right)) return letGo(ground.bottom)
    for (const step of steps) {
      if (!step.hold) continue
      const moved = ({ x, y }: Point) => ({ x: x + dx, y: y + dy })
      if ('to' in step) step.to = moved(step.to)
      if (step.kind === 'leap' && step.from) step.from = moved(step.from)
      if (step.kind === 'fall') step.floor += dy
      if (step.kind === 'rest' && step.grip) step.grip = moved(step.grip)
    }
    on = { ...next, id: last.id }
  }

  /** Moves him on. While he is `busy` he does not get up. True when his feet have just come down. */
  function step(seconds: number, busy = false): boolean {
    const keep = Math.exp(-SLIDE * seconds)
    slide = Math.hypot(slide.x, slide.y) < 0.3 ? { x: 0, y: 0 } : { x: slide.x * keep, y: slide.y * keep }
    const now = steps[0]
    if (!now) return false
    let done = false
    if (now.kind === 'rest') {
      if (!busy) now.seconds -= seconds
      done = now.seconds <= 0
    } else if (now.kind === 'fall') {
      now.speed += GRAVITY * seconds
      at.y = Math.min(at.y + now.speed * seconds, now.floor)
      done = at.y >= now.floor
    } else if (now.kind === 'leap') {
      const from = now.from!
      now.done = Math.min(now.done + (seconds * 900) / clamp(distance(from, now.to), 300, 680), 1)
      const t = now.done
      const high = 26 + Math.abs(now.to.x - from.x) * 0.12
      at = { x: from.x + (now.to.x - from.x) * t, y: from.y + (now.to.y - from.y) * t - high * 4 * t * (1 - t) }
      done = t === 1
    } else {
      const left = distance(at, now.to)
      const speed = now.kind === 'climb' ? CLIMB : SPEED[now.kind]
      const top = now.kind === 'walk' ? speed : Math.max(speed, left / LONGEST_RUN)
      // He slows down over the last steps instead of stopping dead.
      const way = top * clamp(left / 60, 0.4, 1) * seconds
      done = left <= way
      at = done
        ? { ...now.to }
        : { x: at.x + ((now.to.x - at.x) / left) * way, y: at.y + ((now.to.y - at.y) / left) * way }
    }
    if (!done) return false
    steps.shift()
    enter()
    return now.kind === 'fall' || (now.kind === 'leap' && now.hold === 'top')
  }

  return {
    go,
    workAt,
    sitOn,
    hangFrom,
    peekOver,
    climbEdge,
    halt,
    letGo,
    carryTo,
    drop,
    place,
    windowMoved,
    step,
    soles,
    corner,
    mouth: (): Point => {
      const { x, y } = corner()
      return { x: x + MOUTH[gait].x, y: y + MOUTH[gait].y }
    },
    /** True while his window has to move. A rest needs no frames, only the clock. */
    moving: () => (steps.length > 0 && steps[0]!.kind !== 'rest') || slide.x !== 0 || slide.y !== 0,
    /** On an outing, up to the last landing. */
    out: () => steps.length > 0,
    held: () => held,
    on: () => on,
    behind: () => behind,
    /** The place on his window's edge that must stay in sight, when he holds one. */
    grip: (): Point | null => (on && steps[0]?.hold && !behind ? { ...at } : null),
    near: (point: Point) => distance(point, soles()) < NEAR,
    pose: (): Pick<BuddyPose, 'gait' | 'still' | 'facing' | 'carried'> => ({
      gait: gait === 'carried' ? 'fall' : gait,
      still: steps[0]?.kind === 'rest' || steps.length === 0,
      facing,
      carried: held,
    }),
  }
}

export type Legs = ReturnType<typeof createLegs>
