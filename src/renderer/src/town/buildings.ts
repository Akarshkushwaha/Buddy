import { grow, type Kit, mix, type P2, type P3, rect, ring } from './kit'
import {
  aroundWall, awning, balcony, boxShape, chimney, colors, discShape, doorAt, type Flat, type Look, onWalls, plate, shell, shingle,
  spread, type Storey, tiled, wallLamp, windowAt,
} from './parts'

const { wood, darkWood, iron, glass, brass } = colors

/** What the rest of the town hangs on a finished building. */
export interface Features {
  top: number
  /** Where smoke comes out. */
  chimney: P3
  /** Where the sails of the windmill turn. */
  sails?: P3
  /** The lamp of the lighthouse. */
  beacon?: P3
}

export interface Kind {
  storeys(floors: number): Storey[]
  ground(kit: Kit, storey: Storey, look: Look): void
  floor(kit: Kit, storey: Storey, look: Look, level: number): void
  roof(kit: Kit, y: number, last: Storey, look: Look): Features
  /** The beams of the roof to come. */
  rafters(y: number, last: Storey): [P3, P3][]
  /** Where the sign hangs, in front of the ground floor. */
  sign: { y: number; z: number }
}

const GROUND = 1.35
const FLOOR = 0.98

type Outline = Pick<Storey, 'points' | 'round'>

const rise = (base: Outline, above: (level: number) => Outline, floors: number): Storey[] => [
  { ...base, y: 0, h: GROUND },
  ...Array.from({ length: floors }, (_, i) => ({ ...above(i + 1), y: GROUND + i * FLOOR, h: FLOOR })),
]

const hipLines = (from: P2[], to: P2[], y: number, h: number): [P3, P3][] =>
  from.flatMap(([x, z], i): [P3, P3][] => {
    const next = (i + 1) % from.length
    const [tx, tz] = to[i]!
    return [
      [[x, y, z], [tx, y + h, tz]],
      [[tx, y + h, tz], [to[next]![0], y + h, to[next]![1]]],
      [[(x + from[next]![0]) / 2, y, (z + from[next]![1]) / 2], [(tx + to[next]![0]) / 2, y + h, (tz + to[next]![1]) / 2]],
    ]
  })

/** A tower that gets slimmer in steps, with a clock and a pointed roof. */
const tower: Kind = {
  sign: { y: 1.2, z: 1.78 },
  storeys: (floors) =>
    rise(
      { points: rect(3.3, 3.1) },
      (level) => {
        const inset = Math.floor(((level - 1) / Math.max(1, floors)) * 3) * 0.3
        return { points: rect(3.1 - inset * 2, 2.9 - inset * 2) }
      },
      floors,
    ),
  ground(kit, storey, look) {
    shell(kit, storey, look.stone, look.trim)
    onWalls(kit, storey, (length, n) => {
      const front = n[1] > 0.5
      if (front) doorAt(kit, look, 0, 0.7, 0.9)
      for (const x of front ? [-1.1, 1.1] : spread(length, 1)) windowAt(kit, look, x, 0.34, 0.46, 0.6, { arch: true })
      kit.paint({ color: look.stone })
      for (const side of [-1, 1]) kit.box(side * (length / 2 - 0.02), -0.1, 0, 0.34, 1.42, 0.22, 0.05)
    })
  },
  floor(kit, storey, look, level) {
    shell(kit, storey, look.wall, look.trim)
    onWalls(kit, storey, (length, _n, wall) => {
      for (const x of spread(length, 0.78)) windowAt(kit, look, x, 0.24, 0.36, 0.54, { arch: level % 3 === 0, flowers: (level + wall) % 3 === 0 })
    })
  },
  roof(kit, y, last, look) {
    const w = last.points[2]![0] * 2 - 0.35
    kit.paint({ color: look.wall }).prism(rect(w, w), y, y + 1.15, 0.05, [0.7, 0.8])
    kit.paint({ color: look.trim }).prism(rect(w + 0.2, w + 0.2), y + 1.1, y + 1.24, 0.04)
    const face = Math.min(0.44, w * 0.32)
    for (const turn of [0, Math.PI / 2, -Math.PI / 2]) {
      kit.at(0, y + 0.6, 0, turn, () => {
        kit.paint({ color: look.trim })
        plate(kit, discShape(face + 0.07), w / 2 - 0.02, w / 2 + 0.05)
        kit.paint({ color: '#fff6df', shine: look.alive ? 0.25 : 0 })
        plate(kit, discShape(face), w / 2, w / 2 + 0.065)
        kit.paint({ color: iron })
        for (const [x, dy] of [[0, 0.8], [0.8, 0], [0, -0.8], [-0.8, 0]] as const) {
          kit.box(x * face, dy * face - 0.02, w / 2 + 0.07, 0.04, 0.04, 0.02, 0.005)
        }
        plate(kit, [[-0.02, face * 0.72], [-0.02, -0.03], [0.02, -0.03], [0.02, face * 0.72]], w / 2 + 0.06, w / 2 + 0.085, 0.004)
        plate(kit, [[0, 0.02], [0, -0.02], [face * 0.5, -0.12], [face * 0.5, -0.08]], w / 2 + 0.06, w / 2 + 0.085, 0.004)
      })
    }
    tiled(kit, look.roof, rect(w + 0.3, w + 0.3), rect(0.08, 0.08), y + 1.24, 1.9, 7, 1.15)
    kit.paint({ color: brass }).pole([0, y + 3.05, 0], [0, y + 3.6, 0], 0.025).blob(0, y + 3.3, 0, 0.09)
    return { top: y + 3.6, chimney: chimney(kit, look, -w / 2 - 0.12, y, -w / 2 + 0.1, 0.8, 0.26) }
  },
  rafters(y, last) {
    const w = last.points[2]![0] * 2 - 0.35
    const base = rect(w, w)
    return [...base.map(([x, z]): [P3, P3] => [[x, y, z], [x, y + 1.15, z]]), ...hipLines(base, rect(0.1, 0.1), y + 1.15, 1.8)]
  },
}

