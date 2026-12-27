// SPDX-License-Identifier: Apache-2.0
// Where a pasted picture lands and the view that shows it (docs/spec/image-editor.md, Cut,
// copy and paste: Where it lands, After a paste); loaded on the first paste.
import { lastCopy } from './clipboard'
import type { PictureDoc } from './doc'
import { fitInto } from './fit-into'
import { blank, type Pixels } from './pixels'
import { bounds } from './selection'
import { contentBox } from './transform'
import { MIN_ZOOM, type View } from './view'

/**
 * The box a pasted picture of width × height is centred in, in a `doc` of its size: the
 * place it was copied from in the same picture (always) or with `inPlace`; in another
 * picture that place when it fits inside, else the canvas. Null for a picture the editor
 * did not copy (it lands as before).
 */
export function pasteBox(
  doc: { width: number; height: number },
  width: number,
  height: number,
  inPlace = false,
): [number, number, number, number] | null {
  const copied = lastCopy()
  if (!copied) return null
  const [x0, y0, x1, y1] = copied.box
  if (x1 - x0 !== width || y1 - y0 !== height) return null
  if (inPlace || copied.doc.deref() === doc) return [x0, y0, x1, y1]
  return x0 >= 0 && y0 >= 0 && x1 <= doc.width && y1 <= doc.height
    ? [x0, y0, x1, y1]
    : [0, 0, doc.width, doc.height]
}

/**
 * A layer of width × height with `src` centred in `box` [x0, y0, x1, y1) (the canvas when
 * null): its own size, scaled down only to fit the canvas; what falls outside is cut off.
 */
function placeAt(
  src: Pixels,
  width: number,
  height: number,
  box: readonly number[] | null,
): Pixels {
  const k = Math.min(1, width / src.width, height / src.height)
  const p =
    k < 1
      ? fitInto(
          src,
          Math.max(1, Math.round(src.width * k)),
          Math.max(1, Math.round(src.height * k)),
        )
      : src
  const [x0, y0, x1, y1] = box ?? [0, 0, width, height]
  const ox = Math.floor((x0! + x1! - p.width) / 2)
  const oy = Math.floor((y0! + y1! - p.height) / 2)
  const out = blank(width, height)
  const from = Math.max(0, -ox)
  const to = Math.min(p.width, width - ox)
  if (to <= from) return out
  for (let y = Math.max(0, -oy); y < Math.min(p.height, height - oy); y++)
    out.data.set(
      p.data.subarray((y * p.width + from) * 4, (y * p.width + to) * 4),
      ((y + oy) * width + ox + from) * 4,
    )
  return out
}

/**
 * The view moved just enough, at its zoom, to show the picture box [x0, y0, x1, y1) with
 * `margin` screen px round it where there is room; a box larger than the viewport is
 * fitted and centred instead, zoomed out (docs/spec/image-editor.md, After a paste).
 */
export function reveal(
  view: View,
  box: readonly number[],
  vw: number,
  vh: number,
  margin = 16,
): View {
  const [x0, y0, x1, y1] = box as [number, number, number, number]
  const { zoom } = view
  if ((x1 - x0) * zoom > vw || (y1 - y0) * zoom > vh) {
    const z = Math.max(
      MIN_ZOOM,
      Math.min((vw - 2 * margin) / (x1 - x0), (vh - 2 * margin) / (y1 - y0)),
    )
    return { zoom: z, x: (vw - (x0 + x1) * z) / 2, y: (vh - (y0 + y1) * z) / 2 }
  }
  /** the offset on one axis: the box's ends a, b (screen) inside 0..size, with the margin where it fits */
  const along = (a: number, b: number, size: number) => {
    const m = Math.min(margin, Math.max(0, (size - (b - a)) / 2))
    return a < m ? m - a : b > size - m ? size - m - b : 0
  }
  return {
    zoom,
    x: view.x + along(view.x + x0 * zoom, view.x + x1 * zoom, vw),
    y: view.y + along(view.y + y0 * zoom, view.y + y1 * zoom, vh),
  }
}

/**
 * The picture as a new layer, one step: a copy of this editor's where it was copied from (or
 * centred on another picture's canvas when it does not fit there), any other picture centred
 * on the selection's bounds or the canvas. Returns the view that shows it, or null when the
 * picture does not decode.
 */
export async function pastePicture(
  doc: PictureDoc,
  input: { blob: Blob; bytes: Uint8Array },
  name: string,
  view: View,
  vw: number,
  vh: number,
  inPlace: boolean,
  geometry: number,
  selection: Uint8Array | null,
): Promise<View | null> {
  // not a static import: the Layers column shares this chunk and must open without the codec
  const { decode } = await import('./codec')
  let picture: Pixels
  try {
    picture = (await decode(input.blob, { bytes: input.bytes })).pixels
  } catch {
    return null
  }
  doc.settle()
  if (selection && doc.geometry !== geometry) return view
  const box =
    pasteBox(doc, picture.width, picture.height, inPlace) ??
    (selection && bounds(selection, doc.width, doc.height))
  const layer = doc.addLayer(placeAt(picture, doc.width, doc.height, box), name, 'paste')
  const shown = contentBox(layer.pixels)
  return shown && vw && vh ? reveal(view, shown, vw, vh) : view
}
