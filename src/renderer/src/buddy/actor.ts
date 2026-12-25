import { Color, Group, Matrix4, Object3D, SkinnedMesh, Vector3, Vector4 } from 'three'
import { gradeAt, type Grade } from '@shared/grade'
import type { BuddyActivity } from '@shared/types'
import { gradeLight, makeLight } from './light'
import { activities, fidgets, gaits, reactions, type Move, type Reaction, type Scene } from './moves'
import { clothMaterial, faceMaterial, makeFace } from './paint'
import { atEase, channels, SpringPose, stillPose, type Pose } from './pose'
import { Rig } from './rig'
import { buddyGeometry, buddySkeleton } from './shape'

/** 'carried': the pointer holds him by the hood. */
export type Gait = 'stand' | 'walk' | 'run' | 'climb' | 'hang' | 'sit' | 'peek' | 'fall' | 'carried'

export interface BuddyActor {
  /** Stands on y = 0, looks to +z, about 1 unit tall. */
  object: Object3D
  setActivity(activity: BuddyActivity): void
  /** 0 to 1, called every frame while he talks. */
  setMouth(open: number): void
  /** -1 to 1 around him, to the right and down; null looks where he likes. */
  lookAt(target: { x: number; y: number } | null): void
  /** -1 left, 0 to the viewer, 1 right. For climb: the side of the edge. */
  setGait(gait: Gait, facing: -1 | 0 | 1): void
  /** Climbing without moving on: he holds on with one hand and works with the other. */
  setStill(still: boolean): void
  react(kind: Reaction): void
  setGrade(grade: Grade): void
  /** Towards the sun, in the world. */
  setSun(direction: Vector3): void
  update(seconds: number): void
  /** False while he only breathes: then fewer pictures a second are enough. */
  readonly lively: boolean
  /** Where a joint is, in the space of `object`. */
  spot(joint: string): Vector3
  dispose(): void
}

/** The light ring on his headphones: colour, how bright, how fast it breathes. */
const lamps: Record<BuddyActivity, [string, number, number]> = {
  idle: ['#8FE8D8', 0.45, 0.2],
  sleeping: ['#8FE8D8', 0.2, 0.18],
  listening: ['#B4FFEA', 1, 1.1],
  thinking: ['#FFD27A', 0.9, 0.7],
  working: ['#FFB03A', 1, 0.9],
  talking: ['#B4FFEA', 0.9, 0],
  asking: ['#FF8FA0', 1, 1.4],
  sorry: ['#FF7A6B', 0.6, 0.3],
}

const step = 1 / 60

/** A move that started at a time, and the last quick part of the one before it, which fades out. */
class Track {
  private move: Move | null = null
  private time = 0
  private readonly quick = stillPose()
  private readonly left = stillPose()

  play(move: Move | null): void {
    if (move === this.move) return
    const share = this.share
    for (const name of channels) this.left[name] += this.quick[name] * share
    for (const name of channels) this.quick[name] = 0
    this.move = move
    this.time = 0
  }

  private get share(): number {
    return Math.min(1, this.time / 0.22)
  }

  run(pose: Pose, sum: Pose, scene: Scene, seconds: number): void {
    this.time += seconds
    const fade = Math.exp(-seconds * 14)
    for (const name of channels) this.quick[name] = 0
    this.move?.(pose, this.quick, this.time, scene)
    const share = this.share
    for (const name of channels) {
      this.left[name] *= fade
      sum[name] += this.quick[name] * share + this.left[name]
    }
  }
}

