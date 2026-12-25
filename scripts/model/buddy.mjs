// Models Buddy and writes src/renderer/src/buddy/model.ts. Run after changing his shape:  node scripts/model/buddy.mjs
//
// Hair, skin and clothes are soft distance fields, cut into triangles once, here. The page only unpacks the result.
// Units: he is about 1 tall, stands on y = 0 and looks to +z. +x is his left side. He is modelled with his arms half out.
import { writeFileSync } from 'node:fs'
import { clamp, cut, ellipsoid, join, limb, mix, normalAt, openness, polygonise, simplify, smooth } from './sdf.mjs'

const quick = process.argv.includes('--quick')
const cell = quick ? 0.0095 : 0.007

const colors = {
  marigold: '#F7A62B', cinnamon: '#B8481C', cream: '#FFF0DA', ink: '#2A1830', turquoise: '#14B8A6', skin: '#FFD3BD', oat: '#F1ECE2',
}
/** What the shader treats differently. */
const kinds = { cloth: 0, skin: 1, hair: 2, hard: 3, light: 4, hand: 5 }

// ── Bones: [name, parent, x, y, z] ───────────────────────────────────────

const shoulder = [0.098, 0.482, -0.005], elbow = [0.196, 0.405, -0.012], wrist = [0.284, 0.334, 0.004]
const armWay = unit(wrist.map((v, i) => v - elbow[i]))
const knuckle = wrist.map((v, i) => v + armWay[i] * 0.052)
const hip = [0.066, 0.272, 0], knee = [0.076, 0.176, 0.008], ankle = [0.082, 0.078, -0.012]
const cowlick = [[-0.02, 0.936, 0.0], [0.036, 0.988, -0.03], [0.1, 1.018, -0.04], [0.163, 1.0, -0.03]]
const stringTop = [0.036, 0.5, 0.108]

const bones = [
  ['hips', '', 0, 0.29, 0],
  ['spine', 'hips', 0, 0.35, 0],
  ['chest', 'spine', 0, 0.43, 0],
  ['neck', 'chest', 0, 0.535, 0],
  ['head', 'neck', 0, 0.585, 0.005],
  ['hem', 'spine', 0, 0.36, 0],
  ['hood', 'chest', 0, 0.51, -0.07],
  ['hair', 'head', 0, 0.74, 0],
  ['cowl', 'head', 0, 0.61, -0.12],
  ['phones', 'chest', 0, 0.715, 0],
  ['laptop', 'hips', 0, 0.29, 0.2],
  ['lid', 'laptop', 0, 0.296, 0.265],
  ...cowlick.slice(0, 3).map((p, i) => [`cow${i + 1}`, i ? `cow${i}` : 'hair', ...p]),
  ...[['L', 1], ['R', -1]].flatMap(([side, s]) => [
    [`arm${side}1`, 'chest', s * shoulder[0], shoulder[1], shoulder[2]],
    [`arm${side}2`, `arm${side}1`, s * elbow[0], elbow[1], elbow[2]],
    [`arm${side}3`, `arm${side}2`, s * wrist[0], wrist[1], wrist[2]],
    [`grip${side}`, `arm${side}3`, s * knuckle[0], knuckle[1], knuckle[2]],
    [`leg${side}1`, 'hips', s * hip[0], hip[1], hip[2]],
    [`leg${side}2`, `leg${side}1`, s * knee[0], knee[1], knee[2]],
    [`leg${side}3`, `leg${side}2`, s * ankle[0], ankle[1], ankle[2]],
    [`string${side}1`, 'chest', s * stringTop[0], stringTop[1], stringTop[2]],
    [`string${side}2`, `string${side}1`, s * 0.038, 0.45, 0.122],
  ]),
]
const boneIndex = Object.fromEntries(bones.map(([name], i) => [name, i]))

function unit(v) {
  const l = Math.hypot(...v)
  return v.map((n) => n / l)
}
/** Both sides at once: he is the same left and right. */
const both = (field) => (x, y, z) => field(Math.abs(x), y, z)
const joined = (parts, k) => (x, y, z) => parts.reduce((d, part) => join(d, part(x, y, z), k), 1)

