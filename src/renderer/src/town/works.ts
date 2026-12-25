import { dice, grow, type Kit, mix, outward, type P2, type P3, rect, ring } from './kit'
import { colors, type Look, type Storey } from './parts'

const { wood, darkWood, iron, stone, trim, leaf } = colors
const raw = '#dcab6b'
/** Only what happens now is this yellow. */
const now = '#ffd23f'

const between = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** Walks along an outline: `u` from 0 to 1 is once around. */
function around(points: P2[], u: number): { at: P2; out: P2 } {
  const lengths = points.map((p, i) => Math.hypot(points[(i + 1) % points.length]![0] - p[0], points[(i + 1) % points.length]![1] - p[1]))
  let left = (((u % 1) + 1) % 1) * lengths.reduce((a, b) => a + b, 0)
  let i = 0
  while (left > lengths[i]! && i < points.length - 1) left -= lengths[i++]!
  const [a, b] = [points[i]!, points[(i + 1) % points.length]!]
  return { at: between(a, b, left / lengths[i]!), out: outward(a, b) }
}

/** The lowest ladder stands beside the name, not in front of it. */
export const ladderAt = ({ points }: Storey) => Math.min(1.72, Math.max(...points.map(([x]) => x)) + 0.32)

/** The floors still to come: a wooden frame in their shape, with scaffolding, planks and tarps around it. */
export function drawOpenFloors(kit: Kit, storeys: Storey[], rafters: [P3, P3][], look: Look, seed: number): void {
  const roll = dice(seed * 31 + 7)
  storeys.forEach((storey, level) => {
    const { points, y, h } = storey
    const inside = grow(points, -0.12)
    kit.paint({ color: raw })
    const step = points.length > 10 ? 2 : 1
    const corners = inside.filter((_, i) => i % step === 0)
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length]!
      const studs = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.85))
      for (let k = 0; k < studs; k++) {
        const [x, z] = between(a, b, k / studs)
        kit.beam([x, y, z], [x, y + h, z], k ? 0.06 : 0.1)
      }
      kit.beam([a[0], y + h - 0.04, a[1]], [b[0], y + h - 0.04, b[1]], 0.09)
      const [bx, bz] = between(a, b, 0.45)
      if (level % 2 === 0 && i % 2 === 0) kit.beam([a[0], y + 0.05, a[1]], [bx, y + h - 0.05, bz], 0.05)
    })
    kit.paint({ color: mix(raw, darkWood, 0.18), ao: 0.8 }).prism(grow(points, -0.16), y - 0.02, y + 0.05, 0.02)

    // The first open floor already has some bricks laid.
    if (level === 0) {
      kit.paint({ color: mix(look.wall, '#fff2dc', 0.12) })
      points.forEach((a, i) => {
        const b = points[(i + 1) % points.length]!
        const parts = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.42))
        for (let k = 0; k < parts; k++) {
          const middle = between(a, b, (k + 0.5) / parts)
          const n = outward(a, b)
          const height = 0.12 * (1 + Math.floor(roll() * 4.4))
          const width = Math.hypot(b[0] - a[0], b[1] - a[1]) / parts
          kit.at(middle[0] - n[0] * 0.07, y, middle[1] - n[1] * 0.07, Math.atan2(n[0], n[1]), () => kit.box(0, 0, 0, width, height, 0.14, 0.02))
        }
      })
    }
  })

  const last = storeys.at(-1)!
  kit.paint({ color: mix(raw, trim, 0.2) })
  for (const [a, b] of rafters) kit.beam(a, b, 0.07)

  storeys.forEach((storey, level) => {
    const { y, h } = storey
    const outline = storey.points.length > 8 ? ring(Math.max(...storey.points.map(([x]) => x)) / Math.cos(Math.PI / 8), 8, Math.PI / 8) : storey.points
    const near = grow(outline, 0.1)
    const far = grow(outline, 0.5)
    outline.forEach((_, i) => {
      const next = (i + 1) % outline.length
      const n = outward(far[i]!, far[next]!)
      if (n[1] < -0.4) return
      const [a, b] = [far[i]!, far[next]!]
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      const bays = Math.max(1, Math.round(length / 1.25))
      const from = level === 0 ? y - 0.9 : y
      for (let k = 0; k <= bays; k++) {
        const [x, z] = between(a, b, k / bays)
        kit.paint({ color: wood }).pole([x, from, z], [x, y + h + (storey === last ? 0.5 : 0), z], 0.034, 5)
        const [ix, iz] = between(near[i]!, near[next]!, k / bays)
        kit.pole([x, y + 0.02, z], [ix, y + 0.02, iz], 0.026, 4)
      }
      for (const up of [0.42, h]) {
        kit.paint({ color: wood }).pole([a[0], y + up, a[1]], [b[0], y + up, b[1]], 0.026, 4)
      }
      const k = Math.floor(roll() * bays)
      const [p, q] = [between(a, b, k / bays), between(a, b, (k + 1) / bays)]
      if (roll() < 0.6) kit.pole([p[0], y, p[1]], [q[0], y + h, q[1]], 0.022, 4)
      // Planks to walk on.
      const middle = between(between(near[i]!, near[next]!, 0.5), between(a, b, 0.5), 0.5)
      kit.at(middle[0], y + 0.04, middle[1], Math.atan2(n[0], n[1]), () => {
        for (const side of [-0.1, 0.1]) {
          kit.paint({ color: mix(wood, side > 0 ? '#ffe0b0' : darkWood, 0.22) }).box((roll() - 0.5) * 0.12, 0, side, length - 0.02, 0.045, 0.185, 0.01)
        }
      })
      if (roll() < 0.34 && length > 1) {
        const cloth = roll() < 0.5 ? mix(look.wall, trim, 0.4) : roll() < 0.6 ? '#ead9b8' : '#7fa3a8'
        const width = 0.38 + roll() * 0.3
        const start = roll() * (1 - width)
        const drop = h * (0.8 + roll() * 0.35)
        const seedling = roll() * 9
        kit.paint({ color: cloth })
        kit.cloth(8, 4, (u, v) => {
          const [x, z] = between(a, b, start + u * width)
          const sag = Math.sin(u * Math.PI * 4 + seedling) * 0.075 * (0.3 + v)
          return [x + n[0] * (0.05 + sag), y + h - v * drop - Math.sin(u * Math.PI) * 0.05 * (1 - v), z + n[1] * (0.05 + sag)]
        }, (_, v) => v * 0.35)
      }
    })
    // A ladder on every second floor, on the other side each time.
    const front = Math.max(...far.map(([, z]) => z)) + 0.2
    const x = level === 0 ? ladderAt(storey) : (level % 2 ? 1 : -1) * 0.55
    kit.paint({ color: mix(wood, darkWood, 0.4) })
    const foot = level === 0 ? y - 0.9 : y
    for (const side of [-0.12, 0.12]) kit.pole([x + side, foot, front + 0.14], [x + side, y + h * 0.35, front], 0.02, 4)
    for (let r = 1; r < 7; r++) {
      const t = r / 7
      kit.pole([x - 0.12, foot + (y + h * 0.35 - foot) * t, front + 0.14 * (1 - t)], [x + 0.12, foot + (y + h * 0.35 - foot) * t, front + 0.14 * (1 - t)], 0.014, 3)
    }
  })
}

