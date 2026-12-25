import * as THREE from 'three'
import { dice, type Kit, mix, type P2, type P3 } from './kit'
import { across, edgeDepth, type LandSize, type Place, rowHeight, streetDepth, STREET_WIDTH } from './layout'
import { colors } from './parts'
import { MAP_HEIGHT } from './paint'

const { wood, darkWood, iron, leaf, trim } = colors
const wallStone = '#cdb48f'

/** How far north the land goes. */
export const backOf = ({ rows }: LandSize) => edgeDepth(rows - 1, 0) - 10.4
/** The square of the world that the ground picture and the light map cover. */
export const spanOf = (size: LandSize) => Math.max(size.half * 2 + 8, 20 - backOf(size) * 2)

/** The outline of one terrace, in the same order as `rect`: along the front from left to right, then round the back. */
export function terrace(row: number, size: LandSize): P2[] {
  const half = size.half - row * 0.55
  const back = backOf(size) + row * 0.35
  const front = Array.from({ length: 33 }, (_, i): P2 => {
    const x = (i / 16 - 1) * half
    const corner = (Math.abs(x) / half) ** 12 * 2.4
    return [x, edgeDepth(row, x) - corner]
  })
  const side = front.at(-1)![1]
  const rear = Array.from({ length: 25 }, (_, i): P2 => {
    const a = ((i + 1) / 26) * Math.PI
    const wobble = 1 + 0.018 * Math.sin(a * 5 + row * 2) + 0.012 * Math.sin(a * 11 + 1)
    return [Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.5 * half * wobble, side + (back - side) * Math.sin(a) ** 0.55 * wobble]
  })
  return [...front, ...rear]
}

export function drawTerraces(kit: Kit, size: LandSize): void {
  for (let row = 0; row < size.rows; row++) {
    kit.paint({ color: row ? '#a98a68' : '#96765c' })
    kit.prism(terrace(row, size), row ? rowHeight(row - 1) - 0.4 : -1.4, rowHeight(row), 0.14)
  }
}

/** Stairs go up in the gaps between houses, on the other side of the middle in every row. */
const stairs = (row: number) => across(row, row % 2 ? 0 : 0.5)

