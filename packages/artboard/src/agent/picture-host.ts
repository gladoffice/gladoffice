// SPDX-License-Identifier: Apache-2.0
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { OpError, type OpFailure } from '@gladoffice/platform/op-catalog'
import { imageEditor } from '../host/capabilities'
import type { ArtboardDocument } from '../types'
import { locate, type DrawnEquation, type OpContext } from './op-common'
import { checkLatex } from './picture-ops'

/**
 * The app's side of the picture ops (picture-ops.ts; docs/spec/agent-editors.md, Comments,
 * generated pictures, paragraphs and table sizes): before a batch runs, each equation it adds
 * or changes is drawn (Insert › Equation's drawing) and each picture it cuts out goes through
 * the image editor's cut-out (the `imageEditor` host capability), so the batch itself stays
 * one synchronous, undoable change. Loaded on use by the surface.
 */

type Raw = { op?: unknown; latex?: unknown; id?: unknown; scale?: unknown }

export async function pictureContext(
  ops: unknown[],
  doc: ArtboardDocument,
  signal?: AbortSignal,
): Promise<
  Pick<OpContext, 'equations' | 'cutouts' | 'upscales'> | { failure: OpFailure } | 'stopped'
> {
  const equations = new Map<string, DrawnEquation>()
  const cutouts = new Map<string, { src: string; transparent: number; from: string } | null>()
  const upscales = new Map<string, { src: string; from: string }>()
  for (const [index, raw] of ops.entries()) {
    const { op, latex, id, scale } = (raw ?? {}) as Raw
    const fail = (error: unknown) => ({
      failure: {
        index,
        op: String(op),
        error: error instanceof Error ? error.message : String(error),
        reason: 'op_rejected' as const,
      },
    })
    try {
      if ((op === 'addEquation' || op === 'setEquation') && typeof latex === 'string') {
        const source = latex.trim()
        // the op checks the LaTeX again and says what is wrong; only a good one is drawn
        checkLatex(source)
        if (!equations.has(source)) {
          const { drawEquation } = await import('../components/dialogs/equation')
          equations.set(source, await drawEquation(source))
        }
      }
      if (op === 'removeBackground' && typeof id === 'string' && !cutouts.has(id)) {
        const el = locate(doc, id)?.el
        // a picture new in the batch, or no picture: the op says why
        if (el?.type !== 'image' || !el.src) continue
        const cut = await (await imageEditor()).removePictureBackground(el.src)
        cutouts.set(
          id,
          cut && { src: await blobToDataUrl(cut.blob), transparent: cut.transparent, from: el.src },
        )
      }
      if (op === 'upscalePicture' && typeof id === 'string' && !upscales.has(id)) {
        const el = locate(doc, id)?.el
        if (el?.type !== 'image' || !el.src) continue
        if (scale !== 1 && scale !== 2 && scale !== 4) continue
        const made = await (
          await imageEditor()
        ).upscalePicture({
          src: el.src,
          lang: () => 'en',
          scale,
          ...(signal ? { signal } : {}),
        })
        if (!made || signal?.aborted) return 'stopped'
        if ('failed' in made) return fail(made.failed)
        upscales.set(id, { src: await blobToDataUrl(made.blob), from: el.src })
      }
    } catch (error) {
      // a LaTeX error is the op's own refusal; the batch reports it in order
      if (error instanceof OpError) continue
      return fail(error)
    }
  }
  return {
    ...(equations.size ? { equations } : {}),
    ...(ops.some((raw) => (raw as Raw | null)?.op === 'removeBackground') ? { cutouts } : {}),
    ...(ops.some((raw) => (raw as Raw | null)?.op === 'upscalePicture') ? { upscales } : {}),
  }
}
