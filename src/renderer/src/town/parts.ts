import { dice, grow, type Kit, mix, outward, type P2, type P3 } from './kit'

/** One floor of a building: its outline, seen from above, and where it sits. */
export interface Storey {
  points: P2[]
  /** Set when the floor is round: its radius at the foot and at the head. */
  round?: [foot: number, head: number]
  y: number
  h: number
}

export interface Look {
  wall: string
  accent: string
  trim: string
  stone: string
  roof: string
  door: string
  foliage: string
  /** False: nobody is home, the windows stay dark. */
  alive: boolean
  roll: () => number
}

export const colors = {
  trim: '#f6e6c8',
  stone: '#d8c3a0',
  wood: '#c98f56',
  darkWood: '#7d4d36',
  iron: '#40485e',
  glass: '#5f93a0',
  leaf: '#6f9450',
  brass: '#e9b75c',
}
const { trim, stone, darkWood, iron, glass, leaf, brass } = colors

/** The project colours as house paint: the same hues, calmer, and made to stand next to each other. */
const walls = ['#6c9fce', '#e58d5c', '#5cb5a2', '#e8b45a', '#e8a2b4', '#84ad68', '#9a88cd', '#da6e60']
const roofs = ['#b9553d', '#2f6674', '#a9503f', '#5a4a7c', '#3a6f7c', '#9b5338', '#b9553d', '#34586e']

const slotOf = (color: number) => ((color % walls.length) + walls.length) % walls.length
export const paintOf = (color: number) => walls[slotOf(color)]!

export function lookOf(id: number, color: number, ivy: number): Look {
  const slot = slotOf(color)
  // Left alone, paint loses its colour.
  const fade = ivy > 0 ? 0.32 + ivy * 0.22 : 0
  const tint = (paint: string) => mix(paint, '#5c5668', fade)
  return {
    wall: tint(walls[slot]!),
    accent: tint(mix(walls[slot]!, '#5a2b3c', 0.32)),
    trim: tint(trim),
    stone: tint(stone),
    roof: tint(roofs[slot]!),
    door: tint([darkWood, '#2f6674', '#a9503f', '#44618a'][Math.abs(id) % 4]!),
    foliage: tint(leaf),
    alive: ivy === 0,
    roll: dice(id * 97 + 13),
  }
}

/** Points on a wall, x to the right and y up, counter-clockwise. */
export type Flat = [x: number, y: number][]

/** A shape cut from a board: drawn upright in x and y, as thick as z0 to z1. */
export function plate(kit: Kit, shape: Flat, z0: number, z1: number, bevel = 0.02): void {
  kit.tilt(Math.PI / 2, 0, () => kit.prism(shape.map(([x, y]) => [x, -y]), z0, z1, bevel))
}

export const boxShape = (w: number, y0: number, y1: number, x = 0): Flat => [[x - w / 2, y1], [x - w / 2, y0], [x + w / 2, y0], [x + w / 2, y1]]

export const discShape = (r: number, sides = 20): Flat =>
  Array.from({ length: sides }, (_, i) => [Math.cos((i / sides) * Math.PI * 2) * r, Math.sin((i / sides) * Math.PI * 2) * r])

export function archShape(w: number, y0: number, y1: number, x = 0, steps = 6): Flat {
  const r = w / 2
  const arc = Array.from({ length: steps - 1 }, (_, i): [number, number] => {
    const a = ((i + 1) / steps) * Math.PI
    return [x + Math.cos(a) * r, y1 - r + Math.sin(a) * r]
  })
  return [[x - r, y1 - r], [x - r, y0], [x + r, y0], [x + r, y1 - r], ...arc]
}

/** Runs `draw` at the middle of a wall, with z pointing out of it. Walls that face away from the viewer are skipped. */
export function onWalls(kit: Kit, storey: Storey, draw: (length: number, facing: P2, wall: number) => void, every = false): void {
  storey.points.forEach((a, i) => {
    const b = storey.points[(i + 1) % storey.points.length]!
    const n = outward(a, b)
    if (!every && n[1] < -0.4) return
    kit.at((a[0] + b[0]) / 2, storey.y, (a[1] + b[1]) / 2, Math.atan2(n[0], n[1]), () => draw(Math.hypot(b[0] - a[0], b[1] - a[1]), n, i))
  })
}