/** Quay, retaining walls, stairs, rocks, lamps and all that does not belong to a project. */
export function drawFixtures(kit: Kit, size: LandSize, places: Place[], lampSpots: P3[]): void {
  const roll = dice(4)
  for (let row = 0; row < size.rows; row++) {
    const half = size.half - row * 0.55 - 0.6
    const foot = row ? rowHeight(row - 1) : -0.3
    const courses = Math.round((rowHeight(row) - foot) / 0.42)
    const tall = (rowHeight(row) - foot) / courses
    for (let c = 0; c < courses; c++) {
      let x = -half - roll() * 0.4
      while (x < half) {
        const w = 0.5 + roll() * 0.55
        const middle = x + w / 2
        if (Math.abs(middle) < half) {
          const corner = (Math.abs(middle) / (half + 0.6)) ** 12 * 2.4
          const slope = 0.024 * middle - Math.sign(middle) * (corner > 0.02 ? (corner * 12) / Math.max(1, Math.abs(middle)) : 0)
          kit.paint({ color: mix(wallStone, ['#a58a78', '#e3cfa8', '#b59a7c'][Math.floor(roll() * 3)]!, 0.2 + roll() * 0.45), ao: c ? 1 : 0.85 })
          kit.at(middle, foot + c * tall, edgeDepth(row, middle) - corner - 0.02 + roll() * 0.05, -Math.atan(slope), () => kit.box(0, 0, 0, w - 0.03, tall - 0.025, 0.24, 0.045))
        }
        x += w
      }
    }
    // Coping stones on top of the wall.
    for (let x = -half; x < half; x += 0.92) {
      const middle = x + 0.46
      const corner = (Math.abs(middle) / (half + 0.6)) ** 12 * 2.4
      if (corner > 0.7) continue
      kit.paint({ color: mix(trim, wallStone, 0.35 + roll() * 0.3) })
      kit.at(middle, rowHeight(row) - 0.03, edgeDepth(row, middle) - corner - 0.02, -Math.atan(0.024 * middle), () => kit.box(0, 0, 0, 0.9, 0.13, 0.42, 0.04))
    }
  }

  for (let row = 0; row + 1 < size.rows; row++) {
    const x = stairs(row)
    const z = edgeDepth(row + 1, x)
    const steps = 9
    const [from, rise] = [rowHeight(row), rowHeight(row + 1) - rowHeight(row)]
    for (let i = 0; i < steps; i++) {
      kit.paint({ color: mix(trim, wallStone, 0.4 + (i % 2) * 0.15) })
      kit.box(x, from - 0.1, z + 0.1 + (steps - i) * 0.12, 1.25, (rise * (i + 1)) / steps + 0.1, 0.3, 0.03)
    }
    for (const side of [-0.72, 0.72]) {
      kit.paint({ color: wallStone }).box(x + side, from - 0.1, z + 1.3, 0.22, 0.75, 0.24, 0.05).box(x + side, from - 0.1, z + 0.1, 0.22, rise + 0.55, 0.24, 0.05)
      kit.paint({ color: iron }).pole([x + side, from + 0.6, z + 1.3], [x + side, from + rise + 0.4, z + 0.1], 0.025, 4)
    }
  }

  // Rocks where the land meets the sea.
  const shore = terrace(0, size)
  shore.forEach(([x, z], i) => {
    if (i < 3 || i > 29) {
      for (let k = 0; k < 2; k++) {
        const r = 0.35 + roll() * 0.65
        kit.paint({ color: mix('#8d7a72', '#b59a7c', roll()) }).blob(x * 1.01 + (roll() - 0.5) * 1.4, -0.05, z + (roll() - 0.5) * 1.4, r, r * 0.7, r * 0.9, 0.2, roll() * 30)
      }
    }
  })
  for (let x = -size.half + 3; x < size.half - 2; x += 2.3) {
    kit.paint({ color: iron }).lathe(x, edgeDepth(0, x) - 0.35, [[0.1, 1], [0.08, 1.22], [0.13, 1.27], [0.13, 1.34], [0.02, 1.38]], 8)
  }
  drawPier(kit)

  for (const [x, y, z] of lampSpots) {
    kit.paint({ color: iron }).lathe(x, z, [[0.13, y - 0.05], [0.11, y + 0.1], [0.045, y + 0.2], [0.035, y + 1.75]], 7)
    kit.pole([x, y + 1.7, z], [x, y + 1.92, z + 0.22], 0.025, 4).pole([x, y + 1.92, z + 0.22], [x, y + 1.86, z + 0.38], 0.025, 4)
    kit.lathe(x, z + 0.38, [[0.17, y + 1.74], [0.05, y + 1.88], [0.02, y + 1.9]], 8)
    kit.paint({ color: '#ffe2a8', glass: 0.1 }).blob(x, y + 1.7, z + 0.38, 0.105, 0.105, 0.105, 0)
  }

  // A washing line behind the houses that somebody lives in.
  places.slice(0, 3).forEach((place, i) => {
    const [x, y, z] = [place.x + 2.55, place.y, place.z - 0.9]
    if (i === 0 && size.rows > 1) return
    kit.paint({ color: wood }).pole([x, y - 0.1, z], [x, y + 1.15, z], 0.035, 5).pole([x + 1.5, y - 0.1, z], [x + 1.5, y + 1.15, z], 0.035, 5)
    kit.paint({ color: trim }).pole([x, y + 1.08, z], [x + 1.5, y + 1.08, z], 0.01, 3)
    for (let k = 0; k < 4; k++) {
      kit.paint({ color: ['#fff2dc', '#e592a9', '#8fb7c9', '#f0b064'][(k + i) % 4]! })
      kit.cloth(3, 3, (u, v) => [x + 0.14 + k * 0.33 + u * 0.26, y + 1.07 - v * (0.36 + (k % 2) * 0.12), z + Math.sin(u * 4 + k) * 0.02], (_, v) => v * 0.7)
    }
  })
}

/** Where boats tie up. */
export const pier: P2 = [4.6, edgeDepth(0, 4.6)]

function drawPier(kit: Kit): void {
  const [x, z] = pier
  for (let i = 0; i < 12; i++) kit.paint({ color: mix(wood, darkWood, (i % 3) * 0.2) }).box(x, 0.5, z + 0.25 + i * 0.27, 1.1, 0.07, 0.25, 0.015)
  kit.paint({ color: darkWood })
  for (const dz of [0.4, 1.8, 3.2]) for (const side of [-0.55, 0.55]) kit.pole([x + side, -1, z + dz], [x + side, 0.85, z + dz], 0.075, 6)
}