/** A round library: columns below, tall arched windows, a ribbed dome. */
const library: Kind = {
  sign: { y: 1.12, z: 2.1 },
  storeys: (floors) => rise({ points: ring(1.62, 16), round: [1.62, 1.62] }, () => ({ points: ring(1.66, 16), round: [1.66, 1.66] }), floors),
  ground(kit, storey, look) {
    kit.paint({ color: look.stone }).lathe(0, 0, [[2.08, -0.16], [2.08, 0], [1.9, 0], [1.9, 0.09], [0, 0.09]], 28)
    shell(kit, storey, mix(look.wall, look.stone, 0.55), look.trim)
    aroundWall(kit, storey, 5, (i) => (i === 2 ? doorAt(kit, look, 0, 0.66, 0.95) : windowAt(kit, look, 0, 0.35, 0.4, 0.62, { arch: true })))
    kit.paint({ color: look.trim })
    for (let i = 0; i < 12; i++) {
      const a = ((i + 0.5) / 12) * Math.PI * 2
      kit.lathe(Math.sin(a) * 1.88, Math.cos(a) * 1.88, [[0.13, 0.06], [0.13, 0.13], [0.085, 0.17], [0.075, 1.1], [0.14, 1.18], [0.14, 1.26]], 8)
    }
    kit.lathe(0, 0, [[1.98, 1.24], [2.02, 1.28], [2.02, 1.42], [1.6, 1.52]], 28)
  },
  floor(kit, storey, look, level) {
    shell(kit, storey, look.wall, look.trim)
    aroundWall(kit, storey, 7, () => windowAt(kit, look, 0, 0.18, 0.34, 0.62, { arch: true }))
    kit.paint({ color: level % 2 ? look.trim : look.accent })
    aroundWall(kit, storey, 8, () => kit.box(0, 0, 0.02, 0.1, 0.9, 0.09, 0.02))
  },
  roof(kit, y, _last, look) {
    const dome = Array.from({ length: 8 }, (_, i): P2 => {
      const a = (i / 7) * (Math.PI / 2 - 0.2)
      return [Math.cos(a) * 1.62, y + 0.2 + Math.sin(a) * 1.5]
    })
    kit.paint({ color: look.trim }).lathe(0, 0, [[1.78, y], [1.78, y + 0.14], [1.6, y + 0.2]], 28)
    kit.paint({ color: look.roof }).lathe(0, 0, dome, 28)
    kit.paint({ color: mix(look.roof, look.trim, 0.45) })
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      for (let k = 0; k + 1 < dome.length; k++) {
        const [p, q] = [dome[k]!, dome[k + 1]!]
        kit.pole([Math.sin(a) * p[0], p[1], Math.cos(a) * p[0]], [Math.sin(a) * q[0], q[1], Math.cos(a) * q[0]], 0.035, 4)
      }
    }
    const crown = y + 1.66
    kit.paint({ color: look.trim }).lathe(0, 0, [[0.42, crown], [0.42, crown + 0.08], [0.3, crown + 0.1]], 14)
    kit.paint({ color: glass, glass: look.alive ? 0.3 : 'dead' }).lathe(0, 0, [[0.27, crown + 0.08], [0.27, crown + 0.5]], 10)
    kit.paint({ color: look.roof }).lathe(0, 0, [[0.4, crown + 0.48], [0.24, crown + 0.68], [0.03, crown + 0.95]], 14)
    return { top: y + 2.7, chimney: chimney(kit, look, -0.95, y + 0.75, -0.95, 0.75, 0.28) }
  },
  rafters(y) {
    const lines: [P3, P3][] = []
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2
      const at = (t: number): P3 => [Math.sin(a) * Math.cos(t) * 1.6, y + Math.sin(t) * 1.5, Math.cos(a) * Math.cos(t) * 1.6]
      for (let k = 0; k < 4; k++) lines.push([at((k / 4) * 1.45), at(((k + 1) / 4) * 1.45)])
    }
    return lines
  },
}

