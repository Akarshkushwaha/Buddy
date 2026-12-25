import type { BuddyActivity } from '@shared/types'
import type { Gait } from './actor'
import { atEase, type Channel, type Pose } from './pose'
import type { Grips } from './rig'

/** What a move may look at, and the places it may hold on to. */
export interface Scene {
  activity: BuddyActivity
  gait: Gait
  facing: -1 | 0 | 1
  /** Climbing without moving on: he holds on with one hand. */
  still: boolean
  /** How far his mouth is open, 0 to 1. */
  mouth: number
  grips: Grips
}
/**
 * A move sets a pose at t seconds after its start. `pose` is followed softly, by springs.
 * `quick` is added on top as it is, for what is faster than the springs: steps, typing, shivers.
 */
export type Move = (pose: Pose, quick: Pose, t: number, scene: Scene) => void

const { PI, sin, cos, abs, max, min } = Math
const TAU = PI * 2
const smooth = (t: number) => {
  const u = min(1, max(0, t))
  return u * u * (3 - 2 * u)
}
/** 0 before a, 1 between b and c, 0 after d. */
const during = (t: number, a: number, b: number, c: number, d: number) => smooth((t - a) / (b - a)) * smooth((d - t) / (d - c))
const set = (pose: Pose, values: Partial<Pose>) => void Object.assign(pose, values)
const back = (pose: Pose, pattern: RegExp) => {
  for (const name of Object.keys(atEase) as Channel[]) if (pattern.test(name)) pose[name] = atEase[name]
}
const bodyParts = /^(tip|lean|lift|hip|bow|bend|twist|sway|shrug|foot|knees|toesOut|dangle|hold)/
const armParts = /^(hand|elbow|wrist|curl|laptop)/

// ── What he does ─────────────────────────────────────────────────────────

const idle: Move = (pose, quick, t) => {
  // Weight on one leg, a hand in his pocket; after a while on the other leg.
  const s = sin(t * 0.21) > -0.2 ? 1 : -1
  set(pose, {
    yaw: -0.32, hipX: 0.018 * s, hipRoll: -0.07 * s, sway: 0.1 * s, hipYaw: 0.1 * s, headRoll: -0.05 * s,
    footLx: s > 0 ? 0 : 0.03, footLz: s > 0 ? -0.01 : 0.045, footRx: s > 0 ? 0.03 : 0, footRz: s > 0 ? 0.045 : -0.01,
    handLx: 0.045, handLy: -0.15, handLz: 0.015, elbowL: 0.6, curlL: 0.2,
    handRx: 0.07, handRy: -0.22, handRz: 0.03,
  })
  quick.handRz += 0.008 * sin(t * 1.3)
}

const sleeping: Move = (pose, quick, t) => {
  const breath = sin(t * 1.15)
  set(pose, {
    yaw: -0.5, hipY: -0.205, hipZ: -0.05, bow: 0.12, bend: 0.62, shrug: 0.02,
    footLz: 0.115, footRz: 0.115, footLx: -0.012, footRx: -0.012, toesOut: 0.1, knees: 0.12,
    handLx: -0.05, handLy: -0.035, handLz: 0.16, handRx: -0.03, handRy: -0.06, handRz: 0.165, elbowL: 0.5, elbowR: 0.5, curlL: 0.6, curlR: 0.6,
    headYaw: -0.12, headPitch: -0.36, headRoll: 0.34, headZ: 0.035, headY: -0.03,
    lidL: 1, lidR: 1, bendLid: -0.7, browL: -0.2, browR: -0.2, browTilt: -0.1, smile: 0.25, wide: 0.6, open: 0.1, blush: 0.5,
    cowUp: -0.8, hood: 1,
  })
  quick.squash += 0.018 * breath
  quick.headPitch += 0.03 * breath
  quick.shrug += 0.006 * breath
  quick.open += 0.08 * max(0, breath)
}

const listening: Move = (pose, quick, t) => {
  // One hand on the headphones, leaning in.
  const s = sin(t * 0.55) > -0.5 ? 1 : -1
  set(pose, {
    yaw: -0.12, bow: 0.1, bend: 0.12, hipZ: -0.025, hipX: 0.012, sway: -0.08,
    footLx: 0.03, footRx: 0.03, footRz: 0.03,
    handLx: 0.155, handLy: 0.185, handLz: 0.055, elbowL: 0.75, curlL: 0.45,
    handRx: 0.11, handRy: -0.17, handRz: 0.07,
    headZ: 0.03, headRoll: 0.2 * s, headPitch: 0.05,
    lidL: -0.04, lidR: -0.04, lowLid: 0, pupil: 1.06, browL: 1, browR: 1, smile: 0.75, wide: 0.75,
    cowUp: 1, phones: 1,
  })
  const nod = max(0, sin(t * 2.3)) ** 6
  quick.headPitch -= nod * 0.07
  quick.cowUp += nod * 0.12
}

