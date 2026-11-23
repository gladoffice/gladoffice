// SPDX-License-Identifier: Apache-2.0
// Cut, copy and paste (docs/spec/image-editor.md): the picture on the clipboard, from a
// paste event or the async Clipboard API, and where it lands on the canvas; the selected
// pixels as a PNG on the clipboard.
import { blank, type Pixels } from './pixels'
import { bounds } from './selection'

/**
 * Where the editor's last Copy or Cut came from (docs/spec/image-editor.md, Where it lands):
 * its picture (held weakly, so a closed picture goes) and its box. A pasted picture of the
 * box's size is taken for it.
 */
let copied: { doc: WeakRef<object>; box: [number, number, number, number] } | null = null

/** the place of the last Copy or Cut (Paste reads it, src/paste.ts) */
export const lastCopy = () => copied

/** notes the place of a copy from `doc`'s box [x0, y0, x1, y1) */
export function noteCopy(doc: object, box: readonly number[]): void {
  copied = { doc: new WeakRef(doc), box: [box[0]!, box[1]!, box[2]!, box[3]!] }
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