// ── Head ─────────────────────────────────────────────────────────────────

const skull = ellipsoid(0, 0.742, 0.004, 0.176, 0.168, 0.162)
const cheeks = both(ellipsoid(0.07, 0.668, 0.048, 0.102, 0.08, 0.104))
const chin = ellipsoid(0, 0.616, 0.088, 0.036, 0.024, 0.04)
const noseTip = ellipsoid(0, 0.684, 0.163, 0.0105, 0.0085, 0.013)
const earShape = ellipsoid(0.18, 0.712, -0.008, 0.024, 0.038, 0.03), earHollow = ellipsoid(0.2, 0.713, 0.006, 0.012, 0.022, 0.017)
const ears = both((x, y, z) => cut(earShape(x, y, z), earHollow(x, y, z), 0.008))
const throat = limb([0, 0.48, -0.005], [0, 0.62, 0], 0.052, 0.05)
const headSkin = (x, y, z) => {
  const face = join(join(join(skull(x, y, z), cheeks(x, y, z), 0.08), chin(x, y, z), 0.05), noseTip(x, y, z), 0.016)
  return join(join(face, ears(x, y, z), 0.012), throat(x, y, z), 0.03)
}

/** One big clump of hair along a curve: fat in the middle, pointed at the end. */
const lock = (a, b, c, thick, tip = 0.006, root = 0.8) => {
  const n = 7
  const point = (t) => a.map((v, i) => v * (1 - t) ** 2 + b[i] * 2 * t * (1 - t) + c[i] * t * t)
  const girth = (t) => (t < 0.35 ? thick * mix(root, 1, smooth(0, 0.35, t)) : mix(thick, tip + 0.006, ((t - 0.35) / 0.65) ** 1.35))
  const parts = Array.from({ length: n }, (_, i) => limb(point(i / n), point((i + 1) / n), girth(i / n), girth((i + 1) / n)))
  return (x, y, z) => parts.reduce((d, part) => Math.min(d, part(x, y, z)), 1)
}
/** A place around his head: 0 degrees is straight behind him, 90 his left. */
const round = (angle, r, y) => {
  const a = (angle * Math.PI) / 180
  return [Math.sin(a) * r, y, -Math.cos(a) * r - 0.01]
}
const hairParts = [
  // Fringe: parted on his right, swept to his left in three big waves.
  lock([-0.05, 0.915, 0.07], [-0.13, 0.95, 0.19], [-0.184, 0.802, 0.118], 0.047, 0.01),
  lock([-0.05, 0.92, 0.06], [-0.01, 0.985, 0.225], [0.012, 0.842, 0.19], 0.05, 0.01),
  lock([0.0, 0.92, 0.05], [0.13, 0.985, 0.2], [0.158, 0.812, 0.14], 0.053, 0.01),
  // Before the ears.
  lock([0.13, 0.87, 0.04], [0.235, 0.82, 0.055], [0.204, 0.694, 0.05], 0.036, 0.012),
  lock([-0.13, 0.87, 0.04], [-0.235, 0.82, 0.055], [-0.206, 0.712, 0.05], 0.036, 0.012),
  // Upper layer, tips lifted.
  lock(round(-62, 0.08, 0.89), round(-68, 0.25, 0.93), round(-74, 0.262, 0.74), 0.078, 0.012),
  lock(round(-8, 0.08, 0.89), round(-10, 0.245, 0.93), round(-4, 0.262, 0.725), 0.084, 0.012),
  lock(round(50, 0.08, 0.89), round(54, 0.255, 0.935), round(62, 0.268, 0.735), 0.08, 0.012),
  // Nape.
  lock(round(-72, 0.13, 0.76), round(-74, 0.24, 0.69), round(-76, 0.228, 0.605), 0.06, 0.012),
  lock(round(-30, 0.13, 0.76), round(-30, 0.23, 0.67), round(-34, 0.222, 0.562), 0.072, 0.012),
  lock(round(18, 0.13, 0.76), round(18, 0.23, 0.67), round(14, 0.225, 0.575), 0.07, 0.012),
  lock(round(66, 0.13, 0.76), round(68, 0.24, 0.69), round(64, 0.235, 0.592), 0.062, 0.012),
  // One wave across the top, so that the crown is not a bowl.
  lock([-0.07, 0.935, -0.02], [0.03, 1.0, 0.03], [0.15, 0.93, -0.01], 0.045, 0.012),
]
const hairBall = ellipsoid(0, 0.778, -0.024, 0.212, 0.186, 0.2), faceWindow = ellipsoid(0, 0.695, 0.19, 0.19, 0.162, 0.17)
const cowlickField = joined([0, 1, 2].map((i) => limb(cowlick[i], cowlick[i + 1], [0.026, 0.024, 0.018][i], [0.024, 0.018, 0.009][i])), 0.012)
const hair = (x, y, z) => {
  let d = cut(hairBall(x, y, z), faceWindow(x, y, z), 0.03)
  for (const part of hairParts) d = join(d, part(x, y, z), 0.03)
  return join(d, cowlickField(x, y, z), 0.03)
}

