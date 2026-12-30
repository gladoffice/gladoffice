// SPDX-License-Identifier: Apache-2.0
/**
 * Filter › Looks… as the `image_apply` op `applyLook` (docs/spec/image-editor.md, Looks): the
 * dialog's `renderLook` on the active layer inside the selection, one step "Looks"; in the app
 * it runs in the filter worker, as the dialog's OK.
 */
import type { PictureDoc } from '../doc'
import { lookById, LOOKS } from '../looks/looks'
import lookFilter from '../filters/look'
import type { RenderHelpers } from './auto'
import type { OpDef } from './catalog'
import { LAYER, num, req } from './fields'

/** the guide's line for each look (English, as the rest of the guide) */
export const LOOK_NOTES: Readonly<Record<string, string>> = {
  vintageFilm: 'warm faded film colour, lifted blacks, fine grain, light vignette',
  faded: 'low contrast, lifted blacks, less colour',
  instant: 'instant print: creamy highlights, cyan-green shadows, soft contrast, vignette',
  lofi: 'cheap camera: soft, overexposed, heavy grain, dark corners',
  expiredFilm: 'shifted colour, weak contrast, raised blacks, coarse colour grain',
  crossProcessed: 'hard contrast, yellow-green highlights, blue shadows, strong colour',
  warm: 'warmer white balance',
  cool: 'cooler white balance',
  fresh: 'bright, airy pastels',
  goldenHour: 'warm golden light',
  tealOrange: 'cinema grade: teal shadows, warm skin tones',
  vivid: 'more colour and contrast',
  muted: 'quieter colour, gentle contrast',
  food: 'warm, saturated, a touch brighter',
  landscape: 'bluer skies, richer greens, crisp',
  blackWhite: 'balanced black and white',
  highContrastBw: 'black and white with deep blacks and bright whites',
  sepia: 'warm brown monochrome',
  silver: 'cool silvery monochrome',
  night: 'darker blue night grade',
  dreamy: 'soft glow, lifted pastel tones',
}

export const LOOK_OP = 'applyLook'

export const LOOK_OP_DEF: OpDef = {
  op: LOOK_OP,
  group: 'filter',
  name: 'looks',
  note: `Filter › Looks: a colour or film look made of the editor's adjustments and filters, mixed with the original by amount; on the active layer inside the selection. Looks: ${LOOKS.map((l) => `${l.id} (${LOOK_NOTES[l.id]})`).join('; ')}`,
  fields: {
    look: req({ type: 'enum', values: LOOKS.map((l) => l.id) }),
    amount: num(0, 100, 'percent of the look over the original; default 100'),
    layer: LAYER,
  },
  examples: ['{"op":"applyLook","look":"vintageFilm","amount":70}'],
}

export async function lookOp(
  doc: PictureDoc,
  def: OpDef,
  raw: Record<string, unknown>,
  h: RenderHelpers,
): Promise<string> {
  h.pick()
  h.needPixels()
  const look = lookById(raw.look as string)!
  const amount = (raw.amount as number | undefined) ?? 100
  const values = { look: look.id, amount, scale: 1 }
  const whole = h.whole(lookFilter, values)
  if (h.filter) {
    const out = await h.filter('look', values, whole?.pixels ?? doc.layer.pixels)
    h.renderOn(def.name, (_, dst) => dst.data.set(out.data), whole)
  } else h.renderOn(def.name, lookFilter.render(values), whole)
  return `${look.id} look at ${amount} % on #${doc.active}`
}
