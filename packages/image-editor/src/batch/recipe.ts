// SPDX-License-Identifier: Apache-2.0
/**
 * The picture steps of a batch recipe on an open document (docs/spec/conversions.md, 10.9),
 * run by the ops of `image_apply`: the page (./recipe-file.ts) and the command line, which
 * open and write the file their own way, share it.
 */
import { stripPictureMetadata } from '@gladoffice/ooxml-repair/picture'
import type { RecipeOptions, RecipeStep } from '@gladoffice/platform/recipes'
import { applyImageOps, type ApplyEnv } from '../agent/apply'
import type { PictureDoc } from '../doc'
import { contentBounds, wholeLayer } from '../outside'
import { blank, type Pixels } from '../pixels'
import { resizePixels } from '../size/resize'
import type { Box } from '../transform'
import { plannedSize, type Resize } from './batch'

export interface RecipeEnv {
  text: NonNullable<ApplyEnv['text']>
  /** the pixels of a logo's data URL */
  logo(url: string): Promise<Pixels>
}

async function apply(doc: PictureDoc, ops: object[], env: ApplyEnv = {}): Promise<void> {
  const result = await applyImageOps(doc, ops, env)
  if ('failure' in result) throw new Error(result.failure.error)
}

/** the box of what the active layer shows; a mark that shows nothing cannot be placed */
function markBox(doc: PictureDoc): Box {
  const box = contentBounds(doc.layer)
  if (!box) throw new Error('the watermark shows nothing')
  return box
}
const longerSide = ([x0, y0, x1, y1]: Box) => Math.max(x1 - x0, y1 - y0)

/** the mark in the middle of the picture as a new layer, its longer side `side` px */
async function drawMark(doc: PictureDoc, options: RecipeOptions, side: number, env: RecipeEnv) {
  if (options.mark === 'logo') {
    const logo = await env.logo(options.logo as string)
    const k = side / Math.max(logo.width, logo.height)
    const [width, height] = [logo.width, logo.height].map((n) => Math.max(1, Math.round(n * k)))
    const pixels = resizePixels(logo, width!, height!)
    return apply(doc, [{ op: 'insertPicture', name: 'logo' }], {
      library: async () => ({ pixels, title: 'Logo' }),
    })
  }
  const text = options.text as string
  const letters = (size: number) => Math.min(1000, Math.max(4, size))
  const draw = (size: number) =>
    apply(
      doc,
      [
        {
          op: 'text',
          text,
          x: Math.round((doc.width - side) / 2),
          y: Math.round((doc.height - size) / 2),
          size,
          color: options.color,
          bold: true,
        },
      ],
      { text: env.text },
    )
  // drawn once at a size near the right one to measure it, as only the drawing tells its width
  const near = letters(side / [...text].length)
  await draw(near)
  const exact = letters((near * side) / longerSide(markBox(doc)))
  doc.removeLayer()
  await draw(exact)
}

/** the picture covered with `mark`, every second row moved by half a step */
function tiled(mark: Pixels, width: number, height: number): Pixels {
  const out = blank(width, height)
  const gap = Math.round(Math.max(mark.width, mark.height) / 2)
  const [across, down] = [mark.width + gap, mark.height + gap]
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / down)
    const sy = y % down
    if (sy >= mark.height) continue
    const shift = row % 2 ? Math.round(across / 2) : 0
    for (let x = 0; x < width; x++) {
      const sx = (x + shift) % across
      if (sx >= mark.width) continue
      const from = (sy * mark.width + sx) * 4
      out.data.set(mark.data.subarray(from, from + 4), (y * width + x) * 4)
    }
  }
  return out
}

async function watermark(doc: PictureDoc, options: RecipeOptions, env: RecipeEnv): Promise<void> {
  const shorter = Math.min(doc.width, doc.height)
  const position = options.position as string
  doc.active = doc.layers.length - 1
  await drawMark(doc, options, Math.max(1, (shorter * (options.size as number)) / 100), env)
  // a recipe's angle is counter-clockwise, the op's clockwise
  if (options.angle) await apply(doc, [{ op: 'transform', angle: -(options.angle as number) }])
  const box = markBox(doc)
  if (position === 'tile') {
    const { name } = doc.layer
    const mark = wholeLayer(doc.layer, 0, box).pixels
    doc.removeLayer()
    doc.addLayer(tiled(mark, doc.width, doc.height), name)
  } else {
    const margin = Math.round(shorter * 0.03)
    const along = (before: string, after: string, from: number, to: number, size: number) =>
      position.includes(before)
        ? margin - from
        : position.includes(after)
          ? size - margin - to
          : Math.round((size - from - to) / 2)
    const dx = along('left', 'right', box[0], box[2], doc.width)
    const dy = along('top', 'bottom', box[1], box[3], doc.height)
    if (dx || dy) await apply(doc, [{ op: 'move', dx, dy }])
  }
  await apply(doc, [{ op: 'setLayer', opacity: options.opacity }])
}

/**
 * A picture no step draws on and that stays in its format `ext`, without its pixels being written
 * anew: a JPEG would lose quality for nothing. Undefined where that cannot be.
 */
export function keptBytes(
  source: Uint8Array,
  ext: string,
  steps: readonly RecipeStep[],
): Uint8Array | undefined {
  const has = (...names: RecipeStep['step'][]) => steps.some(({ step }) => names.includes(step))
  if (has('image-resize', 'image-watermark')) return undefined
  if (!has('image-clean')) return source
  return /^(?:png|jpe?g|webp|gif|tiff?)$/.test(ext) ? stripPictureMetadata(source) : undefined
}

/** the recipe's resize and watermark steps on `doc`; the others say how its file is written */
export async function applyPictureSteps(
  doc: PictureDoc,
  steps: readonly RecipeStep[],
  env: RecipeEnv,
): Promise<void> {
  for (const { step, options } of steps)
    if (step === 'image-watermark') await watermark(doc, options, env)
    else if (step === 'image-resize') {
      const { width, height } = plannedSize(doc.width, doc.height, options as unknown as Resize)
      if (width !== doc.width || height !== doc.height)
        await apply(doc, [{ op: 'imageSize', width, height }])
    }
}