/** Two narrow canal houses side by side, with stepped gables and a hoist. */
const gables: Kind = {
  sign: { y: 1.18, z: 1.66 },
  storeys: (floors) => rise({ points: rect(3.4, 2.9) }, () => ({ points: rect(3.4, 2.9) }), floors),
  ground(kit, storey, look) {
    shell(kit, storey, look.stone, look.trim)
    onWalls(kit, storey, (length, n) => {
      if (n[1] < 0.5) return void spread(length, 1).forEach((x) => windowAt(kit, look, x, 0.36, 0.42, 0.56))
      doorAt(kit, look, -1.15, 0.56, 0.92)
      doorAt(kit, look, 1.2, 0.5, 0.88)
      windowAt(kit, look, 0.05, 0.26, 1.15, 0.62, { bars: 3 })
      wallLamp(kit, look, -0.72, 0.95)
    })
  },
  floor(kit, { y, h }, look, level) {
    kit.paint({ color: look.wall }).prism(rect(1.74, 2.9, -0.83), y, y + h, 0.045, [0.78, 0.74])
    kit.paint({ color: mix(look.wall, look.trim, 0.52) }).prism(rect(1.66, 2.76, 0.87), y, y + h, 0.045, [0.78, 0.74])
    kit.paint({ color: look.trim }).box(-0.83, y + h - 0.07, 0, 1.8, 0.08, 2.98, 0.025).box(0.87, y + h - 0.07, 0, 1.7, 0.08, 2.84, 0.025)
    kit.at(0, y, 1.45, 0, () => {
      for (const x of [-1.23, -0.43]) windowAt(kit, look, x, 0.24, 0.34, 0.52, { flowers: level % 2 === 0 })
    })
    kit.at(0, y, 1.38, 0, () => {
      if (level % 3 === 2) balcony(kit, look, 0.87, 0.1, 1.2)
      for (const x of [0.5, 1.24]) windowAt(kit, look, x, 0.2, 0.36, 0.56, { arch: true })
    })
    for (const side of [-1, 1]) {
      kit.at(side * 1.7, y, 0, (side * Math.PI) / 2, () => [-0.75, 0.55].forEach((x) => windowAt(kit, look, x, 0.24, 0.34, 0.5)))
    }
  },
  roof(kit, y, _last, look) {
    const house = (x: number, w: number, front: number, h: number, wall: string) => {
      const steps = 4
      const wide = w / 2 / steps
      const right = Array.from({ length: steps }, (_, i): Flat => {
        const top = y + (h * (i + 0.72)) / steps
        const edge = x + w / 2 - wide * i
        return i === steps - 1 ? [[edge, top]] : [[edge, top], [edge - wide, top]]
      }).flat()
      const left = right.toReversed().map(([px, py]): Flat[number] => [2 * x - px, py])
      kit.paint({ color: wall })
      plate(kit, [[x - w / 2, y], [x + w / 2, y], ...right, ...left], front - 0.2, front, 0.03)
      kit.paint({ color: look.trim })
      for (let i = 0; i < steps; i++) {
        for (const side of [-1, 1]) {
          kit.box(x + side * (w / 2 - wide * (i + 0.5)), y + (h * (i + 0.72)) / steps - 0.01, front - 0.1, wide + 0.06, 0.07, 0.3, 0.02)
        }
      }
      const rows = 5
      for (const side of [-1, 1]) {
        for (let r = 0; r < rows; r++) {
          const [t0, t1] = [r / rows, (r + 1) / rows]
          const [x0, x1] = [x + side * ((w / 2 + 0.05) * (1 - t0) + 0.03), x + side * (w / 2 + 0.05) * (1 - t1)]
          const [y0, y1] = [y + h * 0.86 * t0, y + h * 0.86 * t1 + 0.04]
          const [near, far] = [front - 0.15, -1.45]
          kit.paint({ color: shingle(look.roof, r) })
          if (side > 0) kit.quad([x0, y0, near], [x0, y0, far], [x1, y1, far], [x1, y1, near], [1, 1, 0.75, 0.75])
          else kit.quad([x0, y0, far], [x0, y0, near], [x1, y1, near], [x1, y1, far], [1, 1, 0.75, 0.75])
        }
      }
      kit.at(0, y, front, 0, () => windowAt(kit, look, x, h * 0.2, 0.36, 0.44, { arch: true }))
      kit.paint({ color: darkWood }).box(x, y + h * 0.68, front + 0.2, 0.1, 0.1, 0.62, 0.02)
      kit.paint({ color: '#e8d3ab' }).pole([x, y + h * 0.68, front + 0.42], [x, y + h * 0.42, front + 0.42], 0.012, 3)
    }
    house(-0.83, 1.74, 1.47, 1.75, look.wall)
    house(0.87, 1.66, 1.39, 1.5, mix(look.wall, look.trim, 0.52))
    return { top: y + 1.9, chimney: chimney(kit, look, 0.05, y + 0.3, -0.7, 1.5, 0.36) }
  },
  rafters(y) {
    return [-0.83, 0.87].flatMap((x) =>
      [-1.35, 0, 1.35].flatMap((z): [P3, P3][] => [
        [[x - 0.83, y, z], [x, y + 1.55, z]],
        [[x + 0.83, y, z], [x, y + 1.55, z]],
        [[x, y + 1.55, z], [x, y + 1.55, z > 0 ? 0 : z + 1.35]],
      ]),
    )
  },
}

