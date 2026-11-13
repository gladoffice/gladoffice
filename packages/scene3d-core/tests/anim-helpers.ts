// SPDX-License-Identifier: Apache-2.0
/** A small model with a skinned clip and a morph clip, built in code, as a GLB. */
import {
  AnimationClip,
  Bone,
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from 'three'
import { writeGlb } from '../src/io/save'

/**
 * `Arm`: a skinned bar of two bones; the clip `Wave` turns `Elbow` from 0 to 90 degrees
 * about Z over one second. `Blob`: a box with the morph target `grow` (every vertex twice
 * as far out); the clip `Grow` takes its weight from 0 to 1 over two seconds.
 */
export async function animatedModel(): Promise<Uint8Array> {
  const geometry = new BoxGeometry(0.2, 2, 0.2, 1, 4, 1).translate(0, 1, 0)
  const position = geometry.getAttribute('position')
  const index: number[] = []
  const weight: number[] = []
  for (let i = 0; i < position.count; i++) {
    const upper = position.getY(i) > 1
    index.push(upper ? 1 : 0, 0, 0, 0)
    weight.push(1, 0, 0, 0)
  }
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(index, 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weight, 4))
  const shoulder = new Bone()
  shoulder.name = 'Shoulder'
  const elbow = new Bone()
  elbow.name = 'Elbow'
  elbow.position.y = 1
  shoulder.add(elbow)
  const arm = new SkinnedMesh(geometry, new MeshStandardMaterial({ color: 0x3366cc }))
  arm.name = 'Arm'
  arm.add(shoulder)
  arm.bind(new Skeleton([shoulder, elbow]))

  const box = new BoxGeometry(1, 1, 1)
  const grow = box.getAttribute('position').clone()
  for (let i = 0; i < grow.count; i++)
    grow.setXYZ(i, grow.getX(i) * 2, grow.getY(i) * 2, grow.getZ(i) * 2)
  grow.name = 'grow'
  box.morphAttributes.position = [grow]
  const blob = new Mesh(box, new MeshStandardMaterial({ color: 0xcc6633 }))
  blob.name = 'Blob'
  blob.position.x = 2
  blob.updateMorphTargets()

  const root = new Group()
  root.add(arm, blob)
  const quarter = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2)
  const wave = new AnimationClip('Wave', 1, [
    new QuaternionKeyframeTrack('Elbow.quaternion', [0, 1], [0, 0, 0, 1, ...quarter.toArray()]),
  ])
  const growing = new AnimationClip('Grow', 2, [
    new NumberKeyframeTrack('Blob.morphTargetInfluences', [0, 2], [0, 1]),
  ])
  return writeGlb(root, { animations: [wave, growing] })
}

/**
 * `Arm` alone with two clips on its one skeleton, as a plain GLB (not written by the
 * editor): `Wave` turns `Elbow` about Z, `Bend` about X.
 */
export async function twoClipArm(): Promise<Uint8Array> {
  const geometry = new BoxGeometry(0.2, 2, 0.2, 1, 4, 1).translate(0, 1, 0)
  const position = geometry.getAttribute('position')
  const index: number[] = []
  const weight: number[] = []
  for (let i = 0; i < position.count; i++) {
    index.push(position.getY(i) > 1 ? 1 : 0, 0, 0, 0)
    weight.push(1, 0, 0, 0)
  }
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(index, 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weight, 4))
  const shoulder = new Bone()
  shoulder.name = 'Shoulder'
  const elbow = new Bone()
  elbow.name = 'Elbow'
  elbow.position.y = 1
  shoulder.add(elbow)
  const arm = new SkinnedMesh(geometry, new MeshStandardMaterial({ color: 0x3366cc }))
  arm.name = 'Arm'
  arm.add(shoulder)
  arm.bind(new Skeleton([shoulder, elbow]))
  const root = new Group()
  root.add(arm)
  const turn = (axis: Vector3) => new Quaternion().setFromAxisAngle(axis, Math.PI / 2).toArray()
  const wave = new AnimationClip('Wave', 1, [
    new QuaternionKeyframeTrack(
      'Elbow.quaternion',
      [0, 1],
      [0, 0, 0, 1, ...turn(new Vector3(0, 0, 1))],
    ),
  ])
  const bend = new AnimationClip('Bend', 1, [
    new QuaternionKeyframeTrack(
      'Elbow.quaternion',
      [0, 1],
      [0, 0, 0, 1, ...turn(new Vector3(1, 0, 0))],
    ),
  ])
  return writeGlb(root, { animations: [wave, bend] })
}

/**
 * A box and the active camera `c`, which (with `keyed`) moves from (-4, 1, 5) to (4, 1, 5)
 * over the 8-second scene clip, linearly: a scene whose only motion is its camera's.
 */
export async function cameraDolly(keyed = true): Promise<Uint8Array> {
  const { SceneDoc } = await import('../src/doc/index')
  const doc = SceneDoc.create()
  await doc.apply([
    { op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } },
    { op: 'add', id: 'c', node: { kind: 'camera', camera: 'perspective' } },
    { op: 'scene', activeCamera: 'c' },
    { op: 'duration', seconds: 8 },
    ...(keyed
      ? [
          { op: 'key', id: 'c', property: 'position', time: 0, value: [-4, 1, 5], ease: 'linear' },
          { op: 'key', id: 'c', property: 'position', time: 8, value: [4, 1, 5], ease: 'linear' },
        ]
      : [{ op: 'transform', id: 'c', position: [-4, 1, 5] }]),
  ] as never)
  return doc.save()
}

/**
 * A box and the active camera `c` held still under the group `rig`, which moves from
 * (-4, 1, 5) to (4, 1, 5) over the 8-second scene clip: a camera on an animated dolly.
 */
export async function cameraOnDolly(): Promise<Uint8Array> {
  const { SceneDoc } = await import('../src/doc/index')
  const doc = SceneDoc.create()
  await doc.apply([
    { op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } },
    { op: 'add', id: 'rig', node: { kind: 'group' } },
    { op: 'add', id: 'c', parent: 'rig', node: { kind: 'camera', camera: 'perspective' } },
    { op: 'transform', id: 'c', position: [0, 0, 0] },
    { op: 'scene', activeCamera: 'c' },
    { op: 'duration', seconds: 8 },
    { op: 'key', id: 'rig', property: 'position', time: 0, value: [-4, 1, 5], ease: 'linear' },
    { op: 'key', id: 'rig', property: 'position', time: 8, value: [4, 1, 5], ease: 'linear' },
  ] as never)
  return doc.save()
}
