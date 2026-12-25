import * as THREE from 'three'
import { light } from './paint'

const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

/** One small blurred copy of the picture gives both the shallow focus of a miniature and the glow of the windows. */
export function createLens(renderer: THREE.WebGLRenderer) {
  const camera = new THREE.Camera()
  const triangle = new THREE.BufferGeometry()
  triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => {
    const material = new THREE.ShaderMaterial({ vertexShader: quadVertex, fragmentShader, uniforms, depthTest: false, depthWrite: false })
    const mesh = new THREE.Mesh(triangle, material)
    mesh.frustumCulled = false
    return { scene: new THREE.Scene().add(mesh), uniforms, material }
  }
  const target = (samples: number) => {
    const made = new THREE.WebGLRenderTarget(4, 4, { samples, depthBuffer: samples > 0, generateMipmaps: false })
    made.texture.colorSpace = THREE.SRGBColorSpace
    return made
  }
  const full = target(4)
  const small = [target(0), target(0)] as const

  const shrink = pass(/* glsl */ `
    varying vec2 vUv;
    uniform sampler2D source;
    uniform vec2 texel;
    void main() {
      vec4 a = texture2D(source, vUv + texel * vec2(-1.0, -1.0));
      vec4 b = texture2D(source, vUv + texel * vec2(1.0, -1.0));
      vec4 c = texture2D(source, vUv + texel * vec2(-1.0, 1.0));
      vec4 d = texture2D(source, vUv + texel * vec2(1.0, 1.0));
      // Sharp things in front must not smear into what is blurred behind them.
      vec4 w = vec4(a.a, b.a, c.a, d.a) + 0.08;
      gl_FragColor = vec4((a.rgb * w.x + b.rgb * w.y + c.rgb * w.z + d.rgb * w.w) / dot(w, vec4(1.0)), dot(w, vec4(0.25)));
    }`, { source: { value: full.texture }, texel: { value: new THREE.Vector2() } })
  const blur = pass(/* glsl */ `
    varying vec2 vUv;
    uniform sampler2D source;
    uniform vec2 along;
    void main() {
      vec4 sum = texture2D(source, vUv) * 0.227;
      sum += (texture2D(source, vUv + along * 1.385) + texture2D(source, vUv - along * 1.385)) * 0.316;
      sum += (texture2D(source, vUv + along * 3.231) + texture2D(source, vUv - along * 3.231)) * 0.0703;
      gl_FragColor = sum;
    }`, { source: { value: null }, along: { value: new THREE.Vector2() } })
  const finish = pass(/* glsl */ `
    varying vec2 vUv;
    uniform sampler2D source, soft;
    uniform vec3 shade, sun;
    uniform float lamps, aspect;
    vec3 encode(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(0.41666)) - 0.055, step(0.0031308, c)); }
    void main() {
      vec4 sharp = texture2D(source, vUv);
      vec3 blurred = texture2D(soft, vUv).rgb;
      vec3 color = mix(sharp.rgb, blurred, smoothstep(0.0, 0.75, sharp.a));
      float bright = max(blurred.r, max(blurred.g, blurred.b));
      color += blurred * smoothstep(0.22, 0.8, bright) * mix(0.05, 0.5, lamps);
      // Lift the darkest parts into the shade colour, and press the brightest softly together.
      color = mix(color, color * color * (3.0 - 2.0 * color), 0.18);
      color += shade * 0.035 * (1.0 - smoothstep(0.0, 0.25, bright));
      vec2 off = (vUv - vec2(0.5, 0.52)) * vec2(min(aspect, 1.6), 1.0);
      color *= mix(vec3(1.0), 0.45 + 0.55 * normalize(shade + 0.02) , smoothstep(0.35, 1.25, length(off)) * 0.62);
      vec3 shown = encode(clamp(color, 0.0, 1.0));
      // Half a step of noise hides the bands of wide soft skies.
      shown += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
      gl_FragColor = vec4(shown, 1.0);
    }`, { source: { value: full.texture }, soft: { value: small[0].texture }, shade: light.shade, sun: light.sun, lamps: light.lamps, aspect: { value: 1.9 } })

  const run = (step: ReturnType<typeof pass>, to: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(to)
    renderer.render(step.scene, camera)
  }
  return {
    resize(width: number, height: number) {
      full.setSize(width, height)
      const [w, h] = [Math.ceil(width / 4), Math.ceil(height / 4)]
      for (const each of small) each.setSize(w, h)
      shrink.uniforms.texel!.value.set(1 / width, 1 / height)
      finish.uniforms.aspect!.value = width / height
    },
    render(scene: THREE.Scene, view: THREE.Camera) {
      renderer.setRenderTarget(full)
      renderer.render(scene, view)
      renderer.shadowMap.needsUpdate = false
      run(shrink, small[0])
      for (const [from, to, x, y] of [[0, 1, 1, 0], [1, 0, 0, 1]] as const) {
        blur.uniforms.source!.value = small[from].texture
        blur.uniforms.along!.value.set(x / small[0].width, y / small[0].height)
        run(blur, small[to])
      }
      run(finish, null)
    },
    dispose() {
      for (const each of [full, ...small]) each.dispose()
      for (const each of [shrink, blur, finish]) each.material.dispose()
      triangle.dispose()
    },
  }
}