/** A glass house on a low wall, full of plants, under a curved roof. */
const greenhouse: Kind = {
  sign: { y: 1.2, z: 1.66 },
  storeys: (floors) =>
    rise(
      { points: rect(3.6, 2.9) },
      (level) => ({ points: rect(3.6 - Math.floor((level - 1) / 2) * 0.44, 2.9 - Math.floor((level - 1) / 2) * 0.36) }),
      floors,
    ),
  ground(kit, storey, look) {
    kit.paint({ color: look.stone }).prism(rect(3.7, 3), -0.1, 0.36, 0.05)
    glazed(kit, storey, look, 0.36)
    onWalls(kit, storey, (_length, n) => n[1] > 0.5 && doorAt(kit, look, 0, 0.7, 0.92))
  },
  floor(kit, storey, look) {
    glazed(kit, storey, look, 0)
    const [x, z] = storey.points[2]!
    kit.paint({ color: look.foliage, sway: 0.12 })
    for (const side of [-1, 1]) kit.blob(side * (x + 0.02), storey.y + 0.14, z - 0.1, 0.24, 0.2, 0.24, 0.2, look.roll() * 9)
  },
  roof(kit, y, last, look) {
    const [w, d] = [last.points[2]![0], last.points[2]![1]]
    const arc = (r: number): Flat => Array.from({ length: 11 }, (_, i) => [Math.cos((i / 10) * Math.PI) * r, y + Math.sin((i / 10) * Math.PI) * 1.2 * (r / w)])
    kit.paint({ color: mix(glass, '#a8d3b8', 0.4), glass: look.alive ? 0.35 : 'dead' })
    plate(kit, arc(w - 0.05), -d + 0.04, d - 0.04, 0.01)
    kit.paint({ color: look.wall })
    const line = arc(w)
    for (let k = 0; k <= 5; k++) {
      const z = -d + (2 * d * k) / 5
      for (let i = 0; i + 1 < line.length; i++) kit.beam([...line[i]!, z], [...line[i + 1]!, z], k % 5 ? 0.05 : 0.09)
    }
    for (const i of [2, 5, 8]) kit.beam([...line[i]!, -d], [...line[i]!, d], 0.06)
    for (const a of [0.6, 1.1, Math.PI / 2, 2.04, 2.54]) kit.beam([0, y + 0.02, d], [Math.cos(a) * w, y + Math.sin(a) * 1.2, d], 0.04)
    kit.paint({ color: look.trim })
    for (let i = 0; i < 9; i++) kit.box(0, y + 1.2, -d + (2 * d * (i + 0.5)) / 9, 0.05, 0.2, 0.1, 0.02)
    return { top: y + 1.5, chimney: chimney(kit, look, -w - 0.2, 0, -d + 0.4, y + 1.3, 0.3) }
  },
  rafters(y, last) {
    const [w, d] = [last.points[2]![0], last.points[2]![1]]
    return [-d, 0, d].flatMap((z) =>
      Array.from({ length: 8 }, (_, i): [P3, P3] => {
        const at = (k: number): P3 => [Math.cos((k / 8) * Math.PI) * w, y + Math.sin((k / 8) * Math.PI) * 1.2, z]
        return [at(i), at(i + 1)]
      }),
    )
  },
}

