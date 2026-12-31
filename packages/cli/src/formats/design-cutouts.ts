// SPDX-License-Identifier: Apache-2.0
// The command line's side of the design op `removeBackground` (docs/spec/agent-editors.md,
// Comments, generated pictures, paragraphs and table sizes): the app's picture-host.ts with
// the cut-out model run in this process, as `image apply` runs it.
import { toBase64, dataUrlBytes } from '@gladoffice/platform/base64'
import type { OpFailure } from '@gladoffice/platform/op-catalog'
import { locate } from '@gladoffice/artboard/agent/op-common'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import type { Pixels } from '@gladoffice/image-editor/pixels'
import type { CommandContext } from '../registry'
import { cutoutModelDir } from '../resources'
import { pictureBrowser, type PictureBrowser } from './image-browser'
import { loadPicture, pngBytes } from './image-file'

type Cutouts = Map<string, { src: string; transparent: number; from: string } | null>

/**
 * the pixels of an element's picture, a data URL; `name` is what an error calls it, `side` the most
 * px a side of what the browser reads
 */
export async function elementPixels(
  src: string,
  name: string,
  browser: PictureBrowser,
  ctx: CommandContext,
  side?: number,
): Promise<Pixels> {
  const bytes = dataUrlBytes(src)
  // the command line's picture reader has no SVG: the browser draws it, as the app's codec does
  if (src.startsWith('data:image/svg+xml')) {
    const { MAX_SIDE } = await import('@gladoffice/image-editor/doc')
    return browser.decode(bytes, `${name} (SVG)`, { maxSide: side ?? MAX_SIDE, svg: true })
  }
  if (side && /^data:image\/(?:jpe?g|webp|bmp|avif)/i.test(src))
    return browser.decode(bytes, name, { maxSide: side })
  return (await loadPicture(name, browser, ctx, bytes, false)).doc.flatten()
}

/**
 * Each picture a batch's `removeBackground` names, cut out before the batch runs; no
 * `cutouts` when the batch has none or this install has no model (the op then says it
 * needs the app).
 */
export async function designCutouts(
  ops: unknown[],
  doc: ArtboardDocument,
  ctx: CommandContext,
): Promise<{ cutouts?: Cutouts } | { failure: OpFailure }> {
  const modelDir = cutoutModelDir()
  const wanted = ops.flatMap((raw, index) => {
    const { op, id } = (raw ?? {}) as { op?: unknown; id?: unknown }
    return op === 'removeBackground' && typeof id === 'string' ? [{ index, id }] : []
  })
  if (!wanted.length || !modelDir) return {}
  const [{ nodeSubject }, { cutOutPixels }] = await Promise.all([
    import('@gladoffice/cutout/node'),
    import('@gladoffice/image-editor/agent'),
  ])
  const find = nodeSubject(modelDir)
  const browser = pictureBrowser(ctx.env)
  const cutouts: Cutouts = new Map()
  try {
    for (const { index, id } of wanted) {
      const el = locate(doc, id)?.el
      // a picture new in the batch, or no picture: the op says why
      if (cutouts.has(id) || el?.type !== 'image' || !el.src?.startsWith('data:')) continue
      try {
        const pixels = await elementPixels(el.src, id, browser, ctx)
        const transparent = await cutOutPixels(pixels, find)
        cutouts.set(
          id,
          transparent === null
            ? null
            : {
                src: `data:image/png;base64,${toBase64(pngBytes(pixels))}`,
                transparent,
                from: el.src,
              },
        )
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return { failure: { index, op: 'removeBackground', error: message, reason: 'op_rejected' } }
      }
    }
  } finally {
    await browser.close()
  }
  return { cutouts }
}