const thinking: Move = (pose, quick, t) => {
  const side = sin(t * 0.8 + 0.6) > -0.6 ? -1 : 1
  set(pose, {
    yaw: -0.38, hipX: -0.02, hipRoll: 0.08, sway: -0.08, bend: -0.04,
    footLx: 0.045, footLz: 0.05, footRz: -0.01,
    // Hand at the chin, the other arm carries the elbow.
    handRx: -0.085, handRy: 0.115, handRz: 0.165, elbowR: -0.2, curlR: 1.1, wristR: 0.2,
    handLx: -0.13, handLy: -0.14, handLz: 0.13, elbowL: 0.1, curlL: 0.5,
    headYaw: -0.12 + 0.26 * side, headPitch: 0.2, headRoll: -0.14, gazeX: 0.75 * side, gazeY: 0.85,
    lidL: 0.12, lidR: 0.2, browL: 0.9, browR: -0.35, browTilt: 0.08, smile: -0.15, wide: 0.5,
    cowUp: 0.35, cowBend: -0.55, cowCurl: 1.5, phones: 1,
  })
  // His foot taps, now and then.
  const tap = during(t % 4.2, 0.8, 1, 2.6, 2.9)
  quick.footLt += tap * 0.35 * abs(sin(t * 8))
}

const working: Move = (pose, quick, t) => {
  set(pose, {
    yaw: -0.42, hipY: -0.185, hipZ: -0.03, bow: 0.1, bend: 0.24,
    // Cross-legged with the laptop on his knees.
    footLx: -0.075, footRx: -0.045, footLz: 0.125, footRz: 0.16, footLy: 0.004, footRy: 0.012, toesOut: 1.15, knees: 1.5,
    handLx: -0.04, handLy: -0.105, handLz: 0.155, handRx: -0.04, handRy: -0.105, handRz: 0.155, elbowL: 0.5, elbowR: 0.5, curlL: 0.3, curlR: 0.3,
    headPitch: -0.2, headYaw: -0.3, headZ: 0.03, gazeY: -0.7,
    lidL: 0.24, lidR: 0.24, lowLid: 0.1, slope: -0.12, browL: -0.45, browR: -0.45, browTilt: -0.2, smile: 0.35, wide: 0.6,
    cowUp: 0.5, phones: 1, laptop: 1,
  })
  // Types in bursts, stops to read, looks up.
  const round = t % 5.2
  const burst = during(round, 0, 0.15, 3.4, 3.6) + during(round, 4.5, 4.6, 5.1, 5.2)
  const read = during(round, 3.5, 3.7, 4.3, 4.5)
  quick.handLy += burst * 0.022 * abs(sin(t * 17))
  quick.handRy += burst * 0.022 * abs(cos(t * 15.4))
  quick.handLx += burst * 0.012 * sin(t * 6.1)
  quick.handRx += burst * 0.012 * cos(t * 5.3)
  quick.headY += burst * 0.004 * sin(t * 16)
  quick.cowBend += burst * 0.12 * sin(t * 16)
  pose.gazeX = 0.35 * sin(t * 2.6)
  pose.headZ += read * 0.03
  pose.browL += read * 0.8
}

const talking: Move = (pose, quick, t, scene) => {
  // Open hands that take turns, and small nods on what is stressed.
  const beat = t * 0.62
  const left = during(beat % 2, 0, 0.18, 0.75, 1)
  const right = during((beat + 1) % 2, 0, 0.18, 0.75, 1)
  set(pose, {
    yaw: -0.2 + 0.08 * sin(t * 0.7), hipX: 0.014 * sin(t * 0.9), sway: 0.07 * sin(t * 0.9), twist: 0.12 * (right - left),
    footLx: 0.02, footRx: 0.035, footRz: 0.03,
    handLx: 0.075 + 0.075 * left, handLy: -0.16 + 0.115 * left, handLz: 0.1 + 0.05 * left, wristL: -0.75 * left, elbowL: 0.25,
    handRx: 0.075 + 0.075 * right, handRy: -0.16 + 0.115 * right, handRz: 0.1 + 0.05 * right, wristR: -0.75 * right, elbowR: 0.25,
    curlL: 0.35 - 0.5 * left, curlR: 0.35 - 0.5 * right,
    headRoll: 0.08 * sin(t * 1.1), headYaw: 0.06 * sin(t * 0.8),
    browL: 0.25 + 0.4 * left, browR: 0.25 + 0.4 * right, smile: 0.7, cowUp: 0.4,
    wide: 1.05 + 0.3 * sin(t * 7.3) * sin(t * 4.1),
  })
  quick.open += scene.mouth
  quick.headPitch += scene.mouth * 0.09
  quick.headY += scene.mouth * 0.006
}