function glazed(kit: Kit, storey: Storey, look: Look, from: number): void {
  const { points, y, h } = storey
  kit.paint({ color: mix(glass, '#a8d3b8', 0.4), glass: look.alive ? 0.12 + look.roll() * 0.5 : 'dead', ao: 0.95 })
  kit.prism(grow(points, -0.06), y + from, y + h, 0.02, [0.8, 0.8])
  onWalls(kit, storey, (length) => {
    // Plants press against the glass from inside.
    for (const x of spread(length, 0.62)) {
      const size = 0.16 + look.roll() * 0.14
      kit.paint({ color: mix(look.foliage, look.roll() < 0.5 ? '#3f7a5a' : '#a4b45a', 0.45) })
      kit.blob(x + look.roll() * 0.2, from + size * 0.9, -0.07, size, size * (1 + look.roll()), 0.09, 0.2, look.roll() * 20)
    }
    kit.paint({ color: look.wall })
    const bars = Math.round(length / 0.45)
    for (let i = 0; i <= bars; i++) kit.box((i / bars - 0.5) * (length - 0.04), from, 0, i % bars ? 0.045 : 0.1, h - from, 0.07, 0.012)
    kit.box(0, from + (h - from) * 0.62, 0, length, 0.04, 0.06, 0.012)
  })
  kit.paint({ color: look.trim }).prism(grow(points, 0.06), y + h - 0.09, y + h + 0.02, 0.03)
}

/** A lighthouse in bands, with a keeper's cottage at its foot. */
const lighthouse: Kind = {
  sign: { y: 1.16, z: 1.8 },
  storeys: (floors) => {
    const r = (level: number) => 1.42 - (level / Math.max(3, floors + 1)) * 0.5
    return rise({ points: ring(1.52, 14), round: [1.6, r(0)] }, (level) => ({ points: ring(r(level - 0.5), 14), round: [r(level - 1), r(level)] }), floors)
  },
  ground(kit, storey, look) {
    kit.paint({ color: look.stone }).lathe(0, 0, [[1.95, -0.18], [1.9, 0.02], [1.72, 0.12], [1.5, 0.12]], 24)
    shell(kit, storey, look.trim, look.accent)
    aroundWall(kit, storey, 3, (i) => (i === 1 ? doorAt(kit, look, 0, 0.6, 0.9) : windowAt(kit, look, 0, 0.42, 0.32, 0.46, { arch: true })), 0.3)
    // The keeper's cottage.
    kit.at(1.75, 0, -0.35, 0.12, () => {
      kit.paint({ color: look.trim }).prism(rect(1.5, 1.7), -0.1, 0.95, 0.05, [0.8, 0.75])
      tiled(kit, look.roof, rect(1.75, 1.95), rect(0.5, 1.2), 0.95, 0.7, 4)
      kit.paint({ color: look.roof }).box(0, 1.6, 0, 0.56, 0.08, 1.26, 0.03)
      kit.at(0, 0, 0.85, 0, () => windowAt(kit, look, 0.05, 0.28, 0.5, 0.42, { flowers: true }))
      kit.at(0.75, 0, 0, Math.PI / 2, () => windowAt(kit, look, 0, 0.28, 0.4, 0.42))
    })
  },
  floor(kit, storey, look, level) {
    shell(kit, storey, level % 2 ? look.wall : look.trim, level % 2 ? look.trim : look.accent)
    const turn = ((level * 0.9) % 1.8) - 0.9
    const r = (storey.round![0] + storey.round![1]) / 2
    for (const a of [turn, turn + 1.5, turn - 1.5]) {
      kit.at(Math.sin(a) * r, storey.y, Math.cos(a) * r, a, () => windowAt(kit, look, 0, 0.22, 0.32, 0.5, { arch: true }))
    }
  },
  roof(kit, y, last, look) {
    const r = last.round![1]
    kit.paint({ color: look.trim }).lathe(0, 0, [[r, y], [r + 0.36, y + 0.16], [r + 0.36, y + 0.26], [0, y + 0.26]], 24)
    const rail = ring(r + 0.3, 16)
    kit.paint({ color: iron })
    rail.forEach(([x, z], i) => {
      const [nx, nz] = rail[(i + 1) % rail.length]!
      kit.pole([x, y + 0.24, z], [x, y + 0.62, z], 0.015, 3).pole([x, y + 0.62, z], [nx, y + 0.62, nz], 0.02, 3)
    })
    kit.paint({ color: '#cfe7dd', glass: look.alive ? 0.06 : 'dead' }).lathe(0, 0, [[0.56, y + 0.26], [0.56, y + 1.04]], 12)
    kit.paint({ color: look.accent })
    for (const [x, z] of ring(0.58, 8)) kit.pole([x, y + 0.26, z], [x, y + 1.04, z], 0.025, 4)
    kit.paint({ color: look.roof }).lathe(0, 0, [[0.78, y + 1.0], [0.78, y + 1.08], [0.5, y + 1.38], [0.12, y + 1.62], [0.05, y + 1.85]], 20)
    kit.paint({ color: brass }).blob(0, y + 1.92, 0, 0.09)
    return { top: y + 2, chimney: chimney(kit, look, 1.95, 1.3, -0.75, 0.6, 0.24), beacon: [0, y + 0.66, 0] }
  },
  rafters(y, last) {
    return ring(last.round![1] * 0.8, 6).flatMap(([x, z], i, all): [P3, P3][] => {
      const [nx, nz] = all[(i + 1) % all.length]!
      return [[[x, y, z], [x, y + 1, z]], [[x, y + 1, z], [nx, y + 1, nz]], [[x, y + 1, z], [0, y + 1.7, 0]]]
    })
  },
}

