import * as THREE from 'three'
import { toMs } from '@shared/time'
import { drawSails, type Features, kindOf } from './buildings'
import { dice, Kit, type P3 } from './kit'
import { lookOf, paintOf } from './parts'
import { createPrintedPaint } from './paint'
import type { Plot } from './plot'
import { drawCover, drawDeadline, drawFlag, drawGarden, drawIvy, drawLate, drawOpenFloors, drawPegs, drawYard, ladderAt } from './works'

const FONT = '"Shantell Sans Variable", "Segoe UI", sans-serif'

export interface House {
  object: THREE.Group
  /** The board with the name. It can shrink away around its middle. */
  name: THREE.Group
  /** Floors that were finished just now, still up in the air. */
  fresh: THREE.Mesh | null
  /** Where the finished part ends and where everything ends. */
  builtTop: number
  top: number
  half: number
  front: number
  features: Features | null
  /** The edge of the lowest scaffold: height and depth, and where the ladder to it stands. */
  ledge: { x: number; y: number; z: number } | null
  sails: THREE.Mesh | null
  dispose(): void
}

const shadowed = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** Builds the house of a project. `raised` hangs the name higher, for houses with others in front of them. `finishedNow` floors are kept apart, so that they can be set in place. */
export function buildHouse(plot: Plot, paint: THREE.Material, raised: boolean, finishedNow = 0): House {
  const kit = new Kit()
  const fresh = new Kit()
  const look = lookOf(plot.id, plot.color, plot.ivy)
  const kind = kindOf(plot.id)
  const storeys = kind.storeys(plot.floors)
  const finished = plot.built === plot.floors && plot.floors > 0
  const paused = plot.state === 'paused'
  const standing = storeys.slice(0, plot.built + 1)
  const ground = storeys[0]!
  const wide = Math.max(...ground.points.map(([x]) => Math.abs(x)))
  const front = Math.max(...ground.points.map(([, z]) => z))
  const builtTop = standing.at(-1)!.y + standing.at(-1)!.h
  let top = builtTop
  let features: Features | null = null

  kind.ground(kit, ground, look)
  if (paused) {
    // The cover shows how large it will be, not how far it is.
    drawCover(kit, storeys, paintOf(plot.color))
    top = storeys.at(-1)!.y + storeys.at(-1)!.h + 0.5
  } else {
    standing.slice(1).forEach((storey, i) => {
      const target = i + 1 > plot.built - finishedNow ? fresh : kit
      kind.floor(target, storey, look, i + 1)
    })
    if (finished) {
      features = kind.roof(finishedNow > 0 ? fresh : kit, builtTop, storeys.at(-1)!, look)
      top = features.top
    } else if (plot.floors > 0) {
      const last = storeys.at(-1)!
      drawOpenFloors(kit, storeys.slice(plot.built + 1), kind.rafters(last.y + last.h, last), look, plot.id)
      drawYard(kit, plot.id, front)
      top = last.y + last.h + 1.2
    } else {
      drawPegs(kit, wide * 2 + 1.2, front * 2 + 1.2)
    }
    if (plot.state === 'done') {
      drawGarden(kit, front, wide, plot.id)
      drawFlag(kit, [0.35, top - 0.35, 0], paintOf(plot.color))
      top += 1
    }
  }
  if (plot.ivy > 0) drawIvy(kit, standing, plot.ivy, plot.id)
  if (plot.late > 0) drawLate(kit, front, wide * 2 + 0.8)
  if (plot.deadline) drawDeadline(kit, -wide - 0.75, front + 0.55, plot.deadline.soon)

  const next = paused ? undefined : storeys[plot.built + 1]
  const ledge = next ? { x: ladderAt(next), y: next.y + 0.09, z: Math.max(...next.points.map(([, z]) => z)) + 0.46 } : null

  const object = new THREE.Group()
  const body = shadowed(kit.geometry(), paint)
  object.add(body)
  // Scaffolding stands in front of the wall, so the name hangs on the outside of it.
  const open = !paused && plot.floors > plot.built
  const print = printed(plot, { y: kind.sign.y + (raised && plot.floors > 1 ? 3 : 0), z: open ? Math.max(kind.sign.z, front + 0.62) : kind.sign.z }, [-wide - 0.75, front + 0.6], paint)
  object.add(...print.parts)

  let freshMesh: THREE.Mesh | null = null
  if (!fresh.empty) {
    freshMesh = shadowed(fresh.geometry(), paint)
    object.add(freshMesh)
  }
  let sails: THREE.Mesh | null = null
  if (features?.sails) {
    const wheel = new Kit()
    drawSails(wheel, look)
    sails = shadowed(wheel.geometry(), paint)
    sails.position.set(...features.sails)
    object.add(sails)
  }
  return {
    object, name: print.name, fresh: freshMesh, builtTop, top, half: wide, front, features, ledge, sails,
    dispose() {
      body.geometry.dispose()
      freshMesh?.geometry.dispose()
      sails?.geometry.dispose()
      print.dispose()
      object.removeFromParent()
    },
  }
}

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric' })
const month = new Intl.DateTimeFormat('en-GB', { month: 'short' })

