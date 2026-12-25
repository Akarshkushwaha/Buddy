/**
 * The land rises away from the viewer in terraces, like the seats of a theatre, so that no building hides another.
 * Places are given out in a fixed order: a project keeps its place when others are added.
 */
export interface Place {
  x: number
  y: number
  z: number
  turn: number
  row: number
}

const PITCH = 8.2
const STEP = 7.3
export const STREET_WIDTH = 1.5

export const rowHeight = (row: number) => 1 + row * 2.5
/** Places of a row by number. Rows further back are spread wider, so that distance does not push them behind the front ones. */
export const across = (row: number, step: number) => step * STEP * (1 + row * 0.11)
/** The terraces bend towards the viewer at their ends. */
export const rowBend = (x: number) => 0.012 * x * x
const rowDepth = (row: number, x: number) => 2.2 - row * PITCH + rowBend(x)
/** Where the street of a row runs. */
export const streetDepth = (row: number, x: number) => rowDepth(row, x) + 3.75
/** The front edge of a terrace: a wall down to the terrace below, or the quay. */
export const edgeDepth = (row: number, x: number) => rowDepth(row, x) + (row === 0 ? 6.1 : 5.0)

// Every other row is shifted by half a step, so the back rows show in the gaps of the front rows.
const order: [row: number, step: number][] = [
  [0, 0], [1, -0.5], [0, 1], [1, 0.5], [0, -1],
  [1, 1.5], [2, 0], [1, -1.5], [2, 1], [2, -1],
  [0, 2], [0, -2], [2, 2], [2, -2], [3, 0.5], [3, -0.5], [3, 1.5], [3, -1.5],
]

export function placeOf(index: number): Place {
  // More than the first four rows hold: further rows of five, for as long as it takes.
  const past = index - order.length
  const [row, step] = order[index] ?? [4 + Math.floor(past / 5), ((past % 5) - 2) + (Math.floor(past / 5) % 2 ? 0.5 : 0)]
  const x = across(row, step)
  return { x, y: rowHeight(row), z: rowDepth(row, x), turn: (index % 2 ? 0.13 : -0.13) - x * 0.006, row }
}

export interface LandSize {
  /** Half the width. */
  half: number
  rows: number
}

export function landFor(count: number): LandSize {
  const places = Array.from({ length: Math.max(1, count) }, (_, i) => placeOf(i))
  return {
    half: Math.max(...places.map(({ x }) => Math.abs(x))) + 5.4,
    rows: Math.max(...places.map(({ row }) => row)) + 1,
  }
}