const asking: Move = (pose, quick, t) => {
  // A hand up, like at school.
  set(pose, {
    yaw: -0.16, hipX: 0.015, sway: -0.12, hipRoll: -0.05, bow: 0.04,
    footLx: 0.02, footRx: 0.03, footRt: 0, footRz: 0.03,
    handRx: 0.11, handRy: 0.285, handRz: 0.05, elbowR: 0.4, curlR: -0.05,
    handLx: 0.055, handLy: -0.17, handLz: 0.09, curlL: 0.6, shrug: 0.012,
    headRoll: 0.28, headPitch: 0.06, headZ: 0.02,
    lidL: -0.02, lidR: -0.02, pupil: 1.12, browL: 1, browR: 0.75, browTilt: 0.24, slope: 0.08, smile: 0.35, wide: 0.55,
    cowUp: 0.7, cowCurl: 0.9, cowBend: 0.3,
  })
  const wave = during(t % 3.4, 0.5, 0.8, 1.9, 2.2)
  quick.handRx += wave * 0.045 * sin(t * 11)
  quick.wristR += wave * 0.35 * sin(t * 11 - 0.6)
  quick.lift += wave * 0.004 * abs(sin(t * 11))
}

const sorry: Move = (pose, quick, t) => {
  set(pose, {
    yaw: -0.24, bow: 0.1, bend: 0.26, hipZ: -0.02, hipY: -0.018, shrug: 0.03,
    footLx: -0.02, footRx: -0.02, toesOut: -0.34, knees: 0,
    // Rubs the back of his head.
    handLx: 0.105, handLy: 0.15, handLz: -0.085, elbowL: 1.1, curlL: 1.1, wristL: 0.5,
    handRx: 0.06, handRy: -0.21, handRz: 0.07, curlR: 0.7,
    headPitch: -0.2, headRoll: 0.2, headYaw: 0.04, headY: -0.012, gazeY: 0.75, gazeX: -0.1,
    lidL: 0.2, lidR: 0.2, lowLid: 0, slope: 0.36, browL: 0.7, browR: 0.7, browTilt: 0.5, smile: -0.7, wide: 0.6, blush: 0.75,
    cowUp: -1,
  })
  const rub = during(t % 3, 0.2, 0.4, 1.7, 1.9)
  quick.handLy += 0.016 * sin(t * 10) * rub
  quick.handLz += 0.012 * cos(t * 10) * rub
  quick.cowBend += 0.12 * sin(t * 10) * rub
  quick.footRt += 0.12 * max(0, sin(t * 1.7))
}

export const activities: Record<BuddyActivity, Move> = { idle, sleeping, listening, thinking, working, talking, asking, sorry }

// ── Little things he does when nothing happens: [seconds, move] ──────────

