import * as THREE from 'three'
import { gradeAt } from '@shared/grade'
import { createBuddy } from '@/buddy/index'
import { reaches } from '@/buddy/moves'
import { createCamera, distanceFor, type Pose } from './camera'
import { createWalker, inPicture, type Step } from './folk'
import { buildHouse, buildNotice, type House } from './house'
import { Kit, type P3 } from './kit'
import {
  backOf, drawFixtures, drawTerraces, type Glow, lampSpots, paintGround, paintLightMap, pier, plantTrees, spanOf, type Yard,
} from './land'
import { edgeDepth, landFor, type LandSize, type Place, placeOf, streetDepth } from './layout'
import { createBrush, createGroundPaint, createPaint, createSkyPaint, light, setLight } from './paint'
import { colors } from './parts'
import type { Plot } from './plot'
import { createLens } from './post'
import { createBackdrop, createClouds, createSea, drawDisc, drawFarLand } from './sky'
import { drawBench, drawJib, drawMast } from './works'

/** One stop of today's plan: a lantern along the quay. */
export interface Stop {
  taskId: number
  done: boolean
  current: boolean
}

export interface Scene {
  plots: Plot[]
  stops: Stop[]
  /** The next fixed appointment and how many minutes are left. Its boat comes in as the time gets nearer. */
  boat: { taskId: number; minutes: number } | null
  hour: number
  buddy: boolean
}

export type Hit = { kind: 'project' | 'task'; id: number } | null

export interface World {
  show(scene: Scene): void
  /** Flies to a project, or back to the wide view with null. `inset` is the space at the right that a panel covers. */
  focus(id: number | null, inset: number): void
  hover(hit: Hit): void
  pick(x: number, y: number): Hit
  /** Where to put a label for this, in CSS pixels. */
  spotOf(hit: Hit): { x: number; y: number } | null
  orbit(dx: number, dy: number): void
  zoom(by: number): void
  resize(width: number, height: number): void
  /** Draws one frame `seconds` after the last one. */
  frame(seconds: number): void
  /** True while something moves that needs every frame. */
  readonly lively: boolean
  readonly renderer: THREE.WebGLRenderer
  dispose(): void
}

interface Home {
  plot: Plot
  slot: number
  place: Place
  house: House
  /** 0 to 1 while the house comes out of the ground, or goes back into it. */
  grown: number
  leaving: boolean
  lift: number
  /** 0 to 1, how much of the name board is there. */
  named: number
  /** Seconds since the newest floors started to come down, or null. */
  landing: number | null
}

const DETAIL = { high: 1.5, normal: 1.25, low: 1 } as const
export type Quality = keyof typeof DETAIL

const overshoot = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2