// ── Plants ───────────────────────────────────────────────────────────────

export function drawTree(kit: Kit, x: number, y: number, z: number, size: number, roll: () => number): void {
  const bark = mix('#7d5a46', '#9b7354', roll())
  const green = ['#5f8f5a', '#78994d', '#4d8468', '#93a04c', '#d08a4a'][Math.floor(roll() ** 1.4 * 5)]!
  kit.at(x, y, z, roll() * 6, () => {
    if (roll() < 0.3) {
      // A slim cypress.
      kit.paint({ color: bark }).pole([0, -0.1, 0], [0, 0.4, 0], 0.07, 6)
      kit.paint({ color: mix(green, '#2f6b5c', 0.55), sway: 0.25 })
      for (const [h, r] of [[0.62, 0.36], [1.12, 0.4], [1.66, 0.32], [2.12, 0.2]] as const) kit.blob(0, h, 0, r, 0.44, r, 0.16, roll() * 20, true)
      return
    }
    kit.paint({ color: bark }).lathe(0, 0, [[0.16, -0.1], [0.09, 0.15], [0.075, 0.95]], 7)
    kit.pole([0, 0.6, 0], [0.32, 1.1, 0.1], 0.04, 5).pole([0, 0.7, 0], [-0.28, 1.15, -0.05], 0.035, 5)
    const lumps = 4 + Math.floor(roll() * 3)
    for (let i = 0; i < lumps; i++) {
      const a = (i / lumps) * Math.PI * 2 + roll()
      const out = i === 0 ? 0 : 0.34 + roll() * 0.12
      const r = i === 0 ? 0.56 : 0.34 + roll() * 0.14
      kit.paint({ color: mix(green, i % 2 ? '#e2c66a' : '#2f5f5c', 0.1 + roll() * 0.12), sway: 0.3 })
      kit.blob(Math.sin(a) * out, 1.42 + (i === 0 ? 0.16 : (roll() - 0.5) * 0.4), Math.cos(a) * out, r, r * 0.88, r, 0.2, roll() * 30, true)
    }
  }, size)
}

export function plantTrees(kit: Kit, size: LandSize, places: Place[]): void {
  const roll = dice(11)
  const planted: P2[] = []
  const back = backOf(size)
  for (let i = 0; i < 900 && planted.length < size.half * 3.2; i++) {
    const x = (roll() * 2 - 1) * (size.half - 1.1)
    const z = back + 1 + roll() * (edgeDepth(0, x) - back - 2)
    let row = 0
    while (row + 1 < size.rows && z < edgeDepth(row + 1, x) - 0.5) row++
    if (row + 1 < size.rows && z < edgeDepth(row + 1, x) + 0.8) continue
    const street = streetDepth(row, x)
    if (z > street - 1.1 && z < edgeDepth(row, x) + 0.2) continue
    if ((Math.abs(x) / size.half) ** 6 + Math.max(0, (edgeDepth(0, 0) - z) / (edgeDepth(0, 0) - back)) ** 9 > 0.72) continue
    // Nothing tall may stand in front of a house.
    if (places.some((p) => p.row === row && Math.abs(p.x - x) < 2.75 && z > p.z - 2.2)) continue
    if (places.some((p) => p.row === row && Math.abs(p.x - x) < 3.3 && z > p.z + 1)) continue
    if (Math.abs(x - stairs(row)) < 1.3 || planted.some(([px, pz]) => Math.hypot(px - x, pz - z) < 1.15)) continue
    planted.push([x, z])
    drawTree(kit, x, rowHeight(row), z, 0.85 + roll() * 0.65, roll)
    if (roll() < 0.6) kit.paint({ color: mix(leaf, '#4d8468', roll()), sway: 0.1 }).blob(x + 0.6, rowHeight(row) + 0.12, z + 0.35, 0.32, 0.24, 0.28, 0.2, roll() * 9)
  }
}

export function lampSpots(size: LandSize): P3[] {
  const spots: P3[] = []
  for (let row = 0; row < size.rows; row++) {
    const reach = size.half - 3 - row * 0.55
    // Between the houses, where they hide no sign.
    for (let k = -4; k <= 4; k++) {
      const x = across(row, k + (row % 2 ? 0 : 0.5)) - 1.1
      if (Math.abs(x) > reach) continue
      spots.push([x, rowHeight(row), streetDepth(row, x) - STREET_WIDTH / 2 - 0.22])
    }
  }
  return spots
}