const lookAround: Move = (pose, _quick, t) => {
  const left = during(t, 0, 0.4, 1.4, 1.7)
  const right = during(t, 1.6, 2, 3, 3.4)
  pose.headYaw += -0.85 * left + 0.7 * right
  pose.headPitch += 0.14 * right
  pose.gazeX += -0.7 * left + 0.7 * right
  pose.twist += -0.25 * left + 0.25 * right
  pose.browL += 0.5 * right
  pose.cowBend += 0.5 * left - 0.5 * right
}
const stretch: Move = (pose, quick, t) => {
  // Arms up, a long yawn, then everything drops.
  const up = during(t, 0.1, 0.9, 2.5, 2.9)
  for (const side of ['L', 'R'] as const) {
    pose[`hand${side}x`] += (0.1 - pose[`hand${side}x`]) * up
    pose[`hand${side}y`] += (0.33 - pose[`hand${side}y`]) * up
    pose[`hand${side}z`] += (-0.02 - pose[`hand${side}z`]) * up
    pose[`elbow${side}`] += up
    pose[`lid${side}`] += up * 0.95
    pose[`curl${side}`] += up * 0.9
    pose[`foot${side}t`] -= up * 0.25
  }
  pose.squash += 0.07 * up - 0.06 * during(t, 2.7, 2.9, 3, 3.3)
  pose.bend -= 0.24 * up
  pose.headPitch += 0.3 * up
  pose.open += 0.95 * up
  pose.wide -= 0.35 * up
  pose.slope += 0.2 * up
  quick.sway += 0.025 * sin(t * 13) * during(t, 1.2, 1.4, 2.3, 2.5)
}
const scratch: Move = (pose, quick, t) => {
  const on = during(t, 0.1, 0.5, 2, 2.4)
  pose.handRx += (0.06 - pose.handRx) * on
  pose.handRy += (0.33 - pose.handRy) * on
  pose.handRz += (0.0 - pose.handRz) * on
  pose.elbowR += on * 0.9
  pose.headRoll -= 0.18 * on
  pose.lidR += 0.7 * on
  pose.lidL += 0.2 * on
  pose.smile -= 0.4 * on
  quick.handRx += 0.018 * sin(t * 24) * on
  quick.headRoll += 0.012 * sin(t * 24) * on
  quick.cowBend += 0.3 * sin(t * 24) * on
}
const music: Move = (pose, quick, t) => {
  // Headphones on, eyes shut, bobbing.
  const on = during(t, 0.2, 0.9, 7, 7.6)
  const beat = t * TAU * 0.95
  pose.phones = max(pose.phones, on)
  pose.lidL += on * 0.95
  pose.lidR += on * 0.95
  pose.bendLid += on * 1.3
  pose.smile += on * 0.4
  quick.headPitch -= on * 0.13 * max(0, sin(beat))
  quick.headRoll += on * 0.09 * sin(beat / 2)
  quick.hipX += on * 0.018 * sin(beat / 2)
  quick.hipY -= on * 0.012 * (0.5 + 0.5 * sin(beat))
  quick.sway += on * 0.08 * sin(beat / 2 + 0.6)
  quick.footLt += on * 0.4 * max(0, sin(beat))
  quick.handRz += on * 0.04 * sin(beat)
  quick.handRy += on * 0.03 * sin(beat)
}
const rock: Move = (pose, quick, t) => {
  // Heels and toes.
  const on = during(t, 0, 0.4, 3.2, 3.6)
  const way = sin(t * 3.2)
  pose.handRx += (-0.03 - pose.handRx) * on
  pose.handRy += (-0.16 - pose.handRy) * on
  pose.handRz += (0.12 - pose.handRz) * on
  pose.gazeY += 0.8 * on
  pose.headPitch += 0.16 * on
  pose.smile -= 0.5 * on
  pose.wide -= 0.55 * on
  pose.open += 0.12 * on
  quick.hipZ += on * 0.03 * way
  quick.hipY += on * 0.012 * abs(way)
  quick.footLt += on * 0.35 * -way
  quick.footRt += on * 0.35 * -way
}
export const fidgets: [number, Move][] = [[3.6, lookAround], [3.6, stretch], [2.6, scratch], [7.8, music], [3.8, rock]]

// ── How he gets about ────────────────────────────────────────────────────

interface Stride {
  /** Rounds of both feet per second, half a step, share of the time a foot is down, height of a lifted foot. */
  pace: number
  reach: number
  down: number
  high: number
}
const strides = {
  walk: { pace: 2.2, reach: 0.085, down: 0.6, high: 0.055 },
  run: { pace: 3.4, reach: 0.15, down: 0.36, high: 0.12 },
} satisfies Record<string, Stride>
/** How fast the ground passes under his feet, in units a second: move him so fast and his feet do not slide. */
export const groundSpeed = {
  walk: (2 * strides.walk.reach * strides.walk.pace) / strides.walk.down,
  run: (2 * strides.run.reach * strides.run.pace) / strides.run.down,
}

/** One foot, by its place in the round: on the ground it goes back evenly, in the air it swings forwards. */
const step = (quick: Pose, side: 'L' | 'R', at: number, { reach, down, high }: Stride) => {
  const u = ((at % 1) + 1) % 1
  if (u < down) {
    const v = u / down
    quick[`foot${side}z`] += reach * (1 - 2 * v)
    quick[`foot${side}t`] += 0.35 * smooth(1 - v * 5) - 0.55 * smooth(v * 3 - 2)
    quick[`foot${side}y`] += 0.022 * smooth(v * 3 - 2)
  } else {
    const v = (u - down) / (1 - down)
    quick[`foot${side}z`] += reach * (2 * smooth(v) - 1)
    quick[`foot${side}y`] += high * sin(v * PI) ** 0.8 + 0.022 * (1 - smooth(v * 4))
    quick[`foot${side}t`] += -0.55 * (1 - smooth(v * 1.6)) + 0.35 * smooth(v * 2 - 1) - (high > 0.1 ? 0.8 * sin(v * PI) : 0)
  }
}