// ── Clothes ──────────────────────────────────────────────────────────────

/** How far along the arm: 0 shoulder, 1 elbow, 2 wrist. */
const armReach = Math.hypot(wrist[0] - shoulder[0], wrist[1] - shoulder[1])
const armFlat = unit([wrist[0] - shoulder[0], wrist[1] - shoulder[1]])
const armT = (x, y) => (((Math.abs(x) - shoulder[0]) * armFlat[0] + (y - shoulder[1]) * armFlat[1]) / armReach) * 2
const past = (from, way, t) => from.map((v, i) => v + way[i] * t)
const sleeveUpper = limb(shoulder, elbow, 0.064, 0.056)
const sleeveLower = limb(elbow, past(wrist, armWay, -0.018), 0.056, 0.06)
const cuff = limb(past(wrist, armWay, -0.004), past(wrist, armWay, 0.016), 0.043, 0.04)
const sleeve = both((x, y, z) => {
  const t = armT(x, y)
  let d = join(sleeveUpper(x, y, z), sleeveLower(x, y, z), 0.02)
  // Cloth piles up above the cuff and in the bend.
  d += 0.0045 * Math.sin(t * 9.5 + z * 14) * smooth(0.75, 1.15, t) * smooth(1.95, 1.65, t)
  return join(d, cuff(x, y, z), 0.008)
})
const chestShape = ellipsoid(0, 0.455, -0.002, 0.124, 0.1, 0.1)
const bellyShape = ellipsoid(0, 0.352, 0.002, 0.152, 0.125, 0.124)
const torso = (x, y, z) => {
  let d = join(chestShape(x, y, z), bellyShape(x, y, z), 0.1)
  // One soft fold from each armpit.
  d += 0.004 * Math.sin((y + Math.abs(x) * 0.9) * 40) * smooth(0.07, 0.14, Math.abs(x)) * smooth(0.45, 0.4, y)
  const pocket = Math.min(0.088 - Math.abs(x) - Math.max(0, y - 0.335) * 0.8, y - 0.288, 0.375 - y, z)
  d -= 0.009 * smooth(-0.002, 0.007, pocket)
  d = cut(d, y - 0.275, 0.02)
  const ring = Math.hypot(x / 1.2, z) - 0.112
  return join(d, Math.hypot(ring, (y - 0.276) * 0.8) - 0.0185, 0.008)
}
const hoodRoll = both(joined([
  limb([0.03, 0.492, 0.098], [0.082, 0.52, 0.07], 0.022, 0.03),
  limb([0.082, 0.52, 0.07], [0.112, 0.542, -0.01], 0.03, 0.036),
  limb([0.112, 0.542, -0.01], [0.078, 0.54, -0.1], 0.036, 0.042),
  limb([0.078, 0.54, -0.1], [0, 0.525, -0.135], 0.042, 0.044),
], 0.02))
const hoodSack = ellipsoid(0, 0.482, -0.112, 0.112, 0.085, 0.062)
const hoodHollow = ellipsoid(0, 0.57, -0.08, 0.06, 0.05, 0.05)
const hoodDown = (x, y, z) => join(hoodRoll(x, y, z), cut(hoodSack(x, y, z), hoodHollow(x, y, z), 0.03), 0.025)
const hoodie = (x, y, z) => {
  const d = join(torso(x, y, z), sleeve(x, y, z), mix(0.05, 0.004, smooth(0.35, 0.95, armT(x, y))))
  return join(d, hoodDown(x, y, z), 0.014)
}
/** The hood over his head: a shell with a round opening for the face, and a soft point behind. */
const hoodBall = ellipsoid(0, 0.77, -0.03, 0.262, 0.236, 0.25)
const hoodPoint = limb([0, 0.86, -0.16], [0.02, 0.9, -0.275], 0.1, 0.03)
const hoodOpening = ellipsoid(0, 0.72, 0.24, 0.186, 0.2, 0.235)
const hoodOuter = (x, y, z) => join(hoodBall(x, y, z), hoodPoint(x, y, z), 0.09)
const hoodUp = (x, y, z) => {
  const outer = hoodOuter(x, y, z), opening = hoodOpening(x, y, z)
  const shell = cut(cut(Math.abs(outer) - 0.011, opening, 0.012), y - 0.56, 0.03)
  return join(shell, Math.max(Math.hypot(outer, opening) - 0.019, 0.565 - y), 0.01)
}