/** What lies around while there is work left: planks, bricks, a barrow of sand. */
export function drawYard(kit: Kit, seed: number, front: number): void {
  const roll = dice(seed * 53 + 3)
  kit.at(-1.75, 0, front + 0.72, 0.25 + roll() * 0.3, () => {
    for (let i = 0; i < 6; i++) kit.paint({ color: mix(raw, darkWood, roll() * 0.3) }).box((roll() - 0.5) * 0.12, Math.floor(i / 3) * 0.07, ((i % 3) - 1) * 0.17, 1.1, 0.06, 0.15, 0.012)
  })
  kit.at(1.95, 0, front + 0.45, -0.3 - roll() * 0.4, () => {
    for (let i = 0; i < 12; i++) kit.paint({ color: mix('#c0654a', '#8f4038', roll() * 0.5) }).box(((i % 3) - 1) * 0.23, Math.floor(i / 6) * 0.115, (Math.floor(i / 3) % 2) * 0.13, 0.21, 0.105, 0.12, 0.014)
    kit.paint({ color: '#c0654a' }).box(0.05, 0.23, 0.05, 0.21, 0.105, 0.12, 0.014)
  })
}

/** A tower crane. The part that turns is drawn on its own by `drawJib`. */
export function drawMast(kit: Kit, height: number): void {
  kit.paint({ color: stone }).box(0, -0.1, 0, 0.9, 0.26, 0.9, 0.06)
  kit.paint({ color: now })
  const half = 0.16
  const corners = rect(half * 2, half * 2)
  for (const [x, z] of corners) kit.beam([x, 0.1, z], [x, height, z], 0.05)
  const steps = Math.round(height / 0.42)
  for (let i = 0; i < steps; i++) {
    const [y0, y1] = [0.1 + ((height - 0.1) * i) / steps, 0.1 + ((height - 0.1) * (i + 1)) / steps]
    corners.forEach(([x, z], c) => {
      const [nx, nz] = corners[(c + 1) % 4]!
      kit.beam(i % 2 ? [x, y0, z] : [nx, y0, nz], i % 2 ? [nx, y1, nz] : [x, y1, z], 0.022)
      kit.beam([x, y1, z], [nx, y1, nz], 0.022)
    })
  }
}

