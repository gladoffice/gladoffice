// SPDX-License-Identifier: Apache-2.0
// A scene with a cube that moves 2 m in two seconds, a light and a camera, as GLB on stdout
// (scene3d-video.spec.ts). Run with Bun, which loads the 3D core's ES modules and their
// dynamic imports as they are; Playwright's test loader does not.
import { SceneDoc } from '../../../packages/scene3d-core/src/doc/index'

const doc = SceneDoc.create()
await doc.apply([
  { op: 'add', id: 'cube', node: { kind: 'primitive', shape: 'box' } },
  { op: 'add', node: { kind: 'light', light: 'directional', position: [3, 5, 4] } },
  { op: 'add', id: 'cam', node: { kind: 'camera', camera: 'perspective', position: [0, 2, 6] } },
  { op: 'scene', activeCamera: 'cam' },
  { op: 'duration', seconds: 2, fps: 30 },
  { op: 'key', id: 'cube', property: 'position', time: 0, value: [-1, 0, 0] },
  { op: 'key', id: 'cube', property: 'position', time: 2, value: [1, 0, 0] },
])
process.stdout.write(Buffer.from(await doc.save()))
doc.dispose()