/** A workshop: broad, large windows, a roof like the teeth of a saw. */
const workshop: Kind = {
  sign: { y: 1.24, z: 1.72 },
  storeys: (floors) => rise({ points: rect(4, 3.1) }, () => ({ points: rect(3.9, 3) }), floors),
  ground(kit, storey, look) {
    shell(kit, storey, look.accent, look.trim)
    onWalls(kit, storey, (length, n) => {
      if (n[1] < 0.5) return void spread(length, 1.3).forEach((x) => windowAt(kit, look, x, 0.3, 0.8, 0.68, { bars: 3 }))
      kit.paint({ color: look.trim })
      plate(kit, boxShape(1.42, 0, 1.08, -0.95), -0.02, 0.06)
      kit.paint({ color: look.door })
      for (let i = 0; i < 6; i++) kit.box(-0.95, 0.02 + i * 0.165, 0.06, 1.24, 0.15, 0.06, 0.02)
      windowAt(kit, look, 0.45, 0.32, 0.72, 0.6, { bars: 2 })
      doorAt(kit, look, 1.42, 0.52, 0.9)
      wallLamp(kit, look, -0.05, 1)
    })
  },
  floor(kit, storey, look) {
    shell(kit, storey, look.wall, look.trim)
    onWalls(kit, storey, (length) => {
      for (const x of spread(length, 1.22, 0.2)) windowAt(kit, look, x, 0.2, 0.88, 0.58, { bars: 3 })
    })
  },
  roof(kit, y, _last, look) {
    const w = 1.3
    for (let i = 0; i < 3; i++) {
      const x = -1.95 + i * w
      kit.paint({ color: look.wall })
      plate(kit, [[x, y + 0.12], [x, y], [x + w, y], [x + w, y + 0.95], [x + w - 0.1, y + 0.95]], -1.48, 1.48, 0.03)
      kit.paint({ color: look.roof })
      const [a, b] = [x - 0.04, x + w]
      plate(kit, [[a, y + 0.22], [a, y + 0.12], [b - 0.08, y + 0.95], [b + 0.05, y + 0.95], [b + 0.05, y + 1.05], [b - 0.12, y + 1.05]], -1.56, 1.56, 0.02)
      kit.paint({ color: glass, glass: look.alive ? 0.2 + look.roll() * 0.6 : 'dead' }).box(b + 0.01, y + 0.24, 0, 0.03, 0.62, 2.7, 0.005)
      kit.at(0, y, 1.48, 0, () => windowAt(kit, look, x + w * 0.72, 0.18, 0.3, 0.36))
    }
    return { top: y + 1.2, chimney: chimney(kit, look, 1.3, y, -1.05, 2.2, 0.4) }
  },
  rafters(y) {
    return [-1.4, 0, 1.4].flatMap((z) =>
      [0, 1, 2].flatMap((i): [P3, P3][] => {
        const x = -1.95 + i * 1.3
        return [[[x, y + 0.1, z], [x + 1.3, y + 1, z]], [[x + 1.3, y + 1, z], [x + 1.3, y, z]]]
      }),
    )
  },
}