export function drawJib(kit: Kit, reach: number, drop: number): void {
  kit.paint({ color: '#e27c49' }).box(0, 0, 0, 0.5, 0.12, 0.5, 0.03)
  kit.paint({ color: trim }).box(0.24, 0.1, 0.26, 0.36, 0.42, 0.36, 0.05)
  kit.paint({ color: colors.glass, glass: 0.1 }).box(0.24, 0.24, 0.42, 0.26, 0.2, 0.06, 0.01)
  kit.paint({ color: now })
  const top: P3 = [0, 1.25, 0]
  for (const [x, z] of rect(0.24, 0.24)) kit.beam([x, 0.1, z], [0, 1.25, 0], 0.035)
  const arm = (from: number, to: number) => {
    const parts = Math.round(Math.abs(to - from) / 0.34)
    for (const z of [-0.12, 0.12]) kit.beam([from, 0.42, z], [to, 0.42, z], 0.04)
    kit.beam([from, 0.68, 0], [to, 0.6, 0], 0.035)
    for (let i = 0; i < parts; i++) {
      const [a, b] = [from + ((to - from) * i) / parts, from + ((to - from) * (i + 0.5)) / parts]
      const c = from + ((to - from) * (i + 1)) / parts
      for (const z of [-0.12, 0.12]) kit.beam([a, 0.42, z], [b, 0.65, 0], 0.018).beam([b, 0.65, 0], [c, 0.42, z], 0.018)
    }
  }
  arm(0.15, reach)
  arm(-0.15, -1.5)
  kit.paint({ color: '#8d8798' }).box(-1.3, 0.05, 0, 0.42, 0.5, 0.34, 0.05)
  kit.paint({ color: iron }).pole(top, [reach * 0.7, 0.62, 0], 0.014, 3).pole(top, [-1.4, 0.62, 0], 0.014, 3)
  // The trolley with its rope and a load of beams.
  const x = reach * 0.66
  kit.box(x, 0.3, 0, 0.3, 0.1, 0.32, 0.03)
  const load = 0.3 - drop
  for (const side of [-0.06, 0.06]) kit.pole([x + side, 0.32, 0], [x + side, load + 0.42, 0], 0.01, 3)
  kit.paint({ color: '#e27c49' }).box(x, load + 0.3, 0, 0.16, 0.16, 0.1, 0.04)
  kit.paint({ color: iron })
  for (const side of [-0.4, 0.4]) kit.pole([x, load + 0.32, 0], [x + side, load + 0.1, 0], 0.01, 3)
  for (let i = 0; i < 5; i++) kit.paint({ color: mix(raw, darkWood, i * 0.08) }).box(x, load - 0.08 + (i > 2 ? 0.09 : 0), ((i % 3) - 1) * 0.1 + (i > 2 ? 0.05 : 0), 1.1, 0.085, 0.09, 0.012)
}

