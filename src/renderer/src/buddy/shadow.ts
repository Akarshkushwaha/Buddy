import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import type { Grade } from '@shared/grade'

/** The soft shadow under his feet. It leans to the shade of the hour, so it also shows on a dark wallpaper. */
export function createShadow() {
  const uniforms = { shade: { value: new Color() }, left: { value: new Vector3() }, right: { value: new Vector3() }, trunk: { value: new Vector3() }, strength: { value: 0 } }
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 at;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        at = world.xz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 shade, left, right, trunk;
      uniform float strength;
      varying vec2 at;
      // Closer to the ground is darker and sharper.
      float spot(vec3 from, float size, float dark) {
        float high = clamp(from.y * 4.0, 0.0, 1.0);
        float d = length((at - from.xz) * vec2(1.0, 0.8)) / (size * (1.0 + high * 0.7));
        return smoothstep(1.0, 0.1, d) * dark * (1.0 - 0.75 * high);
      }
      void main() {
        float a = 1.0 - (1.0 - spot(left, 0.13, 0.6)) * (1.0 - spot(right, 0.13, 0.6)) * (1.0 - spot(trunk, 0.27, 0.42));
        gl_FragColor = vec4(shade, a * strength);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new Mesh(new PlaneGeometry(1.3, 0.8).rotateX(-Math.PI / 2), material)
  mesh.position.y = -0.004
  mesh.renderOrder = -1
  return {
    mesh,
    uniforms,
    setGrade: (grade: Grade) => uniforms.shade.value.set(grade.shade).multiplyScalar(0.42),
    dispose: () => {
      mesh.geometry.dispose()
      material.dispose()
    },
  }
}