const walk: Move = (pose, quick, t, { facing }) => {
  back(pose, bodyParts)
  back(pose, armParts)
  set(pose, { yaw: facing * 1.15, headYaw: facing * 0.85 + pose.headYaw * 0.4, bow: 0.05, bend: 0.03, toesOut: 0.08, laptop: 0 })
  const at = t * strides.walk.pace
  step(quick, 'L', at, strides.walk)
  step(quick, 'R', at + 0.5, strides.walk)
  const swing = cos(at * TAU)
  quick.hipY += -0.008 + 0.014 * cos((at - 0.3) * 2 * TAU)
  quick.hipRoll += 0.06 * sin(at * TAU)
  quick.hipYaw -= 0.16 * swing
  quick.twist += 0.34 * swing
  quick.sway -= 0.05 * sin(at * TAU)
  quick.headY += 0.005 * cos((at - 0.42) * 2 * TAU)
  quick.headPitch += 0.03 * cos((at - 0.45) * 2 * TAU)
  quick.headRoll += 0.035 * sin(at * TAU)
  quick.handLz -= 0.1 * swing
  quick.handRz += 0.1 * swing
  quick.handLy += 0.02 * abs(swing)
  quick.handRy += 0.02 * abs(swing)
}

const run: Move = (pose, quick, t, { facing }) => {
  back(pose, bodyParts)
  back(pose, armParts)
  set(pose, {
    yaw: facing * 1.2, headYaw: facing * 0.95, bow: 0.26, bend: 0.12, headPitch: -0.02, toesOut: 0.04, laptop: 0,
    handLx: 0.06, handRx: 0.06, handLy: -0.115, handRy: -0.115, handLz: 0.06, handRz: 0.06, elbowL: 0.2, elbowR: 0.2, curlL: 1.2, curlR: 1.2,
    browL: 0.1, browR: 0.1, browTilt: -0.15, lowLid: 0.1, open: 0.3, smile: 1, cowUp: -0.2,
  })
  const at = t * strides.run.pace
  step(quick, 'L', at, strides.run)
  step(quick, 'R', at + 0.5, strides.run)
  const swing = cos((at - 0.02) * TAU)
  const bounce = cos((at - 0.68) * 2 * TAU)
  quick.lift += 0.032 * max(0, bounce) + 0.004
  quick.hipY += 0.014 * min(0, bounce)
  quick.squash += 0.035 * bounce
  quick.hipYaw -= 0.22 * swing
  quick.twist += 0.5 * swing
  quick.bend += 0.04 * bounce
  quick.headPitch += 0.05 * cos((at - 0.8) * 2 * TAU)
  quick.handLz -= 0.155 * swing
  quick.handRz += 0.155 * swing
  quick.handLy += 0.045 * abs(swing)
  quick.handRy += 0.045 * abs(swing)
}

/** Heights and widths his hands and seat keep to, so that they can be put exactly on the edge of a window. */
export const reaches = { hangY: 0.93, hangX: 0.2, seatY: 0.205, peekY: 0.625, peekX: 0.135, climbX: 0.215, wallZ: -0.15 }

