// SPDX-License-Identifier: Apache-2.0
/**
 * Filter › Looks… as the `image_apply` op `applyLook` (docs/spec/image-editor.md, Looks): the
 * dialog's `renderLook` on the active layer inside the selection, one step "Looks"; in the app
 * it runs in the filter worker, as the dialog's OK.
 */
import type { PictureDoc } from '../doc'
import { rejectedOp } from '@gladoffice/platform/op-catalog'
import type { LateKey } from '../late/strings.svelte'
import { addLookLayers } from '../looks/layers'
import { layered, lookById, LOOKS } from '../looks/looks'
import { myLooks } from '../looks/mine'
import lookFilter from '../filters/look'
import type { RenderHelpers } from './auto'
import type { OpDef } from './catalog'
import { LAYER, num, req } from './fields'

/** the guide's line for each look (English, as the rest of the guide) */
export const LOOK_NOTES: Readonly<Record<string, string>> = {
  vintageFilm: 'warm, lifted blacks, fine grain, vignette',
  faded: 'low contrast, lifted blacks, less colour',
  instant: 'creamy highlights, cyan-green shadows, vignette',
  lofi: 'soft, heavy grain, dark corners',
  expiredFilm: 'shifted colour, lifted blacks, coarse colour grain',
  crossProcessed: 'hard contrast, yellow-green highlights, blue shadows',
  bleachBypass: 'little colour, hard contrast',
  twoColorFilm: 'brick red and blue-green only',
  redscale: 'red shadows, orange light',
  colorInfrared: 'red leaves, turquoise sky',
  warm: 'warmer white balance',
  cool: 'cooler white balance',
  fresh: 'bright, airy pastels',
  goldenHour: 'warm golden light',
  tealOrange: 'teal shadows, warm skin tones',
  vivid: 'more colour and contrast',
  muted: 'less colour, low contrast',
  food: 'warm, more colour, brighter',
  landscape: 'bluer sky, richer greens, crisp',
  autumn: 'greens turned orange',
  tropical: 'turquoise sea and sky',
  cottonCandy: 'pink and lilac pastels',
  blackWhite: 'balanced black and white',
  highContrastBw: 'hard contrast black and white',
  sepia: 'brown monochrome',
  silver: 'cool grey monochrome',
  darkSkyBw: 'black and white through a red filter',
  cyanotype: 'blueprint blue and white',
  duotone: 'violet shadows, pink light',
  night: 'darker, blue',
  dreamy: 'soft glow, pastels',
  sunset: 'violet shadows, orange light',
  neon: 'blue-violet shadows, pink light',
  thriller: 'cold green grade',
}

export const LOOK_OP = 'applyLook'
const LAYERED = LOOKS.filter(layered)
  .map((l) => l.id)
  .join(', ')

export const LOOK_OP_DEF: OpDef = {
  op: LOOK_OP,
  group: 'filter',
  name: 'looks',
  note: `Filter › Looks: a colour or film look made of the editor's adjustments and filters, mixed with the original by amount; on the active layer inside the selection. Looks: ${LOOKS.map((l) => `${l.id} (${LOOK_NOTES[l.id]})`).join('; ')}`,
  fields: {
    look: req({
      type: 'enum',
      values: LOOKS.map((l) => l.id),
      own: () => myLooks.all().map((l) => l.name),
    }),
    amount: num(
      0,
      100,
      'percent of the look over the original; default 100, or what one of My looks was saved with',
    ),
    asLayer: {
      type: 'boolean',
      description: `add a group of adjustment layers above the layer, over everything below, instead of changing pixels; amount is its opacity. Only ${LAYERED}`,
    },
    layer: LAYER,
  },
  examples: ['{"op":"applyLook","look":"vintageFilm","amount":70}'],
}

/** what the app's guide adds to the filter topic: My looks are in the browser, so the catalogue cannot name them */
export function myLooksNote(): string {
  // a built-in id means the built-in look
  const mine = myLooks.all().filter((l) => !lookById(l.name))
  return mine.length
    ? `\nMy looks, saved by the person (applyLook takes the name as look): ${mine.map((l) => `${JSON.stringify(l.name)} (${l.look} at ${l.amount} %)`).join('; ')}`
    : ''
}

export async function lookOp(
  doc: PictureDoc,
  def: OpDef,
  raw: Record<string, unknown>,
  h: RenderHelpers,
): Promise<string> {
  h.pick()
  // a built-in id wins over a look of the person's own with that name
  const own = lookById(raw.look as string)
    ? undefined
    : myLooks.all().find((l) => l.name === raw.look)
  const look = lookById(own?.look ?? (raw.look as string))
  // deleted in another tab since the batch was checked
  if (!look) throw rejectedOp(`My looks has no ${JSON.stringify(raw.look)} any more`)
  const amount = (raw.amount as number | undefined) ?? own?.amount ?? 100
  if (raw.asLayer) {
    if (!layered(look))
      throw rejectedOp(
        `${look.id} has a filter step, which no adjustment layer holds; as layers: ${LAYERED}`,
      )
    if (!amount) return `${look.id} at 0 % adds nothing`
    const group =
      own?.name ?? h.late(`look${look.id[0]!.toUpperCase()}${look.id.slice(1)}` as LateKey)
    addLookLayers(doc, look, amount, { group, of: h.name })
    return `${look.id} look at ${amount} % added as group #${doc.active} of ${look.steps.length} adjustment layers`
  }
  h.needPixels()
  const values = { look: look.id, amount, scale: 1 }
  const whole = h.whole(lookFilter, values)
  if (h.filter) {
    const out = await h.filter('look', values, whole?.pixels ?? doc.layer.pixels)
    h.renderOn(def.name, (_, dst) => dst.data.set(out.data), whole)
  } else h.renderOn(def.name, lookFilter.render(values), whole)
  return `${look.id} look at ${amount} % on #${doc.active}`
}
