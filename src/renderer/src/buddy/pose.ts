/**
 * Everything a move can set. Lengths are in Buddy's units (he is about 1 tall), angles in radians.
 * Zero is standing as he was modelled, except where a comment says otherwise.
 */
export const atEase = {
  // The whole of him. yaw: 0 to the viewer, over 0 to the right. squash: under 0 flat, over 0 tall.
  // spin is a turn on top of yaw that the head goes along with.
  yaw: 0,
  spin: 0,
  tip: 0,
  lean: 0,
  lift: 0,
  squash: 0,
  // Trunk. bow, bend: forwards. sway: to his left.
  hipX: 0,
  hipY: 0,
  hipZ: 0,
  bow: 0,
  hipRoll: 0,
  hipYaw: 0,
  bend: 0.03,
  twist: 0,
  sway: 0,
  shrug: 0,
  // The head keeps its own direction, whatever the body does. headYaw 0 looks at the viewer, headPitch over 0 up.
  headX: 0,
  headY: 0,
  headZ: 0,
  headYaw: 0,
  headPitch: 0,
  headRoll: 0,
  // Hands, seen from the shoulder: outwards, up, forwards. curl shuts the fingers. elbow: over 0 lifts it outwards.
  handLx: 0.075,
  handLy: -0.225,
  handLz: 0.045,
  handRx: 0.075,
  handRy: -0.225,
  handRz: 0.045,
  curlL: 0.35,
  curlR: 0.35,
  wristL: 0,
  wristR: 0,
  elbowL: 0,
  elbowR: 0,
  // How much a hand or the feet stick to a place in the world (see Grips) instead.
  holdL: 0,
  holdR: 0,
  holdFeet: 0,
  // Feet: outwards, up, forwards, toes up. dangle: they follow the hips instead of the ground.
  footLx: 0,
  footLy: 0,
  footLz: 0,
  footLt: 0,
  footRx: 0,
  footRy: 0,
  footRz: 0,
  footRt: 0,
  toesOut: 0.16,
  knees: 0.2,
  dangle: 0,
  // Face
  lidL: 0.17,
  lidR: 0.17,
  lowLid: 0.03,
  slope: 0.08,
  bendLid: -0.5,
  gazeX: 0,
  gazeY: 0,
  pupil: 1,
  browL: 0,
  browR: 0,
  browTilt: 0,
  open: 0,
  wide: 1,
  smile: 0.6,
  blush: 0.55,
  // The cowlick acts for him. up: 1 perked, -1 hanging. bend: to his left. curl: rolls in.
  cowUp: 0,
  cowBend: 0,
  cowCurl: 0,
  // Gear: headphones 0 round the neck, 1 on the ears. hood: 1 over his head. laptop: 1 out.
  phones: 0,
  hood: 0,
  laptop: 0,
}

export type Channel = keyof typeof atEase
export type Pose = Record<Channel, number>
export const channels = Object.keys(atEase) as Channel[]

export const stillPose = (): Pose => Object.fromEntries(channels.map((name) => [name, 0])) as Pose

/** How fast each part answers (swings per second) and how much it overshoots (1 = not at all). */
function feel(name: Channel): [number, number] {
  if (/^(lid|lowLid|bendLid|slope|gaze|blush)/.test(name)) return [7, 0.9]
  if (/^(open|wide|smile|pupil)/.test(name)) return [6, 0.8]
  if (name.startsWith('brow')) return [4.5, 0.55]
  if (name.startsWith('cow')) return [3.2, 0.4]
  if (name.startsWith('head')) return [2.8, 0.62]
  if (/^(hand|elbow|wrist|curl)/.test(name)) return [3.2, 0.68]
  if (name.startsWith('hold') || name === 'dangle') return [3.6, 1]
  if (name.startsWith('foot') || name === 'knees' || name === 'toesOut') return [3.6, 0.85]
  if (name === 'yaw') return [2.3, 0.78]
  if (name === 'squash') return [4, 0.38]
  if (name === 'phones' || name === 'hood') return [2.4, 0.8]
  if (name === 'laptop') return [3.2, 0.6]
  return [2.7, 0.64]
}

/** Follows a pose like something with weight: late, then a little too far, then there. */
export class SpringPose {
  readonly value: Pose = { ...atEase }
  readonly speed: Pose = stillPose()
  private readonly feels = channels.map((name) => [name, ...feel(name)] as const)

  follow(target: Pose, seconds: number): void {
    for (const [name, hz, damping] of this.feels) {
      const w = hz * Math.PI * 2
      this.speed[name] += (w * w * (target[name] - this.value[name]) - 2 * damping * w * this.speed[name]) * seconds
      this.value[name] += this.speed[name] * seconds
    }
  }
}
