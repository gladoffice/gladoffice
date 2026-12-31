// SPDX-License-Identifier: Apache-2.0
// A look as adjustment layers (docs/spec/image-editor.md, Looks › As adjustment layers): one
// for each step in a group that passes through, whose opacity is the look's Amount.
import { adjustmentDef } from '../adjust/registry'
import { makeLayer, type PictureDoc } from '../doc'
import type { Key } from '../i18n'
import { greyFrom, install, restructure } from '../layers/model'
import { blank, type Layer } from '../pixels'
import type { Look } from './looks'
import { stepValues } from './render'

/** adds them above layer `index`, in its group, through a mask from `selection`, as one step */
export function addLookLayers(
  doc: PictureDoc,
  look: Look,
  amount: number,
  names: { group: string; of: (key: Key) => string },
  index = doc.active,
  selection = doc.selection,
): void {
  install(doc)
  const { parent } = doc.layers[index]!
  const group: Layer = {
    ...makeLayer(blank(0, 0), names.group),
    kind: 'group',
    opacity: amount / 100,
    ...(parent === undefined ? {} : { parent }),
    ...(selection ? { mask: makeLayer(greyFrom(doc.width, doc.height, selection), '') } : {}),
  }
  const steps = look.steps.map((step): Layer => {
    const def = adjustmentDef(step.id)!
    return {
      ...makeLayer(blank(0, 0), names.of(def.name)),
      kind: 'adjustment',
      adjustment: { id: def.id, values: stepValues(step) },
      parent: group.id,
    }
  })
  restructure(doc, 'looks', () => {
    doc.layers.splice(index + 1, 0, ...steps, group)
    doc.active = doc.layers.indexOf(group)
    doc.target = 'pixels'
  })
}