/** Late work: a fence of striped boards with tape, and a red lamp that blinks. */
export function drawLate(kit: Kit, front: number, width: number): void {
  const red = '#d8433c'
  const z = front + 1.0
  const striped = (x0: number, x1: number, y: number, h: number, depth: number) => {
    const parts = Math.round((x1 - x0) / 0.17)
    for (let i = 0; i < parts; i++) {
      kit.paint({ color: i % 2 ? '#fff2dc' : red }).box(x0 + ((x1 - x0) * (i + 0.5)) / parts, y, depth, (x1 - x0) / parts, h, 0.05, 0.008)
    }
  }
  for (const x of [-width / 2 + 0.25, width / 2 - 0.25]) {
    kit.at(x, 0, z, x > 0 ? -0.22 : 0.22, () => {
      kit.paint({ color: darkWood })
      for (const side of [-0.42, 0.42]) kit.beam([side, 0, 0.16], [side, 0.55, 0], 0.045).beam([side, 0, -0.16], [side, 0.55, 0], 0.045)
      striped(-0.52, 0.52, 0.36, 0.17, 0.04)
    })
  }
  const parts = 14
  const [a, b] = [-width / 2 + 0.75, width / 2 - 0.75]
  for (let i = 0; i < parts; i++) {
    const [t0, t1] = [i / parts, (i + 1) / parts]
    const sag = (t: number) => 0.47 - Math.sin(t * Math.PI) * 0.14
    kit.paint({ color: i % 2 ? '#fff2dc' : red })
    kit.cloth(1, 1, (u, v) => {
      const t = t0 + (t1 - t0) * u
      return [a + (b - a) * t, sag(t) - v * 0.1, z + 0.04]
    }, () => 0.18)
  }
  const x = width / 2 - 0.2
  kit.paint({ color: iron }).pole([x, 0.5, z], [x, 0.66, z], 0.03, 5).lathe(x, z, [[0.1, 0.64], [0.1, 0.7]], 8)
  kit.paint({ color: '#ff4a3a', shine: 1, pulse: true }).blob(x, 0.79, z, 0.115, 0.13, 0.115, 0)
}

/** A tall flag in front of the house that carries the date. The date itself is printed on top of it. */
export function drawDeadline(kit: Kit, x: number, z: number, soon: boolean): void {
  kit.paint({ color: darkWood }).pole([x - 0.36, -0.1, z], [x - 0.36, 2.62, z], 0.035, 6).pole([x - 0.42, 2.5, z], [x + 0.4, 2.5, z], 0.022, 5)
  kit.paint({ color: soon ? '#e2574c' : trim }).blob(x - 0.36, 2.66, z, 0.07)
  kit.paint({ color: stone }).box(x - 0.36, -0.05, z, 0.34, 0.14, 0.34, 0.04)
}

