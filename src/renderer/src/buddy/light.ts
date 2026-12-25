import { Color, Vector3, Vector4 } from 'three'
import type { Grade } from '@shared/grade'

/** The light he stands in. His materials share these. */
export const makeLight = () => ({
  sunFrom: { value: new Vector3(-0.45, 0.72, 0.62).normalize() },
  darkTone: { value: new Color() },
  midTone: { value: new Color() },
  litTone: { value: new Color() },
  bounce: { value: new Color() },
  rim: { value: new Color() },
  crease: { value: new Color() },
  /** Centre and size of his head in the world: it shades the shoulders. */
  head: { value: new Vector4(0, 10, 0, 0.2) },
})
export type Light = ReturnType<typeof makeLight>

const white = new Color('#ffffff')

/** Turns a time of day into the light on him. He never sinks into the dark: his face must be readable at night. */
export function gradeLight(light: Light, grade: Grade): void {
  const pure = (hex: string) => {
    const color = new Color(hex)
    return color.multiplyScalar(1 / Math.max(color.r, color.g, color.b, 0.001))
  }
  const shade = pure(grade.shade)
  const sun = pure(grade.sun)
  const day = Math.min(1, 0.45 + grade.sunPower * 0.25)
  light.darkTone.value.copy(white).lerp(shade, 0.62).multiplyScalar(0.34 + 0.2 * day)
  light.midTone.value.copy(white).lerp(shade, 0.2).lerp(sun, 0.25).multiplyScalar(0.56 + 0.26 * day)
  light.litTone.value.copy(white).lerp(sun, 0.45).multiplyScalar(0.72 + 0.4 * day)
  light.bounce.value.set(grade.haze).lerp(new Color('#ffb066'), 0.5).multiplyScalar(0.55)
  light.rim.value.set(grade.skyLow).lerp(sun, 0.45).multiplyScalar(0.75 + 0.35 * day)
  light.crease.value.copy(white).lerp(shade, 0.75).multiplyScalar(0.42)
}

/** Shader code: three soft steps of light, shadows that lean to a colour, a warm edge between them, and a rim. */
export const lighting = /* glsl */ `
uniform vec3 sunFrom, darkTone, midTone, litTone, bounce, rim, crease;
uniform vec4 head;

float grain(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 h = vec4(0.0, 57.0, 113.0, 170.0) + i.x + i.y * 57.0 + i.z * 113.0;
  h = vec4(h.x, h.x + 57.0, h.x + 113.0, h.x + 170.0);
  vec4 a = fract(sin(h) * 43758.5), b = fract(sin(h + 1.0) * 43758.5);
  vec4 m = mix(a, b, f.x);
  return mix(mix(m.x, m.y, f.y), mix(m.z, m.w, f.y), f.z);
}

float underHead(vec3 at) {
  vec3 way = head.xyz - at;
  float along = dot(way, sunFrom);
  if (along < head.w * 0.7) return 1.0;
  float miss = length(way - sunFrom * along);
  return smoothstep(head.w * 0.75, head.w * 1.25, miss);
}

float within(float d) {
  float soft = max(fwidth(d) * 0.75, 0.0006);
  return smoothstep(-soft, soft, d);
}

vec3 shine(vec3 base, vec3 n, vec3 eye, float open, float sunny, float rough) {
  float d = dot(n, sunFrom) * 0.5 + 0.5;
  d = min(d, 0.36 + 0.64 * sunny) * (0.86 + 0.14 * open) + rough;
  vec3 color = base * mix(darkTone, midTone, smoothstep(0.4, 0.5, d));
  color = mix(color, base * litTone, smoothstep(0.66, 0.8, d));
  float edge = smoothstep(0.36, 0.45, d) * smoothstep(0.56, 0.47, d);
  color += base * base * vec3(0.24, 0.08, 0.05) * edge;
  color *= mix(crease, vec3(1.0), smoothstep(0.1, 0.85, open));
  color += base * bounce * max(0.0, 0.25 - n.y) * 0.4 * open;
  float graze = 1.0 - max(dot(n, eye), 0.0);
  float back = smoothstep(-0.35, 0.7, dot(n, normalize(vec3(-sunFrom.x, 0.75, -0.35))));
  vec3 glow = rim * mix(base / max(max(base.r, base.g), max(base.b, 0.02)), vec3(1.0), 0.45);
  return mix(color, glow, smoothstep(0.5, 0.95, graze) * back * 0.45 * open);
}

/** Shadows on skin turn peach, never grey. */
vec3 flesh(vec3 color, vec3 base) {
  float shadow = 1.0 - smoothstep(0.4, 0.95, color.g / max(base.g, 0.01));
  const vec3 weigh = vec3(0.3, 0.6, 0.1);
  // Half of any tint of the light is taken back, or he looks ill under the moon.
  color = mix(color, base * dot(color, weigh) / dot(base, weigh), 0.55);
  return min(color * mix(vec3(1.0), vec3(1.18, 0.95, 0.9), shadow), vec3(1.0));
}
`