// ── Pictures seen from above ─────────────────────────────────────────────

function canvasOf(pixels: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = pixels
  return canvas.getContext('2d', { willReadFrequently: true })!
}

export interface Yard extends Place {
  /** Half the width and depth of what stands there. */
  w: number
  d: number
  top: number
  worn: boolean
}

/** Grass, cobbles and paving, painted by hand (well, by code) onto one picture. */
export function paintGround(size: LandSize, yards: Yard[]): THREE.CanvasTexture {
  const pixels = 2048
  const span = spanOf(size)
  const k = pixels / span
  const c = canvasOf(pixels)
  const roll = dice(21)
  c.setTransform(k, 0, 0, k, pixels / 2, pixels / 2)
  c.fillStyle = '#92a95c'
  c.fillRect(-span / 2, -span / 2, span, span)
  for (let i = 0; i < 1500; i++) {
    c.fillStyle = ['#a5b566', '#7f9c58', '#b6b86a', '#86a562'][Math.floor(roll() * 4)]!
    c.globalAlpha = 0.16 + roll() * 0.2
    c.beginPath()
    c.ellipse((roll() - 0.5) * span, (roll() - 0.5) * span, 0.3 + roll() * 1.3, 0.2 + roll() * 0.7, roll() * 3, 0, 7)
    c.fill()
  }
  // Short strokes of grass.
  c.lineWidth = 0.035
  c.lineCap = 'round'
  for (let i = 0; i < 9000; i++) {
    const [x, z] = [(roll() - 0.5) * span, (roll() - 0.5) * span]
    c.strokeStyle = roll() < 0.5 ? '#c5c878' : '#6c8b50'
    c.globalAlpha = 0.35
    c.beginPath()
    c.moveTo(x, z)
    c.lineTo(x + (roll() - 0.5) * 0.08, z - 0.1 - roll() * 0.12)
    c.stroke()
  }
  c.globalAlpha = 1

  const along = (depth: (x: number) => number, width: number, color: string) => {
    c.strokeStyle = color
    c.lineWidth = width
    c.beginPath()
    for (let x = -size.half; x <= size.half; x += 0.5) c.lineTo(x, depth(x))
    c.stroke()
  }
  const stoneAt = (x: number, z: number, w: number, h: number, turn: number, color: string) => {
    c.save()
    c.translate(x, z)
    c.rotate(turn)
    c.fillStyle = color
    c.beginPath()
    c.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * 0.32)
    c.fill()
    c.restore()
  }

  for (const yard of yards) {
    c.save()
    c.translate(yard.x, yard.z)
    c.rotate(-yard.turn)
    c.fillStyle = yard.worn ? '#b9956a' : '#d9c39a'
    c.beginPath()
    c.roundRect(-yard.w - 0.7, -yard.d - 0.4, yard.w * 2 + 1.4, yard.d * 2 + 1.75, 0.5)
    c.fill()
    for (let i = 0; i < 70; i++) {
      c.globalAlpha = 0.3
      c.fillStyle = roll() < 0.5 ? '#e8d5ac' : '#a5815c'
      c.beginPath()
      c.ellipse((roll() - 0.5) * (yard.w * 2 + 1.2), yard.d + (roll() - 0.15) * 1.4, 0.05 + roll() * 0.2, 0.04 + roll() * 0.08, 0, 0, 7)
      c.fill()
    }
    c.globalAlpha = 1
    for (let i = 0; i < 6; i++) for (const side of [-0.25, 0.25]) stoneAt(side + (roll() - 0.5) * 0.06, yard.d + 0.55 + i * 0.36, 0.46, 0.3, (roll() - 0.5) * 0.12, mix('#efe0bd', '#c9ae86', roll()))
    c.restore()
  }

  for (let row = 0; row < size.rows; row++) {
    const middle = (x: number) => streetDepth(row, x)
    if (row === 0) along((x) => edgeDepth(0, x) - 0.95, 2, '#cbb38c')
    along(middle, STREET_WIDTH + 0.5, '#e2cfa6')
    along(middle, STREET_WIDTH + 0.08, '#8d7a78')
    for (let x = -size.half; x < size.half; x += 0.235) {
      for (let lane = 0; lane < 7; lane++) {
        const z = middle(x) + (lane - 3) * 0.213
        stoneAt(x + (lane % 2) * 0.117 + (roll() - 0.5) * 0.02, z, 0.2, 0.18, 0.024 * x, mix(['#b9a295', '#c7b09b', '#a8958f', '#d0b897'][Math.floor(roll() * 4)]!, '#8d7a78', roll() * 0.25))
      }
    }
    if (row === 0) {
      for (let x = -size.half; x < size.half; x += 0.62) {
        for (let lane = 0; lane < 3; lane++) stoneAt(x + (lane % 2) * 0.3, edgeDepth(0, x) - 0.45 - lane * 0.5, 0.58, 0.46, 0.024 * x, mix('#e6d3ab', '#bda17a', roll() * 0.8))
      }
    } else {
      const x = stairs(row - 1)
      for (let i = 0; i < 4; i++) stoneAt(x, edgeDepth(row, x) - 0.35 - i * 0.32, 1.2, 0.28, 0, mix('#efe0bd', '#c9ae86', roll()))
    }
    if (row + 1 < size.rows) {
      const x = stairs(row)
      for (let z = edgeDepth(row + 1, x) + 1.5; z < middle(x) - 0.8; z += 0.36) {
        for (const side of [-0.27, 0.27]) stoneAt(x + side, z, 0.5, 0.3, (roll() - 0.5) * 0.1, mix('#efe0bd', '#c9ae86', roll()))
      }
    }
  }
  const texture = new THREE.CanvasTexture(c.canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.flipY = false
  texture.anisotropy = 8
  return texture
}

