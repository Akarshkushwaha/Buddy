import * as THREE from 'three'
import type { Grade } from '@shared/grade'

/** Height that the alpha channel of the light map stands for. */
export const MAP_HEIGHT = 16

/** Everything that is lit reads the same values, so the whole world changes light together. */
export const light = {
  sun: { value: new THREE.Color() },
  sunDir: { value: new THREE.Vector3(0, 1, 0) },
  shade: { value: new THREE.Color() },
  skyTop: { value: new THREE.Color() },
  skyLow: { value: new THREE.Color() },
  haze: { value: new THREE.Color() },
  lamps: { value: 0 },
  time: { value: 0 },
  wind: { value: 1 },
  /** rgb: lamp light falling here. a: how high the things around here are. Seen from above. */
  lightMap: { value: null as THREE.Texture | null },
  mapSpan: { value: 64 },
  brush: { value: null as THREE.Texture | null },
  /** Distance that is sharp, and how fast things blur around it. */
  focus: { value: new THREE.Vector2(50, 0.02) },
  hazeFrom: { value: 60 },
}

export function setLight(grade: Grade, sunDir: THREE.Vector3): void {
  light.sun.value.set(grade.sun).multiplyScalar(grade.sunPower * 0.62)
  light.shade.value.set(grade.shade)
  light.skyTop.value.set(grade.skyTop)
  light.skyLow.value.set(grade.skyLow)
  light.haze.value.set(grade.haze)
  light.lamps.value = grade.lamps
  light.sunDir.value.copy(sunDir)
}

/** Shared by everything: the light of the hour on one spot, then the air in front of it. */
export const lightChunk = /* glsl */ `
uniform vec3 sun, sunDir, shade, skyTop, skyLow, haze;
uniform float lamps, time, wind, mapSpan, hazeFrom;
uniform vec2 focus;
uniform sampler2D lightMap, brush;

vec4 around(vec3 p) { return texture2D(lightMap, p.xz / mapSpan + 0.5); }

float brushAt(vec3 p, vec3 n) {
  vec3 a = abs(n);
  vec2 uv = a.y > 0.7 ? p.xz : (a.x > a.z ? p.zy : p.xy);
  return texture2D(brush, uv * 0.21).r - 0.5;
}

/** Two soft steps of sun over coloured shade. */
vec3 lit(vec3 color, vec3 n, vec3 p, float open, float shadow, float grain, vec4 near) {
  float facing = dot(n, sunDir) + grain * 0.22;
  float step1 = smoothstep(-0.02, 0.2, facing);
  float step2 = smoothstep(0.38, 0.66, facing);
  float day = (step1 * 0.7 + step2 * 0.3) * shadow;
  float crowd = clamp((near.a * ${MAP_HEIGHT.toFixed(1)} - p.y) * 0.16, 0.0, 1.0);
  open *= 1.0 - 0.55 * crowd * (0.6 + 0.4 * max(n.y, 0.0));
  vec3 air = mix(shade * 0.95, mix(skyTop, skyLow, 0.16), 0.24 + 0.2 * n.y);
  vec3 bounce = sun * vec3(0.95, 0.7, 0.5) * 0.10 * (0.6 - 0.4 * n.y);
  vec3 total = (air * 0.95 + bounce) * open + sun * day * mix(1.0, open, 0.35);
  float reach = exp(-max(p.y - near.a * ${MAP_HEIGHT.toFixed(1)}, 0.0) * 0.6);
  total += near.rgb * lamps * reach * 2.1 * (0.55 + 0.45 * max(n.y, 0.0));
  // Shaded places fill with a little cool air, whatever their own colour is.
  return color * total + shade * 0.045 * (1.0 - day) * open;
}

vec3 air(vec3 color, vec3 p, float far) {
  float depth = 1.0 - exp(-max(far - hazeFrom, 0.0) * 0.021);
  float low = exp(-max(p.y, 0.0) * 0.22) * 0.10 * smoothstep(hazeFrom - 26.0, hazeFrom + 14.0, far);
  return mix(color, mix(haze, skyLow, 0.25), clamp(depth + low, 0.0, 1.0));
}

float blurAt(float far) { return clamp(abs(far - focus.x) * focus.y - 0.12, 0.0, 1.0); }
`

const vertex = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
attribute vec4 ink, extra;
varying vec4 vInk, vExtra;
varying vec3 vPlace, vNormal;
varying float vFar;
uniform float time, wind;
#ifdef WITH_MAP
varying vec2 vUv;
#endif

