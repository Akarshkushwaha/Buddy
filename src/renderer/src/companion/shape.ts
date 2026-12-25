export interface Tail {
  side: 'left' | 'right'
  /** Height of its tip, from the top of the bubble. */
  y: number
}

const TAIL = 24

/**
 * The outline of the bubble, cut by hand: bulging sides, no two corners alike, and a tail that bends to his mouth.
 * `side` is the side of the bubble that the tail grows out of.
 */
export function bubbleShape(width: number, height: number, { side, y }: Tail): string {
  const w = width
  const h = height
  const r = Math.min(24, h / 2.3)
  // Drawn with the tail on the right, and mirrored for the other side.
  const X = (x: number) => (side === 'right' ? x : w - x).toFixed(1)
  const p = (x: number, py: number) => `${X(x)} ${py.toFixed(1)}`
  const root = Math.min(Math.max(y, r * 0.8 + 11), h - r * 0.7 - 8)
  return [
    `M ${p(r * 1.15, 1)}`,
    `Q ${p(w * 0.46, -3)} ${p(w - r, 0.5)}`,
    `C ${p(w - r * 0.35, 1.5)} ${p(w + 0.5, r * 0.3)} ${p(w + 0.5, r * 0.95)}`,
    `L ${p(w + 1.5, root - 11)}`,
    `C ${p(w + 5, root - 5)} ${p(w + TAIL * 0.6, y - 3)} ${p(w + TAIL, y)}`,
    `C ${p(w + TAIL * 0.6, y + 5)} ${p(w + 7, root + 8)} ${p(w + 0.5, root + 8)}`,
    `L ${p(w - 0.5, Math.max(h - r * 0.9, root + 8))}`,
    `C ${p(w - 1, h - r * 0.25)} ${p(w - r * 0.4, h)} ${p(w - r * 1.1, h)}`,
    `Q ${p(w * 0.55, h + 3.5)} ${p(r * 0.95, h - 0.5)}`,
    `C ${p(r * 0.3, h - 1)} ${p(-0.5, h - r * 0.35)} ${p(0, h - r)}`,
    `Q ${p(-3, h * 0.5)} ${p(0.5, r * 1.1)}`,
    `C ${p(1, r * 0.3)} ${p(r * 0.4, 1.5)} ${p(r * 1.15, 1)}`,
    'Z',
  ].join(' ')
}
