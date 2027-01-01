// SPDX-License-Identifier: Apache-2.0
/**
 * The ops that run a model on the layer (docs/spec/image-editor.md, Smart Upscale & Enhance,
 * Colorize and Smart Denoise): the same model, mix, selection and step as their menu commands,
 * applied in the batch at once. The model runs through the apply's env (`upscale`, `colorize`,
 * `denoise`), which only the app's surface fills.
 */
import { bounds, masked } from '../adjust/maths'
import { meanChroma } from '../adjust/chroma'
import { fitScale, type PictureDoc } from '../doc'
import type { Key } from '../i18n'
import type { UpscaleScale } from '../size/upscale'
import type { ApplyEnv } from './apply'
import type { OpDef } from './catalog'
import { LARGEST_SIZE } from './fields'

export const MODEL_OP_NAMES: ReadonlySet<string> = new Set(['upscale', 'colorize', 'smartDenoise'])

interface ModelContext {
  /** the layer the op names (or the active one) becomes the active one */
  pick(): void
  needPixels(): void
  fail(message: string, reason?: 'out_of_range'): Error
  /** the op's history label */
  label: Key
}

export async function modelOp(
  doc: PictureDoc,
  def: OpDef,
  raw: Record<string, unknown>,
  env: ApplyEnv,
  { pick, needPixels, fail, label }: ModelContext,
): Promise<string> {
  pick()
  needPixels()
  // the stack's layer, never its mask when the mask is the paint target
  const layer = doc.layers[doc.active]!
  if (def.op === 'upscale') {
    const scale = raw.scale as UpscaleScale
    if (scale > 1 && fitScale(doc.width * scale, doc.height * scale) < 1)
      throw fail(
        `${doc.width * scale} × ${doc.height * scale} is too large: at most ${LARGEST_SIZE}`,
        'out_of_range',
      )
    const result = await env.upscale!(layer.pixels, scale)
    // loaded on use, without the menu command (apps/web/config/shared-helpers.ts, imageSize);
    // the batch's group makes its steps one
    const { upscaleSteps } = await import('../size/upscale')
    upscaleSteps(doc, layer, scale, result, label)
    return scale === 1
      ? `#${doc.active} enhanced`
      : `upscaled ${scale}×: now ${doc.width} × ${doc.height}`
  }
  if (def.op === 'colorize') {
    const src = layer.pixels
    const mask = doc.selection ?? undefined
    const before = meanChroma(src, mask)
    const dst = await env.colorize!(src, ((raw.strength as number | undefined) ?? 100) / 100)
    if (doc.selection) masked(src, dst, doc.selection)
    const box = doc.selection
      ? bounds(doc.selection, doc.width, doc.height)
      : [0, 0, doc.width, doc.height]
    if (!box) throw fail('the selection is empty: nothing changed')
    doc.edit(label, (p) => p.data.set(dst.data), layer, [...box])
    return `#${doc.active} colorized: mean chroma ${before} → ${meanChroma(dst, mask)}`
  }
  const keepGrain = (raw.keepGrain as number | undefined) ?? 0
  const result = await env.denoise!(layer.pixels)
  // the same mix and step as the Filter menu's, as above
  const { denoiseMix, upscaleSteps } = await import('../size/upscale')
  denoiseMix(layer.pixels, result, keepGrain, doc.selection)
  upscaleSteps(doc, layer, 1, result, label)
  return `#${doc.active} denoised${doc.selection ? ' inside the selection' : ''}${keepGrain ? `, ${keepGrain}% grain kept` : ''}`
}