export function createWorld(canvas: HTMLCanvasElement, calm: () => boolean, quality: Quality): World {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power', stencil: false })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DETAIL[quality]))
  renderer.info.autoReset = false
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  const lens = createLens(renderer)
  const rig = createCamera(calm)
  const scene = new THREE.Scene()
  let [width, height] = [1280, 680]

  const paint = createPaint()
  const skyPaint = createSkyPaint()
  light.brush.value = createBrush()
  const sun = new THREE.DirectionalLight()
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.normalBias = 0.05
  sun.shadow.bias = -0.0006
  sun.shadow.radius = 2.2
  scene.add(sun, sun.target)

  const add = (kit: Kit, material: THREE.Material = paint, shadow = true) => {
    const mesh = new THREE.Mesh(kit.geometry(), material)
    mesh.castShadow = mesh.receiveShadow = shadow
    scene.add(mesh)
    return mesh
  }
  const drop = (mesh: THREE.Mesh | null) => {
    mesh?.geometry.dispose()
    mesh?.removeFromParent()
  }

  const backdrop = createBackdrop()
  const sea = createSea()
  const farLand = new Kit()
  drawFarLand(farLand)
  const clouds = createClouds(skyPaint)
  const disc = (moon: boolean) => {
    const kit = new Kit()
    drawDisc(kit, moon)
    return add(kit, skyPaint, false)
  }
  const [sunDisc, moonDisc] = [disc(false), disc(true)]
  scene.add(backdrop, sea, ...clouds.map(({ mesh }) => mesh))
  add(farLand, paint, false)

  // What depends on how many projects there are.
  let size: LandSize = { half: 0, rows: 0 }
  let land: { ground: THREE.Mesh; fixtures: THREE.Mesh; texture: THREE.Texture; material: THREE.Material } | null = null
  let lamps: P3[] = []
  const homes = new Map<number, Home>()
  let notice: ReturnType<typeof buildNotice> | null = null
  let lanterns: THREE.Mesh | null = null
  let stops: (Stop & { at: P3 })[] = []
  let boat: { mesh: THREE.Mesh; taskId: number } | null = null
  let crane: { group: THREE.Group; jib: THREE.Mesh; mast: THREE.Mesh } | null = null
  let shown: Scene | null = null
  let focused: number | null = null
  let inset = 0
  let hovered: Hit = null
  let time = 0
  let shadowsStale = true

  // Smoke in slow clay puffs from every chimney of a house that is looked after.
  const PUFFS = 7
  const puff = new Kit()
  puff.paint({ color: '#cfc4c6', shine: 0.5 }).blob(0, 0, 0, 1, 0.9, 1, 0.14, 4, true)
  const smoke = new THREE.InstancedMesh(puff.geometry(), paint, 40 * PUFFS)
  smoke.frustumCulled = false
  smoke.count = 0
  scene.add(smoke)
  let chimneys: { x: number; y: number; z: number }[] = []

  const buddy = createBuddy({ calm: calm() })
  inPicture(buddy.object)
  const walker = createWalker(buddy)
  scene.add(buddy.object)
  const beam = createBeam()
  scene.add(beam)

  function yardOf(home: Home): Yard {
    const { place, house, plot } = home
    return { ...place, w: house.half, d: house.front, top: Math.min(house.builtTop, 7), worn: plot.state === 'active' && plot.built < plot.floors }
  }

  function buildLand(): void {
    const next = landFor(Math.max(1, ...[...homes.values()].map(({ slot }) => slot + 1)))
    drop(land?.ground ?? null)
    drop(land?.fixtures ?? null)
    land?.texture.dispose()
    land?.material.dispose()
    size = next
    light.mapSpan.value = spanOf(size)
    const yards = [...homes.values()].map(yardOf)
    const places = yards.length ? yards : [placeOf(0)]
    const texture = paintGround(size, yards.length ? yards : [{ ...placeOf(0), w: 1.8, d: 1.6, top: 0, worn: true }])
    const material = createGroundPaint(texture)
    const ground = new Kit()
    drawTerraces(ground, size)
    const fixtures = new Kit()
    lamps = lampSpots(size)
    drawFixtures(fixtures, size, yards, lamps)
    plantTrees(fixtures, size, places)
    fixtures.at(9.2 > size.half - 2 ? 3 : 9.2, 1, edgeDepth(0, 9) - 1.15, Math.PI, () => drawBench(fixtures))
    land = { ground: add(ground, material), fixtures: add(fixtures), texture, material }

    const middle = (edgeDepth(0, 0) + backOf(size)) / 2
    sun.target.position.set(0, 2, middle)
    const reach = Math.max(size.half, (edgeDepth(0, 0) - backOf(size)) / 2) + 3
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 4 })
    sun.shadow.camera.updateProjectionMatrix()
  }

  function lightUp(): void {
    const glows: Glow[] = lamps.map(([x, , z]) => ({ x, z: z + 0.4, reach: 3, color: '#ff9f45' }))
    for (const { place, house, plot } of homes.values()) {
      if (plot.ivy || plot.state === 'paused') continue
      glows.push({ x: place.x, z: place.z + house.front + 0.5, reach: 3.1, color: '#d0743a' })
    }
    for (const { at, done } of stops) if (done) glows.push({ x: at[0], z: at[2], reach: 2.2, color: '#ff8a3c' })
    light.lightMap.value?.dispose()
    light.lightMap.value = paintLightMap(size, [...homes.values()].map(yardOf), glows)
  }

  function placeHouse(home: Home): void {
    const { house, place } = home
    house.object.position.set(place.x, place.y, place.z)
    house.object.rotation.y = place.turn
    scene.add(house.object)
  }

  /** The lowest free place, so that nobody has to move when somebody comes or goes. */
  function freeSlot(): number {
    const taken = new Set([...homes.values()].map(({ slot }) => slot))
    let slot = 0
    while (taken.has(slot)) slot++
    return slot
  }

  function showHomes(plots: Plot[]): boolean {
    let changed = false
    const wanted = new Set(plots.map(({ id }) => id))
    for (const home of homes.values()) {
      if (!wanted.has(home.plot.id) && !home.leaving) {
        home.leaving = true
        changed = true
      }
    }
    const opening = shown === null
    for (const plot of plots) {
      const home = homes.get(plot.id)
      if (home && !home.leaving && JSON.stringify(home.plot) === JSON.stringify(plot)) continue
      changed = true
      if (home) {
        const finishedNow = plot.floors === home.plot.floors && plot.ivy === 0 ? Math.max(0, plot.built - home.plot.built) : 0
        const { grown } = home
        home.house.dispose()
        Object.assign(home, { plot, leaving: false, grown, house: buildHouse(plot, paint, home.place.row > 1, finishedNow), landing: finishedNow ? 0 : null })
        placeHouse(home)
      } else {
        const slot = freeSlot()
        const place = placeOf(slot)
        const fresh: Home = { plot, slot, place, house: buildHouse(plot, paint, place.row > 1), grown: opening ? 1 : 0, leaving: false, lift: 0, named: 1, landing: null }
        homes.set(plot.id, fresh)
        placeHouse(fresh)
      }
    }
    return changed
  }

  function showCrane(): void {
    const busy = [...homes.values()].find(({ plot }) => plot.busy)
    if (crane) {
      drop(crane.mast)
      drop(crane.jib)
      crane.group.removeFromParent()
      crane = null
    }
    if (!busy) return
    const { house, place } = busy
    const tall = house.top + 1.1
    const mast = new Kit()
    drawMast(mast, tall)
    const arm = new Kit()
    drawJib(arm, 4.4, 1.5)
    const group = new THREE.Group()
    const piece = (kit: Kit, shadow: boolean) => {
      const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(kit.geometry(), paint)
      mesh.castShadow = shadow
      mesh.receiveShadow = true
      group.add(mesh)
      return mesh
    }
    const jib = piece(arm, false)
    jib.position.y = tall
    // Behind the house, where the mast hides nobody's name.
    group.position.set(place.x - house.half * 0.45, place.y, place.z - house.front - 0.62)
    scene.add(group)
    crane = { group, mast: piece(mast, true), jib }
  }

  function showStops(list: Stop[]): void {
    drop(lanterns)
    const from = -size.half + 4.6
    const to = size.half - 3.4
    // No lantern stands in front of the house where Buddy works, or it would hide him.
    const busy = [...homes.values()].find(({ plot, place }) => plot.busy && place.row === 0)
    const open = busy && list.length > 1 ? 4.8 : 0
    const gap = Math.min(2.6, (to - from - open) / Math.max(1, list.length - 1))
    const start = -((list.length - 1) * gap + open) / 2 + (from + to) / 2
    const opening = busy ? busy.place.x - open / 2 : Infinity
    const kit = new Kit()
    stops = list.map((stop, i) => {
      const spot = start + i * gap
      const x = spot > opening ? spot + open : spot
      return { ...stop, at: [x, 1, edgeDepth(0, x) - 0.62] as P3 }
    })
    for (const { at: [x, y, z], done, current } of stops) {
      kit.paint({ color: colors.darkWood }).lathe(x, z, [[0.1, y - 0.05], [0.09, y + 0.08], [0.04, y + 0.16], [0.035, y + 1.62]], 6)
      kit.pole([x, y + 1.58, z], [x + 0.34, y + 1.62, z], 0.026, 4).pole([x + 0.3, y + 1.61, z], [x + 0.3, y + 1.45, z], 0.01, 3)
      kit.paint(done ? { color: '#ff8a3d', shine: 0.85, sway: 0.12 } : current ? { color: '#ffd23f', shine: 0.35, sway: 0.12 } : { color: '#f3ddb8', sway: 0.12 })
      const [cx, top] = [x + 0.3, y + 1.45]
      kit.lathe(cx, z, [[0.07, top - 0.44], [0.15, top - 0.4], [0.2, top - 0.29], [0.2, top - 0.15], [0.15, top - 0.04], [0.07, top]], 10)
      kit.paint({ color: '#a4493d', sway: 0.12 }).lathe(cx, z, [[0.08, top - 0.03], [0.08, top + 0.02], [0.02, top + 0.03]], 8).lathe(cx, z, [[0.075, top - 0.48], [0.075, top - 0.43]], 8)
    }
    lanterns = list.length ? add(kit) : null
  }

  function showBoat(next: Scene['boat']): void {
    if (boat && boat.taskId !== next?.taskId) {
      drop(boat.mesh)
      boat = null
    }
    if (!next) return
    if (!boat) {
      const kit = new Kit()
      drawBoat(kit)
      boat = { mesh: add(kit, paint, false), taskId: next.taskId }
    }
    // Two hours ahead it is a small sail far out; at the appointed time it lies at the pier.
    const far = Math.min(1, Math.max(0, next.minutes / 150)) ** 0.75
    boat.mesh.position.set(pier[0] + 1.55 + far * 13, 0, pier[1] + 1.9 - far * 9 + Math.sin(far * Math.PI) * 5)
    boat.mesh.rotation.y = -0.25 + far * 0.9
  }

  function routeFor(state: Scene): Step[] {
    if (!state.buddy) return []
    const busy = [...homes.values()].find(({ plot }) => plot.busy)
    const night = state.hour >= 22.5 || state.hour < 5.5
    if (night) {
      const x = 9.2 > size.half - 2 ? 3 : 9.2
      return [{ to: [x, 1.3 - reaches.seatY, edgeDepth(0, 9) - 1.13], by: 'walk', stay: { gait: 'sit', activity: 'sleeping', turn: 0, seconds: 1e9 } }]
    }
    if (busy) {
      const { place, house } = busy
      const at = (x: number, y: number, z: number): P3 => {
        const [s, c] = [Math.sin(place.turn), Math.cos(place.turn)]
        return [place.x + x * c + z * s, place.y + y, place.z - x * s + z * c]
      }
      const yard = house.front + 1.15
      const round: Step[] = [
        { to: at(0.95, 0, yard), by: 'walk', stay: { gait: 'stand', activity: 'working', turn: -0.5, seconds: 24 } },
        { to: at(-1.15, 0, yard + 0.1), by: 'walk', stay: { gait: 'stand', activity: 'working', turn: 0.5, seconds: 20 } },
      ]
      if (house.ledge) {
        // A break on the scaffold, with dangling legs.
        const { x, y, z } = house.ledge
        round.push(
          { to: at(x, 0, z + 0.32), by: 'walk' },
          { to: at(x, y, z + 0.32), by: 'climb' },
          { to: at(x - 0.42, y - reaches.seatY, z + 0.2), by: 'walk', stay: { gait: 'sit', activity: 'idle', turn: place.turn, seconds: 16 } },
          { to: at(x, y, z + 0.32), by: 'walk' },
          { to: at(x, 0, z + 0.32), by: 'climb' },
        )
      }
      return round
    }
    const lane = (x: number): P3 => [x, 1, streetDepth(0, x) + 0.35]
    const reach = Math.min(6, size.half - 4)
    return [
      { to: lane(1), by: 'walk', stay: { gait: 'stand', activity: 'idle', turn: 0, seconds: 8 } },
      { to: lane(reach), by: 'walk', stay: { gait: 'stand', activity: 'idle', turn: -0.4, seconds: 6 } },
      { to: lane(-reach), by: 'walk', stay: { gait: 'stand', activity: 'idle', turn: 0.4, seconds: 6 } },
    ]
  }

  function setHour(hour: number): void {
    const grade = gradeAt(hour)
    const dir = lightFrom(hour)
    setLight(grade, dir)
    sun.position.copy(sun.target.position).addScaledVector(dir, sun.shadow.camera.far * 0.55)
    buddy.setGrade(grade)
    // His face has to stay readable, so his light always comes a little from the viewer.
    buddy.setSun(new THREE.Vector3(dir.x, dir.y, Math.max(dir.z, 0.7)))
    // The disc hangs where the light comes from, but always inside the picture.
    const rise = Math.sin((Math.PI * (hour - 5.6)) / 13.6)
    sunDisc.visible = hour > 5.6 && hour < 19.4
    sunDisc.position.set(Math.cos((Math.PI * (hour - 5.6)) / 13.6) * 25, rise * 47 - 6.5, -50)
    const night = (hour + 24 - 19.2) % 24
    moonDisc.visible = night < 10.8
    moonDisc.position.set(9 + night * 2, 9.5 + Math.sin((Math.PI * night) / 10.8) * 1.5, -46)
    const glow = (backdrop.material as THREE.ShaderMaterial).uniforms.disc!.value as THREE.Vector3
    glow.z = sunDisc.visible ? 1 : 0
    shadowsStale = true
  }

  function widePose(): Pose {
    // An empty plot is small, so the camera comes close to its sign.
    if (homes.size === 0) return { target: new THREE.Vector3(0, 3.4, edgeDepth(0, 0) - 5), yaw: 0.12, pitch: 0.2, distance: distanceFor(11), shift: inset / 2 }
    const aspect = width / height
    // The land fills the width of the picture; the sky keeps the top quarter.
    const across = size.half * 2 + 1.5
    const deep = edgeDepth(0, 0) - backOf(size)
    const distance = Math.max(distanceFor(across / aspect), distanceFor(17)) + deep * 0.36
    return {
      target: new THREE.Vector3(-0.8, 3.2 + size.rows * 0.9 + distance * 0.02, edgeDepth(0, 0) - deep * 0.36),
      yaw: 0,
      pitch: 0.2 + size.rows * 0.012,
      distance,
      shift: inset / 2,
    }
  }

  function poseOf(home: Home): Pose {
    const { place, house, plot } = home
    const tall = Math.max(5, house.top + (plot.busy ? 1.6 : 0) + 1)
    return {
      target: new THREE.Vector3(place.x, place.y + tall * 0.44, place.z + 0.4),
      // From the open side, so that no neighbour stands in the way.
      yaw: place.x > 0 ? 0.24 : -0.24,
      pitch: 0.15,
      distance: distanceFor(tall * 1.32) + 1.5,
      shift: inset / 2,
    }
  }

  function aim(jump = false): void {
    const home = focused === null ? undefined : homes.get(focused)
    rig.flyTo(home ? poseOf(home) : widePose(), jump)
  }

  const point = new THREE.Vector3()
  const matrix = new THREE.Matrix4()
  const still = new THREE.Quaternion()

  function moveSmoke(): void {
    let n = 0
    chimneys.forEach(({ x, y, z }, i) => {
      for (let k = 0; k < PUFFS; k++) {
        // Uneven gaps and sizes, or the puffs line up into a screw.
        const odd = Math.sin((k + i * 3) * 12.9) * 0.5 + 0.5
        const t = (time * 0.09 + (k + odd * 0.9) / PUFFS + i * 0.37) % 1
        const wide = 0.16 + t * (0.42 + odd * 0.3)
        // Grows out of the chimney, and shrinks away instead of fading: it is clay.
        const r = wide * Math.min(1, t * 9) * Math.min(1, (1 - t) * 3.2)
        point.set(x + t * t * 1.9 + (odd - 0.5) * t * 1.1, y + 0.08 + t * 2.1, z + t * (odd - 0.3))
        smoke.setMatrixAt(n++, matrix.compose(point, still, new THREE.Vector3(r, r * 0.9, r)))
      }
    })
    smoke.count = n
    smoke.instanceMatrix.needsUpdate = true
  }

  function findChimneys(): void {
    chimneys = [...homes.values()].flatMap(({ plot, house, place }) => {
      if (!house.features || plot.ivy > 0) return []
      point.set(...house.features.chimney).applyAxisAngle(new THREE.Vector3(0, 1, 0), place.turn)
      return [{ x: place.x + point.x, y: place.y + point.y, z: place.z + point.z }]
    })
  }

  function moveHomes(step: number): boolean {
    let moving = false
    for (const [id, home] of homes) {
      const { house, place } = home
      const goal = home.leaving ? 0 : 1
      if (home.grown !== goal) {
        moving = true
        home.grown = home.leaving ? Math.max(0, home.grown - step / 0.5) : Math.min(1, home.grown + step / 0.95)
        if (home.leaving && home.grown === 0) {
          house.dispose()
          homes.delete(id)
          rebuild()
          continue
        }
      }
      const up = home.leaving ? home.grown ** 2 : overshoot(home.grown)
      const wish = hovered?.kind === 'project' && hovered.id === id ? 0.32 : 0
      if (Math.abs(wish - home.lift) > 0.002) moving = true
      home.lift += (wish - home.lift) * (1 - Math.exp(-step * 13))
      house.object.position.y = place.y + home.lift
      // Close to one house, the names of its neighbours only get in the way. Pointing at one brings its name back.
      const named = focused === null || focused === id || wish > 0 ? 1 : 0
      if (home.named !== named) {
        moving = true
        home.named = named ? Math.min(1, home.named + step / 0.35) : Math.max(0, home.named - step / 0.35)
      }
      house.name.visible = home.named > 0
      house.name.scale.setScalar(Math.max(0.001, home.named ** 2 * (3 - 2 * home.named)))
      house.object.scale.set(1 + (1 - up) * 0.25, Math.max(0.001, up), 1 + (1 - up) * 0.25)
      if (house.fresh && home.landing !== null) {
        moving = true
        home.landing += step
        settle(house.fresh, home.landing, house.builtTop)
        if (home.landing > 2.3) home.landing = null
      }
    }
    return moving
  }

  /** A finished floor is lowered from above, touches down with a squash, and swings back into shape. */
  function settle(mesh: THREE.Mesh, seconds: number, foot: number): void {
    const fall = Math.min(1, seconds / 1.25)
    const height = calm() ? 0 : 3.4 * (1 - fall) ** 2 * (1 + fall * 1.2)
    const since = Math.max(0, seconds - 1.25)
    const wobble = Math.exp(-since * 5.5) * Math.cos(since * 17) * (since > 0 ? 0.13 : 0)
    const tall = 1 - wobble
    const base = foot * 0.72
    mesh.scale.set(1 + wobble * 0.6, tall, 1 + wobble * 0.6)
    mesh.position.y = height + base * (1 - tall)
    mesh.rotation.y = Math.sin(seconds * 2.4) * 0.07 * (1 - fall)
  }

  function rebuild(): void {
    buildLand()
    showStops(shown?.stops ?? [])
    showCrane()
    findChimneys()
    lightUp()
    showEmpty()
    if (shown) walker.follow(routeFor(shown))
    shadowsStale = true
  }

  function showEmpty(): void {
    notice?.dispose()
    notice = null
    if (homes.size > 0) return
    notice = buildNotice(['Room for a project', 'Tell me what you are building'], paint)
    const { x, y, z } = placeOf(0)
    notice.object.position.set(x, y, z + 0.6)
    scene.add(notice.object)
  }

  /** The nearest thing under a ray, with round shapes standing in for the real ones. */
  function pick(x: number, y: number): Hit {
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), rig.camera)
    let best: Hit = null
    let nearest = Infinity
    const consider = (hit: Hit, shape: THREE.Box3) => {
      const at = ray.ray.intersectBox(shape, point)
      const far = at ? at.distanceTo(ray.ray.origin) : Infinity
      if (far < nearest) [nearest, best] = [far, hit]
    }
    for (const { plot, house, place, leaving } of homes.values()) {
      if (leaving) continue
      const shape = new THREE.Box3(
        new THREE.Vector3(place.x - house.half - 0.3, place.y, place.z - house.front),
        new THREE.Vector3(place.x + house.half + 0.3, place.y + house.top, place.z + house.front + 0.8),
      )
      consider({ kind: 'project', id: plot.id }, shape)
    }
    for (const { taskId, at } of stops) {
      consider({ kind: 'task', id: taskId }, new THREE.Box3(new THREE.Vector3(at[0] - 0.3, at[1], at[2] - 0.35), new THREE.Vector3(at[0] + 0.7, at[1] + 1.7, at[2] + 0.35)))
    }
    if (boat) {
      const { x: bx, z: bz } = boat.mesh.position
      consider({ kind: 'task', id: boat.taskId }, new THREE.Box3(new THREE.Vector3(bx - 1.2, 0, bz - 0.8), new THREE.Vector3(bx + 1.2, 2.8, bz + 0.8)))
    }
    return best
  }

  return {
    renderer,
    get lively() {
      return rig.flying || [...homes.values()].some((home) => home.landing !== null || home.grown !== 1 || home.lift > 0.01)
    },
    show(next) {
      const changed = showHomes(next.plots)
      const first = shown === null
      const sameStops = !first && JSON.stringify(shown!.stops) === JSON.stringify(next.stops)
      const busyBefore = shown?.plots.find(({ busy }) => busy)?.id
      const newRound = first || shown!.buddy !== next.buddy || busyBefore !== next.plots.find(({ busy }) => busy)?.id
      const before = size
      shown = next
      if (changed || first) rebuild()
      else if (!sameStops) {
        showStops(next.stops)
        lightUp()
        shadowsStale = true
      }
      if (newRound) walker.follow(routeFor(next))
      showBoat(next.boat)
      setHour(next.hour)
      if (first) aim(true)
      else if (focused === null && (before.half !== size.half || before.rows !== size.rows)) aim()
    },
    focus(id, space) {
      if (id === focused && space === inset) return
      focused = id
      inset = space
      if (shown) aim()
    },
    hover: (hit) => void (hovered = hit),
    pick,
    spotOf(hit) {
      if (!hit) return null
      if (hit.kind === 'project') {
        const home = homes.get(hit.id)
        if (!home) return null
        point.set(home.place.x, home.place.y + home.house.top + 0.55, home.place.z)
      } else {
        const stop = stops.find(({ taskId }) => taskId === hit.id)
        if (stop) point.set(stop.at[0] + 0.3, stop.at[1] + 1.85, stop.at[2])
        else if (boat) point.copy(boat.mesh.position).setY(3.2)
        else return null
      }
      point.project(rig.camera)
      return { x: ((point.x + 1) / 2) * width, y: ((1 - point.y) / 2) * height }
    },
    orbit: rig.orbit,
    zoom: rig.zoom,
    resize(w, h) {
      if (w === width && h === height && shown) return
      ;[width, height] = [w, h]
      renderer.setSize(w, h, false)
      lens.resize(renderer.domElement.width, renderer.domElement.height)
      if (shown) aim(true)
    },
    frame(step) {
      time += step
      light.time.value = time
      light.wind.value = calm() ? 0.25 : 1
      if (moveHomes(step)) shadowsStale = true
      moveSmoke()
      clouds.forEach(({ mesh, home }, i) => (mesh.position.x = home + Math.sin(time * 0.021 + i * 2) * (calm() ? 0.6 : 2.6)))
      if (crane) crane.jib.rotation.y = -0.35 + Math.sin(time * 0.16) * 0.55
      for (const { house, plot } of homes.values()) if (house.sails && plot.ivy === 0) house.sails.rotation.z = -time * 0.5
      if (boat) {
        boat.mesh.position.y = Math.sin(time * 1.1) * 0.05
        boat.mesh.rotation.z = Math.sin(time * 0.8) * 0.03
      }
      walker.update(step)
      const beacon = [...homes.values()].find(({ house, plot }) => house.features?.beacon && plot.ivy === 0)
      beam.visible = beacon !== undefined && light.lamps.value > 0.4
      if (beacon) {
        const [bx, by, bz] = beacon.house.features!.beacon!
        beam.position.set(beacon.place.x + bx, beacon.place.y + by, beacon.place.z + bz)
        beam.rotation.y = time * 0.45
      }
      rig.update(step, time, width, height)
      light.focus.value.set(rig.distance + (focused === null ? 0 : -1), focused === null ? 0.011 : 0.045)
      light.hazeFrom.value = rig.distance + 6
      const glow = (backdrop.material as THREE.ShaderMaterial).uniforms.disc!.value as THREE.Vector3
      point.copy(sunDisc.position).sub(rig.camera.position)
      const far = point.length()
      glow.set(point.x / -point.z, point.y / far, glow.z)
      renderer.info.reset()
      renderer.shadowMap.needsUpdate = shadowsStale
      shadowsStale = false
      lens.render(scene, rig.camera)
    },
    dispose() {
      for (const { house } of homes.values()) house.dispose()
      notice?.dispose()
      buddy.dispose()
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) object.geometry.dispose()
      })
      land?.texture.dispose()
      light.lightMap.value?.dispose()
      light.brush.value?.dispose()
      for (const each of [paint, skyPaint, land?.material, sea.material, backdrop.material, beam.material]) (each as THREE.Material | undefined)?.dispose()
      sun.dispose()
      lens.dispose()
      renderer.dispose()
    },
  }
}

