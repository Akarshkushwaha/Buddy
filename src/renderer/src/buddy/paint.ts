import { Color, ShaderMaterial, Vector2, Vector4 } from 'three'
import { lighting, type Light } from './light'

const named = (list: Record<string, string>) =>
  Object.fromEntries(Object.entries(list).map(([name, hex]) => [name, { value: new Color(hex) }]))
const colors = {
  cream: '#FFF0DA',
  cinnamon: '#B8481C',
  ink: '#2A1830',
  hairLight: '#7A4A72',
  coral: '#F2647A',
  mouthInside: '#5C1530',
}

const vertexShader = /* glsl */ `
  attribute vec4 facing, paint, tone;
  varying vec3 vNormal, vAt, vRest, vTone;
  varying vec4 vPaint;
  varying float vOpen;
  #include <common>
  #include <skinning_pars_vertex>
  void main() {
    vec3 objectNormal = facing.xyz;
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    vNormal = mat3(modelMatrix) * objectNormal;
    vec4 at = modelMatrix * vec4(transformed, 1.0);
    vAt = at.xyz;
    vRest = position;
    vPaint = vec4(paint.xyz * 0.05, paint.w * 127.0);
    vTone = tone.rgb;
    vOpen = facing.w;
    gl_Position = projectionMatrix * viewMatrix * at;
  }`

const shared = /* glsl */ `
  uniform vec3 cream, cinnamon, ink, hairLight, coral, mouthInside;
  varying vec3 vNormal, vAt, vRest, vTone;
  varying vec4 vPaint;
  varying float vOpen;
  ${lighting}
  const vec3 toLinear = vec3(2.2);
`

