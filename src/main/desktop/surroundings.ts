import { type Display, screen } from 'electron'
import type { Box, Neighbour, Point } from './legs'
import { isEmptyTitleBar, windowsOnScreen } from './win32'

/** Free space in a title bar that his legs need, left and right of him and downwards. */
const LEGS = { across: [-26, 0, 26], down: [6, 20] }

export const displayAt = (point: Point): Display =>
  screen.getDisplayNearestPoint({ x: Math.round(point.x), y: Math.round(point.y) })

/** The part of the screen above the taskbar. */
export function groundAt(point: Point): Box {
  const { x, y, width, height } = displayAt(point).workArea
  return { left: x, right: x + width, top: y, bottom: y + height }
}

/** Between CSS pixels, in which he is moved, and real ones, in which Windows thinks. */
export function scalingAt(point: Point) {
  const { bounds, scaleFactor } = displayAt(point)
  const origin = screen.dipToScreenPoint({ x: bounds.x, y: bounds.y })
  return {
    real: ({ x, y }: Point): Point => ({
      x: Math.round(origin.x + (x - bounds.x) * scaleFactor),
      y: Math.round(origin.y + (y - bounds.y) * scaleFactor),
    }),
    css: ({ left, top, right, bottom }: Box): Box => ({
      left: bounds.x + (left - origin.x) / scaleFactor,
      top: bounds.y + (top - origin.y) / scaleFactor,
      right: bounds.x + (right - origin.x) / scaleFactor,
      bottom: bounds.y + (bottom - origin.y) / scaleFactor,
    }),
  }
}

/** The window in front, when it is on this screen. */
export function neighbour(ground: Box): Neighbour | null {
  const [front] = windowsOnScreen()
  if (!front) return null
  const box = scalingAt({ x: ground.left + 1, y: ground.top + 1 }).css(front)
  return box.right > ground.left && box.left < ground.right ? { id: front.id, ...box } : null
}

/** Whether another window has come between the user and this place on a window's edge. */
export function isCovered(id: bigint, { x, y }: Point): boolean {
  const { css } = scalingAt({ x, y })
  for (const window of windowsOnScreen()) {
    if (window.id === id) return false
    const { left, top, right, bottom } = css(window)
    if (x > left && x < right && y > top - 4 && y < bottom) return true
  }
  return false
}

/** Whether his legs would hang over nothing but empty title bar. */
export function roomForLegs(window: Neighbour, x: number): boolean {
  const { real } = scalingAt({ x, y: window.top })
  return LEGS.across.every((dx) =>
    LEGS.down.every((dy) => {
      const point = real({ x: x + dx, y: window.top + dy })
      return isEmptyTitleBar(window.id, point.x, point.y)
    }),
  )
}

/** A place on the upper edge: an empty one if there is any, so that he never covers a tab or a button. */
export function seat(window: Neighbour): { x: number; legsMayDangle: boolean } {
  // Further in on a wide window, because its title is on the left.
  const from = window.left + Math.max(70, Math.min(200, (window.right - window.left) / 4))
  const places = Array.from({ length: Math.max(1, Math.floor((window.right - 70 - from) / 30)) }, (_, i) => from + i * 30)
  const free = places.filter((x) => roomForLegs(window, x))
  const choice = free.length > 0 ? free : places
  return { x: choice[Math.floor(Math.random() * choice.length)]!, legsMayDangle: free.length > 0 }
}
