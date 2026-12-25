import * as THREE from 'three'
import type { BuddyActivity } from '@shared/types'
import type { BuddyActor } from '@/buddy/index'
import type { P3 } from './kit'

type Going = 'stand' | 'walk' | 'run' | 'climb' | 'sit'

/** The alpha of the town's picture says how blurred a place is. Buddy is always sharp. */
export function inPicture(object: THREE.Object3D): void {
  object.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return
    for (const material of [part.material].flat() as THREE.Material[]) {
      material.blending = THREE.CustomBlending
      material.blendSrc = THREE.OneFactor
      material.blendDst = THREE.ZeroFactor
      material.blendSrcAlpha = THREE.ZeroFactor
      material.blendDstAlpha = THREE.ZeroFactor
    }
  })
}

export interface Step {
  /** Where he goes for this step, and how. */
  to: P3
  by: Going
  /** What he does there, looking which way (0 is to the viewer), and for how many seconds. */
  stay?: { gait: Going; activity: BuddyActivity; turn: number; seconds: number }
}

const speeds: Record<Going, number> = { stand: 1, walk: 0.85, run: 2.4, climb: 0.6, sit: 1 }

/** Lets Buddy walk through a round of steps, again and again. */
export function createWalker(buddy: BuddyActor) {
  let round: Step[] = []
  let index = 0
  let left = 0
  let there = true
  const at = buddy.object.position

  const begin = () => {
    const step = round[index]
    if (!step) return
    there = false
    buddy.setActivity('idle')
    buddy.setGait(step.by, 0)
  }
  const arrive = (step: Step) => {
    there = true
    left = step.stay?.seconds ?? 0
    if (!step.stay) return
    buddy.object.rotation.y = step.stay.turn
    buddy.setGait(step.stay.gait, 0)
    buddy.setActivity(step.stay.activity)
  }
  return {
    /** A new round of steps. He starts right at the first one. */
    follow(steps: Step[]) {
      round = steps
      index = 0
      const first = steps[0]
      buddy.object.visible = first !== undefined
      if (!first) return
      at.set(...first.to)
      arrive(first)
    },
    update(seconds: number) {
      const step = round[index]
      if (!step) return
      if (there) {
        left -= seconds
        if (left <= 0 && round.length > 1) {
          index = (index + 1) % round.length
          begin()
        }
      } else {
        const way = new THREE.Vector3(...step.to).sub(at)
        const far = way.length()
        const reach = speeds[step.by] * seconds
        if (far <= reach) {
          at.set(...step.to)
          arrive(step)
        } else {
          at.addScaledVector(way, reach / far)
          // Climbing, he turns his back to the viewer by himself.
          const turn = step.by === 'climb' ? 0 : Math.atan2(way.x, way.z)
          const off = THREE.MathUtils.euclideanModulo(turn - buddy.object.rotation.y + Math.PI, Math.PI * 2) - Math.PI
          buddy.object.rotation.y += off * Math.min(1, seconds * 8)
        }
      }
      buddy.update(seconds)
    },
  }
}