/** A long name goes on two lines, broken where they come out most even. What still does not fit is cut. */
export function splitName(name: string, fits: (text: string) => boolean): string[] {
  if (fits(name)) return [name]
  const words = name.split(' ')
  const cuts = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')])
  const best = cuts.sort((a, b) => Math.max(...a.map((s) => s.length)) - Math.max(...b.map((s) => s.length)))[0] ?? [name]
  return best.map((line) => {
    let short = line
    while (!fits(short) && short.length > 2) short = `${short.replace(/…$/, '').slice(0, -1).trimEnd()}…`
    return short
  })
}

interface Quad {
  corners: [P3, P3, P3, P3]
  uv: [number, number, number, number]
  sway: number
}

function quadGeometry(quads: Quad[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  const put = (name: string, size: number, values: number[]) => geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size))
  put('position', 3, quads.flatMap((q) => q.corners.flat()))
  put('normal', 3, quads.flatMap(() => [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]))
  put('ink', 4, quads.flatMap(() => Array<number>(16).fill(1)))
  put('extra', 4, quads.flatMap((q) => [0, 1, 2, 3].flatMap(() => [0, q.sway, q.sway ? 0 : 0.16, 0])))
  put('uv', 2, quads.flatMap(({ uv: [u0, v0, u1, v1] }) => [u0, v0, u1, v0, u1, v1, u0, v1]))
  geometry.setIndex(quads.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => k + i * 4)))
  return geometry
}

