import { Bone, BufferAttribute, BufferGeometry, Matrix4, Skeleton, Vector3 } from 'three'
import { model } from './model'

function bytes(text: string): ArrayBuffer {
  const raw = atob(text)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out.buffer
}

/** All of Buddy in one geometry with two groups: 0 is his face, 1 everything else. */
export function buddyGeometry(): BufferGeometry {
  const geometry = new BufferGeometry()
  const packed = new Uint16Array(bytes(model.position))
  const position = new Float32Array(packed.length)
  for (let i = 0; i < packed.length; i++) position[i] = (packed[i]! / 65535) * model.box.size + model.box.low[i % 3]!
  const index = new Uint16Array(bytes(model.index))
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  // The fourth number of a normal is how open to the sky the point is.
  geometry.setAttribute('facing', new BufferAttribute(new Int8Array(bytes(model.normal)), 4, true))
  geometry.setAttribute('paint', new BufferAttribute(new Int8Array(bytes(model.paint)), 4, true))
  geometry.setAttribute('tone', new BufferAttribute(new Uint8Array(bytes(model.tone)), 4, true))
  geometry.setAttribute('skinIndex', new BufferAttribute(new Uint8Array(bytes(model.bone)), 4))
  geometry.setAttribute('skinWeight', new BufferAttribute(new Uint8Array(bytes(model.weight)), 4, true))
  geometry.setIndex(new BufferAttribute(index, 1))
  geometry.addGroup(0, model.face, 0)
  geometry.addGroup(model.face, index.length - model.face, 1)
  return geometry
}

export interface Joint {
  bone: Bone
  parent: Joint | null
  /** Place in the pose he was modelled in, seen from the parent joint. */
  offset: Vector3
  /** The same, seen from the ground between his feet. */
  at: Vector3
}

export function buddySkeleton(): { joints: Map<string, Joint>; skeleton: Skeleton; root: Bone } {
  const joints = new Map<string, Joint>()
  for (const [name, parentName, x, y, z] of model.bones) {
    const parent = joints.get(parentName) ?? null
    const at = new Vector3(x, y, z)
    const bone = new Bone()
    bone.name = name
    const offset = parent ? at.clone().sub(parent.at) : at.clone()
    parent?.bone.add(bone)
    joints.set(name, { bone, parent, offset, at })
  }
  const all = [...joints.values()]
  const inverses = all.map((joint) => new Matrix4().makeTranslation(-joint.at.x, -joint.at.y, -joint.at.z))
  return { joints, skeleton: new Skeleton(all.map((joint) => joint.bone), inverses), root: all[0]!.bone }
}
