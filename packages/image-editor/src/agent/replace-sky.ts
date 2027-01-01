// SPDX-License-Identifier: Apache-2.0
/**
 * Replace Sky as an `image_apply` op (docs/spec/image-editor.md, Smooth Skin and Replace Sky): the
 * dialog's own two runs, find and replace; in the app both are in the filter worker.
 */
import type { PictureDoc } from '../doc'
import type { FilterData, FilterValues } from '../filters/def'
import replaceSky, { SKY_IDS, skyFound } from '../filters/replace-sky'
import { blank, type Pixels } from '../pixels'
import type { ApplyEnv } from './apply'
import type { OpDef } from './catalog'
import { LAYER } from './fields'
import { renderOn } from './render-on'

export const REPLACE_SKY_OP: OpDef = {
  op: 'replaceSky',
  group: 'picture',
  name: 'replaceSky',
  note: 'Replace Sky (also known as sky replacement, change the sky, 换天空, 换天): finds the sky and puts a new one in its place, the land toned to match, in the layer itself inside the selection. Rejected when no sky is found; a plain light wall at the top may be taken for one',
  fields: {
    sky: { type: 'enum', values: SKY_IDS, description: 'a drawn sky; default clouds' },
    picture: {
      type: 'string',
      maxLength: 255,
      description: "a picture of a sky instead, named as insertPicture's name",
    },
    layer: LAYER,
  },
  examples: ['{"op":"replaceSky","sky":"sunset"}'],
}

/** on the active layer, with `picture` in place of a drawn sky; false when it has no sky */
export async function replaceSkyOp(
  doc: PictureDoc,
  sky: string | undefined,
  picture: Pixels | undefined,
  env: ApplyEnv,
): Promise<boolean> {
  const { pixels } = doc.layer
  const run = async (values: FilterValues, data?: FilterData) => {
    if (env.filter) return env.filter('replace-sky', values, pixels, data)
    const out = blank(pixels.width, pixels.height)
    replaceSky.render(values, data)(pixels, out)
    return out
  }
  const data = skyFound(await run({}))
  if (!data) return false
  if (picture) data.picture = picture
  const made = await run({ sky: picture ? 'picture' : (sky ?? 'clouds') }, data)
  renderOn(doc, 'replaceSky', (_, dst) => dst.data.set(made.data), null)
  return true
}