/** `calm`: for people who asked for less motion; then he does nothing of his own accord. */
export function createBuddy({ random = Math.random, calm = false }: { random?: () => number; calm?: boolean } = {}): BuddyActor {
  const light = makeLight()
  const face = makeFace()
  const status = { value: new Vector4() }
  const geometry = buddyGeometry()
  const { joints, skeleton, root } = buddySkeleton()
  const materials = [faceMaterial(light, face), clothMaterial(light, status)]
  const mesh = new SkinnedMesh(geometry, materials)
  mesh.add(root)
  // With a matrix given, three keeps the pose he was modelled in.
  mesh.bind(skeleton, new Matrix4())
  mesh.castShadow = true
  mesh.frustumCulled = false
  const rig = new Rig(mesh, joints)
  const object = new Group()
  object.add(rig.root)

  const springs = new SpringPose()
  const scene: Scene = {
    activity: 'idle', gait: 'stand', facing: 0, still: false, mouth: 0,
    grips: { handL: new Vector3(0.2, 0.9, 0), handR: new Vector3(-0.2, 0.9, 0), footL: new Vector3(0.08, 0.08, 0), footR: new Vector3(-0.08, 0.08, 0) },
  }
  const grips = { handL: scene.grips.handL.clone(), handR: scene.grips.handR.clone(), footL: scene.grips.footL.clone(), footR: scene.grips.footR.clone() }
  const acting = new Track()
  const fidgeting = new Track()
  const going = new Track()
  acting.play(activities.idle)
  let shots: { move: Move; time: number; length: number }[] = []
  let look: { x: number; y: number } | null = null
  let clock = 0
  let changed = 0
  let fidget = { until: 0, next: 3 + random() * 4 }
  let blink = { at: 1.5, twice: false }
  let glance = { x: 0, y: 0, until: 0 }
  let mouthWanted = 0
  let final: Pose = { ...atEase }
  const lampColor = new Color()

  const advance = (seconds: number): Pose => {
    clock += seconds
    scene.mouth += (mouthWanted - scene.mouth) * Math.min(1, seconds * 28)
    const pose: Pose = { ...atEase }
    const quick = stillPose()
    acting.run(pose, quick, scene, seconds)

    const free = !calm && scene.activity === 'idle' && (scene.gait === 'stand' || scene.gait === 'sit') && !shots.length && !look
    if (!free || clock > fidget.until) fidgeting.play(null)
    if (!free) fidget.next = Math.max(fidget.next, clock + 2)
    else if (clock > fidget.next) {
      const [length, move] = fidgets[Math.floor(random() * fidgets.length)]!
      fidgeting.play(move)
      fidget = { until: clock + length, next: clock + length + 5 + random() * 9 }
    }
    fidgeting.run(pose, quick, scene, seconds)
    going.run(pose, quick, scene, seconds)

    for (const shot of shots) {
      shot.time += seconds
      shot.move(pose, quick, shot.time, scene)
    }
    shots = shots.filter((shot) => shot.time < shot.length)

    // Eyes: to where he is told, or small glances of his own.
    if (look) {
      pose.gazeX = look.x
      pose.gazeY = look.y
      if (scene.gait !== 'climb') {
        pose.headYaw += look.x * 0.55
        pose.headPitch += look.y * 0.3
      }
    } else if (scene.activity === 'idle' || scene.activity === 'talking' || scene.activity === 'listening') {
      if (clock > glance.until) {
        const wide = scene.activity === 'idle' ? 1 : 0.35
        glance = { x: (random() * 1.6 - 0.8) * wide, y: (random() * 0.9 - 0.4) * wide, until: clock + 0.7 + random() * 2.4 }
        if (random() < 0.45) glance = { x: 0, y: 0, until: glance.until }
      }
      pose.gazeX += glance.x
      pose.gazeY += glance.y
      pose.headYaw += glance.x * 0.2
      pose.headPitch += glance.y * 0.1
    }

    springs.follow(pose, seconds)
    for (const name of channels) quick[name] += springs.value[name]

    // Breath and blinks go on whatever he does.
    const breath = Math.sin(clock * 1.9)
    quick.shrug += 0.0035 * breath
    quick.bend -= 0.012 * breath
    quick.headY += 0.0025 * Math.sin(clock * 1.9 - 0.5)
    if (clock > blink.at) blink = { at: clock + (blink.twice ? 0.24 : 1.8 + random() * 3.4), twice: !blink.twice && random() < 0.2 }
    const since = blink.at - clock
    const shut = since < 0.15 ? Math.sin((1 - since / 0.15) * Math.PI) : 0
    quick.lidL = Math.max(quick.lidL, shut)
    quick.lidR = Math.max(quick.lidR, shut)

    const near = 1 - Math.exp(-seconds * 26)
    for (const name of ['handL', 'handR', 'footL', 'footR'] as const) grips[name].lerp(scene.grips[name], near)
    return quick
  }

  const showFace = (pose: Pose) => {
    face.gaze.value.set(pose.gazeX, pose.gazeY).clampLength(0, 1)
    face.lids.value.set(pose.lidL, pose.lidR, pose.lowLid, 0)
    face.slope.value = pose.slope
    face.bendLid.value = pose.bendLid
    face.pupil.value = pose.pupil
    face.brows.value.set(pose.browL, pose.browR, pose.browTilt, 0)
    face.mouth.value.set(Math.min(1, Math.max(0, pose.open)), Math.max(0.3, pose.wide), pose.smile, 0)
    face.blush.value = pose.blush
    const [color, bright, pace] = lamps[scene.activity]
    lampColor.lerp(new Color(color), 0.2)
    const pulse = scene.activity === 'talking' ? 0.35 + scene.mouth * 0.65 : 0.72 + 0.28 * Math.sin(clock * pace * Math.PI * 2)
    status.value.set(lampColor.r, lampColor.g, lampColor.b, bright * pulse)
  }

  const actor: BuddyActor = {
    object,
    setActivity(activity) {
      if (activity === scene.activity) return
      if (scene.activity === 'sleeping') actor.react('wake')
      scene.activity = activity
      acting.play(activities[activity])
      changed = clock
      blink.at = Math.min(blink.at, clock + 0.15)
    },
    setMouth(open) {
      mouthWanted = Math.min(1, Math.max(0, open))
    },
    lookAt(target) {
      if (target && (!look || Math.hypot(target.x - look.x, target.y - look.y) > 0.04)) changed = clock
      look = target && { x: target.x, y: -target.y }
    },
    setGait(gait, facing) {
      if (gait === scene.gait && facing === scene.facing) return
      if (gait !== scene.gait) going.play(gait === 'stand' ? null : gaits[gait])
      if ((scene.gait === 'fall' || scene.gait === 'carried') && (gait === 'stand' || gait === 'sit')) actor.react('land')
      scene.gait = gait
      scene.facing = facing
      rig.wind.set(gait === 'run' ? -facing * 0.9 : gait === 'walk' ? -facing * 0.2 : 0, gait === 'fall' ? 1.8 : 0, 0)
      changed = clock
    },
    setStill(still) {
      scene.still = still
    },
    react(kind) {
      const [length, move] = reactions[kind]
      shots = shots.filter((shot) => shot.move !== move)
      shots.push({ move, time: 0, length })
      changed = clock
    },
    setGrade(grade) {
      gradeLight(light, grade)
    },
    setSun(direction) {
      light.sunFrom.value.copy(direction).normalize()
    },
    update(seconds) {
      const time = Math.min(seconds, 0.25)
      const steps = Math.max(1, Math.round(time / step))
      for (let i = 0; i < steps; i++) final = advance(time / steps)
      rig.apply(final, grips, time)
      showFace(final)
      object.updateWorldMatrix(true, false)
      const head = rig.spot('head').add(new Vector3(0, 0.15, 0)).applyMatrix4(object.matrixWorld)
      light.head.value.set(head.x, head.y, head.z, 0.2 * object.matrixWorld.getMaxScaleOnAxis())
    },
    get lively() {
      const calm = scene.activity === 'idle' || scene.activity === 'sleeping'
      return !calm || shots.length > 0 || clock < changed + 1.6 || clock < fidget.until + 0.8 || (scene.gait !== 'stand' && scene.gait !== 'peek')
    },
    spot: (joint) => rig.spot(joint),
    dispose() {
      geometry.dispose()
      skeleton.dispose()
      for (const material of materials) material.dispose()
    },
  }
  actor.setGrade(gradeAt(13))
  return actor
}
