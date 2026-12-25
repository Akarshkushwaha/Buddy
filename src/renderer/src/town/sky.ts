import * as THREE from 'three'
import { dice, Kit, mix } from './kit'
import { light, lightChunk } from './paint'
import { discShape, plate } from './parts'

/** Paint on the backdrop, behind everything: the grade from low sky to high sky, a glow around the sun, stars at night. */
export function createBackdrop(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { ...light, inverse: { value: new THREE.Matrix4() }, disc: { value: new THREE.Vector3() } },
    vertexShader: /* glsl */ `
      uniform mat4 inverse;
      varying vec3 vRay;
      void main() {
        vec4 far = inverse * vec4(position.xy, 1.0, 1.0);
        vRay = far.xyz / far.w - cameraPosition;
        gl_Position = vec4(position.xy, 1.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vRay;
      uniform vec3 disc;
      ${lightChunk}
      void main() {
        vec3 ray = normalize(vRay);
        vec2 at = vec2(ray.x / -ray.z, ray.y);
        float strokes = texture2D(brush, vec2(at.x * 0.9, ray.y * 7.0)).r - 0.5;
        float up = ray.y + strokes * 0.05;
        vec3 color = mix(haze, skyLow, smoothstep(-0.24, -0.13, up));
        color = mix(color, skyTop, smoothstep(-0.16, 0.05, up));
        vec2 off = at - disc.xy;
        color += sun * 0.34 * exp(-dot(off, off) * 26.0) * disc.z;
        vec2 cell = floor(at * vec2(70.0, 90.0));
        vec2 inside = fract(at * vec2(70.0, 90.0)) - 0.5;
        float pick = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        float star = step(0.955, pick) * smoothstep(0.16, 0.05, abs(inside.x) + abs(inside.y)) * smoothstep(-0.16, -0.04, ray.y);
        color += star * max(lamps - 0.75, 0.0) * 3.2 * vec3(1.0, 0.92, 0.8);
        gl_FragColor = vec4(color, 0.35);
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  mesh.frustumCulled = false
  mesh.renderOrder = -10
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    const inverse = material.uniforms.inverse!.value as THREE.Matrix4
    inverse.multiplyMatrices(camera.matrixWorld, (camera as THREE.PerspectiveCamera).projectionMatrixInverse)
    material.uniformsNeedUpdate = true
  }
  return mesh
}

/** The sea: broad brush strokes, foam along the shore, and the sky and the lamps mirrored in it. */
export function createSea(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: light,
    // It thins out into the backdrop. The alpha of the picture is kept: it says how blurred things are.
    transparent: true,
    blending: THREE.CustomBlending,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      varying vec3 vPlace;
      varying float vFar;
      void main() {
        vPlace = (modelMatrix * vec4(position, 1.0)).xyz;
        vec4 view = viewMatrix * vec4(vPlace, 1.0);
        vFar = -view.z;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vPlace;
      varying float vFar;
      ${lightChunk}
      void main() {
        vec2 p = vPlace.xz;
        float slow = texture2D(brush, p * vec2(0.03, 0.09) + vec2(time * 0.006, time * 0.004)).r;
        float fast = texture2D(brush, p * vec2(0.07, 0.22) - vec2(time * 0.011, 0.0)).r;
        float wave = slow * 0.6 + fast * 0.4 - 0.5;
        vec3 toEye = normalize(cameraPosition - vPlace);
        vec3 deep = mix(vec3(0.01, 0.2, 0.24), shade * 0.5, 0.42) * (0.5 + 0.5 * dot(sun, vec3(0.4)));
        vec3 mirror = mix(skyLow, skyTop, 0.52 + wave * 0.9);
        float slant = pow(1.0 - toEye.y, 2.2);
        vec3 color = mix(deep, mirror, clamp(0.28 + slant * 0.5 + wave * 0.55, 0.0, 0.92));
        color += sun * 0.16 * smoothstep(0.13, 0.2, wave);
        // Lamps on the quay draw long wet strokes towards the viewer.
        vec2 bent = p + vec2(wave * 1.6, -1.2);
        vec3 glow = vec3(0.0);
        for (int i = 0; i < 5; i++) glow += texture2D(lightMap, (bent - vec2(0.0, float(i) * 1.15)) / mapSpan + 0.5).rgb * (1.0 - float(i) * 0.17);
        color += glow * lamps * 0.42 * smoothstep(0.02, 0.14, wave);
        float shore = texture2D(lightMap, (p + wave * 0.5) / mapSpan + 0.5).a * 16.0;
        float ring = smoothstep(0.10, 0.16, shore + 0.05 * sin(time * 0.8 + wave * 9.0)) ;
        color = mix(color, (skyLow * 0.5 + sun * 0.35 + 0.08), ring * 0.5 * smoothstep(0.75, 0.35, shore));
        float away = smoothstep(hazeFrom - 4.0, hazeFrom + 52.0, vFar);
        gl_FragColor = vec4(mix(color, haze, away * 0.6), 1.0 - away);
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(420, 260), material)
  mesh.renderOrder = -5
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(0, 0, -60)
  return mesh
}

/** Far islands, only a shape in the haze. */
export function drawFarLand(kit: Kit): void {
  const roll = dice(8)
  for (const [z, from, to, tall] of [[-52, -58, -16, 5.2], [-60, 14, 62, 6.6], [-74, -34, 34, 5]] as const) {
    const steps = 26
    const line = Array.from({ length: steps + 1 }, (_, i): [number, number] => {
      const t = i / steps
      return [to + (from - to) * t, 0.2 + Math.sin(t * Math.PI) ** 0.7 * tall * (0.62 + 0.24 * Math.sin(t * 9 + z) + 0.14 * roll())]
    })
    kit.paint({ color: '#5f8a70' })
    plate(kit, [[from, -1], [to, -1], ...line], z - 2, z, 0.3)
  }
}

export interface Cloud {
  mesh: THREE.Mesh
  home: number
}

/** Clouds of cotton wool on threads, as on a small stage. The left half of the sky stays free: words are written there. */
export function createClouds(material: THREE.Material): Cloud[] {
  return Array.from({ length: 4 }, (_, i) => {
    const roll = dice(i * 17 + 5)
    const kit = new Kit()
    const wide = 1.6 + roll() * 1.7
    const lumps = 6 + Math.floor(roll() * 4)
    kit.paint({ color: '#fffaf0' })
    for (let k = 0; k < lumps; k++) {
      const t = k / (lumps - 1) - 0.5
      const r = (0.55 + roll() * 0.4) * (1.35 - Math.abs(t) * 1.5)
      kit.blob(t * wide * 2, r * 0.55 + roll() * 0.12, (roll() - 0.5) * 0.7, r, r * 0.82, r * 0.85, 0.16, roll() * 40, true)
    }
    kit.paint({ color: '#e8dcc8' })
    for (const x of [-wide * 0.45, wide * 0.4]) kit.pole([x, 0.6, 0], [x, 40, 0], 0.012, 3)
    const mesh = new THREE.Mesh(kit.geometry(), material)
    mesh.position.set(6 + i * 7 + roll() * 3, 12 + (i % 2) * 3.4 + roll() * 1.5, -26 - roll() * 16)
    mesh.scale.setScalar(1 + roll() * 0.5)
    return { mesh, home: mesh.position.x }
  })
}

/** A cut-out sun or moon on a thread. */
export function drawDisc(kit: Kit, moon: boolean): void {
  if (moon) {
    kit.paint({ color: '#fff3d6', shine: 0.92 })
    plate(kit, discShape(1.35, 36), -0.12, 0.12, 0.06)
    kit.paint({ color: mix('#fff3d6', '#8f97c9', 0.3), shine: 0.85 })
    for (const [x, y, r] of [[-0.45, 0.4, 0.3], [0.38, -0.3, 0.38], [0.45, 0.6, 0.17], [-0.4, -0.55, 0.2]] as const) {
      plate(kit, discShape(r, 18).map(([a, b]) => [a + x, b + y]), 0.08, 0.14, 0.02)
    }
  } else {
    kit.paint({ color: '#ffb469', shine: 1 })
    plate(kit, discShape(1.9, 40), -0.12, 0.12, 0.06)
  }
  kit.paint({ color: '#e8dcc8' }).pole([0, 1.3, 0], [0, 40, 0], 0.014, 3)
}