/** A corner house over an arcade, with balconies and a mansard roof. */
const arcade: Kind = {
  sign: { y: 1.24, z: 1.84 },
  storeys: (floors) => {
    const points: P2[] = [[-1.75, -1.55], [-1.75, 1.55], [0.95, 1.55], [1.75, 0.75], [1.75, -1.55]]
    return rise({ points }, () => ({ points }), floors)
  },
  ground(kit, storey, look) {
    kit.paint({ color: look.stone, ao: 0.7 }).prism(grow(storey.points, -0.42), 0, 1.3, 0.03)
    kit.at(-0.9, 0, 1.13, 0, () => doorAt(kit, look, 0, 0.6, 0.92))
    kit.at(0.35, 0, 1.13, 0, () => windowAt(kit, look, 0, 0.28, 0.7, 0.64, { bars: 2 }))
    kit.at(1.33, 0, -0.5, Math.PI / 2, () => windowAt(kit, look, 0, 0.28, 0.9, 0.64, { bars: 2 }))
    onWalls(kit, storey, (length) => {
      const arches = Math.max(1, Math.round(length / 0.95))
      const w = length / arches
      const r = w / 2 - 0.12
      kit.paint({ color: look.stone })
      for (let i = 0; i <= arches; i++) kit.box((i / arches - 0.5) * length, -0.05, -0.08, 0.24, 0.72, 0.24, 0.04)
      for (let i = 0; i < arches; i++) {
        const x = ((i + 0.5) / arches - 0.5) * length
        const arc = Array.from({ length: 9 }, (_, k): Flat[number] => {
          const a = (k / 8) * Math.PI
          return [x + Math.cos(a) * r, 0.66 + Math.sin(a) * r * 0.85]
        })
        // The wall above the arch, in upright strips.
        for (let k = 0; k < 8; k++) {
          const [p, q] = [arc[k]!, arc[k + 1]!]
          plate(kit, [[q[0], 1.3], q, p, [p[0], 1.3]], -0.2, 0.02, 0.004)
        }
        for (const side of [-1, 1]) plate(kit, boxShape(0.13, 0.62, 1.3, x + side * (w / 2 - 0.06)), -0.2, 0.02, 0.004)
      }
    }, true)
    kit.paint({ color: look.trim }).prism(grow(storey.points, 0.09), 1.26, 1.38, 0.03)
  },
  floor(kit, storey, look, level) {
    shell(kit, storey, look.wall, look.trim)
    onWalls(kit, storey, (length, n, wall) => {
      const corner = n[0] > 0.3 && n[1] > 0.3
      if (corner && level % 2 === 1) balcony(kit, look, 0, 0.1, length * 0.92)
      for (const x of spread(length, 0.86)) {
        windowAt(kit, look, x, 0.22, 0.38, 0.56, { shutters: !corner && level % 2 === 0, flowers: wall === 1 && level % 2 === 1 })
      }
      if (wall === 1 && level === 1) awning(kit, look, 0, 0.98, length * 0.8, 0.42)
    })
  },
  roof(kit, y, last, look) {
    const high = grow(last.points, -0.42)
    tiled(kit, look.roof, grow(last.points, 0.05), high, y + 0.02, 0.95, 4, 0.9)
    kit.paint({ color: look.trim }).prism(grow(high, 0.07), y + 0.95, y + 1.05, 0.03)
    tiled(kit, look.roof, high, high.map(([x, z]): P2 => [x * 0.2, z * 0.2]), y + 1.05, 0.38, 2)
    kit.paint({ color: look.trim }).box(0, y + 1.38, 0, 0.8, 0.08, 0.7, 0.03)
    for (const x of [-1.05, 0.15]) {
      kit.at(x, y + 0.08, 1.42, 0, () => {
        kit.paint({ color: look.trim }).box(0, 0, -0.25, 0.62, 0.66, 0.6, 0.03)
        kit.at(0, 0, 0.05, 0, () => windowAt(kit, look, 0, 0.1, 0.34, 0.42, { arch: true }))
        kit.paint({ color: look.roof })
        plate(kit, [[0, 0.95], [-0.42, 0.62], [0.42, 0.62]], -0.55, 0.14, 0.02)
      })
    }
    // A small turret marks the corner.
    kit.at(1.18, 0, 0.98, 0, () => {
      kit.paint({ color: look.wall }).lathe(0, 0, [[0.5, y - 0.02], [0.5, y + 0.95]], 14, [0.75, 0.9])
      for (const a of [0.1, Math.PI / 4, 1.5]) {
        kit.at(Math.sin(a) * 0.5, y, Math.cos(a) * 0.5, a, () => windowAt(kit, look, 0, 0.25, 0.24, 0.46, { arch: true }))
      }
      kit.paint({ color: look.trim }).lathe(0, 0, [[0.5, y + 0.9], [0.62, y + 0.95], [0.62, y + 1.02]], 14)
      kit.paint({ color: look.roof }).lathe(0, 0, [[0.62, y + 1.02], [0.42, y + 1.35], [0.16, y + 1.75], [0.03, y + 2.2]], 14)
      kit.paint({ color: brass }).blob(0, y + 2.24, 0, 0.07)
    })
    return { top: y + 2.3, chimney: chimney(kit, look, -1.1, y + 0.8, -0.8, 0.95, 0.34) }
  },
  rafters: (y, last) => hipLines(last.points, grow(last.points, -0.42), y, 0.95),
}