/** Ivy climbs from the ground. `amount` 0 to 1 says how much of the walls it has taken. */
export function drawIvy(kit: Kit, storeys: Storey[], amount: number, seed: number): void {
  const roll = dice(seed * 71 + 5)
  const top = storeys.at(-1)!.y + storeys.at(-1)!.h
  const greens = ['#4d6f42', '#5f8147', '#3c5a43', '#7b9150']
  const vines = Math.round(9 + amount * 26)
  for (let v = 0; v < vines; v++) {
    let u = roll()
    const reach = top * Math.min(1.05, amount * (0.45 + roll() * 0.95) + 0.12)
    const start = roll() < 0.25 ? top * roll() * 0.4 : 0
    let drift = (roll() - 0.5) * 0.02
    for (let y = start; y < reach; y += 0.055) {
      drift = drift * 0.9 + (roll() - 0.5) * 0.006
      u += drift * 0.25
      const storey = storeys.find((s) => y < s.y + s.h) ?? storeys.at(-1)!
      const { at, out } = around(storey.points, u)
      if (out[1] < -0.5) continue
      const thick = (1 - (y - start) / (reach - start)) * 0.24 + 0.05
      const leaves = roll() < 0.35 ? 3 : 2
      for (let k = 0; k < leaves; k++) {
        const size = 0.075 + roll() * 0.075
        const side = (roll() - 0.5) * thick * 2.4
        const [x, z] = [at[0] - out[1] * side + out[0] * (0.05 + roll() * 0.07), at[1] + out[0] * side + out[1] * (0.05 + roll() * 0.07)]
        kit.paint({ color: greens[Math.floor(roll() * 4)]!, ao: 0.72 + roll() * 0.28, sway: 0.08 })
        kit.at(x, y + (roll() - 0.5) * 0.06, z, Math.atan2(out[0], out[1]) + (roll() - 0.5) * 0.9, () => {
          const lean = 0.03 + roll() * 0.06
          kit.quad([0, -size, lean], [size * 0.8, 0, 0.02], [0, size * 0.8, 0], [-size * 0.8, 0, 0.02])
        })
      }
    }
  }
  // The yard goes wild too.
  const foot = grow(storeys[0]!.points, 0.35)
  for (let i = 0; i < 26 + amount * 50; i++) {
    const { at, out } = around(foot, roll())
    if (out[1] < -0.5) continue
    const far = roll() * 0.7
    tuft(kit, at[0] + out[0] * far, 0, at[1] + out[1] * far, 0.2 + roll() * 0.3 * (0.5 + amount), roll, '#6d8a4a')
  }
}

export function tuft(kit: Kit, x: number, y: number, z: number, h: number, roll: () => number, color: string): void {
  kit.paint({ color: mix(color, roll() < 0.5 ? '#c2b765' : '#3c5a43', roll() * 0.4), sway: 0.25 })
  for (let i = 0; i < 4; i++) {
    const a = roll() * Math.PI * 2
    const lean = h * (0.2 + roll() * 0.4)
    const [dx, dz] = [Math.sin(a), Math.cos(a)]
    kit.cloth(1, 1, (u, v) => [x + (u - 0.5) * 0.07 * (1.1 - v) * dz + dx * lean * v, y + h * v, z - (u - 0.5) * 0.07 * (1.1 - v) * dx + dz * lean * v])
  }
}

/** A paused project waits under a big dust cover, tied down with rope. */
export function drawCover(kit: Kit, storeys: Storey[], color: string): void {
  const top = storeys.at(-1)!.y + storeys.at(-1)!.h
  const cover = mix('#cbbfa6', color, 0.24)
  const hem = 0.5
  const outline = (y: number) => (storeys.find((s) => y < s.y + s.h) ?? storeys.at(-1)!).points
  const columns = 64
  kit.paint({ color: cover })
  const point = (u: number, v: number, lift = 0): P3 => {
    const fall = Math.max(0, (v - 0.28) / 0.72)
    const y = v < 0.28 ? top + 0.5 - (v / 0.28) ** 2 * 0.42 : top + 0.08 - (top + 0.08 - hem) * fall
    // The cover hangs from the widest floor above, it never follows a setback inwards.
    const { at, out } = around(outline(Math.max(0, y - 0.3)), u)
    const folds = Math.sin(u * Math.PI * 2 * 13) * 0.6 + Math.sin(u * Math.PI * 2 * 7 + 1.3) * 0.4
    const off = 0.12 + lift + fall * 0.3 + folds * (0.02 + fall * 0.13)
    const pull = v < 0.28 ? Math.max(0.004, v / 0.28) : 1
    return [(at[0] + out[0] * off) * pull, y + (v === 1 ? folds * 0.08 : 0), (at[1] + out[1] * off) * pull]
  }
  kit.cloth(columns, 14, (u, v) => point(u, v))
  kit.paint({ color: '#8a5a3c' })
  for (const v of [0.45, 0.72]) {
    for (let i = 0; i < 40; i++) kit.pole(point(i / 40, v, 0.03), point((i + 1) / 40, v, 0.03), 0.03, 4)
  }
}