const thigh = limb(hip, knee, 0.073, 0.077), shin = limb(knee, [0.082, 0.118, -0.002], 0.077, 0.071)
const ankleCuff = limb([0.082, 0.094, -0.008], [0.082, 0.078, -0.01], 0.052, 0.05)
const seat = ellipsoid(0, 0.28, 0, 0.108, 0.052, 0.088)
const trousers = (x, y, z) => {
  const ax = Math.abs(x)
  let d = join(thigh(ax, y, z), shin(ax, y, z), 0.03)
  d += 0.005 * Math.sin(y * 72 + ax * 16 + z * 14) * smooth(0.2, 0.15, y) * smooth(0.075, 0.1, y)
  d = join(d, ankleCuff(ax, y, z), 0.01)
  return join(d, seat(x, y, z), 0.05)
}
const shoeFront = ellipsoid(0, 0.042, 0.04, 0.055, 0.047, 0.1)
const shoeHeel = ellipsoid(0, 0.066, -0.02, 0.05, 0.04, 0.052)
const shoeTongue = ellipsoid(0, 0.074, 0.028, 0.03, 0.03, 0.036)
const shoe = both((x, y, z) => {
  const px = x - 0.084 - smooth(-0.05, 0.13, z) * 0.006
  const upper = join(join(shoeFront(px, y, z), shoeHeel(px, y, z), 0.03), shoeTongue(px, y, z), 0.02)
  const sole = Math.max((Math.hypot(px / 0.066, (z - 0.034) / 0.118) - 1) * 0.066, Math.abs(y - 0.018) - 0.018)
  return cut(join(upper, sole, 0.004), y - 0.001, 0.008)
})
const handAt = (t, z, up = 0) => past(wrist, armWay, t).map((v, i) => v + [0, up, z][i])
const hand = both(joined([
  limb(handAt(0.008, 0), handAt(0.05, 0.001), 0.03, 0.037),
  limb(handAt(0.05, 0.001), handAt(0.076, 0.003), 0.037, 0.031),
  limb(handAt(0.022, 0.026), handAt(0.058, 0.052, 0.006), 0.0165, 0.0155),
], 0.014))
const strings = both(joined([
  limb(stringTop, [0.04, 0.45, 0.13], 0.0075, 0.0075),
  limb([0.04, 0.45, 0.13], [0.04, 0.405, 0.137], 0.0075, 0.0085),
  limb([0.04, 0.4, 0.138], [0.04, 0.39, 0.138], 0.012, 0.011),
], 0.004))

