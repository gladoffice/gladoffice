// SPDX-License-Identifier: Apache-2.0
// Paste (docs/spec/picture-editor.md, Paste): the picture on the clipboard, from a paste
// event or the async Clipboard API, and where it lands on the canvas.
import { blank, fitInto, type Pixels } from './pixels'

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
