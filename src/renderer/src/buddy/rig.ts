import { Group, Quaternion, Vector3, type Object3D } from 'three'
import type { Pose } from './pose'
import type { Joint } from './shape'

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)
const turn = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle)
const aim = (from: Vector3, to: Vector3) =>
  new Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize())
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))
const sides = [['L', 1], ['R', -1]] as const

/** Places in the world around him that hands and feet can hold on to. */
export interface Grips {
  handL: Vector3
  handR: Vector3
  footL: Vector3
  footR: Vector3
}

/** A soft part that swings after what it hangs on: weights on springs. */
interface Link {
  joint: Joint
  reach: Vector3
  tip: Vector3
  speed: Vector3
  stiff: number
  drag: number
}

/** Puts the bones where a pose says, bends arms and legs, and lets hair, strings, hood and hem swing. */
export class Rig {
  /** Turn, squash and height of the whole person. */
  readonly root = new Group()
  /** Blows on everything soft, e.g. upwards while he falls. */
  readonly wind = new Vector3()
  /** Where every joint is, inside `root`. */
  private readonly place = new Map<Joint, { at: Vector3; turn: Quaternion }>()
  private readonly swings: Link[][]
  private settled = false

  constructor(
    mesh: Object3D,
    private readonly joints: Map<string, Joint>,
  ) {
    this.root.add(mesh)
    for (const joint of joints.values()) this.place.set(joint, { at: joint.at.clone(), turn: new Quaternion() })
    const links = (names: string[], end: Vector3, stiff: number[], drag: number): Link[] =>
      names.map((name, i) => {
        const next = names[i + 1]
        const reach = next ? this.joint(next).offset.clone() : end
        return { joint: this.joint(name), reach, tip: new Vector3(), speed: new Vector3(), stiff: stiff[i]!, drag }
      })
    this.swings = [
      links(['cow1', 'cow2', 'cow3'], new Vector3(0.063, -0.018, 0.01), [520, 260, 170], 0.15),
      ...sides.map(([side]) => links([`string${side}1`, `string${side}2`], new Vector3(0, -0.06, 0.012), [200, 150], 0.14)),
      links(['hem'], new Vector3(0, -0.09, 0), [260], 0.22),
      links(['hood'], new Vector3(0, -0.03, -0.08), [900], 0.3),
    ]
  }

  private joint(name: string): Joint {
    return this.joints.get(name)!
  }

  /** Where a joint is now, in the space of whatever holds him. */
  spot(name: string): Vector3 {
    return this.place.get(this.joint(name))!.at.clone().applyMatrix4(this.root.matrix)
  }

  private set(name: string, facing: Quaternion, offset?: Vector3): void {
    const joint = this.joint(name)
    const place = this.place.get(joint)!
    joint.bone.position.copy(offset ?? joint.offset)
    if (joint.parent) {
      const parent = this.place.get(joint.parent)!
      place.at.copy(joint.bone.position).applyQuaternion(parent.turn).add(parent.at)
      joint.bone.quaternion.copy(parent.turn).invert().multiply(facing)
    } else {
      place.at.copy(joint.bone.position)
      joint.bone.quaternion.copy(facing)
    }
    place.turn.copy(facing)
  }

  private facing(name: string): Quaternion {
    return this.place.get(this.joint(name))!.turn
  }