/** Finished: hedges, flowers, a bench and a flag on the roof. */
export function drawGarden(kit: Kit, front: number, half: number, seed: number): void {
  const roll = dice(seed * 41 + 9)
  for (const side of [-1, 1]) {
    kit.paint({ color: leaf }).box(side * (half * 0.55 + 0.42), 0, front + 1.05, half - 0.55, 0.3, 0.26, 0.1)
    kit.box(side * (half + 0.55), 0, front + 0.1, 0.26, 0.3, 1.9, 0.1)
    for (let i = 0; i < 9; i++) {
      const [x, z] = [side * (0.65 + roll() * (half - 0.4)), front + 0.42 + roll() * 0.42]
      kit.paint({ color: leaf, sway: 0.1 }).box(x, 0, z, 0.15, 0.13, 0.15, 0.05)
      kit.paint({ color: ['#f3879a', '#fff0da', '#f0a24f', '#b79be0'][Math.floor(roll() * 4)]!, sway: 0.2 }).blob(x, 0.18, z, 0.07, 0.06, 0.07, 0)
    }
  }
  kit.at(half + 1.05, 0, front + 0.75, -0.35, () => drawBench(kit))
}

export function drawBench(kit: Kit): void {
  kit.paint({ color: iron })
  for (const x of [-0.42, 0.42]) kit.box(x, 0, 0, 0.06, 0.26, 0.34, 0.02).box(x, 0.2, -0.17, 0.06, 0.38, 0.05, 0.02)
  kit.paint({ color: wood })
  for (const z of [-0.1, 0.02, 0.14]) kit.box(0, 0.26, z, 1.05, 0.04, 0.1, 0.012)
  for (const y of [0.38, 0.5]) kit.box(0, y, -0.15, 1.05, 0.08, 0.035, 0.012)
}

export function drawFlag(kit: Kit, at: P3, color: string): void {
  const [x, y, z] = at
  kit.paint({ color: darkWood }).pole([x, y - 0.3, z], [x, y + 1.35, z], 0.03, 5)
  kit.paint({ color })
  kit.cloth(8, 3, (u, v) => [x + 0.03 + u * 1.05, y + 1.3 - v * 0.6 - u * 0.08, z + Math.sin(u * 5) * 0.09 * u], (u) => u * 0.75)
  kit.paint({ color: colors.brass }).blob(x, y + 1.39, z, 0.06)
}

/** A plot with nothing planned yet: strings between pegs and the first stones. */
export function drawPegs(kit: Kit, w: number, d: number): void {
  const corners = rect(w, d)
  corners.forEach(([x, z], i) => {
    const [nx, nz] = corners[(i + 1) % 4]!
    kit.paint({ color: darkWood }).beam([x, -0.1, z], [x, 0.42, z], 0.07)
    kit.paint({ color: '#fff2dc' }).pole([x, 0.32, z], [nx, 0.32, nz], 0.012, 3)
  })
  kit.paint({ color: '#a47a55' }).prism(rect(w - 0.4, d - 0.4), -0.05, 0.05, 0.03)
}
