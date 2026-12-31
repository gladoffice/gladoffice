// SPDX-License-Identifier: Apache-2.0
// Filter › Looks… (docs/spec/image-editor.md, Looks): the dialog over the filter dialog's
// session (preview on the canvas, inside the selection, OK as one undo step, Cancel restores),
// and its thumbnails: a small copy of the layer, or of the selection's box, made once, then
// each look on it in the filter worker, one after another, until the dialog closes.
import { isPlatformCancellation } from '@gladoffice/platform'
import { bounds } from '../adjust/maths'
import { lateText, type LateKey } from '../late/strings.svelte'
import { enqueueLayer } from '../editor/command-queue.svelte'
import { fitInto } from '../fit-into'
import type { Key } from '../i18n'
import type { Pixels } from '../pixels'
import type { CommandSurface, ToolContext } from '../tools/context'
import { filterSession, hasPixels, loadFilter } from '../filters/filter'
import type { FilterDef } from '../filters/def'
import { filtered } from '../filters/run'
import { lookById, type Look } from './looks'
import type { MyLook } from './mine'

/** a thumbnail's long side in CSS pixels (--pe-look-size in LooksDialog.svelte) */
const THUMB = 96

/** `look<Id>`, `lookGroup<Group>`: a look's and a group's late string (Looks › Core › Names) */
const cap = (id: string) => `${id[0]!.toUpperCase()}${id.slice(1)}`
export const lookName = (code: string, look: Look | MyLook): string =>
  'name' in look ? look.name : lateText(code, `look${cap(look.id)}` as LateKey)
export const groupName = (code: string, group: Look['group'] | 'mine'): string =>
  lateText(code, `lookGroup${cap(group)}` as LateKey)

/**
 * The layer's pixels in `box` (the selection's, or the whole layer), shrunk to `side` px on the
 * long side: by the browser's own resampling where it has it (an average, so a large photo's
 * thumbnail does not alias), else by bilinear samples.
 */
export async function smallCopy(
  src: Pixels,
  box: readonly [number, number, number, number],
  side: number,
): Promise<{ pixels: Pixels; scale: number }> {
  const [x0, y0, x1, y1] = box
  const w = x1 - x0
  const h = y1 - y0
  const scale = Math.min(1, side / Math.max(w, h))
  const tw = Math.max(1, Math.round(w * scale))
  const th = Math.max(1, Math.round(h * scale))
  if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function') {
    const image = new ImageData(src.data as Uint8ClampedArray<ArrayBuffer>, src.width, src.height)
    const bitmap = await createImageBitmap(image, x0, y0, w, h, {
      resizeWidth: tw,
      resizeHeight: th,
      resizeQuality: 'medium',
      premultiplyAlpha: 'none',
    })
    const c = new OffscreenCanvas(tw, th).getContext('2d')!
    c.drawImage(bitmap, 0, 0)
    bitmap.close()
    const { data } = c.getImageData(0, 0, tw, th)
    return { pixels: { width: tw, height: th, data }, scale }
  }
  const crop: Pixels = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
  for (let y = 0; y < h; y++)
    crop.data.set(
      src.data.subarray(((y0 + y) * src.width + x0) * 4, ((y0 + y) * src.width + x1) * 4),
      y * w * 4,
    )
  return { pixels: fitInto(crop, tw, th), scale }
}

/**
 * Each look on `small` in the filter worker (one of My looks at its own Amount), in `looks`'
 * order, one at a time: `done` hears each result as it comes. Aborting `signal` stops the run under way and the rest.
 */
export async function renderThumbs(
  def: FilterDef,
  small: { pixels: Pixels; scale: number },
  looks: readonly (Look | MyLook)[],
  signal: AbortSignal,
  done: (look: Look | MyLook, pixels: Pixels) => void,
): Promise<void> {
  for (const look of looks) {
    if (signal.aborted) return
    try {
      const base = 'look' in look ? look : { look: look.id, amount: 100 }
      const values = { look: base.look, amount: base.amount, scale: small.scale }
      done(look, await filtered(def, values, small.pixels, signal))
    } catch (error) {
      if (isPlatformCancellation(error)) return
      throw error
    }
  }
}

/** opens Looks… on the surface's layer (a locked or empty one says why and opens nothing) */
export async function openLooks(
  ctx: ToolContext,
  surface: CommandSurface = ctx.doc.captureSurface(),
): Promise<void> {
  const layer = surface.target()
  if (!layer || !hasPixels(ctx, layer)) return
  const [def, { default: Dialog }] = await Promise.all([
    loadFilter('look'),
    import('./LooksDialog.svelte'),
  ])
  const { width, height } = layer.pixels
  const box = (surface.selection && bounds(surface.selection, width, height)) || [
    0,
    0,
    width,
    height,
  ]
  ctx.dialog(Dialog, {
    def,
    // in the queue before its code loads, so an Undo pressed meanwhile comes after it
    addLayers: (id: string, amount: number, group: string) =>
      enqueueLayer(
        ctx,
        async (at) => {
          const { addLookLayers } = await import('./layers')
          const names = { group, of: (key: Key) => ctx.t(key) }
          addLookLayers(ctx.doc, lookById(id)!, amount, names, at, surface.selection)
        },
        surface.stackLayer,
      ),
    session: filterSession(ctx, def, surface),
    small: () =>
      smallCopy(layer.pixels, box, Math.round(THUMB * (globalThis.devicePixelRatio || 1))),
  })
}
