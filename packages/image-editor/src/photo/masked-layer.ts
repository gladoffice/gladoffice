// SPDX-License-Identifier: Apache-2.0
// Smooth Skin's and Replace Sky's results as layers (docs/spec/image-editor.md, Smooth Skin and
// Replace Sky), for the dialogs and the ops: what the filter worker answers holds the colours, and
// the mask as their alpha.
import { neutralLevel } from '../adjust/maths'
import { makeLayer, type PictureDoc } from '../doc'
import type { Key } from '../i18n'
import { adjustmentLayer, greyFrom, install, restructure } from '../layers/model'
import { blank, styled, type Layer, type Pixels } from '../pixels'
import { landTone } from './replace-sky'

/** whether a copy above `layer` shows as the same change of its pixels would */
export const plain = (doc: PictureDoc, layer: Layer): boolean =>
  doc.layers.includes(layer) &&
  layer.opacity === 1 &&
  (layer.blend ?? 'normal') === 'normal' &&
  !layer.mask &&
  !styled(layer)

/** a layer of `made`'s colours, solid where `under` is, its alpha (inside `selection`) the mask */
function maskedLayer(
  made: Pixels,
  name: string,
  under: Layer,
  selection: Uint8Array | null,
  parent = under.parent,
): Layer {
  const { width, height } = made
  const mask = new Uint8Array(width * height)
  const pixels: Pixels = { width, height, data: made.data.slice() }
  for (let q = 0; q < mask.length; q++) {
    mask[q] = (made.data[q * 4 + 3]! * (selection ? selection[q]! : 255)) / 255
    pixels.data[q * 4 + 3] = under.pixels.data[q * 4 + 3] === 255 ? 255 : 0
  }
  return {
    ...makeLayer(pixels, name),
    mask: makeLayer(greyFrom(width, height, mask), ''),
    ...(parent === undefined ? {} : { parent }),
  }
}

/** puts `layers` above `under` as one step, the last of them active */
export function insertAbove(doc: PictureDoc, label: Key, layers: Layer[], under: Layer): void {
  install(doc)
  restructure(doc, label, () => {
    doc.layers.splice(doc.layers.indexOf(under) + 1, 0, ...layers)
    doc.active = doc.layers.indexOf(layers.at(-1)!)
    doc.target = 'pixels'
  })
}

/** Smooth Skin's layer above `under`, `amount` % its opacity */
export function addFiltered(
  doc: PictureDoc,
  label: Key,
  name: string,
  made: Pixels,
  under: Layer,
  amount: number,
  selection: Uint8Array | null,
): void {
  const layer = maskedLayer(made, name, under, selection)
  layer.opacity = amount / 100
  insertAbove(doc, label, [layer], under)
}

/** Replace Sky's group above `under`, bottom first: the land's tone, the sky, the group */
export function skyLayers(
  doc: PictureDoc,
  sky: Pixels,
  under: Layer,
  selection: Uint8Array | null,
  names: { group: string; sky: string; tone: string },
): Layer[] {
  const group: Layer = {
    ...makeLayer(blank(0, 0), names.group),
    kind: 'group',
    ...(under.parent === undefined ? {} : { parent: under.parent }),
  }
  const channels = [1, ...landTone(under.pixels, sky)].map((gamma) => ({
    ...neutralLevel(),
    gamma,
  }))
  const tone = adjustmentLayer(
    doc,
    { id: 'levels', values: { channels } },
    names.tone,
    { ...under, parent: group.id },
    selection,
  )
  return [tone, maskedLayer(sky, names.sky, under, selection, group.id), group]
}
