// SPDX-License-Identifier: Apache-2.0
// Cut, copy and paste (docs/spec/image-editor.md): the picture on the clipboard, from a
// paste event or the async Clipboard API, and where it lands on the canvas; the selected
// pixels as a PNG on the clipboard.
import { blank, fitInto, type Pixels } from './pixels'
import { bounds } from './selection'

/**
 * Where the editor's last Copy or Cut came from (docs/spec/image-editor.md, Where it lands):
 * its picture (held weakly, so a closed picture goes) and its box. A pasted picture of the
 * box's size is taken for it.
 */
let copied: { doc: WeakRef<object>; box: [number, number, number, number] } | null = null

/** notes the place of a copy from `doc`'s box [x0, y0, x1, y1) */
export function noteCopy(doc: object, box: readonly number[]): void {
  copied = { doc: new WeakRef(doc), box: [box[0]!, box[1]!, box[2]!, box[3]!] }
}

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
  if (!copied) return null
  const [x0, y0, x1, y1] = copied.box
  if (x1 - x0 !== width || y1 - y0 !== height) return null
  if (inPlace || copied.doc.deref() === doc) return [x0, y0, x1, y1]
  return x0 >= 0 && y0 >= 0 && x1 <= doc.width && y1 <= doc.height ? [x0, y0, x1, y1] : [0, 0, doc.width, doc.height]
}

/** the picture in a paste event's data, if it holds one */
export function pictureIn(data: DataTransfer | null): File | null {
  if (!data) return null
  const file = [...(data.files ?? [])].find((f) => f.type.startsWith('image/'))
  if (file) return file
  const item = [...(data.items ?? [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'))
  return item?.getAsFile() ?? null
}

/** the clipboard's picture (Edit › Paste); 'refused' when the browser does not let the page read it */
export async function readClipboardPicture(): Promise<Blob | 'none' | 'refused'> {
  let items: ClipboardItems
  try {
    if (!navigator.clipboard?.read) return 'refused'
    items = await navigator.clipboard.read()
  } catch {
    return 'refused'
  }
  for (const item of items) {
    const type = item.types.find((t) => t.startsWith('image/'))
    if (type) return item.getType(type)
  }
  return 'none'
}

/**
 * A layer of width × height with `src` centred in `box` [x0, y0, x1, y1) (the canvas when
 * null): its own size, scaled down only to fit the canvas; what falls outside is cut off.
 */
export function placeAt(src: Pixels, width: number, height: number, box: readonly number[] | null): Pixels {
  const k = Math.min(1, width / src.width, height / src.height)
  const p = k < 1 ? fitInto(src, Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))) : src
  const [x0, y0, x1, y1] = box ?? [0, 0, width, height]
  const ox = Math.floor((x0! + x1! - p.width) / 2)
  const oy = Math.floor((y0! + y1! - p.height) / 2)
  const out = blank(width, height)
  const from = Math.max(0, -ox)
  const to = Math.min(p.width, width - ox)
  if (to <= from) return out
  for (let y = Math.max(0, -oy); y < Math.min(p.height, height - oy); y++)
    out.data.set(p.data.subarray((y * p.width + from) * 4, (y * p.width + to) * 4), ((y + oy) * width + ox + from) * 4)
  return out
}

/** the pixels of `p` under `mask` (the whole of `p` without one), cropped to its bounds, its edge as alpha; null when nothing is selected */
export function selectedPixels(p: Pixels, mask: Uint8Array | null): Pixels | null {
  if (!mask) return p
  const box = bounds(mask, p.width, p.height)
  if (!box) return null
  const [x0, y0, x1, y1] = box
  const out = blank(x1 - x0, y1 - y0)
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * p.width + x) * 4
      const o = ((y - y0) * out.width + x - x0) * 4
      out.data.set(p.data.subarray(i, i + 3), o)
      out.data[o + 3] = Math.round((p.data[i + 3]! * mask[y * p.width + x]!) / 255)
    }
  return out
}

/** `p` as a PNG */
function toPng(p: Pixels): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = p.width
  canvas.height = p.height
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0)
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no PNG'))), 'image/png'))
}

/**
 * Puts `p` on the clipboard as a PNG. Called inside the user's gesture (a copy or cut event,
 * a menu click): the item takes the PNG as a promise, so the write starts at once. False
 * when the browser refuses it.
 */
export async function writePicture(p: Pixels): Promise<boolean> {
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(p) })])
    return true
  } catch {
    return false
  }
}