const phones = (x, y, z) => {
  const arc = y > 0.725
    ? Math.hypot(Math.max(Math.abs(Math.hypot(x, (y - 0.735) * 0.955) - 0.25) - 0.005, 0), Math.max(Math.abs(z + 0.005) - 0.02, 0)) - 0.0115
    : 1
  const r = Math.hypot(y - 0.715, z)
  const puck = (at, half, radius, soft) => Math.hypot(Math.max(Math.abs(Math.abs(x) - at) - half, 0), Math.max(r - radius, 0)) - soft
  return join(join(arc, puck(0.256, 0.01, 0.046, 0.015), 0.02), puck(0.226, 0.005, 0.042, 0.014), 0.004)
}
/** Runs round the cup, so that it is seen from the front as well. */
const statusRing = (x, y, z) => Math.hypot((Math.abs(x) - 0.262) * 0.8, Math.hypot(y - 0.715, z) - 0.058) - 0.0085

const slab = (cx, cy, cz, hx, hy, hz, soft) => (x, y, z) =>
  Math.hypot(Math.max(Math.abs(x - cx) - hx, 0), Math.max(Math.abs(y - cy) - hy, 0), Math.max(Math.abs(z - cz) - hz, 0)) - soft

// ── Paint ────────────────────────────────────────────────────────────────
// How far a point is inside a colour: cream, cinnamon, ink. The shader draws the edge, so it is always sharp.

const none = -0.05
const paintHoodie = (x, y, z) => {
  if (hoodDown(x, y, z) > 0.012 || y < 0.47) return [none, none, none]
  // The lining shows on the inside of the rolled hood.
  const [nx, , nz] = normalAt(hoodDown, x, y, z, 0.006)
  const inwards = -(nx * x + nz * (z + 0.02)) / (Math.hypot(x, z + 0.02) || 1)
  return [none, (inwards - 0.12) * 0.03, none]
}
const paintShoe = (x, y, z) => [Math.max(0.033 - y, z - 0.092 + (y - 0.04) * 0.5), none, none]
const paintPhones = (x, y) => [none, none, Math.min(0.2395 - Math.abs(x), 0.79 - y)]
const paintHood = (x, y, z) => [none, -hoodOuter(x, y, z) - 0.004, none]
const paintLid = (x, y, z) => [none, z > 0.268 ? 0.016 - Math.hypot(x, y - 0.36) : none, none]

// ── What each point follows ──────────────────────────────────────────────

/** A soft hand-over from each bone to the next. */
const chain = (names, t) => {
  const at = clamp(t, 0, names.length - 1)
  const i = Math.min(names.length - 2, Math.floor(at))
  return [[names[i], 1 - (at - i)], [names[i + 1], at - i]]
}
const only = (name) => () => [[name, 1]]
const times = (list, share) => list.map(([name, w]) => [name, w * share])
const side = (x) => (x > 0 ? 'L' : 'R')
const pull = (d, reach) => Math.exp(-clamp(d, -0.02, 1) / reach)
const followHoodie = (x, y, z) => {
  const t = armT(x, y)
  const hem = smooth(0.35, 0.28, y) * 0.75
  const trunk = [...times(chain(['hips', 'spine', 'chest'], smooth(0.27, 0.47, y) * 2), 1 - hem), ['hem', hem]]
  return [
    ...times(trunk, pull(torso(x, y, z), 0.014)),
    ...times(chain(['chest', `arm${side(x)}1`, `arm${side(x)}2`], smooth(-0.35, 0.35, t) + smooth(0.7, 1.35, t)), pull(sleeve(x, y, z), 0.014)),
    ['hood', pull(hoodDown(x, y, z), 0.009) * smooth(0.45, 0.5, y) * smooth(0.03, -0.06, z)],
  ]
}
const followHead = (x, y) => chain(['neck', 'head'], smooth(0.545, 0.605, y))
const followHair = (x, y, z) => {
  const top = smooth(0.014, 0, cowlickField(x, y, z))
  let best = 1, t = 0
  for (let i = 0; i < 3; i++) {
    const [a, b] = [cowlick[i], cowlick[i + 1]]
    const d = b.map((v, j) => v - a[j]), p = [x - a[0], y - a[1], z - a[2]]
    const u = clamp((p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2))
    const far = Math.hypot(...p.map((v, j) => v - d[j] * u))
    if (far < best) [best, t] = [far, i + u]
  }
  return [['hair', 1 - top], ...times(chain(['hair', 'cow1', 'cow2', 'cow3'], t * 1.1 + 0.15), top)]
}
const followTrousers = (x, y) => {
  const own = smooth(0.318, 0.235, y) * smooth(0, 0.045, Math.abs(x))
  const leg = [1, 2, 3].map((n) => `leg${side(x)}${n}`)
  return [['hips', 1 - own], ...times(chain(leg, smooth(0.215, 0.135, y) + smooth(0.105, 0.08, y) * 0.5), own)]
}
const followHand = (x, y) =>
  chain([`arm${side(x)}3`, `grip${side(x)}`], smooth(0.032, 0.06, (Math.abs(x) - wrist[0]) * armWay[0] + (y - wrist[1]) * armWay[1]))
