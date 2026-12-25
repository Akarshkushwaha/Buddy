import * as THREE from 'three'

export type P2 = [x: number, z: number]
export type P3 = [x: number, y: number, z: number]

export interface Paint {
  color: string
  /** 0 to 1, how open this place is to the sky. */
  ao?: number
  /** Glass: 0 is not glass, 'dead' never lights up, otherwise 0.05 to 1 decides when and how bright it lights up. */
  glass?: number | 'dead'
  /** 0 to 1, how far the wind moves it. */
  sway?: number
  /** 0 to 1, how much it shines by itself, at any hour. */
  shine?: number
  /** Slow blinking, for the lamp of late work. */
  pulse?: boolean
}

const parsed = new Map<string, [number, number, number]>()
function rgb(color: string): [number, number, number] {
  let value = parsed.get(color)
  if (!value) {
    const n = parseInt(color.slice(1), 16)
    value = [n >> 16, (n >> 8) & 255, n & 255]
    parsed.set(color, value)
  }
  return value
}

export function mix(a: string, b: string, t: number): string {
  const [x, y] = [rgb(a), rgb(b)]
  return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, '0')).join('')}`
}

/** Repeatable random numbers from a seed, so a building looks the same every day. */
export function dice(seed: number): () => number {
  let state = Math.imul(seed, 2654435761) >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const rect = (w: number, d: number, x = 0, z = 0): P2[] => [
  [x - w / 2, z - d / 2],
  [x - w / 2, z + d / 2],
  [x + w / 2, z + d / 2],
  [x + w / 2, z - d / 2],
]

export const ring = (r: number, sides = 20, turn = 0): P2[] =>
  Array.from({ length: sides }, (_, i) => {
    const a = turn + (i / sides) * Math.PI * 2
    return [Math.sin(a) * r, Math.cos(a) * r]
  })

export function outward([ax, az]: P2, [bx, bz]: P2): P2 {
  const length = Math.hypot(bx - ax, bz - az) || 1
  return [-(bz - az) / length, (bx - ax) / length]
}

/** Moves every edge of an outline out by `by` (in when negative). */
export function grow(points: P2[], by: number): P2[] {
  const normals = points.map((p, i) => outward(p, points[(i + 1) % points.length]!))
  return points.map(([x, z], i) => {
    const a = normals[(i + points.length - 1) % points.length]!
    const b = normals[i]!
    const k = by / Math.max(0.3, 1 + a[0] * b[0] + a[1] * b[1])
    return [x + (a[0] + b[0]) * k, z + (a[1] + b[1]) * k]
  })
}

const blobShape = new THREE.IcosahedronGeometry(1, 2)
const smallBlobShape = new THREE.IcosahedronGeometry(1, 1)

/** Collects small painted shapes into one geometry, so that a whole building is a single draw call. */
export class Kit {
  private positions: number[] = []
  private normals: number[] = []
  private colors: number[] = []
  private data: number[] = []
  private index: number[] = []
  private matrix = new THREE.Matrix4()
  private stack: THREE.Matrix4[] = []
  private turn = new THREE.Matrix3()
  private ink: number[] = [255, 255, 255, 255]
  private extra: number[] = [0, 0, 0, 0]
  private v = new THREE.Vector3()
  private n = new THREE.Vector3()

  paint({ color, ao = 1, glass = 0, sway = 0, shine = 0, pulse = false }: Paint): this {
    this.ink = [...rgb(color), Math.round(ao * 255)]
    const pane = glass === 'dead' ? 4 : Math.round(glass * 255)
    this.extra = [pane, Math.round(sway * 255), Math.round(shine * 255), pulse ? 255 : 0]
    return this
  }

  private within(matrix: THREE.Matrix4, draw: () => void): this {
    this.stack.push(this.matrix.clone())
    this.matrix.multiply(matrix)
    this.turn.setFromMatrix4(this.matrix)
    draw()
    this.matrix = this.stack.pop()!
    this.turn.setFromMatrix4(this.matrix)
    return this
  }

  /** Runs `draw` with the origin moved to x, y, z and turned around the vertical. */
  at(x: number, y: number, z: number, turn: number, draw: () => void, scale = 1): this {
    const size = new THREE.Vector3(scale, scale, scale)
    return this.within(new THREE.Matrix4().makeRotationY(turn).scale(size).setPosition(x, y, z), draw)
  }

  tilt(x: number, z: number, draw: () => void): this {
    return this.within(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, 0, z)), draw)
  }

  private vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, ao = 1): number {
    const v = this.v.set(x, y, z).applyMatrix4(this.matrix)
    const n = this.n.set(nx, ny, nz).applyMatrix3(this.turn).normalize()
    this.positions.push(v.x, v.y, v.z)
    this.normals.push(n.x * 127, n.y * 127, n.z * 127, 0)
    this.colors.push(this.ink[0]!, this.ink[1]!, this.ink[2]!, this.ink[3]! * ao)
    this.data.push(...this.extra)
    return this.positions.length / 3 - 1
  }

  /** Adds a triangle and turns it so that it faces the way its corners do. */
  private face(a: number, b: number, c: number): void {
    const p = this.positions
    const n = this.normals
    const [ax, ay, az] = [p[a * 3]!, p[a * 3 + 1]!, p[a * 3 + 2]!]
    const [ux, uy, uz] = [p[b * 3]! - ax, p[b * 3 + 1]! - ay, p[b * 3 + 2]! - az]
    const [vx, vy, vz] = [p[c * 3]! - ax, p[c * 3 + 1]! - ay, p[c * 3 + 2]! - az]
    const sum = (i: number) => n[a * 4 + i]! + n[b * 4 + i]! + n[c * 4 + i]!
    const facing = (uy * vz - uz * vy) * sum(0) + (uz * vx - ux * vz) * sum(1) + (ux * vy - uy * vx) * sum(2)
    if (facing >= 0) this.index.push(a, b, c)
    else this.index.push(a, c, b)
  }

  private quadFace(a: number, b: number, c: number, d: number): void {
    this.face(a, b, c)
    this.face(a, c, d)
  }

  /** An upright block over an outline, with soft edges. `ao` darkens the foot and the head of the walls. */
  prism(points: P2[], y0: number, y1: number, bevel = 0.04, ao: [foot: number, head: number] = [1, 1]): this {
    const count = points.length
    const b = Math.min(bevel, (y1 - y0) / 2.2)
    const sides = points.map((p, i) => {
      const q = points[(i + 1) % count]!
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
      const cut = Math.min(b, length / 2.2) / length
      return {
        a: [p[0] + (q[0] - p[0]) * cut, p[1] + (q[1] - p[1]) * cut] as P2,
        b: [q[0] + (p[0] - q[0]) * cut, q[1] + (p[1] - q[1]) * cut] as P2,
        n: outward(p, q),
      }
    })
    const h = y1 - y0
    const rows: [y: number, ao: number][] =
      ao[0] !== 1 || ao[1] !== 1
        ? [[y0 + b, ao[0]], [y0 + h * 0.25, 1], [y1 - h * 0.22, 1], [y1 - b, ao[1]]]
        : [[y0 + b, 1], [y1 - b, 1]]
    const walls = sides.map(({ a, b: e, n }) =>
      rows.map(([y, open]) => [this.vertex(a[0], y, a[1], n[0], 0, n[1], open), this.vertex(e[0], y, e[1], n[0], 0, n[1], open)] as const),
    )
    const inner = grow(points, -b)
    const top = inner.map(([x, z]) => this.vertex(x, y1, z, 0, 1, 0))
    const bottom = inner.map(([x, z]) => this.vertex(x, y0, z, 0, -1, 0, ao[0]))
    const last = rows.length - 1
    for (let i = 0; i < count; i++) {
      const next = (i + 1) % count
      const wall = walls[i]!
      const other = walls[next]!
      for (let r = 0; r < last; r++) {
        this.quadFace(wall[r]![0], wall[r]![1], wall[r + 1]![1], wall[r + 1]![0])
        this.quadFace(wall[r]![1], other[r]![0], other[r + 1]![0], wall[r + 1]![1])
      }
      this.quadFace(wall[last]![0], wall[last]![1], top[next]!, top[i]!)
      this.face(wall[last]![1], other[last]![0], top[next]!)
      this.quadFace(wall[0]![0], wall[0]![1], bottom[next]!, bottom[i]!)
      this.face(wall[0]![1], other[0]![0], bottom[next]!)
    }
    for (const [a, c, d] of THREE.ShapeUtils.triangulateShape(inner.map(([x, z]) => new THREE.Vector2(x, z)), [])) {
      this.face(top[a!]!, top[c!]!, top[d!]!)
    }
    return this
  }

  /** A block with its middle at x, z and its foot at y. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, bevel = 0.03): this {
    return this.prism(rect(w, d, x, z), y, y + h, bevel)
  }

  /** A shape turned on a lathe. The profile goes from the bottom up. */
  lathe(x: number, z: number, profile: [r: number, y: number][], sides = 20, ao?: number[]): this {
    const slopes = profile.slice(1).map(([r, y], i): P2 => {
      const [r0, y0] = profile[i]!
      const length = Math.hypot(r - r0, y - y0) || 1
      return [(y - y0) / length, (r0 - r) / length]
    })
    slopes.forEach((slope, i) => {
      const ends = [i, i + 1].map((k) => {
        const [r, y] = profile[k]!
        const other = slopes[k === i ? i - 1 : i + 1]
        // Neighbours that turn less than about 50 degrees blend into one round surface.
        const smooth = other && slope[0] * other[0] + slope[1] * other[1] > 0.64
        const n: P2 = smooth ? [slope[0] + other[0], slope[1] + other[1]] : slope
        return Array.from({ length: sides + 1 }, (_, s) => {
          const a = (s / sides) * Math.PI * 2
          return this.vertex(x + Math.sin(a) * r, y, z + Math.cos(a) * r, Math.sin(a) * n[0], n[1], Math.cos(a) * n[0], ao?.[k] ?? 1)
        })
      })
      for (let s = 0; s < sides; s++) this.quadFace(ends[0]![s]!, ends[0]![s + 1]!, ends[1]![s + 1]!, ends[1]![s]!)
    })
    return this
  }

  /** A round pole between two points. */
  pole(a: P3, b: P3, r: number, sides = 5): this {
    const along = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize()
    const steep = Math.abs(along.y) > 0.9
    const side = new THREE.Vector3(steep ? 1 : 0, steep ? 0 : 1, 0).cross(along).normalize()
    const up = along.clone().cross(side)
    const rings = [a, b].map((p) =>
      Array.from({ length: sides + 1 }, (_, s) => {
        const t = ((s + 0.5) / sides) * Math.PI * 2
        const n = side.clone().multiplyScalar(Math.cos(t)).addScaledVector(up, Math.sin(t))
        return this.vertex(p[0] + n.x * r, p[1] + n.y * r, p[2] + n.z * r, n.x, n.y, n.z)
      }),
    )
    for (let s = 0; s < sides; s++) this.quadFace(rings[0]![s]!, rings[0]![s + 1]!, rings[1]![s + 1]!, rings[1]![s]!)
    return this
  }

  /** A square beam between two points. */
  beam(a: P3, b: P3, size: number): this {
    return this.pole(a, b, size * 0.7, 4)
  }

  /** A flat face. Its corners go counter-clockwise when you look at it. */
  quad(a: P3, b: P3, c: P3, d: P3, ao: [number, number, number, number] = [1, 1, 1, 1]): this {
    const n = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2])
      .cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]))
      .normalize()
    const [i, j, k, l] = [a, b, c, d].map((p, corner) => this.vertex(p[0], p[1], p[2], n.x, n.y, n.z, ao[corner]))
    this.face(i!, j!, k!)
    if (d !== a) this.face(i!, k!, l!)
    return this
  }

  tri(a: P3, b: P3, c: P3): this {
    return this.quad(a, b, c, a)
  }

  /** Cloth over a grid of points, visible from both sides. `sway` says how far the wind moves each point. */
  cloth(columns: number, rows: number, point: (u: number, v: number) => P3, sway: (u: number, v: number) => number = () => 0): this {
    const grid = Array.from({ length: rows + 1 }, (_, j) => Array.from({ length: columns + 1 }, (_, i) => point(i / columns, j / rows)))
    const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value))
    const at = (i: number, j: number) => new THREE.Vector3(...grid[clamp(j, rows)]![clamp(i, columns)]!)
    for (const side of [1, -1]) {
      const ids = grid.map((row, j) =>
        row.map((p, i) => {
          const n = at(i + 1, j).sub(at(i - 1, j)).cross(at(i, j + 1).sub(at(i, j - 1))).normalize().multiplyScalar(side)
          this.extra[1] = Math.round(sway(i / columns, j / rows) * 255)
          return this.vertex(p[0] + n.x * 0.006, p[1] + n.y * 0.006, p[2] + n.z * 0.006, n.x, n.y, n.z)
        }),
      )
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < columns; i++) this.quadFace(ids[j]![i]!, ids[j]![i + 1]!, ids[j + 1]![i + 1]!, ids[j + 1]![i]!)
      }
    }
    this.extra[1] = 0
    return this
  }

  /** A lump of clay. `lumps` presses dents into it. */
  blob(x: number, y: number, z: number, rx: number, ry = rx, rz = rx, lumps = 0.12, seed = 1, fine = false): this {
    const source = (fine ? blobShape : smallBlobShape).getAttribute('position')
    const seen = new Map<string, number>()
    const ids: number[] = []
    for (let i = 0; i < source.count; i++) {
      const [px, py, pz] = [source.getX(i), source.getY(i), source.getZ(i)]
      const key = `${px.toFixed(3)},${py.toFixed(3)},${pz.toFixed(3)}`
      let id = seen.get(key)
      if (id === undefined) {
        const dent = 1 + lumps * (Math.sin(px * 4.1 + seed * 1.7) * Math.cos(pz * 3.7 + seed) + Math.sin(py * 4.7 + seed * 2.3) * 0.6)
        // The lower half of a lump sees less of the sky.
        const open = 0.62 + 0.38 * Math.min(1, Math.max(0, py + 0.75))
        id = this.vertex(x + px * rx * dent, y + py * ry * dent, z + pz * rz * dent, px / rx, py / ry, pz / rz, open)
        seen.set(key, id)
      }
      ids.push(id)
    }
    for (let i = 0; i < ids.length; i += 3) this.face(ids[i]!, ids[i + 1]!, ids[i + 2]!)
    return this
  }

  get empty(): boolean {
    return this.index.length === 0
  }

  geometry(): THREE.BufferGeometry {
    const count = this.positions.length / 3
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.positions), 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.normals), 4, true))
    geometry.setAttribute('ink', new THREE.BufferAttribute(new Uint8Array(this.colors), 4, true))
    geometry.setAttribute('extra', new THREE.BufferAttribute(new Uint8Array(this.data), 4, true))
    geometry.setIndex(new THREE.BufferAttribute(count > 65535 ? new Uint32Array(this.index) : new Uint16Array(this.index), 1))
    return geometry
  }
}
