// SPDX-License-Identifier: Apache-2.0
import { BATCH_OPTIONS } from '../batch'
import type { CommandDef } from '../registry'
import { FAIL_ON_OPTION } from '../check'

export const model3dCommand: CommandDef = {
  name: 'model3d',
  summary:
    'Read, edit, check and create GladOffice 3D scenes (.glb): the node tree with ids, transforms, parameters and materials, and the animation; every operation of the 3D editor, parametric objects (recipes) and animation keys included; the checker; search the CC0 model library. Nothing is rendered.',
  usage:
    'model3d read <file.glb> [--node id] [--keys id] [--limit n] | model3d apply <file.glb> --ops <file|-> [--dry-run] [--out <file.glb>] [--force] | model3d check <file.glb> | model3d create --out <file.glb> [--ops <file|->] [--force] | model3d search <query> [--category c] [--limit n]',
  options: [
    FAIL_ON_OPTION,
    { name: 'node', value: 'id', description: 'read: only this node and its children' },
    {
      name: 'keys',
      value: 'id',
      description: "read: this node's animation keys in full (otherwise each track's key count)",
    },
    {
      name: 'limit',
      value: 'n',
      description:
        'read: list at most this many nodes, the rest counted (default 200); search: results at most (default 20)',
    },
    {
      name: 'category',
      value: 'name',
      description: 'search: only this category of the model library (furniture, vehicles, nature…)',
    },
    {
      name: 'ops',
      value: 'file',
      description: 'apply/create: JSON ops file, or "-" for stdin',
    },
    { name: 'dry-run', description: 'apply: validate the ops without writing' },
    ...BATCH_OPTIONS,
    {
      name: 'out',
      value: 'path',
      description:
        'apply: write here instead of in place (a file that is not GLB needs one); create: the new .glb (required)',
    },
    { name: 'force', description: 'overwrite the output file' },
  ],
  run: (args, ctx) => import('./model3d-run').then((m) => m.run(args, ctx)),
}

/**
 * `model3d` without the 3D switch: only the model library search, whose ids `addModel3d`
 * takes as `model:<id>` (docs/spec/scene3d.md, Feature switch; video.md, 12, Outside agents).
 */
export const model3dSearchCommand: CommandDef = {
  name: 'model3d',
  summary:
    'Search the CC0 3D model library: ids, names, categories, sizes and triangles. A design or video adds one with addModel3d and src "model:<id>".',
  usage: 'model3d search <query> [--category c] [--limit n]',
  options: model3dCommand.options!.filter((o) => o.name === 'category' || o.name === 'limit'),
  run: (args) => import('./model3d-run').then((m) => m.runSearch(args)),
}