  apply(pose: Pose, grips: Grips, seconds: number): void {
    const { root } = this
    const tall = Math.exp(clamp(pose.squash, -0.6, 0.6))
    root.position.y = pose.lift
    root.rotation.set(pose.tip, pose.yaw + pose.spin, pose.lean, 'ZYX')
    root.scale.set(1 / Math.sqrt(tall), tall, 1 / Math.sqrt(tall))
    root.updateMatrix()
    const inwards = root.matrix.clone().invert()

    // Trunk
    const hips = turn(Y, pose.hipYaw).multiply(turn(X, pose.bow)).multiply(turn(Z, -pose.hipRoll))
    this.set('hips', hips, this.joint('hips').offset.clone().add(new Vector3(pose.hipX, pose.hipY, pose.hipZ)))
    const half = turn(Y, pose.twist / 2).multiply(turn(X, pose.bend / 2)).multiply(turn(Z, -pose.sway / 2))
    this.set('spine', hips.clone().multiply(half))
    const chest = this.facing('spine').clone().multiply(half)
    this.set('chest', chest)
    this.set('hem', this.facing('spine').clone().slerp(hips, 0.5))
    this.set('hood', chest)

    // Head
    const headYaw = clamp(pose.headYaw - pose.yaw, -1.5, 1.5)
    const head = turn(Y, headYaw).multiply(turn(X, -pose.headPitch)).multiply(turn(Z, -pose.headRoll))
    const neck = chest.clone().slerp(head, 0.4)
    this.set('neck', neck)
    const reach = new Vector3(pose.headX, pose.headY, pose.headZ).applyQuaternion(neck.clone().invert())
    this.set('head', head, reach.add(this.joint('head').offset))
    this.gear(pose, chest, head)

    for (const [side, s] of sides) {
      const shoulder = this.joint(`arm${side}1`)
      const lifted = shoulder.offset.clone().add(new Vector3(-s * pose.shrug * 0.4, pose.shrug, 0))
      const hand = new Vector3(s * pose[`hand${side}x`], pose[`hand${side}y`], pose[`hand${side}z`]).add(lifted)
      hand.applyQuaternion(chest).add(this.place.get(this.joint('chest'))!.at)
      hand.lerp(grips[`hand${side}`].clone().applyMatrix4(inwards), clamp(pose[`hold${side}`], 0, 1))
      const elbow = new Vector3(s * (0.75 + pose[`elbow${side}`]), -0.75 + pose[`elbow${side}`] * 1.3, -0.6)
      this.reach(`arm${side}`, hand, elbow.applyQuaternion(chest), lifted)
      const wrist = this.facing(`arm${side}2`).clone().multiply(turn(Z, -s * pose[`wrist${side}`]))
      this.set(`arm${side}3`, wrist, this.joint(`arm${side}3`).bone.position.clone())
      this.set(`grip${side}`, wrist.clone().multiply(turn(Z, -s * pose[`curl${side}`])))

      const foot = this.joint(`leg${side}3`).at.clone()
      foot.add(new Vector3(s * pose[`foot${side}x`], pose[`foot${side}y`], pose[`foot${side}z`]))
      const carried = foot.clone().sub(this.joint('hips').at).applyQuaternion(hips).add(this.place.get(this.joint('hips'))!.at)
      foot.lerp(carried, clamp(pose.dangle, 0, 1))
      foot.lerp(grips[`foot${side}`].clone().applyMatrix4(inwards), clamp(pose.holdFeet, 0, 1))
      const knee = new Vector3(s * pose.knees * 1.4, pose.knees * 0.35, 1)
      this.reach(`leg${side}`, foot, knee.applyQuaternion(hips.clone().slerp(new Quaternion(), 0.5)))
      const sole = turn(Y, s * pose.toesOut).multiply(turn(X, -pose[`foot${side}t`]))
      sole.premultiply(new Quaternion().slerp(hips, pose.dangle))
      this.set(`leg${side}3`, sole, this.joint(`leg${side}3`).bone.position.clone())
      this.set(`string${side}1`, chest.clone().slerp(new Quaternion(), 0.6))
      this.set(`string${side}2`, chest.clone().slerp(new Quaternion(), 0.75))
    }

    const cow = head.clone().multiply(turn(Z, -pose.cowBend * 0.5)).multiply(turn(X, -0.5 * Math.max(0, -pose.cowUp)))
    cow.multiply(turn(Z, pose.cowUp > 0 ? pose.cowUp * 0.3 : pose.cowUp * 0.7))
    this.set('cow1', cow)
    const roll = (amount: number) => turn(Z, -amount)
    const next = pose.cowUp > 0 ? -pose.cowUp * 0.45 : -pose.cowUp * 0.85
    this.set('cow2', cow.clone().multiply(roll(next + pose.cowBend * 0.5 + pose.cowCurl * 0.7)))
    this.set('cow3', this.facing('cow2').clone().multiply(roll(next + pose.cowBend * 0.5 + pose.cowCurl * 0.9)))
    for (const chain of this.swings) this.swing(chain, seconds)
    this.settled = true
  }

