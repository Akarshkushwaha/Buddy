import { PerspectiveCamera, Vector3 } from 'three'
import type { Gait } from './actor'
import { groundSpeed, reaches } from './moves'

/** The picture he is drawn in, in CSS pixels. A larger place shows the same picture, scaled. */
export const STAGE = { width: 200, height: 220 }
/** CSS pixels for one unit of his model. */
const UNIT = 150
const MIDDLE = 0.61

/** A long lens, a little above him: hardly any perspective, so that he fits the flat edges of windows. */
export function stageCamera(): PerspectiveCamera {
  const camera = new PerspectiveCamera(12, STAGE.width / STAGE.height, 1, 20)
  const far = STAGE.height / UNIT / 2 / Math.tan((6 * Math.PI) / 180)
  const above = 0.09
  camera.position.set(0, MIDDLE + far * Math.sin(above), far * Math.cos(above))
  camera.lookAt(0, MIDDLE, 0)
  camera.updateMatrixWorld()
  return camera
}

export type Point = { x: number; y: number }
const camera = stageCamera()
/** Where a place around him is in the picture. */
export function onStage(x: number, y: number, z = 0): Point {
  const p = new Vector3(x, y, z).project(camera)
  return { x: Math.round((p.x / 2 + 0.5) * STAGE.width), y: Math.round((0.5 - p.y / 2) * STAGE.height) }
}

const soles = onStage(0, 0, 0.03)
/** Where the pointer holds him while he is carried. */
export const HOOD = onStage(0, 0.62)
/** The point that rests on an edge: soles, seat or hands. */
export const CONTACT: Record<Gait, Point> = {
  stand: soles,
  walk: soles,
  run: soles,
  climb: soles,
  fall: soles,
  sit: onStage(0, reaches.seatY, 0.08),
  hang: onStage(0, reaches.hangY, 0.05),
  peek: onStage(0, reaches.peekY, 0.17),
  carried: HOOD,
}
/** While he climbs, the edge he holds is so far to the side of his contact point (times `facing`). */
export const CLIMB_EDGE = Math.round(reaches.climbX * UNIT)

const mouth = onStage(0, 0.65, 0.16)
/** Where the tail of a speech bubble points. */
export const MOUTH: Record<Gait, Point> = {
  stand: mouth,
  walk: mouth,
  run: mouth,
  sit: mouth,
  peek: mouth,
  climb: onStage(0, 0.72),
  hang: onStage(0, 0.77, 0.16),
  fall: mouth,
  carried: onStage(0, 0.71, 0.16),
}
/** Hair to chin, for stroking. */
export const HEAD = { top: onStage(0, 0.98).y, bottom: onStage(0, 0.6, 0.1).y }
/** CSS pixels a second at which his feet do not slide. */
export const SPEED = { walk: Math.round(groundSpeed.walk * UNIT), run: Math.round(groundSpeed.run * UNIT) }