/** Where the light comes from: the sun goes round the front from the right to the left, the moon stands behind. */
function lightFrom(hour: number): THREE.Vector3 {
  if (hour < 5.4 || hour > 19.6) return new THREE.Vector3(0.62, 0.78, 0.3).normalize()
  const t = ((hour - 5.4) / 14.2) * Math.PI
  return new THREE.Vector3(Math.cos(t), 0.26 + 0.75 * Math.sin(t), 0.78 * Math.sin(t) - 0.12).normalize()
}

function createBeam(): THREE.Mesh {
  const geometry = new THREE.CylinderGeometry(0.1, 1.9, 13, 20, 1, true)
  geometry.translate(0, -6.5, 0)
  geometry.rotateX(-Math.PI / 2 - 0.05)
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    // The alpha of the picture says how blurred it is, so light must not add to it.
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    uniforms: { lamps: light.lamps },
    vertexShader: `varying float vAway; varying vec3 vN, vE;
      void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); vAway = length(position) / 13.0; vN = normalMatrix * normal; vE = -v.xyz; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `varying float vAway; varying vec3 vN, vE; uniform float lamps;
      void main() { float soft = pow(abs(dot(normalize(vN), normalize(vE))), 1.6); gl_FragColor = vec4(vec3(1.0, 0.72, 0.38) * soft * pow(1.0 - vAway, 1.6) * 0.42 * lamps, 1.0); }`,
  })
  return new THREE.Mesh(geometry, material)
}

function drawBoat(kit: Kit): void {
  const hull = (t: number): [number, number] => [Math.sin(Math.min(1, t * 1.15) * Math.PI) ** 0.6 * 0.42, -1.15 + t * 2.3]
  kit.at(0, 0, 0, Math.PI / 2, () => {
    const side = Array.from({ length: 9 }, (_, i) => hull(i / 8))
    const outline = [...side.map(([w, z]): [number, number] => [-w - 0.01, z]), ...side.toReversed().map(([w, z]): [number, number] => [w + 0.01, z])]
    kit.paint({ color: '#a4493d' }).prism(outline, -0.25, 0.26, 0.06)
    kit.paint({ color: '#f6e6c8' }).prism(outline.map(([x, z]): [number, number] => [x * 1.06, z * 1.03]), 0.22, 0.34, 0.03)
    kit.paint({ color: '#7d4d36' }).prism(outline.map(([x, z]): [number, number] => [x * 0.8, z * 0.86]), 0.3, 0.36, 0.01)
    kit.paint({ color: '#7d4d36' }).pole([0, 0.2, 0.2], [0, 2.5, 0.2], 0.035, 6).pole([0, 0.62, 0.16], [0, 0.66, -0.95], 0.025, 5)
    kit.paint({ color: '#fff1d6' }).cloth(4, 5, (u, v) => [Math.sin(u * Math.PI) * 0.14 * (1 - v * 0.6), 0.7 + v * 1.7, 0.14 - u * 1.0 * (1 - v)], () => 0.04)
    kit.paint({ color: '#f0b064' }).cloth(3, 4, (u, v) => [Math.sin(u * Math.PI) * 0.09, 0.5 + v * 1.45, 0.28 + u * 0.72 * (1 - v)], () => 0.04)
    kit.paint({ color: '#ffb257', shine: 0.7 }).blob(0, 0.58, -1, 0.07, 0.09, 0.07, 0)
  })
}