/** Hair, clothes, hands and gear. `status` is the colour of the light ring, w how strong it glows. */
export const clothMaterial = (light: Light, status: { value: Vector4 }): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: { ...light, ...named(colors), status },
    vertexShader,
    fragmentShader: /* glsl */ `
      uniform vec4 status;
      ${shared}
      void main() {
        vec3 n = normalize(vNormal);
        vec3 eye = normalize(cameraPosition - vAt);
        float kind = floor(vPaint.w + 0.5);
        bool hair = kind == 2.0, hard = kind == 3.0, lamp = kind == 4.0, hand = kind == 5.0;
        vec3 base = pow(vTone, toLinear);
        // Brushed clay: a grain that is longer downwards than across.
        float rough = hard || lamp ? 0.0 : grain(vRest * vec3(85.0, 38.0, 85.0)) - 0.5;
        base = mix(base, cinnamon, within(vPaint.y));
        base = mix(base, cream, within(vPaint.x));
        base = mix(base, ink, within(vPaint.z));
        base *= 1.0 + rough * (hand ? 0.04 : 0.1);
        if (hair) {
          // A soft ring of light round the crown keeps the dark hair readable.
          float ring = smoothstep(0.1, 0.55, n.y + rough * 0.12) * smoothstep(1.0, 0.7, n.y);
          base = mix(base * 1.35, hairLight, ring * 0.38);
        }
        vec3 color = shine(base, n, eye, vOpen, underHead(vAt), rough * 0.07);
        if (hand) color = flesh(color, base);
        if (hard) {
          float spot = smoothstep(0.95, 0.98, dot(n, normalize(sunFrom + eye)));
          color += litTone * spot * 0.35;
        }
        if (lamp) color = mix(color, status.rgb, status.w);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })

/** What the face shows. Lids: 0 open, 1 shut. All drawn, so it is sharp at any size. */
export const makeFace = () => ({
  gaze: { value: new Vector2() },
  /** Upper lid of his left eye, of his right eye, lower lids of both. */
  lids: { value: new Vector4(0.1, 0.1, 0, 0) },
  /** Over 0 the outer ends hang (sad), under 0 the inner ends (firm). */
  slope: { value: 0 },
  /** The line of a shut eye: over 0 like ^, under 0 like a sleeping one. */
  bendLid: { value: -0.4 },
  pupil: { value: 1 },
  /** Height of his left and right brow, and their tilt. */
  brows: { value: new Vector4() },
  /** Open, wide, smile. */
  mouth: { value: new Vector4(0, 1, 0.5, 0) },
  blush: { value: 0.3 },
})
export type Face = ReturnType<typeof makeFace>

export const faceMaterial = (light: Light, face: Face): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: { ...light, ...named(colors), ...face },
    vertexShader,
    fragmentShader: /* glsl */ `
      uniform vec2 gaze;
      uniform vec4 lids, brows, mouth;
      uniform float slope, bendLid, pupil, blush;
      ${shared}
      float oval(vec2 p, vec2 r) { return (1.0 - length(p / r)) * min(r.x, r.y); }

      void main() {
        vec3 n = normalize(vNormal);
        vec3 eye = normalize(cameraPosition - vAt);
        vec3 skin = pow(vTone, toLinear);
        vec2 p = vRest.xy;
        float s = sign(p.x), ax = abs(p.x);
        if (vRest.z < 0.03) {
          skin = mix(skin, coral, 0.22 * smoothstep(0.172, 0.19, ax));
          gl_FragColor = vec4(flesh(shine(skin, n, eye, vOpen, underHead(vAt), 0.0), skin), 1.0);
        } else {
          float warm = smoothstep(0.05, 0.0, length((vec2(ax, p.y) - vec2(0.118, 0.65)) * vec2(0.85, 1.25)));
          warm = max(warm * blush, 0.4 * smoothstep(0.022, 0.004, length(p - vec2(0.0, 0.685))));
          skin = mix(skin, coral, warm * 0.75);
          vec3 color = flesh(shine(skin, n, eye, vOpen, 1.0, 0.0), skin);

          // Eyes
          float shutLid = s > 0.0 ? lids.x : lids.y;
          vec2 e = (vec2(ax, p.y) - vec2(0.077, 0.708)) / vec2(0.042, 0.056);
          float arch = 1.0 - e.x * e.x;
          float closed = clamp(shutLid + lids.z, 0.0, 1.0);
          float tilt = -slope * e.x * (1.0 - 0.4 * closed);
          float meet = bendLid * (arch - 0.5) * 0.9 - 0.12;
          float top = mix(1.2, meet, shutLid) + tilt + 0.3 * (arch - 0.5) * (1.0 - closed);
          float low = mix(-1.2, meet, max(lids.z, smoothstep(0.55, 0.95, shutLid))) + tilt * 0.4 - 0.1 * arch * (1.0 - closed);
          top = max(top, low);
          // Rounder than an ellipse, like a pebble.
          float shape = 1.0 - pow(pow(abs(e.x), 2.4) + pow(abs(e.y), 2.4), 1.0 / 2.4);
          vec2 q = vec2(e.x * s, e.y) - gaze * vec2(0.27, 0.2);
          vec2 round2 = q * vec2(0.86, 1.0);
          float size = 0.92 * pupil;
          float r = length(round2);
          vec3 ball = vec3(1.0, 0.95, 0.89) * mix(midTone, litTone, 0.6);
          ball *= mix(crease + 0.2, vec3(1.0), smoothstep(-0.05, 0.42, top - e.y));
          vec3 iris = mix(ink, vec3(0.6, 0.23, 0.08), smoothstep(0.25, -0.75, q.y / size) * smoothstep(0.25, 0.75, r / size));
          iris = mix(iris, ink * 0.5, within((size * 0.48 - r) * 0.05));
          iris = mix(iris, ink * 0.5, smoothstep(size * 0.84, size * 0.96, r));
          ball = mix(ball, iris * mix(midTone, vec3(1.0), 0.6), within((size - r) * 0.045));
          ball = mix(ball, vec3(1.0), within(oval(q - vec2(-0.26, 0.3) * pupil, vec2(0.29, 0.25) * pupil) * 0.045));
          ball = mix(ball, vec3(1.0, 0.9, 0.85), 0.8 * within(oval(q - vec2(0.3, -0.28) * pupil, vec2(0.12, 0.1) * pupil) * 0.045));
          float gap = min(top - e.y, e.y - low);
          float inEye = within(shape * 0.04);
          color = mix(color, ball, inEye * within(gap * 0.045));
          // Upper lashes: a bold line, thicker outwards, that becomes the whole eye when it shuts.
          float rimTop = pow(max(0.0, 1.0 - pow(min(abs(e.x), 1.0), 2.4)), 1.0 / 2.4);
          float edge = mix(min(top, rimTop), top, smoothstep(0.6, 0.85, closed));
          float ends = smoothstep(1.0, 0.6, abs(e.x));
          float thick = (0.055 + 0.07 * smoothstep(-0.4, 0.9, e.x)) * ends;
          float lash = thick - abs(e.y - edge + 0.05 * (1.0 - closed));
          color = mix(color, ink * mix(midTone, vec3(1.0), 0.3), within(lash * 0.045) * step(0.01, thick) * step(-0.2, e.y - low + thick * 2.0));

          // Brows
          float lift = s > 0.0 ? brows.x : brows.y;
          vec2 b = vec2(ax - 0.077, p.y - 0.798 - lift * 0.02);
          float a = -0.08 - brows.z;
          b = vec2(b.x * cos(a) + b.y * sin(a), b.y * cos(a) - b.x * sin(a));
          b.y += b.x * b.x * 9.0;
          float along = clamp(b.x / 0.028, -1.0, 1.0);
          float brow = mix(0.0062, 0.0036, along * 0.5 + 0.5) - length(vec2(b.x - along * 0.028, b.y));
          color = mix(color, mix(ink, cinnamon, 0.22) * midTone, within(brow) * 0.9);

          // Mouth
          float wide = 0.025 * mouth.y;
          float u = clamp(p.x / wide, -1.0, 1.0);
          float dome = 1.0 - u * u;
          float middle = 0.655 + mouth.z * (0.45 - dome) * 0.014;
          float lipTop = middle + mouth.x * 0.008 * sqrt(dome);
          float lipLow = middle - mouth.x * 0.038 * sqrt(dome);
          float hollow = min(min(lipTop - p.y, p.y - lipLow), wide - abs(p.x)) - 0.0004;
          vec3 inside = mix(mouthInside, coral * midTone, within(oval(p - vec2(0.0, lipLow + 0.004), vec2(wide * 0.75, 0.014 + 0.012 * mouth.x))));
          inside = mix(inside, cream * midTone, within(min(p.y - lipTop + 0.0095, 0.8 * wide - abs(p.x))) * smoothstep(0.35, 0.55, mouth.x));
          color = mix(color, inside, within(hollow) * step(0.03, mouth.x));
          float lineAt = min(abs(p.y - lipTop), abs(p.y - lipLow));
          float line = 0.0031 - length(vec2(p.x - u * wide, lineAt));
          color = mix(color, mix(mouthInside * 0.6, ink, 0.4), within(line));
          gl_FragColor = vec4(color, 1.0);
        }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