/** Quick reach up, long pull down; `off` is how far the hand is off the wall meanwhile. */
const pull = (at: number): { height: number; off: number } => {
  const u = ((at % 1) + 1) % 1
  return u < 0.3 ? { height: smooth(u / 0.3), off: sin((u / 0.3) * PI) } : { height: 1 - (u - 0.3) / 0.7, off: 0 }
}
const climb: Move = (pose, quick, t, { facing, still, grips, activity }) => {
  back(pose, bodyParts)
  back(pose, armParts)
  const at = still ? 0.42 : t * 1.15
  const [left, right] = [pull(at), pull(at + 0.5)]
  // Beside an edge he holds that edge with both hands; without one he climbs the flat wall, back to the viewer.
  const x = facing * reaches.climbX
  const spread = facing ? 0 : 0.2
  const [nearZ, farZ] = facing ? [0.05, -0.1] : [reaches.wallZ, reaches.wallZ]
  const [leftZ, rightZ] = facing > 0 ? [farZ, nearZ] : [nearZ, farZ]
  const off = facing ? -facing * 0.05 : 0
  const offZ = facing ? 0 : 0.06
  grips.handL.set(x - spread + off * left.off, 0.63 + 0.25 * left.height, leftZ + offZ * left.off)
  grips.handR.set(x + spread + off * right.off, 0.63 + 0.25 * right.height, rightZ + offZ * right.off)
  // The foot goes up with the other hand.
  const foot = facing ? x - facing * 0.045 : 0
  const apart = facing ? 0 : 0.12
  grips.footL.set(foot - apart + off * right.off, 0.1 + 0.17 * right.height, (facing ? leftZ : reaches.wallZ + 0.04) + offZ * right.off)
  grips.footR.set(foot + apart + off * left.off, 0.1 + 0.17 * left.height, (facing ? rightZ : reaches.wallZ + 0.04) + offZ * left.off)
  set(pose, {
    yaw: facing ? facing * (PI - 0.95) : PI, holdL: 1, holdR: 1, holdFeet: 1, knees: facing ? 0.45 : 1.5, toesOut: facing ? 0.1 : 0.9,
    footLt: 0.55, footRt: 0.55, lift: 0.06, lean: facing * 0.05, hipZ: facing ? -0.045 : 0.02, bow: facing ? -0.06 : 0.02, bend: 0.12, shrug: 0.03,
    curlL: 0.95, curlR: 0.95, elbowL: 0.15, elbowR: 0.15,
    headYaw: facing ? facing * 2 : PI, headPitch: 0.3, laptop: 0,
  })
  if (!still) {
    const swing = sin(at * TAU + 0.6)
    quick.hipRoll += 0.13 * swing
    quick.sway -= 0.2 * swing
    quick.twist += 0.16 * swing
    quick.lift += 0.022 * cos(at * 2 * TAU + 1)
    quick.headRoll += 0.08 * swing
    return
  }
  // One hand holds, the one further from the edge works or hangs; when it hangs he looks back at the viewer.
  const [free, holding] = facing > 0 ? (['L', 'R'] as const) : (['R', 'L'] as const)
  grips[`hand${holding}`].y = 0.86
  grips[`foot${holding}`].y = 0.11
  grips[`foot${free}`].y = 0.23
  if (activity === 'working') {
    const tap = during(t % 2.6, 0.1, 0.25, 1.5, 1.7) * abs(sin(t * 11))
    grips[`hand${free}`].set(x + facing * 0.055 + 0.02 * sin(t * 3.1), 0.68 + 0.03 * sin(t * 2.2), farZ + 0.045 * tap)
    set(pose, { [`curl${free}`]: 0.1, headPitch: 0 })
    return
  }
  set(pose, {
    [`hold${free}`]: 0, [`hand${free}x`]: 0.12, [`hand${free}y`]: -0.19, [`hand${free}z`]: 0.02,
    lean: facing * 0.16, headYaw: facing * 0.75, headPitch: 0.02, headRoll: facing * -0.1, twist: facing * -0.3,
  })
}

const hang: Move = (pose, quick, t, { grips }) => {
  const swing = sin(t * 2.5)
  back(pose, bodyParts)
  back(pose, armParts)
  grips.handL.set(reaches.hangX, reaches.hangY - 0.03, 0.12)
  grips.handR.set(-reaches.hangX, reaches.hangY - 0.03, 0.12)
  set(pose, {
    yaw: 0, holdL: 1, holdR: 1, curlL: 1.25, curlR: 1.25, elbowL: 0.4, elbowR: 0.4, shrug: 0.045, lift: 0.115, dangle: 1,
    footLt: -0.45, footRt: -0.45, footLz: -0.015, footRz: -0.015, knees: 0.1, toesOut: 0.12, bend: -0.05, laptop: 0,
  })
  quick.hipX += 0.045 * swing
  quick.hipRoll -= 0.2 * sin(t * 2.5 - 0.3)
  quick.sway += 0.1 * sin(t * 2.5 - 0.2)
  quick.headRoll += 0.08 * sin(t * 2.5 - 0.7)
  const kick = sin(t * 5)
  quick.footLz += 0.035 * kick
  quick.footRz -= 0.035 * kick
  quick.footLy += 0.02 * max(0, kick)
  quick.footRy += 0.02 * max(0, -kick)
}

const sit: Move = (pose, quick, t, { activity }) => {
  const arms = activity === 'idle' || activity === 'sleeping'
  back(pose, bodyParts)
  set(pose, {
    yaw: pose.yaw * 0.7 - 0.3, hipY: 0.005, dangle: 1, knees: 0.25, toesOut: 0.2,
    footLy: 0.085, footRy: 0.085, footLz: 0.14, footRz: 0.14, footLt: -0.2, footRt: -0.2, bend: 0.08,
  })
  if (arms) {
    // Leans on both hands beside him.
    back(pose, armParts)
    set(pose, { handLx: 0.1, handLy: -0.225, handLz: -0.03, handRx: 0.1, handRy: -0.225, handRz: -0.03, curlL: -0.6, curlR: -0.6, shrug: 0.015 })
  }
  if (activity === 'working') set(pose, { bow: 0.08, bend: 0.22, handLy: -0.11, handRy: -0.11 })
  const kick = t * 3.1
  quick.footLz += 0.032 * sin(kick)
  quick.footRz += 0.032 * sin(kick + 2.4)
  quick.footLt += 0.22 * sin(kick - 0.6)
  quick.footRt += 0.22 * sin(kick + 1.8)
}

