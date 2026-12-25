// Small tools to model with signed distance fields: a shape is a function (x, y, z) => distance, negative inside.
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
export const mix = (a, b, t) => a + (b - a) * t
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

export const ellipsoid = (cx, cy, cz, rx, ry, rz) => (x, y, z) => {
  const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz
  const k0 = Math.hypot(px, py, pz)
  if (k0 < 1e-6) return -Math.min(rx, ry, rz)
  return (k0 * (k0 - 1)) / Math.hypot(px / rx, py / ry, pz / rz)
}

/** A limb from a to b whose thickness runs from ra to rb. */
export const limb = (a, b, ra, rb) => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2]
    const t = clamp((px * d[0] + py * d[1] + pz * d[2]) / dd)
    return Math.hypot(px - d[0] * t, py - d[1] * t, pz - d[2] * t) - mix(ra, rb, t)
  }
}

/** Joins two distances with a soft fillet of width k. */
export const join = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}
/** Cuts b out of a, with the edge rounded by k. */
export const cut = (a, b, k) => -join(-a, b, k)

export const normalAt = (field, x, y, z, e = 0.002) => {
  const nx = field(x + e, y, z) - field(x - e, y, z)
  const ny = field(x, y + e, z) - field(x, y - e, z)
  const nz = field(x, y, z + e) - field(x, y, z - e)
  const l = Math.hypot(nx, ny, nz) || 1
  return [nx / l, ny / l, nz / l]
}

/** Turns a field into triangles (surface nets), then pulls every point onto the true surface. */
export function polygonise(field, [lo, hi], cell) {
  const n = lo.map((v, i) => Math.ceil((hi[i] - v) / cell) + 1)
  const [nx, ny, nz] = n
  const grid = new Float32Array(nx * ny * nz)
  for (let k = 0, i = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let l = 0; l < nx; l++) grid[i++] = field(lo[0] + l * cell, lo[1] + j * cell, lo[2] + k * cell)
  const step = [1, nx, nx * ny]
  const corner = Array.from({ length: 8 }, (_, c) => (c & 1) * step[0] + ((c >> 1) & 1) * step[1] + ((c >> 2) & 1) * step[2])
  const edges = []
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) edges.push([a, a | bit])

  const cellVertex = new Int32Array(grid.length).fill(-1)
  const points = []
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let l = 0; l < nx - 1; l++) {
        const at = l + j * step[1] + k * step[2]
        let count = 0, sx = 0, sy = 0, sz = 0
        for (const [a, b] of edges) {
          const va = grid[at + corner[a]], vb = grid[at + corner[b]]
          if (va < 0 === vb < 0) continue
          const t = va / (va - vb)
          sx += mix(a & 1, b & 1, t)
          sy += mix((a >> 1) & 1, (b >> 1) & 1, t)
          sz += mix((a >> 2) & 1, (b >> 2) & 1, t)
          count++
        }
        if (!count) continue
        cellVertex[at] = points.length / 3
        points.push(lo[0] + (l + sx / count) * cell, lo[1] + (j + sy / count) * cell, lo[2] + (k + sz / count) * cell)
      }
  const index = []
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let l = 1; l < nx - 1; l++) {
        const at = l + j * step[1] + k * step[2]
        for (let axis = 0; axis < 3; axis++) {
          const inside = grid[at] < 0
          if (inside === grid[at + step[axis]] < 0) continue
          const u = step[(axis + 1) % 3], v = step[(axis + 2) % 3]
          const a = cellVertex[at], b = cellVertex[at - u], c = cellVertex[at - u - v], d = cellVertex[at - v]
          if (inside) index.push(a, b, c, a, c, d)
          else index.push(a, c, b, a, d, c)
        }
      }
  for (let round = 0; round < 4; round++)
    for (let i = 0; i < points.length; i += 3) {
      const [x, y, z] = [points[i], points[i + 1], points[i + 2]]
      const d = clamp(field(x, y, z), -cell / 2, cell / 2)
      const [a, b, c] = normalAt(field, x, y, z)
      points[i] -= a * d * 0.8
      points[i + 1] -= b * d * 0.8
      points[i + 2] -= c * d * 0.8
    }
  return { points: new Float32Array(points), index: new Uint32Array(index) }
}

/** Fewer triangles, spent where the surface bends or the paint changes. `paint` holds `width` numbers per point. */
export async function simplify({ points, index }, paint, width, weight, triangles, error = 0.02) {
  await MeshoptSimplifier.ready
  const [kept] = MeshoptSimplifier.simplifyWithAttributes(
    index, points, 3, paint, width, Array(width).fill(weight), null, Math.min(index.length, Math.round(triangles) * 3), error,
  )
  const map = new Map()
  const out = []
  const small = kept.map((v) => {
    if (!map.has(v)) {
      map.set(v, out.length / 3)
      out.push(points[v * 3], points[v * 3 + 1], points[v * 3 + 2])
    }
    return map.get(v)
  })
  return { points: new Float32Array(out), index: new Uint32Array(small) }
}

/** How much open sky a point sees, 0 to 1. */
export function openness(field, x, y, z, n, reach, rays = 48) {
  let open = 0, total = 0
  for (let i = 0; i < rays; i++) {
    const up = 1 - (2 * i + 1) / rays
    const turn = i * 2.39996
    const r = Math.sqrt(1 - up * up)
    const d = [r * Math.cos(turn), up, r * Math.sin(turn)]
    const facing = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]
    if (facing <= 0.05) continue
    total += facing
    let t = 0.012, clear = 1
    while (t < reach) {
      const h = field(x + d[0] * t, y + d[1] * t, z + d[2] * t)
      if (h < 0.0015) {
        clear = smooth(0, reach, t)
        break
      }
      t += Math.max(h, 0.006)
    }
    open += clear * facing
  }
  return open / total
}