const followStrings = (x, y) => chain([`string${side(x)}1`, `string${side(x)}2`], smooth(0.47, 0.43, y))

const strongest = (list) => {
  const sum = {}
  for (const [name, w] of list) sum[name] = (sum[name] ?? 0) + w
  const top = Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 4)
  const total = top.reduce((s, [, w]) => s + w, 0)
  return top.map(([name, w]) => [boneIndex[name], w / total])
}

// ── Put together ─────────────────────────────────────────────────────────

const everything = (x, y, z) => Math.min(headSkin(x, y, z), hair(x, y, z), hoodie(x, y, z), trousers(x, y, z), shoe(x, y, z))
const pieces = [
  // The face comes first: it is drawn by a material of its own.
  { name: 'face', field: headSkin, box: [[-0.22, 0.47, -0.19], [0.22, 0.93, 0.21]], cell, triangles: 2600, color: 'skin', kind: 'skin', follow: followHead },
  { name: 'hair', field: hair, box: [[-0.33, 0.52, -0.33], [0.33, 1.1, 0.27]], cell: cell * 0.9, triangles: 5000, color: 'ink', kind: 'hair', follow: followHair },
  { name: 'hoodie', field: hoodie, box: [[-0.37, 0.24, -0.2], [0.37, 0.6, 0.17]], cell: cell * 0.85, triangles: 5200, color: 'marigold', kind: 'cloth', follow: followHoodie, paint: paintHoodie },
  { name: 'trousers', field: trousers, box: [[-0.19, 0.01, -0.12], [0.19, 0.38, 0.12]], cell: cell * 0.85, triangles: 2400, color: 'oat', kind: 'cloth', follow: followTrousers },
  { name: 'shoes', field: shoe, box: [[-0.17, -0.01, -0.1], [0.17, 0.12, 0.17]], cell: cell * 0.75, triangles: 1700, color: 'cinnamon', kind: 'cloth', follow: (x) => [[`leg${side(x)}3`, 1]], paint: paintShoe },
  { name: 'hands', field: hand, box: [[-0.4, 0.21, -0.05], [0.4, 0.39, 0.09]], cell: cell * 0.75, triangles: 1300, color: 'skin', kind: 'hand', follow: followHand },
  { name: 'strings', field: strings, box: [[-0.07, 0.36, 0.08], [0.07, 0.53, 0.17]], cell: 0.0045, triangles: 420, color: 'cinnamon', kind: 'cloth', follow: followStrings },
  { name: 'phones', field: phones, box: [[-0.3, 0.63, -0.09], [0.3, 1.03, 0.09]], cell: 0.0065, triangles: 1700, color: 'turquoise', kind: 'hard', follow: only('phones'), paint: paintPhones, alone: true },
  { name: 'ring', field: statusRing, box: [[-0.29, 0.63, -0.08], [0.29, 0.8, 0.08]], cell: 0.005, triangles: 900, color: 'cream', kind: 'light', follow: only('phones'), alone: true },
  { name: 'cowl', field: hoodUp, box: [[-0.31, 0.53, -0.38], [0.31, 1.05, 0.27]], cell: 0.0085, triangles: 2400, color: 'marigold', kind: 'cloth', follow: only('cowl'), paint: paintHood, alone: true },
  { name: 'laptop', field: slab(0, 0.29, 0.2, 0.094, 0.002, 0.057, 0.008), box: [[-0.12, 0.27, 0.12], [0.12, 0.31, 0.28]], cell: 0.006, triangles: 240, color: 'cream', kind: 'hard', follow: only('laptop'), alone: true },
  { name: 'lid', field: slab(0, 0.36, 0.268, 0.094, 0.058, 0.001, 0.007), box: [[-0.12, 0.28, 0.25], [0.12, 0.44, 0.29]], cell: 0.006, triangles: 260, color: 'cream', kind: 'hard', follow: only('lid'), paint: paintLid, alone: true },
]

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
const vertices = { position: [], normal: [], paint: [], tone: [], bone: [], weight: [] }
const index = []
let face = 0
for (const piece of pieces) {
  const dense = polygonise(piece.field, piece.box, piece.cell)
  const count = dense.points.length / 3
  const width = piece.paint ? 6 : 3
  const traits = new Float32Array(count * width)
  for (let i = 0; i < count; i++) {
    const p = dense.points.subarray(i * 3, i * 3 + 3)
    traits.set(normalAt(piece.field, ...p), i * width)
    if (piece.paint) traits.set(piece.paint(...p).map((v) => clamp(v * 40, -0.6, 0.6)), i * width + 3)
  }
  const mesh = await simplify(dense, traits, width, 0.03, quick ? piece.triangles / 1.5 : piece.triangles)
  const start = vertices.position.length / 3
  const around = piece.alone ? piece.field : (x, y, z) => Math.min(piece.field(x, y, z), everything(x, y, z))
  for (let i = 0; i < mesh.points.length; i += 3) {
    const p = mesh.points.subarray(i, i + 3)
    const n = normalAt(piece.field, ...p, 0.003)
    vertices.position.push(...p)
    vertices.normal.push(...n.map((v) => Math.round(v * 127)), Math.round(openness(around, ...p, n, 0.18, 120) * 127))
    vertices.paint.push(...(piece.paint?.(...p) ?? [none, none, none]).map((v) => Math.round((clamp(v, none, 0.05) / 0.05) * 127)), kinds[piece.kind])
    vertices.tone.push(...hex(colors[piece.color]), 255)
    const follow = strongest(piece.follow(...p))
    const share = [0, 1, 2, 3].map((j) => Math.round((follow[j]?.[1] ?? 0) * 255))
    share[0] += 255 - share.reduce((a, b) => a + b)
    vertices.bone.push(...share.map((_, j) => follow[j]?.[0] ?? 0))
    vertices.weight.push(...share)
  }
  for (const v of mesh.index) index.push(v + start)
  if (piece.name === 'face') face = index.length
  console.log(piece.name, count, '->', mesh.points.length / 3, 'points,', mesh.index.length / 3, 'triangles')
}