const peek: Move = (pose, quick, t, { grips }) => {
  back(pose, bodyParts)
  back(pose, armParts)
  grips.handL.set(reaches.peekX, reaches.peekY - 0.02, 0.17)
  grips.handR.set(-reaches.peekX, reaches.peekY - 0.02, 0.17)
  const duck = during(t % 7, 4.6, 4.9, 5.4, 5.6)
  set(pose, {
    yaw: 0, holdL: 1, holdR: 1, curlL: 1.3, curlR: 1.3, elbowL: -0.2, elbowR: -0.2, bow: 0.05, headPitch: 0.02, laptop: 0,
    headRoll: 0.12 * sin(t * 0.9), browL: 0.6, browR: 0.6, lift: -0.13 * duck,
  })
  quick.lift += 0.006 * sin(t * 1.9)
}

const fall: Move = (pose, quick, t, { facing }) => {
  back(pose, bodyParts)
  back(pose, armParts)
  set(pose, {
    yaw: facing * 0.7, handLx: 0.19, handRx: 0.19, handLy: 0.2, handRy: 0.2, handLz: 0.02, handRz: 0.02, elbowL: 0.6, elbowR: 0.6, curlL: -0.2, curlR: -0.2,
    footLx: 0.045, footRx: 0.045, footLy: 0.07, footRy: 0.035, footLz: 0.05, footRz: -0.05, footLt: -0.4, footRt: -0.5, knees: 0.6,
    dangle: 0.5, squash: 0.08, bow: 0.1, headPitch: -0.08, lidL: -0.05, lidR: -0.05, pupil: 0.72, browL: 1.2, browR: 1.2, browTilt: 0.35,
    open: 0.75, wide: 0.7, smile: 0.2, laptop: 0, cowUp: 1,
  })
  quick.handLy += 0.06 * sin(t * 15)
  quick.handRy += 0.06 * sin(t * 15 + 2)
  quick.handLz += 0.05 * cos(t * 15)
  quick.handRz += 0.05 * cos(t * 15 + 2)
  quick.footLz += 0.04 * sin(t * 13)
  quick.footRz -= 0.04 * sin(t * 13)
}

const carried: Move = (pose, quick, t) => {
  // Hangs by the hood like a kitten: shoulders up, everything else limp.
  const swing = sin(t * 3.4)
  back(pose, bodyParts)
  back(pose, armParts)
  set(pose, {
    yaw: 0, lift: 0.06, shrug: 0.05, dangle: 1, bow: -0.05, bend: 0.08, squash: 0.05, knees: 0.4, footLy: 0.02, footRy: 0.035, footLt: -0.35, footRt: -0.35,
    handLx: 0.13, handRx: 0.13, handLy: -0.13, handRy: -0.13, handLz: 0.09, handRz: 0.09, elbowL: 0.4, elbowR: 0.4,
    lidL: 0, lidR: 0, pupil: 0.85, browL: 0.9, browR: 0.9, browTilt: 0.2, smile: -0.05, wide: 0.55, laptop: 0,
  })
  quick.lean += 0.07 * swing
  quick.footLz += 0.04 * swing
  quick.footRz -= 0.04 * swing
}

export const gaits: Record<Exclude<Gait, 'stand'>, Move> = { walk, run, climb, hang, sit, peek, fall, carried }

// ── One-shot moves: [seconds, move]. Each ends where it began. ───────────