  /** Headphones, hood and laptop. */
  private gear(pose: Pose, chest: Quaternion, head: Quaternion): void {
    const on = clamp(pose.phones, 0, 1.1)
    const chestAt = this.place.get(this.joint('chest'))!.at
    const back = chest.clone().invert()
    const round = new Vector3(0, 0.128, 0.03)
    const ears = new Vector3(0, 0.13, -0.005).applyQuaternion(head).add(this.place.get(this.joint('head'))!.at)
    const at = round.lerp(ears.sub(chestAt).applyQuaternion(back), on)
    at.y += Math.sin(clamp(on, 0, 1) * Math.PI) * 0.12
    at.z -= Math.sin(clamp(on, 0, 1) * Math.PI) * 0.1
    this.set('phones', chest.clone().multiply(turn(X, -1.62)).slerp(head, on), at)
    this.joint('phones').bone.scale.setScalar(0.72 + 0.24 * on)

    const hood = clamp(pose.hood, 0, 1.15)
    this.set('hair', head)
    this.joint('hair').bone.scale.setScalar(1 - 0.14 * clamp(hood, 0, 1))
    this.set('cowl', head.clone().multiply(turn(X, (1 - hood) * -1.1)))
    this.joint('cowl').bone.scale.setScalar(hood < 0.03 ? 0 : 0.35 + 0.69 * hood)
    this.joint('hood').bone.scale.setScalar(1 - 0.45 * clamp(hood, 0, 1))

    const laptop = clamp(pose.laptop, 0, 1.2)
    const lap = new Vector3(0, 0.035, 0.0).add(this.joint('laptop').offset)
    this.set('laptop', new Quaternion(), lap.applyQuaternion(this.facing('hips').clone().invert()))
    this.joint('laptop').bone.scale.setScalar(laptop < 0.03 ? 0 : laptop)
    this.set('lid', turn(X, 0.3 - (1 - laptop) * 1.4))
  }

  /** Two bones that bend so that the third joint reaches a point. `pole` is where the elbow or knee likes to go. */
  private reach(name: string, target: Vector3, pole: Vector3, offset?: Vector3): void {
    const [upper, lower, end] = [1, 2, 3].map((n) => this.joint(`${name}${n}`)) as [Joint, Joint, Joint]
    const body = this.place.get(upper.parent!)!
    const from = (offset ?? upper.offset).clone().applyQuaternion(body.turn).add(body.at)
    const way = target.clone().sub(from)
    const far = Math.max(way.length(), 0.04)
    way.normalize()
    // Short cartoon limbs rather stretch than miss.
    const stretch = Math.max(1, far / (lower.offset.length() + end.offset.length() - 0.002))
    const [a, b] = [lower.offset.length() * stretch, end.offset.length() * stretch]
    const along = clamp((far * far + a * a - b * b) / (2 * far), -a, a)
    const out = Math.sqrt(Math.max(0, a * a - along * along))
    pole.addScaledVector(way, -pole.dot(way)).normalize()
    const bent = from.clone().addScaledVector(way, along).addScaledVector(pole, out)

    const first = aim(lower.offset.clone().applyQuaternion(body.turn), bent.clone().sub(from)).multiply(body.turn)
    this.set(`${name}1`, first, offset)
    const second = aim(end.offset.clone().applyQuaternion(first), target.clone().sub(bent)).multiply(first)
    this.set(`${name}2`, second, lower.offset.clone().multiplyScalar(stretch))
    this.set(`${name}3`, second, end.offset.clone().multiplyScalar(stretch))
  }

  private swing(chain: Link[], seconds: number): void {
    const { matrix } = this.root
    const inwards = matrix.clone().invert()
    const steps = Math.max(1, Math.ceil(seconds * 120))
    const dt = seconds / steps
    const carry = new Quaternion()
    for (const link of chain) {
      const name = link.joint.bone.name
      const place = this.place.get(link.joint)!
      const wanted = carry.clone().multiply(place.turn)
      this.set(name, wanted)
      // The spring lives outside his turns and hops, so those throw the soft parts about.
      const goal = link.reach.clone().applyQuaternion(wanted).add(place.at).applyMatrix4(matrix)
      goal.addScaledVector(this.wind, link.reach.length() * Math.min(1, 200 / link.stiff))
      if (!this.settled) link.tip.copy(goal)
      const drag = Math.exp(-2 * link.drag * Math.sqrt(link.stiff) * dt)
      for (let i = 0; i < steps; i++) {
        link.speed.addScaledVector(goal.clone().sub(link.tip), link.stiff * dt).multiplyScalar(drag)
        link.tip.addScaledVector(link.speed, dt)
      }
      const swung = aim(link.reach.clone().applyQuaternion(wanted), link.tip.clone().applyMatrix4(inwards).sub(place.at))
      this.set(name, swung.clone().multiply(wanted))
      carry.premultiply(swung)
    }
  }
}