const [lo, size] = [[-0.45, -0.05, -0.45], 1.25]
const pack = (array) => Buffer.from(array.buffer).toString('base64')
const short = (v) => Math.round(v * 1e4) / 1e4
const out = `// Made by scripts/model/buddy.mjs. Do not edit.
export const model = {
  bones: ${JSON.stringify(bones.map(([name, parent, ...p]) => [name, parent, ...p.map(short)]))} as [string, string, number, number, number][],
  box: { low: ${JSON.stringify(lo)} as [number, number, number], size: ${size} },
  /** So many of the indices, from the first, are his face. */
  face: ${face},
  position: '${pack(new Uint16Array(vertices.position.map((v, i) => Math.round(((v - lo[i % 3]) / size) * 65535))))}',
  normal: '${pack(new Int8Array(vertices.normal))}',
  paint: '${pack(new Int8Array(vertices.paint))}',
  tone: '${pack(new Uint8Array(vertices.tone))}',
  bone: '${pack(new Uint8Array(vertices.bone))}',
  weight: '${pack(new Uint8Array(vertices.weight))}',
  index: '${pack(new Uint16Array(index))}',
}
`
writeFileSync(new URL('../../src/renderer/src/buddy/model.ts', import.meta.url), out)
console.log(vertices.position.length / 3, 'points,', index.length / 3, 'triangles,', Math.round(out.length / 1024), 'KB')
