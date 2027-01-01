// SPDX-License-Identifier: Apache-2.0
/**
 * Smooth Skin and Replace Sky as `image_apply` ops (docs/spec/image-editor.md, Smooth Skin and
 * Replace Sky): the dialogs' own filters and layers; in the app the filters run in the filter worker.
 */
import type { PictureDoc } from '../doc'
import type { FilterData, FilterDef, FilterValues } from '../filters/def'
import replaceSky from '../filters/replace-sky'
import smoothSkin from '../filters/smooth-skin'
import type { Key } from '../i18n'
import { addFiltered, insertAbove, plain, skyLayers } from '../photo/masked-layer'
import { SKY_IDS, skyName, type SkyId } from '../photo/skies'
import { blank, type Pixels } from '../pixels'
import type { ApplyEnv } from './apply'
import type { OpDef } from './catalog'
import { LAYER, num } from './fields'

export const PHOTO_LAYER_OPS: OpDef[] = [
  {
    op: 'smoothSkin',
    group: 'picture',
    name: 'smoothSkin',
    note: 'Smooth Skin (also known as skin retouch, beauty, blemish, 磨皮, 美颜, 皮肤平滑): evens out blotches on skin colours and keeps pores and edges, as a new layer above the layer: its mask is the skin found (inside the selection), its opacity amount. No faces are looked for; wood, sand or red hair may count as skin: paint the mask black there. A layer with a mask, blend mode, opacity or style of its own is changed in place instead',
    fields: {
      amount: num(0, 100, 'percent; default 60'),
      size: num(0.2, 2, "the marks' size, percent of the picture's longer side; default 0.8"),
      layer: LAYER,
    },
  },
  {
    op: 'replaceSky',
    group: 'picture',
    name: 'replaceSky',
    note: 'Replace Sky (also known as sky replacement, change the sky, 换天空, 换天): finds the sky and adds a group above the layer: Levels that tone the land and the new sky with its mask. Rejected when no sky is found; a plain light wall at the top may be taken for one',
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
  },
]

export async function photoLayerOp(
  doc: PictureDoc,
  raw: Record<string, unknown>,
  env: ApplyEnv,
  h: {
    pick(): void
    needPixels(): void
    name(key: Key): string
    fail(message: string): Error
    library(name: string): Promise<{ pixels: Pixels; title: string }>
  },
): Promise<string> {
  h.pick()
  h.needPixels()
  const layer = doc.layers[doc.active]!
  const at = `#${doc.active}`
  const run = async (def: FilterDef, file: string, values: FilterValues, data?: FilterData) => {
    if (env.filter) return env.filter(file, values, layer.pixels, data)
    const out = blank(layer.pixels.width, layer.pixels.height)
    def.render(values, data)(layer.pixels, out)
    return out
  }
  if (raw.op === 'smoothSkin') {
    const { amount = 60, size = 0.8 } = raw as { amount?: number; size?: number }
    const asLayer = plain(doc, layer)
    const made = await run(smoothSkin, 'smooth-skin', { amount, size, asLayer })
    const label = 'smoothSkin'
    if (asLayer) addFiltered(doc, label, h.name(label), made, layer, amount, doc.selection)
    else {
      const { selection } = doc
      doc.edit(label, (p) => blend(p, made, selection), layer)
      return `skin smoothed in ${at}, which has a mask, blend mode, opacity or style of its own`
    }
    return `skin of ${at} smoothed as layer #${doc.active}, the skin its mask`
  }
  const picture = raw.picture === undefined ? null : await h.library(raw.picture as string)
  const sky = (raw.sky as SkyId | undefined) ?? 'clouds'
  const data = picture
    ? { width: 0, height: 0, data: new Uint8Array(), picture: picture.pixels }
    : undefined
  const made = await run(replaceSky, 'replace-sky', { sky }, data)
  if (!made.data.some((v, i) => (i & 3) === 3 && v > 0))
    throw h.fail(`no sky was found in ${at}: nothing changed`)
  const names = {
    group: h.name('replaceSky'),
    sky: picture?.title ?? h.name(skyName(sky)),
    tone: h.name('levels'),
  }
  insertAbove(doc, 'replaceSky', skyLayers(doc, made, layer, doc.selection, names), layer)
  return `sky of ${at} replaced: group #${doc.active} of the land's tone (Levels) and the masked sky`
}

/** `made` over `p` inside the selection */
function blend(p: Pixels, made: Pixels, selection: Uint8Array | null): void {
  for (let i = 0; i < p.data.length; i++) {
    const w = selection ? selection[i >> 2]! / 255 : 1
    p.data[i] = p.data[i]! + (made.data[i]! - p.data[i]!) * w
  }
}