const hop = (t: number, from: number, to: number, height: number) => {
  const u = (t - from) / (to - from)
  return u > 0 && u < 1 ? 4 * height * u * (1 - u) : 0
}
const wake: Move = (_pose, quick, t) => {
  // A start: down, up with wide eyes, and settled.
  const jump = hop(t, 0.12, 0.42, 0.075)
  quick.lift += jump
  quick.squash += -0.16 * during(t, 0, 0.08, 0.1, 0.18) + 0.12 * during(t, 0.12, 0.2, 0.3, 0.42) - 0.13 * during(t, 0.4, 0.46, 0.48, 0.7)
  const big = during(t, 0.08, 0.16, 0.5, 0.8)
  quick.lidL -= 0.25 * big
  quick.lidR -= 0.25 * big
  quick.browL += 0.8 * big
  quick.browR += 0.8 * big
  quick.cowUp += 0.9 * big
  quick.open += 0.3 * big
  quick.shrug += 0.035 * during(t, 0.1, 0.2, 0.35, 0.6)
}
const done: Move = (pose, quick, t) => {
  // Winds up, spins once in the air with a fist up, lands, beams.
  const up = during(t, 0.24, 0.36, 1.05, 1.45)
  quick.lift += hop(t, 0.26, 0.84, 0.17)
  quick.spin += TAU * smooth((t - 0.2) / 0.62)
  quick.squash += -0.24 * during(t, 0, 0.16, 0.2, 0.3) + 0.12 * during(t, 0.24, 0.34, 0.55, 0.82) - 0.2 * during(t, 0.82, 0.88, 0.92, 1.15)
  pose.handRx += (0.17 - pose.handRx) * up
  pose.handRy += (0.34 - pose.handRy) * up
  pose.handRz += (0.1 - pose.handRz) * up
  pose.elbowR += 0.7 * up
  pose.curlR += (1.3 - pose.curlR) * up
  pose.handLy += 0.09 * up
  pose.handLx += 0.03 * up
  pose.elbowL += 0.5 * up
  pose.laptop *= 1 - up
  const glad = during(t, 0.3, 0.45, 1.7, 2)
  pose.lidL += (1 - pose.lidL) * glad
  pose.lidR += (1 - pose.lidR) * glad
  pose.bendLid += (0.9 - pose.bendLid) * glad
  pose.browL += (0.9 - pose.browL) * glad
  pose.browR += (0.9 - pose.browR) * glad
  pose.browTilt *= 1 - glad
  pose.slope *= 1 - glad
  pose.smile += (1.2 - pose.smile) * glad
  pose.wide += (1.35 - pose.wide) * glad
  pose.open += 0.55 * glad
  pose.blush += 0.4 * glad
  quick.footLy += 0.05 * during(t, 0.28, 0.4, 0.6, 0.82)
  quick.footLz -= 0.05 * during(t, 0.28, 0.4, 0.6, 0.82)
  quick.footLt -= 0.6 * during(t, 0.28, 0.4, 0.6, 0.82)
}
const pet: Move = (pose, quick, t) => {
  // Leans into the hand.
  const on = during(t, 0, 0.25, 1.5, 2)
  pose.lidL += (1 - pose.lidL) * on
  pose.lidR += (1 - pose.lidR) * on
  pose.bendLid += (0.9 - pose.bendLid) * on
  pose.smile += (1.1 - pose.smile) * on
  pose.blush += 0.6 * on
  pose.shrug += 0.03 * on
  pose.browL += 0.4 * on
  pose.browR += 0.4 * on
  quick.squash -= 0.035 * on * (1 + sin(t * 9))
  quick.headRoll += on * 0.13 * sin(t * 4.5)
  quick.cowUp -= on * 0.9
}
const land: Move = (_pose, quick, t) => {
  const low = Math.exp(-t * 5.5) * during(t, 0, 0.05, 1, 1.3)
  quick.squash -= 0.42 * low * cos(t * 13)
  quick.hipY -= 0.07 * low
  quick.bend += 0.3 * low
  quick.handLx += 0.1 * low
  quick.handRx += 0.1 * low
  quick.handLy += 0.12 * low
  quick.handRy += 0.12 * low
  quick.lidL += 0.8 * low
  quick.lidR += 0.8 * low
}
const fetch: Move = (pose, quick, t) => {
  // "On it": two fingers to the brow, a nod.
  const up = during(t, 0, 0.16, 0.55, 0.85)
  pose.handRx += (0.055 - pose.handRx) * up
  pose.handRy += (0.27 - pose.handRy) * up
  pose.handRz += (0.13 - pose.handRz) * up
  pose.elbowR += 0.8 * up
  pose.curlR *= 1 - up
  pose.lidR += 0.9 * up
  pose.smile += 0.5 * up
  pose.browL += 0.6 * up
  quick.headPitch -= 0.16 * during(t, 0.2, 0.32, 0.36, 0.55)
  quick.squash += 0.05 * up - 0.08 * during(t, 0.6, 0.72, 0.76, 1)
}
export type Reaction = 'wake' | 'done' | 'pet' | 'land' | 'fetch'
export const reactions: Record<Reaction, [number, Move]> = {
  wake: [1, wake], done: [2, done], pet: [2, pet], land: [1.3, land], fetch: [1.1, fetch],
}
