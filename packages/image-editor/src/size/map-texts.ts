// SPDX-License-Identifier: Apache-2.0
// Text layers' sources through a crop, a turn or a new canvas (docs/spec/image-editor.md, Rotate
// and flip the image): `resizeDoc` moves the pixels only, and a source left behind draws the
// lettering, and writes it into a PSD, where it stood before. Loaded with the actions that use it.
import type { PictureDoc } from '../doc'
import { resize as resizeDoc } from '../doc-steps'
import type { Key } from '../i18n'
import { contentBounds } from '../outside'
import { compose, translate, type Affine } from '../text/affine'

/** `resize` (one step of `resizeDoc`) and `put` as one step; `back` undoes what `put` set */
export function resizeWith(
  doc: PictureDoc,
  label: Key,
  resize: () => void,
  put: () => void,
  back: () => void,
): void {
  const last = doc.history.last
  resize()
  put()
  const resized = doc.history.last
  // in a group (Smart Upscale, an AI batch) the group makes the steps one; else the resize's step
  // takes the sources' change
  if (!resized || resized === last) doc.record({ label, bytes: 0, undo: back, redo: put })
  else
    doc.history.replaceLast({
      ...resized,
      undo: () => (back(), resized.undo()),
      redo: () => (resized.redo(), put()),
    })
}

/**
 * `resizeDoc` where every picture point moves by `map`: each text's source moves with it, by the
 * box of all its lettering (Pixels outside the canvas)
 */
export function resizeMapped(
  doc: PictureDoc,
  width: number,
  height: number,
  pixels: Parameters<typeof resizeDoc>[3],
  label: Key,
  map: Affine,
  selection?: Uint8Array | null,
): void {
  const resize = () => resizeDoc(doc, width, height, pixels, label, selection)
  const texts = doc.layers.flatMap((layer) => (layer.text ? [{ layer, text: layer.text }] : []))
  if (!texts.length || !doc.mayWrite()) return resize()
  const turns = map.slice(0, 4).join() !== '1,0,0,1'
  const places = texts.map(({ layer, text }) => {
    const now = contentBounds(layer) ?? text.box
    return compose(map, translate(now[0] - text.box[0], now[1] - text.box[1]))
  })
  let mapped: typeof texts | undefined
  const put = () => {
    mapped ??= texts.map(({ layer, text }, i) => {
      const place = places[i]!
      const box = contentBounds(layer)
      // only moved: its box is where it was drawn, so its place is the offset from there
      if (box && !turns) {
        const [dx, dy] = [place[4], place[5]]
        const drawn: typeof box = [box[0] - dx, box[1] - dy, box[2] - dx, box[3] - dy]
        return { layer, text: { ...text, box: drawn } }
      }
      const transform = compose(place, text.transform ?? translate(0, 0))
      return { layer, text: { ...text, transform, box: box ?? text.box } }
    })
    for (const { layer, text } of mapped) layer.text = text
  }
  const back = () => texts.forEach(({ layer, text }) => (layer.text = text))
  resizeWith(doc, label, resize, put, back)
}