/** A windmill with a round gallery. Its sails turn while the project moves. */
const windmill: Kind = {
  sign: { y: 1.18, z: 2.26 },
  storeys: (floors) => {
    const r = (level: number) => 1.72 - (level / Math.max(3, floors + 1)) * 0.62
    const eight = (radius: number) => ring(radius, 8, Math.PI / 8)
    return rise({ points: eight(1.82) }, (level) => ({ points: eight(r(level)) }), floors)
  },
  ground(kit, storey, look) {
    shell(kit, storey, look.stone, look.trim)
    onWalls(kit, storey, (_length, n) => {
      if (n[1] > 0.9) doorAt(kit, look, 0, 0.62, 0.92)
      else windowAt(kit, look, 0, 0.36, 0.4, 0.52, { arch: true })
    })
    kit.paint({ color: wood }).prism(ring(2.2, 8, Math.PI / 8), 1.32, 1.4, 0.03)
    const rail = ring(2.14, 16, Math.PI / 16)
    kit.paint({ color: look.trim })
    rail.forEach(([x, z], i) => {
      const [nx, nz] = rail[(i + 1) % rail.length]!
      kit.pole([x, 1.38, z], [x, 1.76, z], 0.022, 4).pole([x, 1.76, z], [nx, 1.76, nz], 0.02, 4)
    })
  },
  floor(kit, storey, look, level) {
    const { points, y, h } = storey
    kit.paint({ color: look.wall }).prism(points, y, y + h, 0.05, [0.72, 0.72])
    kit.paint({ color: look.trim }).prism(grow(points, 0.05), y + h - 0.08, y + h + 0.01, 0.025)
    onWalls(kit, storey, (_length, n, wall) => {
      const front = n[1] > 0.9
      if (front || (wall + level) % 2 === 0) windowAt(kit, look, 0, 0.24, 0.32, 0.48, { flowers: front && level === 1 })
    })
  },
  roof(kit, y, last, look) {
    const r = Math.hypot(...last.points[0]!)
    kit.paint({ color: look.trim }).lathe(0, 0, [[r + 0.02, y], [r + 0.16, y + 0.06], [r + 0.16, y + 0.16]], 20)
    kit.paint({ color: look.roof }).lathe(0, 0, [[r + 0.12, y + 0.16], [r + 0.06, y + 0.5], [r * 0.82, y + 0.9], [r * 0.45, y + 1.24], [0.02, y + 1.38]], 20)
    kit.paint({ color: darkWood }).pole([0, y + 0.62, 0], [0, y + 0.74, r + 0.6], 0.09, 8)
    return { top: y + 1.5, chimney: chimney(kit, look, -0.5, y + 0.85, -0.6, 0.65, 0.24), sails: [0, y + 0.74, r + 0.62] }
  },
  rafters: (y, last) => last.points.map(([x, z]): [P3, P3] => [[x, y, z], [x * 0.12, y + 1.3, z * 0.12]]),
}

/** One sail wheel, turning around z. */
export function drawSails(kit: Kit, look: Look): void {
  for (let i = 0; i < 4; i++) {
    kit.tilt(0, (i * Math.PI) / 2 + 0.4, () => {
      kit.paint({ color: darkWood }).beam([0, 0, 0], [0, 2.1, 0], 0.07)
      kit.paint({ color: look.trim })
      for (let k = 0; k <= 6; k++) kit.beam([0, 0.5 + k * 0.26, 0.02], [0.46, 0.5 + k * 0.26, 0.02], 0.025)
      kit.beam([0.46, 0.48, 0.02], [0.46, 2.08, 0.02], 0.03)
      kit.cloth(1, 3, (u, v) => [0.03 + u * 0.42, 0.52 + v * 1.54, 0.05 + u * 0.05])
    })
  }
  kit.paint({ color: brass }).blob(0, 0, 0.06, 0.16)
}

const kinds: Kind[] = [windmill, tower, library, gables, greenhouse, lighthouse, workshop, arcade]

/** The same project always gets the same kind of building; neighbours in the list get different ones. */
export const kindOf = (id: number): Kind => kinds[((id % kinds.length) + kinds.length) % kinds.length]!
