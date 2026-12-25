import * as THREE from 'three'

export interface Pose {
  target: THREE.Vector3
  yaw: number
  pitch: number
  distance: number
  /** How far the middle of the picture moves to the left, in CSS pixels, to make room for a panel. */
  shift: number
}

const FOV = 21
const ease = (t: number) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2)
const clamp = THREE.MathUtils.clamp

/** Distance from which `size` units fill the height of the picture. */
export const distanceFor = (size: number) => size / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2))

/** A slow camera on a long lens. It flies between places and lets the user look around within limits. */
export function createCamera(calm: () => boolean) {
  const camera = new THREE.PerspectiveCamera(FOV, 1.9, 4, 260)
  let from: Pose | null = null
  let goal: Pose = { target: new THREE.Vector3(0, 3, 0), yaw: 0, pitch: 0.25, distance: 50, shift: 0 }
  const now: Pose = { ...goal, target: goal.target.clone() }
  let progress = 1
  let seconds = 1.6
  // What the user adds by dragging and with the wheel, and where it is on its way there.
  const wish = { yaw: 0, pitch: 0, zoom: 1 }
  const hand = { yaw: 0, pitch: 0, zoom: 1 }

  return {
    camera,
    get flying() {
      return progress < 1
    },
    get distance() {
      return now.distance * hand.zoom
    },
    flyTo(next: Pose, jump = false) {
      from = { ...now, target: now.target.clone() }
      goal = next
      progress = jump ? 1 : 0
      seconds = calm() ? 0.5 : clamp(from.target.distanceTo(next.target) * 0.05 + 1.1, 1.2, 2.2)
      wish.yaw = wish.pitch = 0
      wish.zoom = 1
      if (jump) Object.assign(now, goal, { target: goal.target.clone() })
    },
    orbit(dx: number, dy: number) {
      wish.yaw = clamp(wish.yaw - dx * 0.0032, -0.62, 0.62)
      wish.pitch = clamp(wish.pitch + dy * 0.0024, -0.13, 0.42)
    },
    zoom(by: number) {
      wish.zoom = clamp(wish.zoom * Math.exp(by * 0.0011), 0.5, 1.3)
    },
    update(step: number, time: number, width: number, height: number) {
      if (progress < 1 && from) {
        progress = Math.min(1, progress + step / seconds)
        const t = ease(progress)
        now.target.lerpVectors(from.target, goal.target, t)
        now.yaw = THREE.MathUtils.lerp(from.yaw, goal.yaw, t)
        now.pitch = THREE.MathUtils.lerp(from.pitch, goal.pitch, t)
        // Pull back a little on the way, like a crane shot.
        const lift = Math.sin(Math.PI * t) * from.target.distanceTo(goal.target) * 0.22
        now.distance = Math.exp(THREE.MathUtils.lerp(Math.log(from.distance), Math.log(goal.distance), t)) + lift
        now.shift = THREE.MathUtils.lerp(from.shift, goal.shift, t)
      }
      const follow = 1 - Math.exp(-step * 7)
      hand.yaw += (wish.yaw - hand.yaw) * follow
      hand.pitch += (wish.pitch - hand.pitch) * follow
      hand.zoom += (wish.zoom - hand.zoom) * follow
      const drift = calm() ? 0 : 1
      const yaw = now.yaw + hand.yaw + Math.sin(time * 0.07) * 0.045 * drift
      const pitch = now.pitch + hand.pitch + Math.sin(time * 0.053 + 1) * 0.012 * drift
      const distance = now.distance * hand.zoom
      camera.position.set(
        now.target.x + Math.sin(yaw) * Math.cos(pitch) * distance,
        now.target.y + Math.sin(pitch) * distance,
        now.target.z + Math.cos(yaw) * Math.cos(pitch) * distance,
      )
      camera.lookAt(now.target)
      camera.aspect = width / height
      camera.setViewOffset(width, height, now.shift, 0, width, height)
      camera.updateMatrixWorld()
    },
  }
}