/** Runs `draw` at `count` places around a round wall, on the half the viewer can see. */
export function aroundWall(kit: Kit, storey: Storey, count: number, draw: (i: number) => void, at = 0.45): void {
  const [foot, head] = storey.round!
  const r = foot + (head - foot) * at
  for (let i = 0; i < count; i++) {
    const a = ((i + 0.5) / count - 0.5) * Math.PI * 1.25
    kit.at(Math.sin(a) * r, storey.y, Math.cos(a) * r, a, () => draw(i))
  }
}

/** Evenly spread places along a wall. */
export const spread = (length: number, step: number, margin = 0.25): number[] => {
  const count = Math.max(1, Math.floor((length - margin * 2) / step + 0.35))
  return Array.from({ length: count }, (_, i) => ((i + 0.5) / count - 0.5) * (length - margin))
}

export function pane(kit: Kit, look: Look, shape: Flat, z: number): void {
  kit.paint({ color: glass, glass: look.alive ? 0.12 + look.roll() * 0.88 : 'dead', ao: 0.9 })
  plate(kit, shape, z - 0.03, z, 0.004)
}

interface WindowStyle {
  arch?: boolean
  shutters?: boolean
  flowers?: boolean
  bars?: number
}

export function windowAt(kit: Kit, look: Look, x: number, y: number, w: number, h: number, style: WindowStyle = {}): void {
  const shape = style.arch ? archShape : boxShape
  kit.paint({ color: look.trim })
  plate(kit, shape(w + 0.13, y - 0.06, y + h + 0.07, x), -0.02, 0.045)
  pane(kit, look, shape(w, y, y + h, x), 0.052)
  kit.paint({ color: look.trim })
  const bars = style.bars ?? 1
  for (let i = 1; i <= bars; i++) {
    kit.box(x - w / 2 + (w * i) / (bars + 1), y, 0.055, 0.03, h - (style.arch ? w * 0.12 : 0), 0.02, 0.004)
  }
  kit.box(x, y + h * 0.55, 0.055, w, 0.03, 0.02, 0.004)
  kit.box(x, y - 0.1, 0.05, w + 0.2, 0.06, 0.14, 0.02)
  if (style.shutters) {
    kit.paint({ color: look.accent })
    for (const side of [-1, 1]) kit.box(x + side * (w * 0.75 + 0.09), y - 0.02, 0.03, w * 0.5, h + 0.04, 0.05, 0.015)
  }
  if (style.flowers && look.alive) {
    kit.paint({ color: darkWood }).box(x, y - 0.17, 0.13, w + 0.06, 0.11, 0.14, 0.02)
    for (let i = -1; i <= 1; i++) {
      kit.paint({ color: leaf, sway: 0.1 }).box(x + i * w * 0.32, y - 0.09, 0.14, w * 0.3, 0.1, 0.13, 0.04)
      kit.paint({ color: look.roll() < 0.5 ? '#f3879a' : '#ffe9d0', sway: 0.1 }).box(x + i * w * 0.32 + 0.02, y, 0.16, 0.08, 0.06, 0.08, 0.025)
    }
  }
}

export function doorAt(kit: Kit, look: Look, x: number, w = 0.62, h = 0.98): void {
  kit.paint({ color: look.trim })
  plate(kit, archShape(w + 0.2, 0, h + 0.12, x), -0.02, 0.07)
  kit.paint({ color: look.door })
  plate(kit, archShape(w, 0.02, h, x), 0, 0.1)
  pane(kit, look, archShape(w * 0.55, h * 0.52, h * 0.88, x), 0.112)
  kit.paint({ color: brass }).box(x + w * 0.3, h * 0.4, 0.12, 0.05, 0.08, 0.05, 0.02)
  kit.paint({ color: stone }).box(x, -0.12, 0.22, w + 0.42, 0.13, 0.5, 0.03).box(x, -0.14, 0.42, w + 0.7, 0.08, 0.6, 0.03)
}

/** A lamp on the wall, lit when somebody works here. */
export function wallLamp(kit: Kit, look: Look, x: number, y: number): void {
  kit.paint({ color: iron }).pole([x, y, 0], [x, y + 0.04, 0.17], 0.02, 4).box(x, y + 0.02, 0.18, 0.15, 0.04, 0.15, 0.02)
  kit.paint({ color: '#ffe2a8', glass: look.alive ? 0.2 : 'dead' }).box(x, y - 0.15, 0.18, 0.11, 0.17, 0.11, 0.03)
}

