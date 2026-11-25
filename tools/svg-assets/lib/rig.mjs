// SPDX-License-Identifier: Apache-2.0
// The standard rigs (one copy, `@gladoffice/artboard/rig`) and an asset's bone tree
// (docs/spec/svg-asset-library.md, 6).

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const readJson = (relative) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8'))

/** The standard rigs by id (one copy, `@gladoffice/artboard/rig`), and the scale chart. */
const RIG_FOLDER = '../../../packages/artboard/src/rig/rigs/'
export const RIGS = {
  'humanoid-v1': readJson(`${RIG_FOLDER}humanoid-v1.json`),
  'quadruped-v1': readJson(`${RIG_FOLDER}quadruped-v1.json`),
}

/** The asset's bone tree: `{ id: { parent, pivot, tip, next, def } }`, or null. */
export function boneTree(m) {
  const rig = RIGS[m.rig]
  const bones = {}
  for (const [id, b] of Object.entries(m.bones ?? {})) {
    const def = rig?.bones[id]
    bones[id] = {
      parent: def ? def.parent : (b?.parent ?? null),
      pivot: b?.pivot,
      tip: b?.tip,
      next: def?.next,
      def,
    }
  }
  return bones
}