void main() {
  vec4 p = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
    n = mat3(instanceMatrix) * n;
  #endif
  vec4 worldPosition = modelMatrix * p;
  float push = sin(time * 1.6 + worldPosition.x * 0.55 + worldPosition.z * 0.4) + 0.4 * sin(time * 3.7 + worldPosition.x * 1.9);
  worldPosition.xz += vec2(0.13, 0.05) * push * extra.y * wind;
  vPlace = worldPosition.xyz;
  vNormal = normalize(mat3(modelMatrix) * n);
  vInk = vec4(pow(ink.rgb, vec3(2.2)), ink.a);
  vExtra = extra;
  #ifdef WITH_MAP
    vUv = uv;
  #endif
  vec3 transformedNormal = normalMatrix * n;
  vec4 mvPosition = viewMatrix * worldPosition;
  vFar = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #include <shadowmap_vertex>
}
`

const fragment = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
varying vec4 vInk, vExtra;
varying vec3 vPlace, vNormal;
varying float vFar;
#ifdef WITH_MAP
varying vec2 vUv;
uniform sampler2D map;
#endif
#ifdef GROUND
uniform sampler2D ground;
#endif
${lightChunk}

void main() {
  vec3 n = normalize(vNormal);
  vec3 toEye = normalize(cameraPosition - vPlace);
  float grain = brushAt(vPlace, n);
  vec3 color = vInk.rgb;
  #ifdef GROUND
    color = mix(color, texture2D(ground, vPlace.xz / mapSpan + 0.5).rgb, smoothstep(0.75, 0.95, n.y));
  #endif
  #ifdef WITH_MAP
    vec4 drawn = texture2D(map, vUv);
    if (drawn.a < 0.5) discard;
    color = drawn.rgb;
  #endif
  color *= 1.0 + grain * 0.34;
  vec4 near = around(vPlace);
  vec3 result = lit(color, n, vPlace, vInk.a, getShadowMask(), grain, near);

  // A soft bright edge lifts shapes off what is behind them.
  float edge = pow(1.0 - max(dot(n, toEye), 0.0), 3.0);
  result += color * edge * (skyLow * 0.35 + sun * 0.12) * (0.5 + 0.5 * n.y) * vInk.a;

  float pane = vExtra.x;
  if (pane > 0.004) {
    float alive = step(0.03, pane);
    float wobble = brushAt(vPlace * 0.7 + 3.0, n);
    float sheen = pow(1.0 - max(dot(n, toEye), 0.0), 1.5);
    vec3 cold = mix(color * (shade * 0.5 + 0.03), mix(skyLow, skyTop, 0.5) * 0.7, 0.22 + sheen * 0.5 + wobble * 0.5 * alive);
    float on = alive * smoothstep(pane * 0.55, pane * 0.55 + 0.25, lamps);
    vec3 warm = mix(vec3(0.95, 0.3, 0.045), vec3(1.0, 0.58, 0.17), 0.3 + pane * 0.6 + wobble * 1.6) * (0.72 + pane * 0.4);
    result = mix(cold * mix(0.55, 1.0, alive), warm, on);
  }
  float beat = mix(1.0, 0.25 + 0.75 * smoothstep(-0.2, 0.5, sin(time * 2.6)), vExtra.w);
  result = mix(result, color * (0.9 + lamps * 0.7), vExtra.z * beat);
  #ifdef HANGING
    gl_FragColor = vec4(mix(result, haze, 0.12 + 0.2 * (1.0 - vExtra.z)), 0.3);
  #else
    gl_FragColor = vec4(air(result, vPlace, vFar), blurAt(vFar));
  #endif
}
`

function material(defines: Record<string, string>, more: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  const result = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    defines,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...light, ...more },
    lights: true,
  })
  result.shadowSide = THREE.FrontSide
  return result
}

/** Paint on clay: the material of nearly everything. Colours come with the geometry. */
export const createPaint = () => material({})
/** For what hangs in front of the backdrop: the haze of the land does not reach it. */
export const createSkyPaint = () => material({ HANGING: '' })
export const createGroundPaint = (ground: THREE.Texture) => material({ GROUND: '' }, { ground: { value: ground } })
export const createPrintedPaint = (map: THREE.Texture) => material({ WITH_MAP: '' }, { map: { value: map } })

/** Repeating blotches and brush strokes, so that no surface is perfectly even. */
export function createBrush(): THREE.DataTexture {
  const size = 256
  const noise = (cells: number, stretch: number) => {
    const cols = cells
    const rows = cells * stretch
    const values = Float32Array.from({ length: cols * rows }, () => Math.random())
    const soft = (t: number) => t * t * (3 - 2 * t)
    return (x: number, y: number) => {
      const [u, v] = [(x / size) * cols, (y / size) * rows]
      const [i, j] = [Math.floor(u), Math.floor(v)]
      const at = (a: number, b: number) => values[(b % rows) * cols + (a % cols)]!
      const [s, t] = [soft(u - i), soft(v - j)]
      return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t
    }
  }
  const layers: [(x: number, y: number) => number, number][] = [[noise(5, 1), 0.4], [noise(12, 1), 0.25], [noise(9, 7), 0.25], [noise(64, 1), 0.1]]
  const pixels = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) pixels[y * size + x] = 255 * layers.reduce((sum, [layer, share]) => sum + layer(x, y) * share, 0)
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RedFormat)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}