export interface Glow {
  x: number
  z: number
  reach: number
  color: string
}

/** rgb: the pools of light under lamps and windows. a: how high things stand around here, for soft shade in corners. */
export function paintLightMap(size: LandSize, yards: Yard[], glows: Glow[]): THREE.DataTexture {
  const pixels = 256
  const span = spanOf(size)
  const k = pixels / span
  const gray = (height: number) => {
    const v = Math.round((Math.min(MAP_HEIGHT, height) / MAP_HEIGHT) * 255)
    return `rgb(${v},${v},${v})`
  }
  const shapes = canvasOf(pixels)
  shapes.setTransform(k, 0, 0, k, pixels / 2, pixels / 2)
  shapes.fillStyle = '#000'
  shapes.fillRect(-span / 2, -span / 2, span, span)
  for (let row = 0; row < size.rows; row++) {
    shapes.fillStyle = gray(rowHeight(row))
    shapes.beginPath()
    for (const [x, z] of terrace(row, size)) shapes.lineTo(x, z)
    shapes.fill()
  }
  for (const yard of yards) {
    shapes.save()
    shapes.translate(yard.x, yard.z)
    shapes.rotate(-yard.turn)
    shapes.fillStyle = gray(yard.y + yard.top)
    shapes.fillRect(-yard.w, -yard.d, yard.w * 2, yard.d * 2)
    shapes.restore()
  }
  const heights = canvasOf(pixels)
  heights.filter = `blur(${0.55 * k}px)`
  heights.drawImage(shapes.canvas, 0, 0)

  const lamps = canvasOf(pixels)
  lamps.setTransform(k, 0, 0, k, pixels / 2, pixels / 2)
  lamps.globalCompositeOperation = 'lighter'
  for (const { x, z, reach, color } of glows) {
    const spot = lamps.createRadialGradient(x, z, 0, x, z, reach)
    spot.addColorStop(0, color)
    spot.addColorStop(0.35, `${color}80`)
    spot.addColorStop(0.7, `${color}22`)
    spot.addColorStop(1, `${color}00`)
    lamps.fillStyle = spot
    lamps.fillRect(x - reach, z - reach, reach * 2, reach * 2)
  }
  const data = lamps.getImageData(0, 0, pixels, pixels).data
  const high = heights.getImageData(0, 0, pixels, pixels).data
  const packed = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i += 4) {
    // Canvas keeps colours apart from their cover; the shader wants plain light.
    const cover = data[i + 3]! / 255
    for (let c = 0; c < 3; c++) packed[i + c] = data[i + c]! * cover
    packed[i + 3] = high[i]!
  }
  const texture = new THREE.DataTexture(packed, pixels, pixels)
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}