/** The name board and the date on the flag: one picture and one small mesh for each house. */
function printed(plot: Plot, sign: { y: number; z: number }, flag: [x: number, z: number], paint: THREE.Material) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 320
  const c = canvas.getContext('2d')!
  c.textAlign = 'center'
  c.textBaseline = 'middle'

  const widthOf = (text: string, size: number) => ((c.font = `700 ${size}px ${FONT}`), c.measureText(text).width)
  // Longer names first take a second line, then smaller letters, and only then lose their end.
  const size = [66, 60, 54, 48].find((s) => splitName(plot.name, (text) => widthOf(text, s) <= 476).every((line) => !line.endsWith('…'))) ?? 48
  const lines = splitName(plot.name, (text) => widthOf(text, size) <= 476)
  const share = Math.min(1, Math.max(0.42, (Math.max(...lines.map((line) => widthOf(line, size))) + 44) / 512))
  const tall = lines.length * 72 + 24
  c.fillStyle = '#fff1d6'
  c.fillRect(0, 0, 512, tall)
  c.fillStyle = '#3b2440'
  lines.forEach((line, i) => {
    c.font = `700 ${size}px ${FONT}`
    c.fillText(line, 256, 52 + i * 72)
  })

  if (plot.deadline) {
    const at = toMs(plot.deadline.day)
    const { soon } = plot.deadline
    c.fillStyle = soon ? '#e2574c' : '#fff1d6'
    c.fillRect(0, 176, 160, 144)
    c.fillStyle = soon ? '#fff1d6' : '#3b2440'
    c.font = `800 74px ${FONT}`
    c.fillText(day.format(at), 80, 224)
    c.font = `700 42px ${FONT}`
    c.fillText(month.format(at), 80, 282)
  }

  const w = 3.1 * share
  const h = (tall / 512) * 3.1
  const y = sign.y + (h - 0.58) / 2
  const board = new Kit()
  board.paint({ color: '#7d4d36' }).box(0, -h / 2 - 0.05, -0.05, w + 0.1, h + 0.1, 0.09, 0.025)
  for (const x of [-w * 0.36, w * 0.36]) board.pole([x, 0, -0.05], [x, 0, -0.6], 0.025, 4)

  const letters: Quad[] = [
    {
      corners: [[-w / 2, -h / 2, 0.002], [w / 2, -h / 2, 0.002], [w / 2, h / 2, 0.002], [-w / 2, h / 2, 0.002]],
      uv: [0.5 - share / 2, (tall - 2) / 320, 0.5 + share / 2, 2 / 320],
      sway: 0,
    },
  ]
  const date: Quad[] = []
  if (plot.deadline) {
    const [x, z] = flag
    const rows = 4
    const at = (t: number): [y: number, z: number] => [2.48 - t * 0.98, z + Math.sin(t * 4) * 0.03]
    for (let i = 0; i < rows; i++) {
      const [y1, z1] = at(i / rows)
      const [y0, z0] = at((i + 1) / rows)
      const v = (t: number) => (177 + 142 * t) / 320
      date.push({ corners: [[x - 0.33, y0, z0], [x + 0.75, y0, z0], [x + 0.75, y1, z1], [x - 0.33, y1, z1]], uv: [1 / 512, v((i + 1) / rows), 159 / 512, v(i / rows)], sway: (i + 1) / rows / 3 })
    }
  }
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.flipY = false
  map.anisotropy = 8
  const material = createPrintedPaint(map)
  material.side = THREE.DoubleSide
  const sheet = (quads: Quad[]) => {
    const mesh = new THREE.Mesh(quadGeometry(quads), material)
    mesh.receiveShadow = true
    return mesh
  }
  const back = shadowed(board.geometry(), paint)
  const front = sheet(letters)
  const cloth = date.length ? sheet(date) : null
  const name = new THREE.Group().add(back, front)
  name.position.set(0, y, sign.z)
  return {
    name,
    parts: cloth ? [name, cloth] : [name],
    dispose() {
      for (const mesh of [back, front, cloth]) mesh?.geometry.dispose()
      map.dispose()
      material.dispose()
    },
  }
}

/** Puts a board with a few words on two posts. */
export function buildNotice(lines: string[], paint: THREE.Material): { object: THREE.Group; dispose(): void } {
  const kit = new Kit()
  const roll = dice(3)
  kit.paint({ color: '#7d4d36' }).beam([-0.95, -0.1, 0], [-0.95, 1.55, 0], 0.1).beam([0.95, -0.1, 0], [0.95, 1.5, 0], 0.1)
  for (let i = 0; i < 3; i++) kit.paint({ color: i % 2 ? '#c98f56' : '#d69c62' }).box((roll() - 0.5) * 0.08, 0.62 + i * 0.29, 0.08, 2.5, 0.27, 0.07, 0.02)
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 220
  const c = canvas.getContext('2d')!
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = '#fff1d6'
  c.fillRect(0, 0, 640, 220)
  c.fillStyle = '#3b2440'
  lines.forEach((line, i) => {
    c.font = `${i ? 600 : 800} ${i ? 46 : 66}px ${FONT}`
    c.fillText(line, 320, 110 + (i - (lines.length - 1) / 2) * 76, 600)
  })
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const material = createPrintedPaint(map)
  const geometry = new THREE.PlaneGeometry(2.3, 0.79)
  const corners = Array<number>(16)
  geometry.setAttribute('ink', new THREE.Float32BufferAttribute(corners.fill(1), 4))
  geometry.setAttribute('extra', new THREE.Float32BufferAttribute([0, 1, 2, 3].flatMap(() => [0, 0, 0.16, 0]), 4))
  const print = new THREE.Mesh(geometry, material)
  print.position.set(0, 1.055, 0.13)
  const body = shadowed(kit.geometry(), paint)
  const object = new THREE.Group().add(body, print)
  return { object, dispose: () => (body.geometry.dispose(), geometry.dispose(), map.dispose(), material.dispose(), object.removeFromParent()) }
}

