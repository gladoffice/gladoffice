// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

export const sceneCommand: CommandDef = {
  name: 'scene',
  summary:
    'Read, edit, check and create GladOffice 3D scenes (.glb): the node tree with ids, transforms, parameters and materials, and the animation; every operation of the 3D editor, parametric objects (recipes) and animation keys included; the checker. Nothing is rendered.',
  usage:
    'scene read <file.glb> [--node id] [--keys id] [--limit n] | scene apply <file.glb> --ops <file|-> [--dry-run] [--out <file.glb>] [--force] | scene check <file.glb> | scene create --out <file.glb> [--ops <file|->] [--force]',
  options: [
    { name: 'node', value: 'id', description: 'read: only this node and its children' },
    {
      name: 'keys',
      value: 'id',
      description: "read: this node's animation keys in full (otherwise each track's key count)",
    },
    {
      name: 'limit',
      value: 'n',
      description: 'read: list at most this many nodes, the rest counted (default 200)',
    },
    {
      name: 'ops',
      value: 'file',
      description: 'apply/create: JSON ops file, or "-" for stdin',
    },
    { name: 'dry-run', description: 'apply: validate the ops without writing' },
    {
      name: 'out',
      value: 'path',
      description:
        'apply: write here instead of in place (a file that is not GLB needs one); create: the new .glb (required)',
    },
    { name: 'force', description: 'overwrite an existing output file' },
  ],
  run: (args, ctx) => import('./scene-run').then((m) => m.run(args, ctx)),
}