/** Striped cloth over a shop window. */
export function awning(kit: Kit, look: Look, x: number, y: number, w: number, depth = 0.5): void {
  const stripes = Math.max(3, Math.round(w / 0.2))
  for (let i = 0; i < stripes; i++) {
    const [a, b] = [x - w / 2 + (w * i) / stripes, x - w / 2 + (w * (i + 1)) / stripes]
    kit.paint({ color: i % 2 ? look.trim : look.accent })
    kit.quad([a, y - 0.24, depth], [b, y - 0.24, depth], [b, y, 0.02], [a, y, 0.02])
    kit.quad([a, y - 0.35, depth + 0.01], [b, y - 0.35, depth + 0.01], [b, y - 0.24, depth], [a, y - 0.24, depth])
    kit.tri([a, y - 0.35, depth + 0.01], [(a + b) / 2, y - 0.42, depth + 0.01], [b, y - 0.35, depth + 0.01])
  }
}

export function balcony(kit: Kit, look: Look, x: number, y: number, w: number): void {
  kit.paint({ color: look.trim }).box(x, y - 0.08, 0.2, w, 0.08, 0.46, 0.025)
  kit.paint({ color: iron })
  const posts = Math.max(3, Math.round(w / 0.16))
  for (let i = 0; i <= posts; i++) {
    const px = x - w / 2 + 0.03 + ((w - 0.06) * i) / posts
    kit.pole([px, y, 0.4], [px, y + 0.38, 0.4], 0.013, 3)
  }
  kit.box(x, y + 0.37, 0.4, w, 0.035, 0.05, 0.012)
  for (const side of [-1, 1]) kit.box(x + side * (w / 2 - 0.02), y + 0.37, 0.2, 0.04, 0.035, 0.4, 0.012)
}

/** Walls of one floor with a moulding on top. */
export function shell(kit: Kit, storey: Storey, color: string, band: string): void {
  const { points, round, y, h } = storey
  kit.paint({ color })
  if (round) {
    const [foot, head] = round
    const at = (t: number) => foot + (head - foot) * t
    kit.lathe(0, 0, [[foot, y], [at(0.25), y + h * 0.25], [at(0.8), y + h * 0.8], [head, y + h]], 28, [0.72, 1, 1, 0.7])
    kit.paint({ color: band })
    kit.lathe(0, 0, [[head, y + h - 0.1], [head + 0.08, y + h - 0.07], [head + 0.08, y + h - 0.01], [head - 0.02, y + h + 0.02], [0, y + h + 0.02]], 28)
  } else {
    kit.prism(points, y, y + h, 0.045, [0.74, 0.68])
    kit.paint({ color: band }).prism(grow(points, 0.07), y + h - 0.1, y + h + 0.02, 0.03)
  }
}

/** A roof in overlapping rows of tiles, from one outline up to a smaller one. */
export function tiled(kit: Kit, color: string, from: P2[], to: P2[], y: number, h: number, rows: number, curve = 1): void {
  const level = (t: number) => from.map(([x, z], i): P2 => [x + (to[i]![0] - x) * t, z + (to[i]![1] - z) * t])
  for (let r = 0; r < rows; r++) {
    const [t0, t1] = [r / rows, (r + 1) / rows]
    const low = grow(level(t0), 0.045)
    const high = level(t1)
    const [y0, y1] = [y + h * t0 ** curve - 0.02, y + h * t1 ** curve]
    kit.paint({ color: shingle(color, r) })
    low.forEach((a, i) => {
      const next = (i + 1) % low.length
      const [b, c, d] = [low[next]!, high[next]!, high[i]!]
      kit.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y1, c[1]], [d[0], y1, d[1]], [1, 1, 0.72, 0.72])
      kit.quad([a[0], y0 - 0.05, a[1]], [b[0], y0 - 0.05, b[1]], [b[0], y0, b[1]], [a[0], y0, a[1]])
    })
  }
}

export const shingle = (color: string, row: number) => mix(color, row % 2 ? '#2a1a40' : '#ffd9a8', 0.07)

/** Gives back where the smoke leaves it. */
export function chimney(kit: Kit, look: Look, x: number, y: number, z: number, h: number, w = 0.32): P3 {
  kit.paint({ color: mix(look.roof, '#c9826a', 0.4) }).box(x, y, z, w, h, w, 0.03)
  kit.paint({ color: look.stone }).box(x, y + h - 0.02, z, w + 0.1, 0.09, w + 0.1, 0.03)
  kit.paint({ color: darkWood, ao: 0.3 }).box(x, y + h + 0.05, z, w * 0.5, 0.06, w * 0.5, 0.01)
  return [x, y + h + 0.1, z]
}
